#!/usr/bin/env python3
"""
AutoPulse Wi-Fi ELM327 OBD-II Logger for iPhone (a-Shell) & Desktop Python.
Zero external dependencies (pure Python standard library).

Modes:
  --mode snapshot  : Quick 3-second read (odometer, battery, coolant, fuel, DTCs)
                     Ideal for iOS CarPlay Connect / Disconnect Shortcuts!
  --mode live      : Continuous polling with SQLite offline queue + batch sync
                     Works while a-Shell stays open on screen.
  --mode flush     : Upload any queued offline points without connecting to OBD.
"""

import argparse
import json
import os
import re
import socket
import sqlite3
import sys
import time
import urllib.error
import urllib.request
import uuid

DEFAULT_OBD_HOST = "192.168.0.10"
DEFAULT_OBD_PORT = 35000
QUEUE_DB = os.path.expanduser("~/Documents/autopulse_queue.db") if os.path.isdir(os.path.expanduser("~/Documents")) else "./autopulse_queue.db"


class OfflineQueue:
    def __init__(self, path=QUEUE_DB):
        self.conn = sqlite3.connect(path)
        self.conn.execute("""
            CREATE TABLE IF NOT EXISTS queue (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                endpoint TEXT NOT NULL,
                payload TEXT NOT NULL,
                created_at INTEGER NOT NULL
            )
        """)
        self.conn.commit()

    def push(self, endpoint, payload):
        self.conn.execute(
            "INSERT INTO queue (endpoint, payload, created_at) VALUES (?, ?, ?)",
            (endpoint, json.dumps(payload), int(time.time() * 1000))
        )
        self.conn.commit()

    def count(self):
        return self.conn.execute("SELECT COUNT(*) FROM queue").fetchone()[0]

    def flush(self, server_url, api_key, timeout=6):
        rows = self.conn.execute("SELECT id, endpoint, payload FROM queue ORDER BY id ASC LIMIT 50").fetchall()
        sent = 0
        for row_id, endpoint, payload_str in rows:
            try:
                post_json(server_url.rstrip("/") + endpoint, json.loads(payload_str), api_key, timeout=timeout)
                self.conn.execute("DELETE FROM queue WHERE id = ?", (row_id,))
                self.conn.commit()
                sent += 1
            except Exception:
                break
        return sent


