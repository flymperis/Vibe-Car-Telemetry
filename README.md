# Vibe Car Telemetry — Self-Hosted OBD-II Telemetry & PWA Dashboard

Self-hosted vehicle telemetry backend (Node.js 22 + SQLite WAL + WebSockets) and installable PWA dashboard (React + Leaflet maps + Recharts) for logging OBD-II trips, odometer, live engine metrics, maintenance, and DTC fault codes.

## Quick Start (Local)

```powershell
# 1. Install dependencies
npm install
npm --prefix web install

# 2. Build the PWA frontend
npm run build:web

# 3. Start the server (serves both API + PWA on http://127.0.0.1:8095)
npm start

# 4. In another terminal, stream a live simulated Athens trip!
npm run simulate
# (or fast batch mode: node clients/simulator/simulate_trip.mjs --fast)
```

## Supported Data Sources
- **`POST /api/v1/ingest`** — Live & offline-batched JSON telemetry (`clients/iphone-ashell/obd_logger.py`, WiCAN, custom clients)
- **`POST /api/v1/snapshot`** — Quick snapshot (odometer, battery, coolant, fuel, DTCs) for iOS CarPlay Connect/Disconnect automations
- **`POST /api/v1/import/csv`** — Auto-importer for **Car Scanner ELM OBD2** and **OBD Fusion** CSV logs (also works via iOS Shortcut Share Sheet)
- **`GET|POST /api/v1/torque`** — Compatible with **Torque Pro** (Android)
- **`POST /api/v1/owntracks`** — **OwnTracks** iOS/Android live GPS webhook (works even while Wireless CarPlay occupies Wi-Fi)

## Deploy to `bazzite-server` (Podman Quadlet + Tailscale HTTPS)

```bash
# 1. Sync repo to bazzite-server & build image
mkdir -p /var/mnt/data/appdata/obd-telemetry ~/homelab/obd-telemetry
# (scp/rsync this folder to ~/homelab/obd-telemetry)
cd ~/homelab/obd-telemetry
podman build -t localhost/obd-telemetry:latest -f Containerfile .

# 2. Install LF-only Podman Quadlet
cp deploy/obd-telemetry.container ~/.config/containers/systemd/obd-telemetry.container
systemctl --user daemon-reload
systemctl --user start obd-telemetry.service

# 3. Expose over Tailscale HTTPS (so iPhone can reach it over 4G/5G & install PWA)
tailscale serve --bg --https=8445 http://127.0.0.1:8095
```

Then open `https://bazzite-server.tail8c4196.ts.net:8445` on your iPhone Safari → **Share → Add to Home Screen** and follow the in-app **Ρύθμιση** tab!
