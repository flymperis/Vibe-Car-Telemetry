import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import { WebSocketServer } from 'ws';
import { db, getApiKey, getDefaultVehicle, DB_PATH } from './db.js';
import {
  ingestTelemetry,
  saveSnapshot,
  parseObdCsv,
  parseTorqueParams,
  closeStaleTrips,
  numOrNull
} from './telemetry.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 8095);
const HOST = process.env.HOST || '0.0.0.0';
const PUBLIC_URL = process.env.PUBLIC_URL || '';

const app = express();
app.use(cors());
app.use(express.json({ limit: '15mb' }));
app.use(express.urlencoded({ extended: true, limit: '15mb' }));
app.use(express.text({ type: ['text/csv', 'text/plain'], limit: '25mb' }));

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws/live' });

const wsClients = new Set();
let lastLivePayload = null;

function broadcast(event) {
  const msg = JSON.stringify(event);
  for (const ws of wsClients) {
    if (ws.readyState === 1) {
      ws.send(msg);
    }
  }
}

wss.on('connection', (ws) => {
  wsClients.add(ws);
  ws.send(JSON.stringify({
    type: 'hello',
    ts: Date.now(),
    latest: lastLivePayload,
    vehicle: getDefaultVehicle()
  }));
  ws.on('close', () => wsClients.delete(ws));
});

// Optional API key verification for write/ingest endpoints when REQUIRE_API_KEY=true or header supplied
function requireIngestAuth(req, res, next) {
  const configuredKey = getApiKey();
  if (!configuredKey || process.env.DISABLE_AUTH === 'true') return next();
  // Allow same-origin dashboard calls (localhost / referer) without key, require key for external clients if header/query present
  const supplied =
    req.headers['x-api-key'] ||
    (req.headers.authorization?.startsWith('Bearer ') ? req.headers.authorization.slice(7) : null) ||
    req.query.api_key ||
    req.query.key;

  const isLocalDashboard =
    req.headers['x-dashboard-client'] === '1' ||
    req.ip === '127.0.0.1' ||
    req.ip === '::1' ||
    req.ip === '::ffff:127.0.0.1';

  if (supplied === configuredKey || isLocalDashboard) {
    return next();
  }
  return res.status(401).json({ error: 'Invalid or missing API key (use X-API-Key header or ?api_key=...)' });
}

// Health check
app.get('/api/v1/health', (req, res) => {
  res.json({
    ok: true,
    service: 'obd-telemetry',
    ts: Date.now(),
    dbPath: DB_PATH,
    wsClients: wsClients.size
  });
});

// Dashboard overview summary
app.get('/api/v1/overview', (req, res) => {
  const vehicle = getDefaultVehicle();
  const vId = vehicle?.id ?? 1;

  const totals = db.prepare(`
    SELECT
      COUNT(*) as total_trips,
      COALESCE(SUM(distance_km), 0) as total_distance_km,
      COALESCE(SUM(duration_sec), 0) as total_duration_sec,
      COALESCE(SUM(fuel_used_l), 0) as total_fuel_l,
      COALESCE(MAX(max_speed_kmh), 0) as top_speed_kmh,
      AVG(CASE WHEN avg_fuel_l_100km > 0 THEN avg_fuel_l_100km END) as avg_fuel_100km
    FROM trips
    WHERE vehicle_id = ?
  `).get(vId);

  const monthCutoff = Date.now() - 30 * 24 * 60 * 60 * 1000;
  const last30d = db.prepare(`
    SELECT
      COUNT(*) as trips_30d,
      COALESCE(SUM(distance_km), 0) as distance_30d_km,
      COALESCE(SUM(duration_sec), 0) as duration_30d_sec
    FROM trips
    WHERE vehicle_id = ? AND started_at >= ?
  `).get(vId, monthCutoff);

  const activeTrip = db.prepare(`
    SELECT * FROM trips WHERE vehicle_id = ? AND status = 'active'
    ORDER BY ended_at DESC LIMIT 1
  `).get(vId);

  const latestPoint = db.prepare(`
    SELECT * FROM telemetry_points WHERE vehicle_id = ?
    ORDER BY ts DESC LIMIT 1
  `).get(vId);

  const latestSnapshot = db.prepare(`
    SELECT * FROM snapshots WHERE vehicle_id = ?
    ORDER BY ts DESC LIMIT 1
  `).get(vId);

  const activeDtcs = db.prepare(`
    SELECT * FROM dtc_events WHERE vehicle_id = ? AND status = 'active'
    ORDER BY last_seen_at DESC
  `).all(vId);

  const recentTrips = db.prepare(`
    SELECT * FROM trips WHERE vehicle_id = ?
    ORDER BY started_at DESC LIMIT 12
  `).all(vId);

  const maintenance = db.prepare(`
    SELECT * FROM maintenance_items WHERE vehicle_id = ?
    ORDER BY id ASC
  `).all(vId);

  // Daily distance over last 14 days
  const dailyRows = db.prepare(`
    SELECT
      strftime('%Y-%m-%d', started_at / 1000, 'unixepoch', 'localtime') as day,
      ROUND(SUM(distance_km), 2) as distance_km,
      COUNT(*) as trips
    FROM trips
    WHERE vehicle_id = ? AND started_at >= ?
    GROUP BY day
    ORDER BY day ASC
  `).all(vId, Date.now() - 14 * 24 * 60 * 60 * 1000);

  res.json({
    vehicle,
    totals,
    last30d,
    activeTrip,
    latestPoint: lastLivePayload?.point || latestPoint,
    latestSnapshot,
    activeDtcs,
    recentTrips,
    maintenance,
    dailyDistance: dailyRows,
    apiKey: getApiKey(),
    publicUrl: PUBLIC_URL
  });
});

