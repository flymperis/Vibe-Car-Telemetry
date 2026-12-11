import crypto from 'node:crypto';
import { db, getDefaultVehicle } from './db.js';
import { describeDtc } from './dtc.js';

export function numOrNull(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

export function haversineKm(lat1, lon1, lat2, lon2) {
  if (
    lat1 === null || lon1 === null || lat2 === null || lon2 === null ||
    lat1 === undefined || lon1 === undefined || lat2 === undefined || lon2 === undefined
  ) {
    return 0;
  }
  const R = 6371.0088;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function estimateFuelRateLph(mafGs, fuelType = 'petrol') {
  if (mafGs === null || mafGs === undefined || mafGs <= 0) return null;
  // Petrol: AFR 14.7, density 745 g/L -> (maf * 3600) / (14.7 * 745) ≈ maf * 0.3287
  // Diesel: ~AFR 18.0 avg, density 835 g/L -> ≈ maf * 0.24
  const factor = fuelType === 'diesel' ? 0.24 : 0.3287;
  return Number((mafGs * factor).toFixed(3));
}

function normalizeTimestamp(ts) {
  if (ts === null || ts === undefined) return Date.now();
  const n = Number(ts);
  if (!Number.isFinite(n)) {
    const parsed = Date.parse(String(ts));
    return Number.isFinite(parsed) ? parsed : Date.now();
  }
  // If seconds (10 digits), convert to ms
  return n < 1e12 ? Math.round(n * 1000) : Math.round(n);
}

export function upsertDtcCodes(vehicleId, codes, ts = Date.now()) {
  if (!Array.isArray(codes)) return;
  const cleanCodes = [...new Set(codes.map((c) => String(c || '').trim().toUpperCase()).filter((c) => /^[PCBU][0-9A-F]{4}$/.test(c)))];

  const activeRows = db.prepare("SELECT id, code FROM dtc_events WHERE vehicle_id = ? AND status = 'active'").all(vehicleId);
  const activeMap = new Map(activeRows.map((r) => [r.code, r.id]));

  for (const code of cleanCodes) {
    if (activeMap.has(code)) {
      db.prepare('UPDATE dtc_events SET last_seen_at = ? WHERE id = ?').run(ts, activeMap.get(code));
    } else {
      db.prepare(`
        INSERT INTO dtc_events (vehicle_id, code, description, status, first_seen_at, last_seen_at)
        VALUES (?, ?, ?, 'active', ?, ?)
      `).run(vehicleId, code, describeDtc(code), ts, ts);
    }
  }
}

export function recomputeTripStats(tripId) {
  const trip = db.prepare('SELECT * FROM trips WHERE id = ?').get(tripId);
  if (!trip) return null;

  const points = db.prepare(`
    SELECT ts, lat, lon, speed_kmh, gps_speed_kmh, rpm, coolant_c, battery_v, fuel_rate_lph, odometer_km
    FROM telemetry_points
    WHERE trip_id = ?
    ORDER BY ts ASC
  `).all(tripId);

  if (points.length === 0) return trip;

  let distanceKm = 0;
  let fuelUsedL = 0;
  let maxSpeed = 0;
  let maxRpm = 0;
  let maxCoolant = null;
  let minBattery = null;
  let speedSum = 0;
  let speedSamples = 0;
  let startLat = null;
  let startLon = null;
  let endLat = null;
  let endLon = null;
  let firstObdOdo = null;
  let lastObdOdo = null;

  let prev = null;
  for (const p of points) {
    const effSpeed = p.speed_kmh ?? p.gps_speed_kmh;
    if (effSpeed !== null && effSpeed !== undefined) {
      if (effSpeed > maxSpeed) maxSpeed = effSpeed;
      speedSum += effSpeed;
      speedSamples += 1;
    }
    if (p.rpm !== null && p.rpm > maxRpm) maxRpm = p.rpm;
    if (p.coolant_c !== null && (maxCoolant === null || p.coolant_c > maxCoolant)) maxCoolant = p.coolant_c;
    if (p.battery_v !== null && p.battery_v > 5 && (minBattery === null || p.battery_v < minBattery)) minBattery = p.battery_v;
    if (p.lat !== null && p.lon !== null) {
      if (startLat === null) {
        startLat = p.lat;
        startLon = p.lon;
      }
      endLat = p.lat;
      endLon = p.lon;
    }
    if (p.odometer_km !== null && p.odometer_km > 0) {
      if (firstObdOdo === null) firstObdOdo = p.odometer_km;
      lastObdOdo = p.odometer_km;
    }

    if (prev) {
      const dtSec = Math.max(0, (p.ts - prev.ts) / 1000);
      let segKm = 0;
      if (prev.lat !== null && prev.lon !== null && p.lat !== null && p.lon !== null) {
        const d = haversineKm(prev.lat, prev.lon, p.lat, p.lon);
        // Ignore GPS jitter < 2m and impossible teleportation > 0.12 km/s (432 km/h)
        if (d >= 0.002 && (dtSec === 0 || d / Math.max(dtSec, 0.5) < 0.12)) {
          segKm = d;
        }
      } else if (dtSec > 0 && dtSec <= 20) {
        const s1 = prev.speed_kmh ?? prev.gps_speed_kmh ?? 0;
        const s2 = effSpeed ?? s1;
        segKm = ((s1 + s2) / 2) * (dtSec / 3600);
      }
      distanceKm += segKm;

      if (dtSec > 0 && dtSec <= 20 && p.fuel_rate_lph !== null && p.fuel_rate_lph >= 0) {
        fuelUsedL += p.fuel_rate_lph * (dtSec / 3600);
      }
    }
    prev = p;
  }

  // If OBD odometer reported reliable delta > 0.1km, prefer it
  if (firstObdOdo !== null && lastObdOdo !== null && lastObdOdo - firstObdOdo > 0.1) {
    distanceKm = lastObdOdo - firstObdOdo;
  }

  const startedAt = points[0].ts;
  const endedAt = points[points.length - 1].ts;
  const durationSec = Math.max(1, Math.round((endedAt - startedAt) / 1000));
  const avgSpeed = durationSec > 5 && distanceKm > 0.05
    ? (distanceKm / (durationSec / 3600))
    : (speedSamples > 0 ? speedSum / speedSamples : 0);
  const avgFuel100 = distanceKm >= 0.2 && fuelUsedL > 0
    ? Number(((fuelUsedL / distanceKm) * 100).toFixed(2))
    : null;

  const prevDistance = Number(trip.distance_km || 0);
  const deltaDistance = Math.max(0, distanceKm - prevDistance);

  // Update vehicle odometer
  const vehicle = db.prepare('SELECT * FROM vehicles WHERE id = ?').get(trip.vehicle_id);
  let startOdo = trip.start_odometer_km ?? (vehicle ? vehicle.odometer_km : 0);
  let endOdo = startOdo + distanceKm;

  if (lastObdOdo !== null && lastObdOdo > 0) {
    endOdo = lastObdOdo;
    if (firstObdOdo !== null) startOdo = firstObdOdo;
    db.prepare(`
      UPDATE vehicles SET odometer_km = ?, odometer_source = 'obd', updated_at = datetime('now')
      WHERE id = ?
    `).run(Number(lastObdOdo.toFixed(2)), trip.vehicle_id);
  } else if (deltaDistance > 0.001 && vehicle) {
    const updatedOdo = Number((vehicle.odometer_km + deltaDistance).toFixed(3));
    endOdo = updatedOdo;
    db.prepare(`
      UPDATE vehicles SET odometer_km = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(updatedOdo, trip.vehicle_id);
  }

  db.prepare(`
    UPDATE trips SET
      started_at = ?,
      ended_at = ?,
      distance_km = ?,
      duration_sec = ?,
      max_speed_kmh = ?,
      avg_speed_kmh = ?,
      max_rpm = ?,
      max_coolant_c = ?,
      min_battery_v = ?,
      avg_fuel_l_100km = ?,
      fuel_used_l = ?,
      start_odometer_km = ?,
      end_odometer_km = ?,
      point_count = ?,
      start_lat = ?,
      start_lon = ?,
      end_lat = ?,
      end_lon = ?
    WHERE id = ?
  `).run(
    startedAt,
    endedAt,
    Number(distanceKm.toFixed(3)),
    durationSec,
    Number(maxSpeed.toFixed(1)),
    Number(avgSpeed.toFixed(1)),
    Math.round(maxRpm),
    maxCoolant !== null ? Number(maxCoolant.toFixed(1)) : null,
    minBattery !== null ? Number(minBattery.toFixed(2)) : null,
    avgFuel100,
    Number(fuelUsedL.toFixed(3)),
    Number(startOdo.toFixed(2)),
    Number(endOdo.toFixed(2)),
    points.length,
    startLat,
    startLon,
    endLat,
    endLon,
    tripId
  );

  return db.prepare('SELECT * FROM trips WHERE id = ?').get(tripId);
}

/**
 * Ingest a single point or array of points.
 * Returns { trip, inserted, latestPoint }
 */
export function ingestTelemetry({ tripId, vehicleId, source = 'wifi_obd', points = [], completeTrip = false }) {
  const vehicle = vehicleId
    ? db.prepare('SELECT * FROM vehicles WHERE id = ?').get(vehicleId)
    : getDefaultVehicle();
  const vId = vehicle?.id ?? 1;
  const fuelType = vehicle?.fuel_type || 'petrol';

  if (!Array.isArray(points) || points.length === 0) {
    if (completeTrip && tripId) {
      db.prepare("UPDATE trips SET status = 'completed' WHERE id = ?").run(tripId);
      return { trip: db.prepare('SELECT * FROM trips WHERE id = ?').get(tripId), inserted: 0, latestPoint: null };
    }
    return { trip: null, inserted: 0, latestPoint: null };
  }

  // Determine or reuse tripId
  let resolvedTripId = tripId ? String(tripId).trim() : null;
  if (!resolvedTripId) {
    // Reuse active trip if updated within last 5 minutes
    const recentActive = db.prepare(`
      SELECT id FROM trips
      WHERE vehicle_id = ? AND status = 'active' AND ended_at >= ?
      ORDER BY ended_at DESC LIMIT 1
    `).get(vId, Date.now() - 5 * 60 * 1000);
    resolvedTripId = recentActive?.id || `trip_${crypto.randomUUID().slice(0, 12)}`;
  }

  const firstTs = normalizeTimestamp(points[0].ts ?? points[0].timestamp ?? points[0].time);

  const existingTrip = db.prepare('SELECT * FROM trips WHERE id = ?').get(resolvedTripId);
  if (!existingTrip) {
    db.prepare(`
      INSERT INTO trips (id, vehicle_id, source, status, started_at, ended_at, start_odometer_km, end_odometer_km)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      resolvedTripId,
      vId,
      source,
      completeTrip ? 'completed' : 'active',
      firstTs,
      firstTs,
      vehicle?.odometer_km ?? 0,
      vehicle?.odometer_km ?? 0
    );
  }

  const insertStmt = db.prepare(`
    INSERT OR IGNORE INTO telemetry_points (
      trip_id, vehicle_id, ts, lat, lon, altitude_m, gps_speed_kmh,
      speed_kmh, rpm, coolant_c, oil_temp_c, intake_temp_c,
      engine_load_pct, throttle_pct, maf_gs, fuel_level_pct,
      fuel_rate_lph, battery_v, boost_kpa, odometer_km, extra_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  let inserted = 0;
  let latestPoint = null;

  db.exec('BEGIN');
  try {
    for (const raw of points) {
      const ts = normalizeTimestamp(raw.ts ?? raw.timestamp ?? raw.time);
      const maf = numOrNull(raw.maf_gs ?? raw.maf);
      const fuelRate = numOrNull(raw.fuel_rate_lph ?? raw.fuel_rate) ?? estimateFuelRateLph(maf, fuelType);

      const pt = {
        trip_id: resolvedTripId,
        vehicle_id: vId,
        ts,
        lat: numOrNull(raw.lat ?? raw.latitude),
        lon: numOrNull(raw.lon ?? raw.lng ?? raw.longitude),
        altitude_m: numOrNull(raw.altitude_m ?? raw.alt ?? raw.altitude),
        gps_speed_kmh: numOrNull(raw.gps_speed_kmh ?? raw.gps_speed),
        speed_kmh: numOrNull(raw.speed_kmh ?? raw.speed),
        rpm: numOrNull(raw.rpm),
        coolant_c: numOrNull(raw.coolant_c ?? raw.coolant_temp ?? raw.ect),
        oil_temp_c: numOrNull(raw.oil_temp_c ?? raw.oil_temp),
        intake_temp_c: numOrNull(raw.intake_temp_c ?? raw.iat),
        engine_load_pct: numOrNull(raw.engine_load_pct ?? raw.engine_load ?? raw.load),
        throttle_pct: numOrNull(raw.throttle_pct ?? raw.throttle),
        maf_gs: maf,
        fuel_level_pct: numOrNull(raw.fuel_level_pct ?? raw.fuel_level),
        fuel_rate_lph: fuelRate,
        battery_v: numOrNull(raw.battery_v ?? raw.voltage ?? raw.battery),
        boost_kpa: numOrNull(raw.boost_kpa ?? raw.boost),
        odometer_km: numOrNull(raw.odometer_km ?? raw.odometer),
        extra_json: raw.extra ? JSON.stringify(raw.extra) : null
      };

      const res = insertStmt.run(
        pt.trip_id, pt.vehicle_id, pt.ts, pt.lat, pt.lon, pt.altitude_m, pt.gps_speed_kmh,
        pt.speed_kmh, pt.rpm, pt.coolant_c, pt.oil_temp_c, pt.intake_temp_c,
        pt.engine_load_pct, pt.throttle_pct, pt.maf_gs, pt.fuel_level_pct,
        pt.fuel_rate_lph, pt.battery_v, pt.boost_kpa, pt.odometer_km, pt.extra_json
      );
      if (res.changes > 0) inserted += 1;
      if (!latestPoint || pt.ts >= latestPoint.ts) latestPoint = pt;

      if (Array.isArray(raw.dtc_codes) && raw.dtc_codes.length > 0) {
        upsertDtcCodes(vId, raw.dtc_codes, ts);
      }
    }
    if (completeTrip) {
      db.prepare("UPDATE trips SET status = 'completed' WHERE id = ?").run(resolvedTripId);
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  const trip = recomputeTripStats(resolvedTripId);
  return { trip, inserted, latestPoint };
}

export function saveSnapshot(payload) {
  const vehicle = payload.vehicle_id
    ? db.prepare('SELECT * FROM vehicles WHERE id = ?').get(payload.vehicle_id)
    : getDefaultVehicle();
  const vId = vehicle?.id ?? 1;
  const ts = normalizeTimestamp(payload.ts ?? payload.timestamp);
  const odo = numOrNull(payload.odometer_km ?? payload.odometer);
  const batt = numOrNull(payload.battery_v ?? payload.voltage);
  const coolant = numOrNull(payload.coolant_c ?? payload.coolant_temp);
  const fuel = numOrNull(payload.fuel_level_pct ?? payload.fuel_level);
  const lat = numOrNull(payload.lat ?? payload.latitude);
  const lon = numOrNull(payload.lon ?? payload.lng ?? payload.longitude);
  const dtcCodes = Array.isArray(payload.dtc_codes) ? payload.dtc_codes : [];
  const trigger = String(payload.trigger_event || payload.trigger || 'manual');

  const res = db.prepare(`
    INSERT INTO snapshots (vehicle_id, ts, trigger_event, odometer_km, battery_v, coolant_c, fuel_level_pct, dtc_codes_json, lat, lon, raw_json)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(vId, ts, trigger, odo, batt, coolant, fuel, JSON.stringify(dtcCodes), lat, lon, JSON.stringify(payload));

  if (odo !== null && odo > 0) {
    db.prepare(`
      UPDATE vehicles SET odometer_km = ?, odometer_source = 'obd', updated_at = datetime('now')
      WHERE id = ?
    `).run(Number(odo.toFixed(2)), vId);
  }

  if (dtcCodes.length > 0) {
    upsertDtcCodes(vId, dtcCodes, ts);
  }

  return db.prepare('SELECT * FROM snapshots WHERE id = ?').get(res.lastInsertRowid);
}

/**
 * Parse Car Scanner ELM OBD2 / OBD Fusion / Torque CSV exports.
 * Supports both wide tabular CSVs (semicolon or comma separated) and Car Scanner "SECONDS;PID;VALUE" long format!
 */
export function parseObdCsv(csvText) {
  const lines = csvText
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith('#'));

  if (lines.length < 2) return [];

  // Detect delimiter (; or ,)
  const headerLine = lines[0];
  const delimiter = (headerLine.match(/;/g)?.length || 0) >= (headerLine.match(/,/g)?.length || 0) ? ';' : ',';
  const splitRow = (line) => {
    const out = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        inQuotes = !inQuotes;
      } else if (ch === delimiter && !inQuotes) {
        out.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    out.push(cur.trim());
    return out;
  };

  const headers = splitRow(headerLine).map((h) => h.toLowerCase());

  // Case 1: Car Scanner long format: SECONDS;PID;VALUE;UNITS
  if (headers[0] === 'seconds' && headers[1] === 'pid' && headers[2] === 'value') {
    const baseTime = Date.now() - 3600 * 1000;
    const buckets = new Map();
    for (let i = 1; i < lines.length; i++) {
      const cols = splitRow(lines[i]);
      if (cols.length < 3) continue;
      const sec = Number(cols[0].replace(',', '.'));
      if (!Number.isFinite(sec)) continue;
      const bucketSec = Math.round(sec);
      const pidName = cols[1].toLowerCase();
      const val = Number(cols[2].replace(',', '.'));
      if (!Number.isFinite(val)) continue;
      if (!buckets.has(bucketSec)) {
        buckets.set(bucketSec, { ts: baseTime + bucketSec * 1000 });
      }
      const p = buckets.get(bucketSec);
      mapHeaderValue(p, pidName, val);
    }
    return [...buckets.values()].sort((a, b) => a.ts - b.ts);
  }

  // Case 2: Standard wide CSV (Car Scanner wide / OBD Fusion / Torque)
  const points = [];
  const fallbackStart = Date.now() - lines.length * 1000;

  for (let i = 1; i < lines.length; i++) {
    const cols = splitRow(lines[i]);
    if (cols.length < 2) continue;
    const p = {};
    let parsedTs = null;

    for (let c = 0; c < headers.length && c < cols.length; c++) {
      const h = headers[c];
      const rawVal = cols[c];
      if (!rawVal || rawVal === '-' || rawVal.toLowerCase() === 'nan') continue;

      if (h.includes('time') || h === 'date' || h === 'timestamp' || h === 'seconds') {
        if (/^\d+(\.\d+)?$/.test(rawVal.replace(',', '.'))) {
          const n = Number(rawVal.replace(',', '.'));
          parsedTs = n > 1e9 ? normalizeTimestamp(n) : fallbackStart + Math.round(n * 1000);
        } else {
          const d = Date.parse(rawVal);
          if (Number.isFinite(d)) parsedTs = d;
        }
        continue;
      }

      const num = Number(rawVal.replace(',', '.'));
      if (!Number.isFinite(num)) continue;
      mapHeaderValue(p, h, num);
    }

    p.ts = parsedTs ?? fallbackStart + i * 1000;
    if (Object.keys(p).length > 1) points.push(p);
  }

  return points.sort((a, b) => a.ts - b.ts);
}

function mapHeaderValue(p, h, num) {
  if (h.includes('latitude') || h === 'lat') p.lat = num;
  else if (h.includes('longitude') || h === 'lon' || h === 'lng') p.lon = num;
  else if (h.includes('altitude')) p.altitude_m = num;
  else if (h.includes('gps speed')) p.gps_speed_kmh = num;
  else if (h.includes('vehicle speed') || h === 'speed' || h.includes('speed (km/h)') || h.includes('speed (obd)')) p.speed_kmh = num;
  else if (h.includes('rpm') || h.includes('engine speed')) p.rpm = num;
  else if (h.includes('coolant')) p.coolant_c = num;
  else if (h.includes('oil temp')) p.oil_temp_c = num;
  else if (h.includes('intake air') || h.includes('iat')) p.intake_temp_c = num;
  else if (h.includes('engine load') || h.includes('calculated load')) p.engine_load_pct = num;
  else if (h.includes('throttle')) p.throttle_pct = num;
  else if (h.includes('maf') || h.includes('mass air flow')) p.maf_gs = num;
  else if (h.includes('fuel level')) p.fuel_level_pct = num;
  else if (h.includes('fuel rate') || h.includes('fuel flow')) p.fuel_rate_lph = num;
  else if (h.includes('voltage') || h.includes('battery')) p.battery_v = num;
  else if (h.includes('boost') || h.includes('manifold pressure')) p.boost_kpa = num;
  else if (h.includes('odometer')) p.odometer_km = num;
}

/**
 * Parse Torque Pro HTTP upload params (GET query or POST form)
 */
export function parseTorqueParams(params) {
  const p = {
    ts: normalizeTimestamp(params.time),
    lat: numOrNull(params.kff1006),
    lon: numOrNull(params.kff1005),
    altitude_m: numOrNull(params.kff1010),
    gps_speed_kmh: numOrNull(params.kff1001) !== null ? Number(params.kff1001) * 3.6 : null,
    speed_kmh: numOrNull(params.kd),
    rpm: numOrNull(params.kc),
    coolant_c: numOrNull(params.k5),
    intake_temp_c: numOrNull(params.kf),
    engine_load_pct: numOrNull(params.k4),
    throttle_pct: numOrNull(params.k11),
    maf_gs: numOrNull(params.k10),
    fuel_level_pct: numOrNull(params.k2f),
    battery_v: numOrNull(params.kff1238 ?? params.k42),
    boost_kpa: numOrNull(params.kff1202)
  };
  const sessionId = params.session ? `torque_${params.session}` : null;
  return { sessionId, point: p };
}

export function closeStaleTrips(maxIdleMs = 3 * 60 * 1000) {
  const cutoff = Date.now() - maxIdleMs;
  const stale = db.prepare("SELECT id FROM trips WHERE status = 'active' AND ended_at < ?").all(cutoff);
  for (const row of stale) {
    db.prepare("UPDATE trips SET status = 'completed' WHERE id = ?").run(row.id);
    recomputeTripStats(row.id);
  }
  return stale.length;
}
