import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const PORT = 18095;
const BASE = `http://127.0.0.1:${PORT}`;

const child = spawn(process.execPath, ['server/index.js'], {
  env: { ...process.env, PORT: String(PORT) },
  stdio: ['ignore', 'pipe', 'pipe']
});

let serverLogs = '';
child.stdout.on('data', (d) => { serverLogs += d.toString(); });
child.stderr.on('data', (d) => { serverLogs += d.toString(); });

async function waitForHealth(retries = 25) {
  for (let i = 0; i < retries; i++) {
    try {
      const r = await fetch(`${BASE}/api/v1/health`);
      if (r.ok) return r.json();
    } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Server did not start. Logs:\n${serverLogs}`);
}

try {
  const health = await waitForHealth();
  console.log('1. Health:', JSON.stringify(health));

  // Verify PWA HTML served
  const html = await (await fetch(`${BASE}/`)).text();
  if (!html.includes('Vibe Car Telemetry')) throw new Error('PWA index.html not served');
  console.log('2. PWA index.html served OK');

  // Verify downloadable iPhone script
  const py = await (await fetch(`${BASE}/api/v1/client/obd_logger.py`)).text();
  if (!py.includes('Elm327Wifi')) throw new Error('obd_logger.py endpoint failed');
  console.log('3. iPhone obd_logger.py downloadable OK');

  // Run fast trip simulator
  const sim = spawn(process.execPath, ['clients/simulator/simulate_trip.mjs', '--fast', '--server', BASE], {
    stdio: 'inherit'
  });
  const simCode = await new Promise((resolve) => sim.on('close', resolve));
  if (simCode !== 0) throw new Error(`Simulator exited with ${simCode}`);

  // Test CSV upload
  const csv = fs.readFileSync(path.resolve('clients/samples/sample_car_scanner.csv'), 'utf8');
  const csvRes = await (await fetch(`${BASE}/api/v1/import/csv?source=car_scanner_csv`, {
    method: 'POST',
    headers: { 'Content-Type': 'text/csv', 'X-Dashboard-Client': '1' },
    body: csv
  })).json();
  if (!csvRes.ok || csvRes.imported_points < 5) throw new Error(`CSV import failed: ${JSON.stringify(csvRes)}`);
  console.log(`4. CSV import OK: ${csvRes.imported_points} points, ${csvRes.trip.distance_km} km`);

  // Test Torque endpoint
  const torqueText = await (await fetch(`${BASE}/api/v1/torque?session=test1&kd=65&kc=2400&k5=89&kff1238=14.1&time=${Date.now()}`)).text();
  if (torqueText !== 'OK!') throw new Error(`Torque failed: ${torqueText}`);
  console.log('5. Torque endpoint OK');

  // Test OwnTracks endpoint
  const otRes = await fetch(`${BASE}/api/v1/owntracks`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ _type: 'location', lat: 37.981, lon: 23.732, vel: 42, tst: Math.floor(Date.now() / 1000) })
  });
  if (!otRes.ok) throw new Error(`OwnTracks failed: ${otRes.status}`);
  console.log('6. OwnTracks GPS endpoint OK');

  // Verify Overview
  const overview = await (await fetch(`${BASE}/api/v1/overview`)).json();
  console.log(
    `7. Overview OK: trips=${overview.totals.total_trips}, dist=${overview.totals.total_distance_km.toFixed(2)} km, odo=${overview.vehicle.odometer_km} km`
  );
} finally {
  child.kill();
}
