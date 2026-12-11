import React, { useEffect, useState } from 'react';
import { Wrench, Plus, CheckCircle2, Trash2, Car, Camera, Save } from 'lucide-react';
import { apiGet, apiPost, apiPut, apiDelete, formatNumber, formatDateTime } from '../api.js';

export default function MaintenanceView({ overview, onDataChanged }) {
  const vehicle = overview?.vehicle || {};
  const [form, setForm] = useState({
    name: vehicle.name || '',
    make: vehicle.make || '',
    model: vehicle.model || '',
    year: vehicle.year || '',
    plate: vehicle.plate || '',
    fuel_type: vehicle.fuel_type || 'petrol',
    odometer_km: vehicle.odometer_km ?? 0,
    tank_capacity_l: vehicle.tank_capacity_l ?? 50
  });
  const [savingVehicle, setSavingVehicle] = useState(false);
  const [savedNotice, setSavedNotice] = useState('');

  const [items, setItems] = useState(overview?.maintenance || []);
  const [snapshots, setSnapshots] = useState([]);
  const [showAdd, setShowAdd] = useState(false);
  const [newItem, setNewItem] = useState({
    title: '',
    category: 'oil',
    last_done_km: Math.round(vehicle.odometer_km || 0),
    interval_km: 10000,
    last_done_date: new Date().toISOString().slice(0, 10),
    interval_months: 12,
    cost_eur: '',
    notes: ''
  });

  useEffect(() => {
    setForm({
      name: vehicle.name || '',
      make: vehicle.make || '',
      model: vehicle.model || '',
      year: vehicle.year || '',
      plate: vehicle.plate || '',
      fuel_type: vehicle.fuel_type || 'petrol',
      odometer_km: vehicle.odometer_km ?? 0,
      tank_capacity_l: vehicle.tank_capacity_l ?? 50
    });
  }, [vehicle.id, vehicle.odometer_km]);

  const loadAll = async () => {
    const [m, s] = await Promise.all([apiGet('/api/v1/maintenance'), apiGet('/api/v1/snapshots?limit=20')]);
    setItems(m);
    setSnapshots(s);
  };

  useEffect(() => {
    loadAll().catch(console.error);
  }, []);

  const saveVehicle = async (e) => {
    e.preventDefault();
    setSavingVehicle(true);
    setSavedNotice('');
    try {
      await apiPut('/api/v1/vehicle', form);
      setSavedNotice('Αποθηκεύτηκε!');
      onDataChanged?.();
      setTimeout(() => setSavedNotice(''), 2500);
    } finally {
      setSavingVehicle(false);
    }
  };

  const addMaint = async (e) => {
    e.preventDefault();
    if (!newItem.title.trim()) return;
    await apiPost('/api/v1/maintenance', newItem);
    setShowAdd(false);
    setNewItem({ ...newItem, title: '', cost_eur: '', notes: '' });
    await loadAll();
    onDataChanged?.();
  };

  const markDoneNow = async (item) => {
    await apiPut(`/api/v1/maintenance/${item.id}`, {
      last_done_km: Math.round(vehicle.odometer_km || 0),
      last_done_date: new Date().toISOString().slice(0, 10)
    });
    await loadAll();
    onDataChanged?.();
  };

  const deleteMaint = async (id) => {
    await apiDelete(`/api/v1/maintenance/${id}`);
    await loadAll();
    onDataChanged?.();
  };

  const currentOdo = Number(vehicle.odometer_km || 0);

  return (
    <div className="space-y-5">
      {/* Vehicle Profile & Odometer Calibration */}
      <form onSubmit={saveVehicle} className="rounded-xl border border-[#242C38] bg-[#12161C] p-5">
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Car className="h-4 w-4 text-amber-400" />
            <h2 className="text-sm font-semibold text-[#F1F5F9]">Προφίλ Οχήματος & Calibration Οδομέτρου</h2>
          </div>
          <div className="flex items-center gap-3">
            {savedNotice && <span className="text-xs text-emerald-400">{savedNotice}</span>}
            <button
              type="submit"
              disabled={savingVehicle}
              className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-[#0B0E11] hover:bg-amber-400"
            >
              <Save className="h-3.5 w-3.5" /> Αποθήκευση
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <label className="block text-xs text-[#8B97A8]">
            Όνομα
            <input
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              className="mt-1 w-full rounded-lg border border-[#242C38] bg-[#0F1318] px-3 py-2 text-xs text-[#F1F5F9]"
            />
          </label>
          <label className="block text-xs text-[#8B97A8]">
            Μάρκα / Μοντέλο
            <input
              value={form.model}
              placeholder="π.χ. VW Golf / Toyota Yaris"
              onChange={(e) => setForm({ ...form, model: e.target.value })}
              className="mt-1 w-full rounded-lg border border-[#242C38] bg-[#0F1318] px-3 py-2 text-xs text-[#F1F5F9]"
            />
          </label>
          <label className="block text-xs text-[#8B97A8]">
            Πινακίδα
            <input
              value={form.plate}
              placeholder="π.χ. ΙΚΖ-1234"
              onChange={(e) => setForm({ ...form, plate: e.target.value })}
              className="mt-1 w-full rounded-lg border border-[#242C38] bg-[#0F1318] px-3 py-2 text-xs text-[#F1F5F9]"
            />
          </label>
          <label className="block text-xs text-[#8B97A8]">
            Καύσιμο
            <select
              value={form.fuel_type}
              onChange={(e) => setForm({ ...form, fuel_type: e.target.value })}
              className="mt-1 w-full rounded-lg border border-[#242C38] bg-[#0F1318] px-3 py-2 text-xs text-[#F1F5F9]"
            >
              <option value="petrol">Βενζίνη</option>
              <option value="diesel">Diesel</option>
              <option value="hybrid">Υβριδικό</option>
              <option value="ev">Ηλεκτρικό</option>
            </select>
          </label>
          <label className="block text-xs text-[#8B97A8] sm:col-span-2">
            Τρέχον Οδόμετρο (km) — ενημερώνεται αυτόματα από OBD ή κάθε διαδρομή
            <input
              type="number"
              step="0.1"
              value={form.odometer_km}
              onChange={(e) => setForm({ ...form, odometer_km: e.target.value })}
              className="font-mono-num mt-1 w-full rounded-lg border border-amber-500/40 bg-[#0F1318] px-3 py-2 text-sm font-semibold text-amber-400"
            />
          </label>
          <label className="block text-xs text-[#8B97A8]">
            Έτος
            <input
              type="number"
              value={form.year}
              onChange={(e) => setForm({ ...form, year: e.target.value })}
              className="font-mono-num mt-1 w-full rounded-lg border border-[#242C38] bg-[#0F1318] px-3 py-2 text-xs text-[#F1F5F9]"
            />
          </label>
          <label className="block text-xs text-[#8B97A8]">
            Ντεπόζιτο (L)
            <input
              type="number"
              value={form.tank_capacity_l}
              onChange={(e) => setForm({ ...form, tank_capacity_l: e.target.value })}
              className="font-mono-num mt-1 w-full rounded-lg border border-[#242C38] bg-[#0F1318] px-3 py-2 text-xs text-[#F1F5F9]"
            />
          </label>
        </div>
      </form>

      {/* Maintenance Schedule */}
      <div className="rounded-xl border border-[#242C38] bg-[#12161C] p-5">
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Wrench className="h-4 w-4 text-sky-400" />
            <h2 className="text-sm font-semibold text-[#F1F5F9]">Πρόγραμμα Συντήρησης & Σέρβις</h2>
          </div>
          <button
            onClick={() => setShowAdd(!showAdd)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#2A3341] bg-[#181E27] px-3 py-1.5 text-xs font-medium text-[#E6EDF3] hover:bg-[#1F2733]"
          >
            <Plus className="h-3.5 w-3.5" /> Προσθήκη
          </button>
        </div>

        {showAdd && (
          <form onSubmit={addMaint} className="mb-4 grid grid-cols-2 gap-3 rounded-lg border border-[#242C38] bg-[#0F1318] p-4 sm:grid-cols-4">
            <input
              required
              placeholder="Τίτλος (π.χ. Τακάκια φρένων)"
              value={newItem.title}
              onChange={(e) => setNewItem({ ...newItem, title: e.target.value })}
              className="col-span-2 rounded-lg border border-[#242C38] bg-[#12161C] px-3 py-2 text-xs"
            />
            <input
              type="number"
              placeholder="Έγινε στα (km)"
              value={newItem.last_done_km}
              onChange={(e) => setNewItem({ ...newItem, last_done_km: e.target.value })}
              className="rounded-lg border border-[#242C38] bg-[#12161C] px-3 py-2 text-xs"
            />
            <input
              type="number"
              placeholder="Κάθε (km)"
              value={newItem.interval_km}
              onChange={(e) => setNewItem({ ...newItem, interval_km: e.target.value })}
              className="rounded-lg border border-[#242C38] bg-[#12161C] px-3 py-2 text-xs"
            />
            <input
              type="date"
              value={newItem.last_done_date}
              onChange={(e) => setNewItem({ ...newItem, last_done_date: e.target.value })}
              className="rounded-lg border border-[#242C38] bg-[#12161C] px-3 py-2 text-xs"
            />
            <input
              type="number"
              placeholder="Κάθε (μήνες)"
              value={newItem.interval_months}
              onChange={(e) => setNewItem({ ...newItem, interval_months: e.target.value })}
              className="rounded-lg border border-[#242C38] bg-[#12161C] px-3 py-2 text-xs"
            />
            <input
              placeholder="Σημειώσεις"
              value={newItem.notes}
              onChange={(e) => setNewItem({ ...newItem, notes: e.target.value })}
              className="rounded-lg border border-[#242C38] bg-[#12161C] px-3 py-2 text-xs"
            />
            <button
              type="submit"
              className="rounded-lg bg-amber-500 px-3 py-2 text-xs font-semibold text-[#0B0E11] hover:bg-amber-400"
            >
              Αποθήκευση
            </button>
          </form>
        )}

        <div className="space-y-3">
          {items.map((item) => {
            const hasKm = item.interval_km && item.last_done_km != null;
            const drivenSince = hasKm ? Math.max(0, currentOdo - item.last_done_km) : null;
            const remainingKm = hasKm ? item.interval_km - drivenSince : null;
            const pct = hasKm ? Math.min(100, Math.round((drivenSince / item.interval_km) * 100)) : 0;
            const barColor = pct >= 95 ? 'bg-red-500' : pct >= 80 ? 'bg-amber-500' : 'bg-emerald-500';

            return (
              <div key={item.id} className="rounded-lg border border-[#1E2632] bg-[#0F1318] p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-medium text-[#F1F5F9]">{item.title}</h3>
                    <p className="text-xs text-[#6E7B8B]">
                      Τελευταία: {item.last_done_date || '—'}
                      {item.last_done_km != null ? ` · ${formatNumber(item.last_done_km, 0)} km` : ''}
                      {item.notes ? ` · ${item.notes}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => markDoneNow(item)}
                      className="inline-flex items-center gap-1 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-medium text-emerald-300 hover:bg-emerald-500/20"
                    >
                      <CheckCircle2 className="h-3 w-3" /> Έγινε τώρα
                    </button>
                    <button
                      onClick={() => deleteMaint(item.id)}
                      className="rounded-md p-1 text-[#6E7B8B] hover:text-red-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
                {hasKm && (
                  <div className="mt-2.5">
                    <div className="mb-1 flex justify-between text-[11px]">
                      <span className="text-[#8B97A8]">
                        Διανύθηκαν {formatNumber(drivenSince, 0)} / {formatNumber(item.interval_km, 0)} km
                      </span>
                      <span className={`font-mono-num font-medium ${remainingKm <= 0 ? 'text-red-400' : 'text-[#E6EDF3]'}`}>
                        {remainingKm <= 0 ? `Υπέρβαση ${formatNumber(Math.abs(remainingKm), 0)} km` : `Απομένουν ${formatNumber(remainingKm, 0)} km`}
                      </span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-[#1B222C]">
                      <div className={`h-full rounded-full ${barColor}`} style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* CarPlay / Quick Snapshots History */}
      <div className="rounded-xl border border-[#242C38] bg-[#12161C] p-5">
        <div className="mb-3 flex items-center gap-2">
          <Camera className="h-4 w-4 text-amber-400" />
          <h2 className="text-sm font-semibold text-[#F1F5F9]">Ιστορικό Snapshots (CarPlay Connect / Manual)</h2>
        </div>
        {snapshots.length === 0 ? (
          <p className="py-4 text-xs text-[#6E7B8B]">Δεν υπάρχουν snapshots ακόμα.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#1E2632] text-[#6E7B8B]">
                  <th className="pb-2">Ώρα</th>
                  <th className="pb-2">Trigger</th>
                  <th className="pb-2">Οδόμετρο</th>
                  <th className="pb-2">Μπαταρία</th>
                  <th className="pb-2">Ψυκτικό</th>
                  <th className="pb-2">DTCs</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1A212C]">
                {snapshots.map((s) => (
                  <tr key={s.id}>
                    <td className="py-2 text-[#E6EDF3]">{formatDateTime(s.ts)}</td>
                    <td className="py-2">
                      <span className="rounded bg-[#1B222C] px-2 py-0.5 text-[10px] text-sky-300">
                        {s.trigger_event}
                      </span>
                    </td>
                    <td className="font-mono-num py-2 text-amber-400">
                      {s.odometer_km != null ? `${formatNumber(s.odometer_km, 1)} km` : '—'}
                    </td>
                    <td className="font-mono-num py-2 text-[#B4C0CE]">
                      {s.battery_v != null ? `${Number(s.battery_v).toFixed(2)}V` : '—'}
                    </td>
                    <td className="font-mono-num py-2 text-[#B4C0CE]">
                      {s.coolant_c != null ? `${Math.round(s.coolant_c)}°C` : '—'}
                    </td>
                    <td className="font-mono-num py-2 text-[#B4C0CE]">
                      {s.dtc_codes?.length ? s.dtc_codes.join(', ') : 'OK'}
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
