#!/usr/bin/env node
/**
 * Realistic Athens Drive Telemetry Simulator
 * Streams live OBD-II + GPS data to the AutoPulse server so you can watch
 * the Live Cockpit gauges, route map, odometer, and charts update in real time.
 *
 * Usage:
 *   node clients/simulator/simulate_trip.mjs                # Live 1Hz stream (~65s)
 *   node clients/simulator/simulate_trip.mjs --fast         # Fast batch (~3s)
 *   node clients/simulator/simulate_trip.mjs --server http://127.0.0.1:8095
 */

const args = process.argv.slice(2);
const fast = args.includes('--fast');
const serverIdx = args.indexOf('--server');
const serverUrl = (serverIdx !== -1 && args[serverIdx + 1]) || process.env.SERVER_URL || 'http://127.0.0.1:8095';
const keyIdx = args.indexOf('--key');
const apiKey = (keyIdx !== -1 && args[keyIdx + 1]) || process.env.API_KEY || '';

// Syntagma -> Syngrou Ave -> Poseidonos Coastal Ave -> Flisvos / Alimos -> Glyfada
const WAYPOINTS = [
  { lat: 37.9755, lon: 23.7348, targetSpeed: 28 },
  { lat: 37.9690, lon: 23.7315, targetSpeed: 48 },
  { lat: 37.9605, lon: 23.7248, targetSpeed: 72 },
  { lat: 37.9510, lon: 23.7155, targetSpeed: 88 },
  { lat: 37.9412, lon: 23.7042, targetSpeed: 96 },
  { lat: 37.9348, lon: 23.6945, targetSpeed: 64 },
  { lat: 37.9265, lon: 23.6928, targetSpeed: 82 },
  { lat: 37.9162, lon: 23.7048, targetSpeed: 108 },
  { lat: 37.9045, lon: 23.7165, targetSpeed: 94 },
  { lat: 37.8915, lon: 23.7275, targetSpeed: 74 },
  { lat: 37.8780, lon: 23.7395, targetSpeed: 55 },
  { lat: 37.8665, lon: 23.7512, targetSpeed: 15 },
  { lat: 37.8648, lon: 23.7534, targetSpeed: 0 }
];

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function buildRoutePoints(stepsPerSegment = 6) {
  const pts = [];
  const dtMs = 13500; // ~13.5s per waypoint step -> ~13.5 min total for 13.5 km (~60 km/h avg)
  const startTime = Date.now() - (fast ? WAYPOINTS.length * stepsPerSegment * dtMs : 0);
  let speed = 0;
  let coolant = 44; // Cold-ish start warming up to 90°C
  let fuelLevel = 68.5;
  let idx = 0;

  for (let w = 0; w < WAYPOINTS.length - 1; w++) {
    const a = WAYPOINTS[w];
    const b = WAYPOINTS[w + 1];
    for (let s = 0; s < stepsPerSegment; s++) {
      const t = s / stepsPerSegment;
      const lat = lerp(a.lat, b.lat, t);
      const lon = lerp(a.lon, b.lon, t);
      const target = lerp(a.targetSpeed, b.targetSpeed, t) + (Math.sin(idx * 0.7) * 4);
      speed = Math.max(0, speed + (target - speed) * 0.35);

      // Realistic gear-based RPM
      const gear = speed < 22 ? 1 : speed < 42 ? 2 : speed < 65 ? 3 : speed < 92 ? 4 : 5;
      const gearRatio = [0, 88, 52, 36, 28, 22][gear];
      const rpm = speed < 2 ? 780 + Math.random() * 40 : Math.min(6200, Math.max(1250, speed * gearRatio + 450 + Math.random() * 140));

      const accel = Math.max(0, target - speed);
      const throttle = Math.min(92, Math.max(11, 14 + speed * 0.32 + accel * 1.4));
      const load = Math.min(95, Math.max(18, 20 + speed * 0.4 + accel * 1.5));
      const maf = Math.max(2.4, (rpm / 1000) * (load / 100) * 14.2);
      coolant = Math.min(91.5, coolant + (91.5 - coolant) * 0.08);
      fuelLevel = Math.max(10, fuelLevel - 0.015);
      const battery = 14.15 + Math.sin(idx * 0.3) * 0.08;

      pts.push({
        ts: fast ? startTime + idx * dtMs : Date.now(),
        lat: Number(lat.toFixed(6)),
        lon: Number(lon.toFixed(6)),
        speed_kmh: Number(speed.toFixed(1)),
        gps_speed_kmh: Number((speed * 0.98).toFixed(1)),
        rpm: Math.round(rpm),
        coolant_c: Number(coolant.toFixed(1)),
        intake_temp_c: Number((26 + (coolant - 44) * 0.15).toFixed(1)),
        engine_load_pct: Number(load.toFixed(1)),
        throttle_pct: Number(throttle.toFixed(1)),
        maf_gs: Number(maf.toFixed(2)),
        fuel_level_pct: Number(fuelLevel.toFixed(1)),
        battery_v: Number(battery.toFixed(2))
      });
      idx++;
    }
  }
  return pts;
}

async function post(endpoint, body) {
  const res = await fetch(`${serverUrl.replace(/\/$/, '')}${endpoint}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(apiKey ? { 'X-API-Key': apiKey } : {})
    },
    body: JSON.stringify(body)
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}: ${await res.text()}`);
  }
  return res.json();
}

async function run() {
  const tripId = `sim_${Date.now().toString(36)}`;
  const points = buildRoutePoints(fast ? 5 : 6);
  console.log(`[Simulator] Target: ${serverUrl} | Trip: ${tripId} | Mode: ${fast ? 'FAST' : 'LIVE'}`);

  // Send initial CarPlay connect snapshot
  await post('/api/v1/snapshot', {
    trigger_event: 'carplay_connect',
    battery_v: 12.64,
    coolant_c: 44,
    fuel_level_pct: 68.5,
    lat: points[0].lat,
    lon: points[0].lon,
    dtc_codes: []
  });

  if (fast) {
    const res = await post('/api/v1/ingest', {
      trip_id: tripId,
      source: 'simulator',
      points,
      complete_trip: true
    });
    console.log(`[Simulator] Completed! Distance: ${res.trip.distance_km} km, Avg speed: ${res.trip.avg_speed_kmh} km/h, Fuel: ${res.trip.avg_fuel_l_100km} L/100km`);
    return;
  }

  for (let i = 0; i < points.length; i++) {
    const pt = { ...points[i], ts: Date.now() };
    const isLast = i === points.length - 1;
    const res = await post('/api/v1/ingest', {
      trip_id: tripId,
      source: 'simulator',
      points: [pt],
      complete_trip: isLast
    });
    process.stdout.write(
      `\r[${i + 1}/${points.length}] ${pt.speed_kmh} km/h | ${pt.rpm} rpm | ECT ${pt.coolant_c}°C | Dist ${res.trip.distance_km.toFixed(2)} km   `
    );
    if (!isLast) await new Promise((r) => setTimeout(r, 900));
  }
  console.log('\n[Simulator] Live trip completed!');
}

run().catch((err) => {
  console.error('[Simulator] Error:', err.message);
  process.exit(1);
});
