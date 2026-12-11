import React, { useEffect, useState } from 'react';
import { ShieldAlert, CheckCircle2 } from 'lucide-react';
import { apiGet, apiPost, formatDateTime } from '../api.js';

export default function DiagnosticsView({ onDataChanged }) {
  const [dtcs, setDtcs] = useState([]);

  const load = async () => {
    setDtcs(await apiGet('/api/v1/dtc'));
  };

  useEffect(() => {
    load().catch(console.error);
  }, []);

  const clearDtc = async (id) => {
    await apiPost(`/api/v1/dtc/${id}/clear`, {});
    await load();
    onDataChanged?.();
  };

  const active = dtcs.filter((d) => d.status === 'active');
  const cleared = dtcs.filter((d) => d.status !== 'active');

  return (
    <div className="space-y-5">
      <div className="rounded-xl border border-[#242C38] bg-[#12161C] p-5">
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 text-amber-400" />
            <h2 className="text-sm font-semibold text-[#F1F5F9]">Ενεργοί Κωδικοί Βλάβης (DTC)</h2>
          </div>
          <span className="text-xs text-[#8B97A8]">{active.length} ενεργοί</span>
        </div>

        {active.length === 0 ? (
          <div className="flex items-center gap-3 rounded-lg border border-emerald-500/25 bg-emerald-500/10 p-4 text-sm text-emerald-300">
            <CheckCircle2 className="h-5 w-5 shrink-0" />
            <span>Καμία ενεργή βλάβη! Όλα τα συστήματα του κινητήρα φαίνονται καθαρά.</span>
          </div>
        ) : (
          <div className="space-y-2.5">
            {active.map((d) => (
              <div
                key={d.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-500/35 bg-red-500/10 p-3.5"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono-num rounded bg-red-500/20 px-2 py-0.5 text-sm font-bold text-red-300">
                      {d.code}
                    </span>
                    <span className="text-sm font-medium text-[#F1F5F9]">{d.description}</span>
                  </div>
                  <p className="mt-1 text-xs text-red-200/70">
                    Πρώτη εμφάνιση: {formatDateTime(d.first_seen_at)} · Τελευταία: {formatDateTime(d.last_seen_at)}
                  </p>
                </div>
                <button
                  onClick={() => clearDtc(d.id)}
                  className="rounded-lg border border-red-400/40 bg-[#0F1318] px-3 py-1.5 text-xs font-medium text-red-200 hover:bg-red-500/20"
                >
                  Σήμανση ως διαγραμμένο
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {cleared.length > 0 && (
        <div className="rounded-xl border border-[#242C38] bg-[#12161C] p-5">
          <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-[#8B97A8]">
            Ιστορικό Διαγραμμένων Κωδικών
          </h3>
          <div className="space-y-2">
            {cleared.map((d) => (
              <div
                key={d.id}
                className="flex items-center justify-between rounded-lg border border-[#1E2632] bg-[#0F1318] px-3.5 py-2.5 text-xs"
              >
                <div>
                  <span className="font-mono-num mr-2 font-semibold text-[#8B97A8]">{d.code}</span>
                  <span className="text-[#B4C0CE]">{d.description}</span>
                </div>
                <span className="text-[#6E7B8B]">Cleared: {formatDateTime(d.cleared_at)}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