// Vehicle profile update (odometer calibration, make/model/plate)
app.get('/api/v1/vehicle', (req, res) => {
  res.json(getDefaultVehicle());
});

app.put('/api/v1/vehicle', (req, res) => {
  const vehicle = getDefaultVehicle();
  const { name, make, model, year, plate, fuel_type, odometer_km, tank_capacity_l } = req.body || {};
  db.prepare(`
    UPDATE vehicles SET
      name = COALESCE(?, name),
      make = COALESCE(?, make),
      model = COALESCE(?, model),
      year = COALESCE(?, year),
      plate = COALESCE(?, plate),
      fuel_type = COALESCE(?, fuel_type),
      odometer_km = COALESCE(?, odometer_km),
      odometer_source = CASE WHEN ? IS NOT NULL THEN 'manual' ELSE odometer_source END,
      tank_capacity_l = COALESCE(?, tank_capacity_l),
      updated_at = datetime('now')
    WHERE id = ?
  `).run(
    name ?? null,
    make ?? null,
    model ?? null,
    numOrNull(year),
    plate ?? null,
    fuel_type ?? null,
    numOrNull(odometer_km),
    numOrNull(odometer_km),
    numOrNull(tank_capacity_l),
    vehicle.id
  );
  const updated = getDefaultVehicle();
  broadcast({ type: 'vehicle_updated', vehicle: updated });
  res.json(updated);
});

// Primary JSON Telemetry Ingest (single point OR offline batch array)
app.post('/api/v1/ingest', requireIngestAuth, (req, res) => {
  try {
    const body = req.body || {};
    const points = Array.isArray(body.points)
      ? body.points
      : Array.isArray(body)
        ? body
        : [body];

    const result = ingestTelemetry({
      tripId: body.trip_id || body.session_id,
      vehicleId: body.vehicle_id,
      source: body.source || 'wifi_obd',
      points,
      completeTrip: Boolean(body.complete_trip || body.end_trip)
    });

    if (result.latestPoint) {
      lastLivePayload = {
        ts: Date.now(),
        trip: result.trip,
        point: result.latestPoint,
        vehicle: getDefaultVehicle()
      };
      broadcast({ type: 'telemetry', ...lastLivePayload });
    } else if (body.complete_trip || body.end_trip) {
      broadcast({ type: 'trip_completed', trip: result.trip, vehicle: getDefaultVehicle() });
    }

    res.json({
      ok: true,
      trip_id: result.trip?.id,
      inserted: result.inserted,
      trip: result.trip
    });
  } catch (err) {
    console.error('Ingest error:', err);
    res.status(400).json({ error: err.message });
  }
});

// CarPlay Connect / Disconnect Quick Snapshot
app.post('/api/v1/snapshot', requireIngestAuth, (req, res) => {
  try {
    const snap = saveSnapshot(req.body || {});
    const vehicle = getDefaultVehicle();
    broadcast({ type: 'snapshot', snapshot: snap, vehicle });
    res.json({ ok: true, snapshot: snap, vehicle });
  } catch (err) {
    console.error('Snapshot error:', err);
    res.status(400).json({ error: err.message });
  }
});

