import React, { useEffect, useState, useRef } from 'react';
import { Upload, Trash2, Route, Gauge, Thermometer, Fuel, Clock } from 'lucide-react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid
} from 'recharts';
import RouteMap from '../components/RouteMap.jsx';
import {
  apiGet,
  apiDelete,
  apiUploadCsv,
  formatDuration,
  formatDateTime,
  formatNumber
} from '../api.js';

export default function TripsView({ initialTripId, onDataChanged }) {
  const [trips, setTrips] = useState([]);
  const [selectedId, setSelectedId] = useState(initialTripId || null);
  const [detail, setDetail] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const fileRef = useRef(null);

  const loadTrips = async () => {
    const list = await apiGet('/api/v1/trips?limit=100');
    setTrips(list);
    if (!selectedId && list.length > 0) {
      setSelectedId(list[0].id);
    }
  };

  useEffect(() => {
    loadTrips().catch(console.error);
  }, []);

  useEffect(() => {
    if (initialTripId) setSelectedId(initialTripId);
  }, [initialTripId]);

  useEffect(() => {
    if (!selectedId) {
      setDetail(null);
      return;
    }
    apiGet(`/api/v1/trips/${encodeURIComponent(selectedId)}`)
      .then(setDetail)
      .catch(console.error);
  }, [selectedId]);

  const handleCsvFile = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setStatusMsg('');
    try {
      const text = await file.text();
      const res = await apiUploadCsv(text, 'car_scanner_csv');
      setStatusMsg(`Εισήχθησαν ${res.imported_points} σημεία (${formatNumber(res.trip.distance_km, 2)} km)`);
      await loadTrips();
      setSelectedId(res.trip.id);
      onDataChanged?.();
    } catch (err) {
      setStatusMsg(`Σφάλμα CSV: ${err.message}`);
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const handleDelete = async (id) => {
    if (!window.confirm('Διαγραφή αυτής της διαδρομής;')) return;
    await apiDelete(`/api/v1/trips/${encodeURIComponent(id)}`);
    if (selectedId === id) setSelectedId(null);
    await loadTrips();
    onDataChanged?.();
  };

  // Downsample chart points for smooth rendering if > 300 pts
  const chartData = React.useMemo(() => {
    const pts = detail?.points || [];
    if (pts.length === 0) return [];
    const step = Math.max(1, Math.floor(pts.length / 240));
    const startTs = pts[0].ts;
    return pts
      .filter((_, i) => i % step === 0)
      .map((p) => ({
        t: `${Math.round((p.ts - startTs) / 1000)}s`,
        speed: Math.round(p.speed_kmh ?? p.gps_speed_kmh ?? 0),
        rpm: p.rpm != null ? Math.round(p.rpm) : null,
        coolant: p.coolant_c != null ? Number(p.coolant_c.toFixed(1)) : null,
        load: p.engine_load_pct != null ? Math.round(p.engine_load_pct) : null,
        fuel: p.fuel_rate_lph != null ? Number(p.fuel_rate_lph.toFixed(2)) : null
      }));
  }, [detail]);

  const activeTrip = detail?.trip;

  return (
    <div className="space-y-4">
      {/* Header + CSV Upload */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#242C38] bg-[#12161C] p-4">
        <div>
          <h2 className="text-base font-semibold text-[#F1F5F9]">Ιστορικό Διαδρομών & Χάρτες</h2>
          <p className="text-xs text-[#8B97A8]">
            Αναλυτική τηλεμετρία ανά διαδρομή & εισαγωγή CSV από Car Scanner / OBD Fusion
          </p>
        </div>
        <div className="flex items-center gap-3">
          {statusMsg && <span className="text-xs text-amber-400">{statusMsg}</span>}
          <input
            ref={fileRef}
            type="file"
            accept=".csv,text/csv,text/plain"
            onChange={handleCsvFile}
            className="hidden"
          />
          <button
            onClick={() => fileRef.current?.click()}
            disabled={uploading}
            className="inline-flex items-center gap-2 rounded-lg bg-amber-500 px-3.5 py-2 text-xs font-semibold text-[#0B0E11] transition hover:bg-amber-400 disabled:opacity-50"
          >
            <Upload className="h-3.5 w-3.5" />
            {uploading ? 'Εισαγωγή...' : 'Import CSV'}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Trip List Sidebar */}
        <div className="space-y-2 rounded-xl border border-[#242C38] bg-[#12161C] p-3 lg:col-span-4 lg:max-h-[760px] lg:overflow-y-auto">
          {trips.length === 0 ? (
            <p className="py-10 text-center text-xs text-[#6E7B8B]">
              Δεν υπάρχουν διαδρομές ακόμα.
            </p>
          ) : (
            trips.map((t) => {
              const isSelected = t.id === selectedId;
              return (
                <div
                  key={t.id}
                  onClick={() => setSelectedId(t.id)}
                  className={`cursor-pointer rounded-lg border p-3 transition ${
                    isSelected
                      ? 'border-amber-500/60 bg-amber-500/10'
                      : 'border-[#1E2632] bg-[#0F1318] hover:border-[#2E394A]'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-[#E6EDF3]">
                      {formatDateTime(t.started_at)}
                    </span>
                    <span className="rounded bg-[#1B222C] px-1.5 py-0.5 text-[10px] text-[#8B97A8]">
                      {t.source}
                    </span>
                  </div>
                  <div className="mt-2 flex items-baseline justify-between">
                    <span className="font-mono-num text-lg font-bold text-amber-400">
                      {formatNumber(t.distance_km, 2)} km
                    </span>
                    <span className="font-mono-num text-xs text-[#8B97A8]">
                      {formatDuration(t.duration_sec)} · max {Math.round(t.max_speed_kmh || 0)} km/h
                    </span>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Trip Inspector */}
        <div className="space-y-4 lg:col-span-8">
          {!activeTrip ? (
            <div className="flex h-64 items-center justify-center rounded-xl border border-[#242C38] bg-[#12161C] text-xs text-[#6E7B8B]">
              Επίλεξε μια διαδρομή από αριστερά για χάρτη και γραφήματα.
            </div>
          ) : (
            <>
              {/* Summary Bar */}
              <div className="rounded-xl border border-[#242C38] bg-[#12161C] p-4">
                <div className="mb-3 flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-semibold text-[#F1F5F9]">
                      Διαδρομή · {formatDateTime(activeTrip.started_at)}
                    </h3>
                    <p className="text-xs text-[#6E7B8B]">
                      {activeTrip.point_count} σημεία · Οδόμετρο {formatNumber(activeTrip.start_odometer_km, 1)} → {formatNumber(activeTrip.end_odometer_km, 1)} km
                    </p>
                  </div>
                  <button
                    onClick={() => handleDelete(activeTrip.id)}
                    className="rounded-lg border border-red-500/30 p-2 text-red-400 transition hover:bg-red-500/10"
                    title="Διαγραφή διαδρομής"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
                  <div className="rounded-lg bg-[#0F1318] p-2.5 border border-[#1E2632]">
                    <div className="flex items-center gap-1 text-[11px] text-[#8B97A8]">
                      <Route className="h-3 w-3 text-amber-400" /> Απόσταση
                    </div>
                    <p className="font-mono-num mt-1 text-base font-bold text-[#F1F5F9]">
                      {formatNumber(activeTrip.distance_km, 2)} km
                    </p>
                  </div>
                  <div className="rounded-lg bg-[#0F1318] p-2.5 border border-[#1E2632]">
                    <div className="flex items-center gap-1 text-[11px] text-[#8B97A8]">
                      <Clock className="h-3 w-3 text-sky-400" /> Διάρκεια
                    </div>
                    <p className="font-mono-num mt-1 text-base font-bold text-[#F1F5F9]">
                      {formatDuration(activeTrip.duration_sec)}
                    </p>
                  </div>
                  <div className="rounded-lg bg-[#0F1318] p-2.5 border border-[#1E2632]">
                    <div className="flex items-center gap-1 text-[11px] text-[#8B97A8]">
                      <Gauge className="h-3 w-3 text-emerald-400" /> Avg / Max
                    </div>
                    <p className="font-mono-num mt-1 text-base font-bold text-[#F1F5F9]">
                      {Math.round(activeTrip.avg_speed_kmh || 0)} / {Math.round(activeTrip.max_speed_kmh || 0)}
                    </p>
                  </div>
                  <div className="rounded-lg bg-[#0F1318] p-2.5 border border-[#1E2632]">
                    <div className="flex items-center gap-1 text-[11px] text-[#8B97A8]">
                      <Thermometer className="h-3 w-3 text-red-400" /> Max ECT
                    </div>
                    <p className="font-mono-num mt-1 text-base font-bold text-[#F1F5F9]">
                      {activeTrip.max_coolant_c != null ? `${Math.round(activeTrip.max_coolant_c)}°C` : '—'}
                    </p>
                  </div>
                  <div className="rounded-lg bg-[#0F1318] p-2.5 border border-[#1E2632]">
                    <div className="flex items-center gap-1 text-[11px] text-[#8B97A8]">
                      <Fuel className="h-3 w-3 text-amber-400" /> Κατανάλωση
                    </div>
                    <p className="font-mono-num mt-1 text-base font-bold text-[#F1F5F9]">
                      {activeTrip.avg_fuel_l_100km ? `${formatNumber(activeTrip.avg_fuel_l_100km, 1)}` : '—'}
                    </p>
                  </div>
                </div>
              </div>

              {/* Map */}
              <div className="rounded-xl border border-[#242C38] bg-[#12161C] p-4">
                <RouteMap points={detail.points} height="280px" />
              </div>

              {/* Speed & RPM Chart */}
              <div className="rounded-xl border border-[#242C38] bg-[#12161C] p-4">
                <h4 className="mb-3 text-xs font-semibold uppercase tracking-wider text-[#8B97A8]">
                  Ταχύτητα (km/h) & Στροφές (RPM)
                </h4>
                <div className="h-[200px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={chartData}>
                      <CartesianGrid stroke="#1D2430" strokeDasharray="3 3" />
                      <XAxis dataKey="t" stroke="#6E7B8B" fontSize={10} minTickGap={30} />
                      <YAxis yAxisId="spd" stroke="#F59E0B" fontSize={10} width={36} />
                      <YAxis yAxisId="rpm" orientation="right" stroke="#38BDF8" fontSize={10} width={44} />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#0F1318',
                          border: '1px solid #242C38',
                          borderRadius: '8px',
                          fontSize: '12px'
                        }}
                      />
                      <Area
                        yAxisId="spd"
                        type="monotone"
                        dataKey="speed"
                        name="Speed (km/h)"
                        stroke="#F59E0B"
                        fill="rgba(245, 158, 11, 0.16)"
                        strokeWidth={2}
                      />
                      <Line
                        yAxisId="rpm"
                        type="monotone"
                        dataKey="rpm"
                        name="RPM"
                        stroke="#38BDF8"
                        dot={false}
                        strokeWidth={1.5}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* Coolant & Load Chart */}
              <div className="rounded-xl border border-[#242C38] bg-[#12161C] p-4">
                <h4 className="mb-3 text-xs font-semibold uppercase tracking-wider text-[#8B97A8]">
                  Θερμοκρασία Ψυκτικού (°C) & Φορτίο (%)
                </h4>
                <div className="h-[175px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={chartData}>
                      <CartesianGrid stroke="#1D2430" strokeDasharray="3 3" />
                      <XAxis dataKey="t" stroke="#6E7B8B" fontSize={10} minTickGap={30} />
                      <YAxis stroke="#6E7B8B" fontSize={10} width={36} />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#0F1318',
                          border: '1px solid #242C38',
                          borderRadius: '8px',
                          fontSize: '12px'
                        }}
                      />
                      <Line type="monotone" dataKey="coolant" name="Coolant (°C)" stroke="#EF4444" dot={false} strokeWidth={2} />
                      <Line type="monotone" dataKey="load" name="Engine Load (%)" stroke="#10B981" dot={false} strokeWidth={1.5} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
