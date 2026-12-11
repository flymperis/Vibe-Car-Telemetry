import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const DATA_DIR = process.env.DATA_DIR || path.resolve(process.cwd(), 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });

export const DB_PATH = path.join(DATA_DIR, 'telemetry.db');
export const db = new DatabaseSync(DB_PATH);

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA synchronous = NORMAL;
  PRAGMA foreign_keys = ON;
  PRAGMA busy_timeout = 5000;

  CREATE TABLE IF NOT EXISTS vehicles (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL DEFAULT 'My Car',
    make TEXT DEFAULT '',
    model TEXT DEFAULT '',
    year INTEGER,
    plate TEXT DEFAULT '',
    fuel_type TEXT NOT NULL DEFAULT 'petrol',
    odometer_km REAL NOT NULL DEFAULT 0,
    odometer_source TEXT NOT NULL DEFAULT 'manual',
    tank_capacity_l REAL NOT NULL DEFAULT 50,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS trips (
    id TEXT PRIMARY KEY,
    vehicle_id INTEGER NOT NULL DEFAULT 1,
    source TEXT NOT NULL DEFAULT 'wifi_obd',
    status TEXT NOT NULL DEFAULT 'active',
    started_at INTEGER NOT NULL,
    ended_at INTEGER,
    distance_km REAL NOT NULL DEFAULT 0,
    duration_sec INTEGER NOT NULL DEFAULT 0,
    max_speed_kmh REAL NOT NULL DEFAULT 0,
    avg_speed_kmh REAL NOT NULL DEFAULT 0,
    max_rpm REAL NOT NULL DEFAULT 0,
    max_coolant_c REAL,
    min_battery_v REAL,
    avg_fuel_l_100km REAL,
    fuel_used_l REAL NOT NULL DEFAULT 0,
    start_odometer_km REAL,
    end_odometer_km REAL,
    point_count INTEGER NOT NULL DEFAULT 0,
    start_lat REAL,
    start_lon REAL,
    end_lat REAL,
    end_lon REAL,
    notes TEXT DEFAULT ''
  );

  CREATE INDEX IF NOT EXISTS idx_trips_vehicle_started ON trips(vehicle_id, started_at DESC);
  CREATE INDEX IF NOT EXISTS idx_trips_status ON trips(status);

  CREATE TABLE IF NOT EXISTS telemetry_points (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    trip_id TEXT NOT NULL,
    vehicle_id INTEGER NOT NULL DEFAULT 1,
    ts INTEGER NOT NULL,
    lat REAL,
    lon REAL,
    altitude_m REAL,
    gps_speed_kmh REAL,
    speed_kmh REAL,
    rpm REAL,
    coolant_c REAL,
    oil_temp_c REAL,
    intake_temp_c REAL,
    engine_load_pct REAL,
    throttle_pct REAL,
    maf_gs REAL,
    fuel_level_pct REAL,
    fuel_rate_lph REAL,
    battery_v REAL,
    boost_kpa REAL,
    odometer_km REAL,
    extra_json TEXT,
    UNIQUE(trip_id, ts)
  );

  CREATE INDEX IF NOT EXISTS idx_points_trip_ts ON telemetry_points(trip_id, ts ASC);
  CREATE INDEX IF NOT EXISTS idx_points_ts ON telemetry_points(ts DESC);

  CREATE TABLE IF NOT EXISTS snapshots (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    vehicle_id INTEGER NOT NULL DEFAULT 1,
    ts INTEGER NOT NULL,
    trigger_event TEXT NOT NULL DEFAULT 'manual',
    odometer_km REAL,
    battery_v REAL,
    coolant_c REAL,
    fuel_level_pct REAL,
    dtc_codes_json TEXT DEFAULT '[]',
    lat REAL,
    lon REAL,
    raw_json TEXT
  );

  CREATE INDEX IF NOT EXISTS idx_snapshots_vehicle_ts ON snapshots(vehicle_id, ts DESC);

  CREATE TABLE IF NOT EXISTS dtc_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    vehicle_id INTEGER NOT NULL DEFAULT 1,
    code TEXT NOT NULL,
    description TEXT DEFAULT '',
    status TEXT NOT NULL DEFAULT 'active',
    first_seen_at INTEGER NOT NULL,
    last_seen_at INTEGER NOT NULL,
    cleared_at INTEGER
  );

  CREATE INDEX IF NOT EXISTS idx_dtc_vehicle_status ON dtc_events(vehicle_id, status);

  CREATE TABLE IF NOT EXISTS maintenance_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    vehicle_id INTEGER NOT NULL DEFAULT 1,
    title TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'other',
    last_done_km REAL,
    interval_km REAL,
    last_done_date TEXT,
    interval_months INTEGER,
    cost_eur REAL,
    notes TEXT DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
`);

// Seed default vehicle if empty
const vehicleCount = db.prepare('SELECT COUNT(*) as c FROM vehicles').get().c;
if (vehicleCount === 0) {
  db.prepare(`
    INSERT INTO vehicles (name, make, model, year, fuel_type, odometer_km, odometer_source, tank_capacity_l)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run('My Car', '', '', 2020, 'petrol', 54200, 'manual', 50);

  // Seed starter maintenance items
  const defaultMaint = [
    ['Αλλαγή Λαδιών & Φίλτρου', 'oil', 50000, 10000, '2026-06-15', 12, 85, '5W-30 Full Synthetic'],
    ['Έλεγχος ΚΤΕΟ', 'inspection', 48000, null, '2025-11-10', 24, 55, 'Επόμενο ΚΤΕΟ ανά 2 έτη'],
    ['Ελαστικά / Ζυγοστάθμιση', 'tires', 45000, 40000, '2025-05-01', 48, 320, 'Περιστροφή ανά 10.000 km']
  ];
  const stmt = db.prepare(`
    INSERT INTO maintenance_items (vehicle_id, title, category, last_done_km, interval_km, last_done_date, interval_months, cost_eur, notes)
    VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  for (const row of defaultMaint) stmt.run(...row);
}

// Seed API key if absent
const existingKey = db.prepare("SELECT value FROM settings WHERE key = 'api_key'").get();
if (!existingKey) {
  const generatedKey = process.env.API_KEY || `obd_${crypto.randomBytes(16).toString('hex')}`;
  db.prepare("INSERT INTO settings (key, value) VALUES ('api_key', ?)").run(generatedKey);
} else if (process.env.API_KEY && process.env.API_KEY !== existingKey.value) {
  db.prepare("UPDATE settings SET value = ? WHERE key = 'api_key'").run(process.env.API_KEY);
}

export function getApiKey() {
  return db.prepare("SELECT value FROM settings WHERE key = 'api_key'").get()?.value || '';
}

export function getDefaultVehicle() {
  return db.prepare('SELECT * FROM vehicles ORDER BY id ASC LIMIT 1').get();
}
