import React, { useState } from 'react';
import { Copy, Check, Smartphone, Wifi, Terminal, Radio, AlertCircle } from 'lucide-react';

function CopyBlock({ label, value }) {
  const [copied, setCopied] = useState(false);
  const copy = () => {
    navigator.clipboard.writeText(value);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };
  return (
    <div className="rounded-lg border border-[#1E2632] bg-[#0B0E11] p-3">
      <div className="mb-1.5 flex items-center justify-between text-[11px] text-[#8B97A8]">
        <span>{label}</span>
        <button
          onClick={copy}
          className="inline-flex items-center gap-1 rounded bg-[#181E27] px-2 py-0.5 text-[#E6EDF3] hover:bg-[#242C38]"
        >
          {copied ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <pre className="font-mono-num overflow-x-auto text-xs text-amber-300">{value}</pre>
    </div>
  );
}

export default function SetupView({ overview }) {
  const origin = overview?.publicUrl || window.location.origin;
  const apiKey = overview?.apiKey || 'YOUR_API_KEY';

  const ashellInstallCmd = `curl -sL "${origin}/api/v1/client/obd_logger.py" -o ~/Documents/obd_logger.py`;
  const ashellSnapshotCmd = `python3 ~/Documents/obd_logger.py --server "${origin}" --key "${apiKey}" --mode snapshot --trigger carplay_connect`;
  const ashellLiveCmd = `python3 ~/Documents/obd_logger.py --server "${origin}" --key "${apiKey}" --mode live --interval 1.5`;
  const csvEndpoint = `${origin}/api/v1/import/csv?api_key=${apiKey}&source=car_scanner_csv`;
  const owntracksEndpoint = `${origin}/api/v1/owntracks?api_key=${apiKey}`;
  const torqueEndpoint = `${origin}/api/v1/torque?api_key=${apiKey}`;

  return (
    <div className="space-y-5">
      {/* Credentials */}
      <div className="rounded-xl border border-[#242C38] bg-[#12161C] p-5 space-y-3">
        <div className="flex items-center gap-2">
          <Radio className="h-4 w-4 text-amber-400" />
          <h2 className="text-sm font-semibold text-[#F1F5F9]">Server & API Key</h2>
        </div>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <CopyBlock label="Server URL" value={origin} />
          <CopyBlock label="X-API-Key" value={apiKey} />
        </div>
      </div>

      {/* Wireless CarPlay Important Notice */}
      <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-4">
        <div className="flex items-start gap-3">
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" />
          <div className="space-y-1 text-xs leading-relaxed text-amber-100/90">
            <p className="font-semibold text-amber-200">Σημείωση για Ασύρματο CarPlay + Wi-Fi OBD:</p>
            <p>
              Το <strong>Ασύρματο CarPlay</strong> χρησιμοποιεί το Wi-Fi του iPhone, οπότε δεν μπορεί να είναι ταυτόχρονα
              συνδεδεμένο με <strong>Wi-Fi OBD</strong> αντάπτορα. Έχεις 3 καθαρές λύσεις:
            </p>
            <ul className="list-disc space-y-0.5 pl-4">
              <li><strong>Με ό,τι έχεις ήδη (0€):</strong> Χρήση Wi-Fi OBD όταν είσαι σε USB/ενσύρματο CarPlay ή παρκαρισμένος + <strong>OwnTracks GPS</strong> όσο τρέχει Ασύρματο CarPlay.</li>
              <li><strong>Για ταυτόχρονο Ασύρματο CarPlay + OBD στο iPhone (~18€):</strong> Αντάπτορας <strong>BLE 4.0</strong> (π.χ. Vgate iCar Pro BLE 4.0) + Car Scanner ELM OBD2 CSV Shortcut.</li>
              <li><strong>100% αυτόματο χωρίς κινητό (~35€):</strong> <strong>WiCAN (ESP32 OBD)</strong> που στέλνει απευθείας JSON/HTTP στο <code className="text-amber-300">/api/v1/ingest</code>.</li>
            </ul>
          </div>
        </div>
      </div>

      {/* Step 1: Wi-Fi OBD + 4G/5G Static IP Trick */}
      <div className="rounded-xl border border-[#242C38] bg-[#12161C] p-5 space-y-3">
        <div className="flex items-center gap-2">
          <Wifi className="h-4 w-4 text-sky-400" />
          <h3 className="text-sm font-semibold text-[#F1F5F9]">1. Wi-Fi OBD + 4G/5G & Tailscale ταυτόχρονα στο iPhone</h3>
        </div>
        <p className="text-xs leading-relaxed text-[#B4C0CE]">
          Για να κρατάει το iPhone ανοιχτό το <strong>4G/5G (και το Tailscale)</strong> όσο είναι συνδεδεμένο στο Wi-Fi του OBD:
        </p>
        <ol className="list-decimal space-y-1 pl-5 text-xs text-[#B4C0CE]">
          <li>Συνδέσου στο Wi-Fi του OBD (π.χ. <code className="text-amber-300">WiFi_OBDII</code>) και πάτησε το εικονίδιο <strong>(i)</strong>.</li>
          <li>Πήγαινε <strong>Configure IP → Manual</strong>.</li>
          <li>Βάλε IP Address: <code className="text-amber-300">192.168.0.11</code> και Subnet Mask: <code className="text-amber-300">255.255.255.0</code>.</li>
          <li>Άφησε <strong>ΚΕΝΟ το Router</strong> και <strong>ΚΕΝΟ το DNS</strong> → Save.</li>
        </ol>
      </div>

      {/* Step 2: a-Shell + CarPlay Automation */}
      <div className="rounded-xl border border-[#242C38] bg-[#12161C] p-5 space-y-3">
        <div className="flex items-center gap-2">
          <Terminal className="h-4 w-4 text-emerald-400" />
          <h3 className="text-sm font-semibold text-[#F1F5F9]">2. iPhone `a-Shell` Python Logger + CarPlay Automation (χωρίς Mac)</h3>
        </div>
        <p className="text-xs text-[#B4C0CE]">
          Εγκατέστησε το δωρεάν <strong>a-Shell</strong> από το App Store, κατέβασε το script μία φορά και σύνδεσέ το σε iOS Shortcut Automation (<em>CarPlay Connects / Disconnects → Run Immediately</em>):
        </p>
        <CopyBlock label="Βήμα A — Κατέβασμα script μέσα στο a-Shell" value={ashellInstallCmd} />
        <CopyBlock label="Βήμα B — Quick Snapshot (CarPlay Connect / Disconnect, τρέχει σε 3s)" value={ashellSnapshotCmd} />
        <CopyBlock label="Βήμα C — Live Trip Streaming (με SQLite offline ουρά)" value={ashellLiveCmd} />
      </div>

      {/* Step 3: Multi-Protocol Endpoints */}
      <div className="rounded-xl border border-[#242C38] bg-[#12161C] p-5 space-y-3">
        <div className="flex items-center gap-2">
          <Smartphone className="h-4 w-4 text-amber-400" />
          <h3 className="text-sm font-semibold text-[#F1F5F9]">3. Car Scanner CSV Shortcut, OwnTracks GPS & Torque Endpoints</h3>
        </div>
        <CopyBlock label="Car Scanner / OBD Fusion CSV POST (iOS Shortcut Share Sheet)" value={csvEndpoint} />
        <CopyBlock label="OwnTracks iOS App HTTP URL (Live GPS διαδρομές ακόμα και με Wireless CarPlay)" value={owntracksEndpoint} />
        <CopyBlock label="Torque Pro (Android) Web Upload URL" value={torqueEndpoint} />
      </div>
    </div>
  );
}
