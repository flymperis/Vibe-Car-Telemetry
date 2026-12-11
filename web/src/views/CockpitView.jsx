import React from 'react';
import {
  Thermometer,
  BatteryCharging,
  Fuel,
  Gauge,
  Route,
  Clock,
  AlertTriangle,
  Activity,
  ChevronRight
} from 'lucide-react';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip } from 'recharts';
import TachometerGauge from '../components/TachometerGauge.jsx';
import RouteMap from '../components/RouteMap.jsx';
import { formatDuration, formatDateTime, formatNumber } from '../api.js';

export default function CockpitView({
  overview,
  livePoint,
  liveTrail,
  isLive,
  onSelectTrip,
  onNavigate
}) {
  const vehicle = overview?.vehicle || {};
  const totals = overview?.totals || {};
  const last30d = overview?.last30d || {};
  const activeDtcs = overview?.activeDtcs || [];
  const pt = livePoint || overview?.latestPoint || {};

  const coolant = pt.coolant_c;
  const coolantStatus =
    coolant == null ? 'text-[#8B97A8]' : coolant > 103 ? 'text-red-400' : coolant >= 75 ? 'text-emerald-400' : 'text-sky-400';

  const batt = pt.battery_v;
  const battStatus =
    batt == null ? 'text-[#8B97A8]' : batt < 12.1 ? 'text-red-400' : batt >= 13.5 ? 'text-emerald-400' : 'text-amber-400';

  return (
    <div className="space-y-5">
      {/* Active DTC alert banner */}
      {activeDtcs.length > 0 && (
        <button
          onClick={() => onNavigate('dtc')}
          className="flex w-full items-center justify-between rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-3 text-left transition hover:bg-red-500/15"
        >
          <div className="flex items-center gap-3">
            <AlertTriangle className="h-5 w-5 shrink-0 text-red-400" />
            <div>
              <p className="text-sm font-semibold text-red-200">
                {activeDtcs.length} ενεργός κωδικός βλάβης (Check Engine)
              </p>
              <p className="text-xs text-red-300/80">
                {activeDtcs.map((d) => d.code).join(', ')} — πάτησε για λεπτομέρειες
              </p>
            </div>
          </div>
          <ChevronRight className="h-4 w-4 text-red-300" />
        </button>
      )}

      {/* Top KPI Summary Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-xl border border-[#242C38] bg-[#12161C] p-4">
          <div className="flex items-center justify-between text-xs text-[#8B97A8]">
            <span>Οδόμετρο</span>
            <span className="rounded bg-[#1B222C] px-1.5 py-0.5 text-[10px] uppercase tracking-wider text-amber-400">
              {vehicle.odometer_source || 'manual'}
            </span>
          </div>
          <p className="font-mono-num mt-2 text-2xl font-bold text-[#F1F5F9]">
            {formatNumber(vehicle.odometer_km || 0, 1)}{' '}
            <span className="text-xs font-normal text-[#6E7B8B]">km</span>
          </p>
          <p className="mt-1 text-xs text-[#6E7B8B]">
            30 ημέρες: +{formatNumber(last30d.distance_30d_km || 0, 1)} km
          </p>
        </div>

        <div className="rounded-xl border border-[#242C38] bg-[#12161C] p-4">
          <div className="flex items-center justify-between text-xs text-[#8B97A8]">
            <span>Διαδρομές</span>
            <Route className="h-4 w-4 text-sky-400" />
          </div>
          <p className="font-mono-num mt-2 text-2xl font-bold text-[#F1F5F9]">
            {totals.total_trips || 0}
          </p>
          <p className="mt-1 text-xs text-[#6E7B8B]">
            Σύνολο: {formatNumber(totals.total_distance_km || 0, 1)} km
          </p>
        </div>

        <div className="rounded-xl border border-[#242C38] bg-[#12161C] p-4">
          <div className="flex items-center justify-between text-xs text-[#8B97A8]">
            <span>Μέση Κατανάλωση</span>
            <Fuel className="h-4 w-4 text-amber-400" />
          </div>
          <p className="font-mono-num mt-2 text-2xl font-bold text-[#F1F5F9]">
            {totals.avg_fuel_100km ? formatNumber(totals.avg_fuel_100km, 1) : '—'}{' '}
            <span className="text-xs font-normal text-[#6E7B8B]">L/100km</span>
          </p>
          <p className="mt-1 text-xs text-[#6E7B8B]">
            Καύσιμο: {formatNumber(totals.total_fuel_l || 0, 1)} L
          </p>
        </div>

        <div className="rounded-xl border border-[#242C38] bg-[#12161C] p-4">
          <div className="flex items-center justify-between text-xs text-[#8B97A8]">
            <span>Χρόνος Οδήγησης</span>
            <Clock className="h-4 w-4 text-emerald-400" />
          </div>
          <p className="font-mono-num mt-2 text-2xl font-bold text-[#F1F5F9]">
            {formatDuration(totals.total_duration_sec || 0)}
          </p>
          <p className="mt-1 text-xs text-[#6E7B8B]">
            Μέγιστη: {Math.round(totals.top_speed_kmh || 0)} km/h
          </p>
        </div>
      </div>

      {/* Main Live Cluster + Live Map */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Instrument Cluster */}
        <div className="rounded-xl border border-[#242C38] bg-[#12161C] p-5 lg:col-span-5">
          <div className="mb-2 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Activity className="h-4 w-4 text-amber-400" />
              <h2 className="text-sm font-semibold text-[#F1F5F9]">Live Telemetry Cluster</h2>
            </div>
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                isLive
                  ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                  : 'bg-[#1B222C] text-[#8B97A8] border border-[#2A3341]'
              }`}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${isLive ? 'bg-emerald-400' : 'bg-[#6E7B8B]'}`} />
              {isLive ? 'LIVE FEED' : 'STANDBY'}
            </span>
          </div>

          <TachometerGauge
            rpm={pt.rpm || 0}
            speed={pt.speed_kmh ?? pt.gps_speed_kmh ?? 0}
            throttle={pt.throttle_pct || 0}
            load={pt.engine_load_pct || 0}
            isLive={isLive}
          />

          {/* 4 Instrument Tiles */}
          <div className="mt-4 grid grid-cols-2 gap-2.5">
            <div className="rounded-lg border border-[#1E2632] bg-[#0F1318] p-3">
              <div className="flex items-center justify-between text-[11px] text-[#8B97A8]">
                <span>Ψυκτικό (ECT)</span>
                <Thermometer className={`h-3.5 w-3.5 ${coolantStatus}`} />
              </div>
              <p className={`font-mono-num mt-1 text-lg font-semibold ${coolantStatus}`}>
                {coolant != null ? `${Math.round(coolant)}°C` : '—'}
              </p>
            </div>

            <div className="rounded-lg border border-[#1E2632] bg-[#0F1318] p-3">
              <div className="flex items-center justify-between text-[11px] text-[#8B97A8]">
                <span>Μπαταρία</span>
                <BatteryCharging className={`h-3.5 w-3.5 ${battStatus}`} />
              </div>
              <p className={`font-mono-num mt-1 text-lg font-semibold ${battStatus}`}>
                {batt != null ? `${Number(batt).toFixed(2)}V` : '—'}
              </p>
            </div>

            <div className="rounded-lg border border-[#1E2632] bg-[#0F1318] p-3">
              <div className="flex items-center justify-between text-[11px] text-[#8B97A8]">
                <span>Ροή Καυσίμου</span>
                <Fuel className="h-3.5 w-3.5 text-amber-400" />
              </div>
              <p className="font-mono-num mt-1 text-lg font-semibold text-[#E6EDF3]">
                {pt.fuel_rate_lph != null ? `${Number(pt.fuel_rate_lph).toFixed(1)} L/h` : '—'}
              </p>
            </div>

            <div className="rounded-lg border border-[#1E2632] bg-[#0F1318] p-3">
              <div className="flex items-center justify-between text-[11px] text-[#8B97A8]">
                <span>Στάθμη / MAF</span>
                <Gauge className="h-3.5 w-3.5 text-sky-400" />
              </div>
              <p className="font-mono-num mt-1 text-lg font-semibold text-[#E6EDF3]">
                {pt.fuel_level_pct != null
                  ? `${Math.round(pt.fuel_level_pct)}%`
                  : pt.maf_gs != null
                    ? `${Number(pt.maf_gs).toFixed(1)} g/s`
                    : '—'}
              </p>
            </div>
          </div>
        </div>

        {/* Live Map & 14-day distance */}
        <div className="flex flex-col gap-4 lg:col-span-7">
          <div className="rounded-xl border border-[#242C38] bg-[#12161C] p-4">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[#F1F5F9]">Θέση & Τρέχουσα Διαδρομή</h2>
              <div className="flex items-center gap-3 text-[11px] text-[#8B97A8]">
                <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-sky-400" />&lt;60</span>
                <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-amber-500" />60-100</span>
                <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-red-500" />&gt;100 km/h</span>
              </div>
            </div>
            <RouteMap points={liveTrail} livePoint={pt} height="270px" />
          </div>

          <div className="rounded-xl border border-[#242C38] bg-[#12161C] p-4">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[#F1F5F9]">Χιλιόμετρα ανά Ημέρα (14 ημέρες)</h2>
              <span className="text-xs text-[#6E7B8B]">km</span>
            </div>
            <div className="h-[150px] w-full">
              {(overview?.dailyDistance || []).length > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={overview.dailyDistance}>
                    <XAxis
                      dataKey="day"
                      tickFormatter={(v) => v.slice(5)}
                      stroke="#6E7B8B"
                      fontSize={11}
                      tickLine={false}
                      axisLine={false}
                    />
                    <YAxis stroke="#6E7B8B" fontSize={11} tickLine={false} axisLine={false} width={34} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#0F1318',
                        border: '1px solid #242C38',
                        borderRadius: '8px',
                        fontSize: '12px'
                      }}
                    />
                    <Bar dataKey="distance_km" name="Απόσταση (km)" fill="#F59E0B" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <div className="flex h-full items-center justify-center text-xs text-[#6E7B8B]">
                  Δεν υπάρχουν ακόμα καταγεγραμμένες διαδρομές. Τρέξε τον simulator ή ανέβασε CSV.
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Recent Trips Table */}
      <div className="rounded-xl border border-[#242C38] bg-[#12161C] p-4">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-[#F1F5F9]">Πρόσφατες Διαδρομές</h2>
          <button
            onClick={() => onNavigate('trips')}
            className="text-xs font-medium text-amber-400 hover:text-amber-300"
          >
            Προβολή όλων →
          </button>
        </div>

        {(overview?.recentTrips || []).length === 0 ? (
          <p className="py-6 text-center text-xs text-[#6E7B8B]">
            Καμία διαδρομή ακόμα. Πήγαινε στο tab «Ρύθμιση» ή τρέξε `npm run simulate`.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#1E2632] text-[#6E7B8B]">
                  <th className="pb-2 font-medium">Ημερομηνία</th>
                  <th className="pb-2 font-medium">Απόσταση</th>
                  <th className="pb-2 font-medium">Διάρκεια</th>
                  <th className="pb-2 font-medium">Μέση / Max</th>
                  <th className="pb-2 font-medium">Κατανάλωση</th>
                  <th className="pb-2 font-medium">Πηγή</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1A212C]">
                {overview.recentTrips.slice(0, 6).map((trip) => (
                  <tr
                    key={trip.id}
                    onClick={() => onSelectTrip(trip.id)}
                    className="cursor-pointer transition hover:bg-[#171D26]"
                  >
                    <td className="py-2.5 text-[#E6EDF3]">
                      <div className="flex items-center gap-2">
                        {trip.status === 'active' && (
                          <span className="h-2 w-2 rounded-full bg-emerald-400" />
                        )}
                        {formatDateTime(trip.started_at)}
                      </div>
                    </td>
                    <td className="font-mono-num py-2.5 font-medium text-amber-400">
                      {formatNumber(trip.distance_km, 2)} km
                    </td>
                    <td className="font-mono-num py-2.5 text-[#B4C0CE]">
                      {formatDuration(trip.duration_sec)}
                    </td>
                    <td className="font-mono-num py-2.5 text-[#B4C0CE]">
                      {Math.round(trip.avg_speed_kmh || 0)} / {Math.round(trip.max_speed_kmh || 0)} km/h
                    </td>
                    <td className="font-mono-num py-2.5 text-[#B4C0CE]">
                      {trip.avg_fuel_l_100km ? `${formatNumber(trip.avg_fuel_l_100km, 1)} L/100` : '—'}
                    </td>
                    <td className="py-2.5">
                      <span className="rounded bg-[#1B222C] px-2 py-0.5 text-[10px] text-[#8B97A8]">
                        {trip.source}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