def post_json(url, data, api_key, timeout=6):
    body = json.dumps(data).encode("utf-8")
    req = urllib.request.Request(
        url,
        data=body,
        headers={
            "Content-Type": "application/json",
            "X-API-Key": api_key or ""
        },
        method="POST"
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


class Elm327Wifi:
    def __init__(self, host=DEFAULT_OBD_HOST, port=DEFAULT_OBD_PORT, timeout=3.0):
        self.host = host
        self.port = port
        self.timeout = timeout
        self.sock = None

    def connect(self):
        self.sock = socket.create_connection((self.host, self.port), timeout=self.timeout)
        self.sock.settimeout(self.timeout)
        for cmd in ("ATZ", "ATE0", "ATL0", "ATS0", "ATH0", "ATSP0"):
            self.send_cmd(cmd, wait=0.25 if cmd == "ATZ" else 0.08)

    def close(self):
        if self.sock:
            try:
                self.sock.close()
            except Exception:
                pass
            self.sock = None

    def send_cmd(self, cmd, wait=0.05):
        if not self.sock:
            raise RuntimeError("Not connected to ELM327")
        self.sock.sendall((cmd + "\r").encode("ascii"))
        time.sleep(wait)
        buf = b""
        deadline = time.time() + self.timeout
        while time.time() < deadline:
            try:
                chunk = self.sock.recv(1024)
                if not chunk:
                    break
                buf += chunk
                if b">" in buf:
                    break
            except socket.timeout:
                break
        text = buf.decode("ascii", errors="ignore").replace(">", "").strip()
        return text

    def _parse_pid_bytes(self, raw, expected_mode, expected_pid):
        clean = re.sub(r"[^0-9A-Fa-f]", "", raw).upper()
        prefix = f"{expected_mode:02X}{expected_pid:02X}"
        idx = clean.find(prefix)
        if idx == -1:
            return None
        hex_data = clean[idx + 4:]
        return [int(hex_data[i:i + 2], 16) for i in range(0, len(hex_data) - 1, 2)]

    def read_battery_v(self):
        raw = self.send_cmd("ATRV")
        m = re.search(r"(\d+\.\d+)", raw)
        return float(m.group(1)) if m else None

    def read_pid(self, pid_hex):
        raw = self.send_cmd(f"01{pid_hex}")
        if "NO DATA" in raw or "ERROR" in raw or "UNABLE" in raw:
            return None
        return self._parse_pid_bytes(raw, 0x41, int(pid_hex, 16))

    def read_dtcs(self):
        raw = self.send_cmd("03", wait=0.2)
        if "NO DATA" in raw or "43" not in raw:
            return []
        clean = re.sub(r"[^0-9A-Fa-f]", "", raw).upper()
        idx = clean.find("43")
        if idx == -1:
            return []
        payload = clean[idx + 2:]
        codes = []
        prefixes = {0: "P", 1: "C", 2: "B", 3: "U"}
        for i in range(0, len(payload) - 3, 4):
            word = payload[i:i + 4]
            if word == "0000":
                continue
            first_nibble = int(word[0], 16)
            letter = prefixes[(first_nibble >> 2) & 0x03]
            digit1 = first_nibble & 0x03
            codes.append(f"{letter}{digit1}{word[1:]}")
        return sorted(set(codes))

    def read_telemetry_point(self, include_slow=True):
        pt = {"ts": int(time.time() * 1000)}

        b = self.read_pid("0D")
        if b and len(b) >= 1:
            pt["speed_kmh"] = b[0]

        b = self.read_pid("0C")
        if b and len(b) >= 2:
            pt["rpm"] = round(((b[0] * 256) + b[1]) / 4.0, 1)

        b = self.read_pid("04")
        if b and len(b) >= 1:
            pt["engine_load_pct"] = round(b[0] * 100.0 / 255.0, 1)

        b = self.read_pid("11")
        if b and len(b) >= 1:
            pt["throttle_pct"] = round(b[0] * 100.0 / 255.0, 1)

        b = self.read_pid("10")
        if b and len(b) >= 2:
            pt["maf_gs"] = round(((b[0] * 256) + b[1]) / 100.0, 2)

        if include_slow:
            b = self.read_pid("05")
            if b and len(b) >= 1:
                pt["coolant_c"] = b[0] - 40

            b = self.read_pid("0F")
            if b and len(b) >= 1:
                pt["intake_temp_c"] = b[0] - 40

            b = self.read_pid("2F")
            if b and len(b) >= 1:
                pt["fuel_level_pct"] = round(b[0] * 100.0 / 255.0, 1)

            b = self.read_pid("A6")
            if b and len(b) >= 4:
                odo = ((b[0] << 24) + (b[1] << 16) + (b[2] << 8) + b[3]) / 10.0
                if odo > 0:
                    pt["odometer_km"] = round(odo, 1)

            batt = self.read_battery_v()
            if batt is not None:
                pt["battery_v"] = batt

        return pt


def main():
    parser = argparse.ArgumentParser(description="AutoPulse Wi-Fi ELM327 OBD-II Logger")
    parser.add_argument("--server", required=True, help="Server base URL (e.g. https://bazzite-server.tail8c4196.ts.net:8445)")
    parser.add_argument("--key", default="", help="Server API key")
    parser.add_argument("--obd-host", default=DEFAULT_OBD_HOST)
    parser.add_argument("--obd-port", type=int, default=DEFAULT_OBD_PORT)
    parser.add_argument("--mode", choices=["snapshot", "live", "flush"], default="snapshot")
    parser.add_argument("--trigger", default="carplay_connect", help="Trigger label for snapshot mode")
    parser.add_argument("--interval", type=float, default=1.5, help="Polling interval in seconds (live mode)")
    args = parser.parse_args()

    queue = OfflineQueue()

    if args.mode == "flush":
        flushed = queue.flush(args.server, args.key)
        print(f"Flushed {flushed} queued payload(s). Remaining: {queue.count()}")
        return

    elm = Elm327Wifi(args.obd_host, args.obd_port)
    try:
        print(f"Connecting to Wi-Fi OBD at {args.obd_host}:{args.obd_port}...")
        elm.connect()
    except Exception as e:
        print(f"OBD connection failed: {e}")
        # Still try flushing any queued offline records!
        flushed = queue.flush(args.server, args.key)
        if flushed:
            print(f"Flushed {flushed} previously queued payload(s).")
        sys.exit(1)

    if args.mode == "snapshot":
        try:
            pt = elm.read_telemetry_point(include_slow=True)
            dtcs = elm.read_dtcs()
            payload = {
                "ts": pt["ts"],
                "trigger_event": args.trigger,
                "odometer_km": pt.get("odometer_km"),
                "battery_v": pt.get("battery_v"),
                "coolant_c": pt.get("coolant_c"),
                "fuel_level_pct": pt.get("fuel_level_pct"),
                "dtc_codes": dtcs
            }
            print("Snapshot:", json.dumps(payload))
            try:
                post_json(args.server.rstrip("/") + "/api/v1/snapshot", payload, args.key)
                print("Snapshot uploaded successfully.")
                queue.flush(args.server, args.key)
            except Exception as net_err:
                print(f"Offline ({net_err}) — saved snapshot to local queue.")
                queue.push("/api/v1/snapshot", payload)
        finally:
            elm.close()
        return

    # Live streaming mode
    trip_id = f"wifi_{uuid.uuid4().hex[:10]}"
    print(f"Starting LIVE OBD session {trip_id} (Ctrl+C to stop)...")
    tick = 0
    try:
        while True:
            t0 = time.time()
            pt = elm.read_telemetry_point(include_slow=(tick % 5 == 0))
            if tick == 0:
                dtcs = elm.read_dtcs()
                if dtcs:
                    pt["dtc_codes"] = dtcs
            payload = {"trip_id": trip_id, "source": "wifi_obd", "points": [pt]}
            try:
                post_json(args.server.rstrip("/") + "/api/v1/ingest", payload, args.key, timeout=4)
                status = "SENT"
                if queue.count() > 0:
                    queue.flush(args.server, args.key, timeout=4)
            except Exception:
                queue.push("/api/v1/ingest", payload)
                status = f"QUEUED({queue.count()})"

            print(
                f"[{status}] {pt.get('speed_kmh', '-')} km/h | {pt.get('rpm', '-')} rpm | "
                f"ECT {pt.get('coolant_c', '-')}C | {pt.get('battery_v', '-')}V"
            )
            tick += 1
            elapsed = time.time() - t0
            if elapsed < args.interval:
                time.sleep(args.interval - elapsed)
    except KeyboardInterrupt:
        print("\nStopping trip...")
        try:
            post_json(args.server.rstrip("/") + "/api/v1/ingest", {"trip_id": trip_id, "complete_trip": True, "points": []}, args.key)
            print("Trip marked completed.")
        except Exception:
            pass
    finally:
        elm.close()


if __name__ == "__main__":
    main()