app.get('/api/v1/snapshots', (req, res) => {
  const limit = Math.min(Number(req.query.limit || 30), 200);
  const rows = db.prepare('SELECT * FROM snapshots ORDER BY ts DESC LIMIT ?').all(limit);
  res.json(rows.map((r) => ({ ...r, dtc_codes: JSON.parse(r.dtc_codes_json || '[]') })));
});

// CSV Trip Importer (Car Scanner ELM OBD2 / OBD Fusion / Torque CSV)
app.post('/api/v1/import/csv', requireIngestAuth, (req, res) => {
  try {
    const csvText = typeof req.body === 'string' ? req.body : req.body?.csv || '';
    const source = req.query.source || req.body?.source || 'car_scanner_csv';
    if (!csvText.trim()) {
      return res.status(400).json({ error: 'Empty CSV body' });
    }
    const points = parseObdCsv(csvText);
    if (points.length === 0) {
      return res.status(400).json({ error: 'Could not parse any telemetry rows from CSV' });
    }
    const result = ingestTelemetry({
      tripId: req.query.trip_id || undefined,
      source: String(source),
      points,
      completeTrip: true
    });
    broadcast({ type: 'trip_completed', trip: result.trip, vehicle: getDefaultVehicle() });
    res.json({
      ok: true,
      imported_points: result.inserted,
      trip: result.trip
    });
  } catch (err) {
    console.error('CSV import error:', err);
    res.status(400).json({ error: err.message });
  }
});

// Torque Pro HTTP Upload compatible endpoint
function handleTorque(req, res) {
  try {
    const params = { ...req.query, ...(typeof req.body === 'object' ? req.body : {}) };
    const { sessionId, point } = parseTorqueParams(params);
    const result = ingestTelemetry({
      tripId: sessionId,
      source: 'torque',
      points: [point]
    });
    if (result.latestPoint) {
      lastLivePayload = {
        ts: Date.now(),
        trip: result.trip,
        point: result.latestPoint,
        vehicle: getDefaultVehicle()
      };
      broadcast({ type: 'telemetry', ...lastLivePayload });
    }
    res.status(200).send('OK!');
  } catch (err) {
    console.error('Torque error:', err);
    res.status(400).send('ERR');
  }
}
app.get('/api/v1/torque', requireIngestAuth, handleTorque);
app.post('/api/v1/torque', requireIngestAuth, handleTorque);

