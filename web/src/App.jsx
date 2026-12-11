import React, { useEffect, useState, useCallback, useRef } from 'react';
import {
  Gauge,
  Route,
  Wrench,
  ShieldAlert,
  Sliders,
  Wifi,
  WifiOff,
  RefreshCw
} from 'lucide-react';
import { apiGet, formatNumber } from './api.js';
import CockpitView from './views/CockpitView.jsx';
import TripsView from './views/TripsView.jsx';
import MaintenanceView from './views/MaintenanceView.jsx';
import DiagnosticsView from './views/DiagnosticsView.jsx';
import SetupView from './views/SetupView.jsx';

const TABS = [
  { id: 'cockpit', label: 'Cockpit', icon: Gauge },
  { id: 'trips', label: 'Διαδρομές', icon: Route },
  { id: 'maintenance', label: 'Σέρβις', icon: Wrench },
  { id: 'dtc', label: 'Βλάβες', icon: ShieldAlert },
  { id: 'setup', label: 'Ρύθμιση', icon: Sliders }
];

export default function App() {
  const [tab, setTab] = useState('cockpit');
  const [overview, setOverview] = useState(null);
  const [selectedTripId, setSelectedTripId] = useState(null);
  const [wsConnected, setWsConnected] = useState(false);
  const [livePoint, setLivePoint] = useState(null);
  const [liveTrail, setLiveTrail] = useState([]);
  const [lastLiveAt, setLastLiveAt] = useState(0);
  const [now, setNow] = useState(Date.now());
  const wsRef = useRef(null);

  const loadOverview = useCallback(async () => {
    try {
      const data = await apiGet('/api/v1/overview');
      setOverview(data);
      if (data.activeTrip?.id) {
        const detail = await apiGet(`/api/v1/trips/${encodeURIComponent(data.activeTrip.id)}`);
        setLiveTrail(detail.points || []);
      } else if (data.recentTrips?.[0]?.id) {
        const detail = await apiGet(`/api/v1/trips/${encodeURIComponent(data.recentTrips[0].id)}`);
        setLiveTrail(detail.points || []);
      }
    } catch (err) {
      console.error('Overview load error:', err);
    }
  }, []);

  useEffect(() => {
    loadOverview();
    const timer = setInterval(() => setNow(Date.now()), 2000);
    return () => clearInterval(timer);
  }, [loadOverview]);

  // WebSocket live connection with auto-reconnect
  useEffect(() => {
    let closed = false;
    let retryTimer = null;

    const connect = () => {
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${proto}//${window.location.host}/ws/live`;
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => setWsConnected(true);
      ws.onclose = () => {
        setWsConnected(false);
        if (!closed) {
          retryTimer = setTimeout(connect, 2500);
        }
      };
      ws.onmessage = (evt) => {
        try {
          const msg = JSON.parse(evt.data);
          if (msg.type === 'telemetry' && msg.point) {
            setLivePoint(msg.point);
            setLastLiveAt(Date.now());
            setLiveTrail((prev) => {
              if (prev.length > 0 && prev[0].trip_id && msg.point.trip_id && prev[0].trip_id !== msg.point.trip_id) {
                return [msg.point];
              }
              return [...prev.slice(-400), msg.point];
            });
            if (msg.vehicle) {
              setOverview((prev) => (prev ? { ...prev, vehicle: msg.vehicle } : prev));
            }
          } else if (msg.type === 'hello' && msg.latest?.point) {
            setLivePoint(msg.latest.point);
          } else if (msg.type === 'trip_completed' || msg.type === 'snapshot' || msg.type === 'vehicle_updated') {
            loadOverview();
          }
        } catch {
          // ignore
        }
      };
    };

    connect();
    return () => {
      closed = true;
      clearTimeout(retryTimer);
      wsRef.current?.close();
    };
  }, [loadOverview]);

  const isLive = now - lastLiveAt < 12000;
  const activeDtcCount = overview?.activeDtcs?.length || 0;

  const openTrip = (tripId) => {
    setSelectedTripId(tripId);
    setTab('trips');
  };

  return (
    <div className="min-h-screen bg-[#0B0E11] text-[#E6EDF3] pb-20 md:pb-0 md:pl-56">
      {/* Desktop Sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-56 flex-col border-r border-[#1E2632] bg-[#0F1318] md:flex">
        <div className="flex items-center gap-2.5 border-b border-[#1E2632] px-5 py-4">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-500/15 border border-amber-500/30">
            <Gauge className="h-4 w-4 text-amber-400" />
          </div>
          <div>
            <p className="text-sm font-bold tracking-tight text-[#F1F5F9]">Vibe Car</p>
            <p className="text-[10px] uppercase tracking-wider text-[#6E7B8B]">OBD-II Telemetry</p>
          </div>
        </div>

        <nav className="flex-1 space-y-1 p-3">
          {TABS.map(({ id, label, icon: Icon }) => {
            const active = tab === id;
            return (
              <button
                key={id}
                onClick={() => setTab(id)}
                className={`flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-xs font-medium transition ${
                  active
                    ? 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                    : 'text-[#8B97A8] hover:bg-[#171D26] hover:text-[#E6EDF3] border border-transparent'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="h-4 w-4" />
                  {label}
                </span>
                {id === 'dtc' && activeDtcCount > 0 && (
                  <span className="rounded-full bg-red-500 px-1.5 py-0.5 text-[10px] font-bold text-white">
                    {activeDtcCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="border-t border-[#1E2632] p-4 text-[11px] text-[#6E7B8B]">
          <div className="flex items-center justify-between">
            <span>Server Stream</span>
            <span className={`flex items-center gap-1 ${wsConnected ? 'text-emerald-400' : 'text-red-400'}`}>
              {wsConnected ? <Wifi className="h-3 w-3" /> : <WifiOff className="h-3 w-3" />}
              {wsConnected ? 'Online' : 'Offline'}
            </span>
          </div>
        </div>
      </aside>

      {/* Top Header */}
      <header className="sticky top-0 z-20 flex items-center justify-between border-b border-[#1E2632] bg-[#0B0E11]/90 px-4 py-3 backdrop-blur md:px-6">
        <div className="flex items-center gap-3">
          <span className="text-sm font-semibold text-[#F1F5F9]">
            {overview?.vehicle?.name || 'My Car'}
            {overview?.vehicle?.model ? (
              <span className="ml-2 text-xs font-normal text-[#6E7B8B]">{overview.vehicle.model}</span>
            ) : null}
          </span>
          {overview?.vehicle?.plate && (
            <span className="font-mono-num hidden rounded border border-[#242C38] bg-[#12161C] px-2 py-0.5 text-[11px] text-[#B4C0CE] sm:inline">
              {overview.vehicle.plate}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2.5">
          <div className="font-mono-num rounded-md border border-[#242C38] bg-[#12161C] px-2.5 py-1 text-xs text-amber-400">
            {formatNumber(overview?.vehicle?.odometer_km || 0, 1)} km
          </div>
          <button
            onClick={loadOverview}
            className="rounded-md border border-[#242C38] bg-[#12161C] p-1.5 text-[#8B97A8] hover:text-[#F1F5F9]"
            title="Ανανέωση"
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto max-w-6xl p-4 md:p-6">
        {tab === 'cockpit' && (
          <CockpitView
            overview={overview}
            livePoint={livePoint}
            liveTrail={liveTrail}
            isLive={isLive}
            onSelectTrip={openTrip}
            onNavigate={setTab}
          />
        )}
        {tab === 'trips' && (
          <TripsView initialTripId={selectedTripId} onDataChanged={loadOverview} />
        )}
        {tab === 'maintenance' && (
          <MaintenanceView overview={overview} onDataChanged={loadOverview} />
        )}
        {tab === 'dtc' && <DiagnosticsView onDataChanged={loadOverview} />}
        {tab === 'setup' && <SetupView overview={overview} />}
      </main>

      {/* Mobile Bottom Tab Bar (iPhone PWA) */}
      <nav className="fixed inset-x-0 bottom-0 z-30 flex border-t border-[#1E2632] bg-[#0F1318]/95 backdrop-blur md:hidden">
        {TABS.map(({ id, label, icon: Icon }) => {
          const active = tab === id;
          return (
            <button
              key={id}
              onClick={() => setTab(id)}
              className={`relative flex flex-1 flex-col items-center gap-0.5 py-2.5 text-[10px] font-medium ${
                active ? 'text-amber-400' : 'text-[#7C8A9E]'
              }`}
            >
              <Icon className="h-4 w-4" />
              <span>{label}</span>
              {id === 'dtc' && activeDtcCount > 0 && (
                <span className="absolute right-3 top-1.5 h-2 w-2 rounded-full bg-red-500" />
              )}
            </button>
          );
        })}
      </nav>
    </div>
  );
}