// OwnTracks / GPS Webhook (useful even while Wireless CarPlay is active!)
app.post('/api/v1/owntracks', requireIngestAuth, (req, res) => {
  try {
    const b = req.body || {};
    if (b._type && b._type !== 'location') {
      return res.json([]);
    }
    const point = {
      ts: b.tst ? b.tst * 1000 : Date.now(),
      lat: numOrNull(b.lat),
      lon: numOrNull(b.lon),
      altitude_m: numOrNull(b.alt),
      gps_speed_kmh: numOrNull(b.vel) // OwnTracks sends km/h
    };
    const result = ingestTelemetry({
      source: 'owntracks_gps',
      points: [point]
    });
    if (result.latestPoint) {
      lastLivePayload = {
        ts: Date.now(),
        trip: result.trip,
        point: result.latestPoint,
        vehicle: getDefaultVehicle()
      };
      broadcast({ type: 'telemetry', ...lastLivePayload });
    }
    res.json([]);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Trips CRUD
app.get('/api/v1/trips', (req, res) => {
  const limit = Math.min(Number(req.query.limit || 50), 200);
  const trips = db.prepare('SELECT * FROM trips ORDER BY started_at DESC LIMIT ?').all(limit);
  res.json(trips);
});

app.get('/api/v1/trips/:id', (req, res) => {
  const trip = db.prepare('SELECT * FROM trips WHERE id = ?').get(req.params.id);
  if (!trip) return res.status(404).json({ error: 'Trip not found' });
  const points = db.prepare(`
    SELECT ts, lat, lon, altitude_m, gps_speed_kmh, speed_kmh, rpm, coolant_c, oil_temp_c,
           intake_temp_c, engine_load_pct, throttle_pct, maf_gs, fuel_level_pct,
           fuel_rate_lph, battery_v, boost_kpa, odometer_km
    FROM telemetry_points
    WHERE trip_id = ?
    ORDER BY ts ASC
  `).all(req.params.id);
  res.json({ trip, points });
});

app.delete('/api/v1/trips/:id', (req, res) => {
  db.prepare('DELETE FROM telemetry_points WHERE trip_id = ?').run(req.params.id);
  const info = db.prepare('DELETE FROM trips WHERE id = ?').run(req.params.id);
  if (info.changes === 0) return res.status(404).json({ error: 'Trip not found' });
  res.json({ ok: true });
});

// Maintenance CRUD
app.get('/api/v1/maintenance', (req, res) => {
  res.json(db.prepare('SELECT * FROM maintenance_items ORDER BY id ASC').all());
});

app.post('/api/v1/maintenance', (req, res) => {
  const vehicle = getDefaultVehicle();
  const { title, category = 'other', last_done_km, interval_km, last_done_date, interval_months, cost_eur, notes = '' } = req.body || {};
  if (!title) return res.status(400).json({ error: 'title is required' });
  const info = db.prepare(`
    INSERT INTO maintenance_items (vehicle_id, title, category, last_done_km, interval_km, last_done_date, interval_months, cost_eur, notes)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    vehicle.id,
    title,
    category,
    numOrNull(last_done_km),
    numOrNull(interval_km),
    last_done_date || null,
    numOrNull(interval_months),
    numOrNull(cost_eur),
    notes
  );
  res.status(201).json(db.prepare('SELECT * FROM maintenance_items WHERE id = ?').get(info.lastInsertRowid));
});

app.put('/api/v1/maintenance/:id', (req, res) => {
  const { title, category, last_done_km, interval_km, last_done_date, interval_months, cost_eur, notes } = req.body || {};
  db.prepare(`
    UPDATE maintenance_items SET
      title = COALESCE(?, title),
      category = COALESCE(?, category),
      last_done_km = COALESCE(?, last_done_km),
      interval_km = COALESCE(?, interval_km),
      last_done_date = COALESCE(?, last_done_date),
      interval_months = COALESCE(?, interval_months),
      cost_eur = COALESCE(?, cost_eur),
      notes = COALESCE(?, notes)
    WHERE id = ?
  `).run(
    title ?? null,
    category ?? null,
    numOrNull(last_done_km),
    numOrNull(interval_km),
    last_done_date ?? null,
    numOrNull(interval_months),
    numOrNull(cost_eur),
    notes ?? null,
    req.params.id
  );
  res.json(db.prepare('SELECT * FROM maintenance_items WHERE id = ?').get(req.params.id));
});

app.delete('/api/v1/maintenance/:id', (req, res) => {
  db.prepare('DELETE FROM maintenance_items WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

// DTC Diagnostics
app.get('/api/v1/dtc', (req, res) => {
  res.json(db.prepare('SELECT * FROM dtc_events ORDER BY status ASC, last_seen_at DESC').all());
});

app.post('/api/v1/dtc/:id/clear', (req, res) => {
  db.prepare("UPDATE dtc_events SET status = 'cleared', cleared_at = ? WHERE id = ?").run(Date.now(), req.params.id);
  res.json({ ok: true });
});

// Serve downloadable iPhone a-Shell script directly from server so user can curl it into a-Shell!
app.get('/api/v1/client/obd_logger.py', (req, res) => {
  const scriptPath = path.resolve(__dirname, '..', 'clients', 'iphone-ashell', 'obd_logger.py');
  if (!fs.existsSync(scriptPath)) {
    return res.status(404).send('Script not found');
  }
  res.type('text/x-python; charset=utf-8').send(fs.readFileSync(scriptPath, 'utf8'));
});

// Serve built PWA frontend if present
const webDist = path.resolve(__dirname, '..', 'web', 'dist');
if (fs.existsSync(webDist)) {
  app.use(express.static(webDist));
  app.get('/{*splat}', (req, res, next) => {
    if (req.path.startsWith('/api/') || req.path.startsWith('/ws/')) return next();
    res.sendFile('index.html', { root: webDist });
  });
}

// Auto-complete idle trips every 30s
setInterval(() => {
  const closed = closeStaleTrips(3 * 60 * 1000);
  if (closed > 0) {
    broadcast({ type: 'trips_auto_closed', count: closed });
  }
}, 30_000);

server.listen(PORT, HOST, () => {
  console.log(`[OBD Telemetry] Server listening on http://${HOST}:${PORT}`);
  console.log(`[OBD Telemetry] Database: ${DB_PATH}`);
  console.log(`[OBD Telemetry] API Key:  ${getApiKey()}`);
});
