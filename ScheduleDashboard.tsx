"use client";
import React, { useState, useEffect, useCallback } from 'react';
import * as api from './api';
import type { Child, ScheduleNode } from './api';

// ─────────────────────────────────────────────────────────────
// DISPLAY STATE — 7 possible visual states
// ─────────────────────────────────────────────────────────────
type DS = 'SCHEDULED' | 'GIVEN' | 'CATCHUP' | 'EXPIRED' | 'PERM_MISSED' | 'MISSED' | 'SKIPPED';

const STYLE: Record<DS, { bar: string; badge: string; row: string; label: string; icon: string }> = {
  GIVEN:       { bar: 'bg-emerald-500',  badge: 'bg-emerald-500/20 text-emerald-400', row: 'bg-emerald-950/30 border-emerald-800/40',   label: 'Administered',       icon: '✅' },
  SCHEDULED:   { bar: 'bg-violet-500',   badge: 'bg-violet-500/20 text-violet-400',   row: 'bg-slate-800/50 border-slate-700/40',        label: 'Scheduled',          icon: '📅' },
  CATCHUP:     { bar: 'bg-amber-400',    badge: 'bg-amber-400/20 text-amber-300',      row: 'bg-amber-950/30 border-amber-700/40',        label: 'Catch-up Needed',    icon: '⚠️' },
  PERM_MISSED: { bar: 'bg-rose-700',     badge: 'bg-rose-800/40 text-rose-400',        row: 'bg-rose-950/30 border-rose-800/40',          label: 'Permanently Missed', icon: '❌' },
  MISSED:      { bar: 'bg-rose-500',     badge: 'bg-rose-500/20 text-rose-400',        row: 'bg-rose-950/20 border-rose-700/30',          label: 'Missed',             icon: '🚫' },
  EXPIRED:     { bar: 'bg-slate-600',    badge: 'bg-slate-700/60 text-slate-400',      row: 'bg-slate-900/50 border-slate-700/20',        label: 'Expired',            icon: '💀' },
  SKIPPED:     { bar: 'bg-indigo-700',   badge: 'bg-indigo-900/40 text-indigo-400',    row: 'bg-indigo-950/20 border-indigo-800/30',      label: 'Window Passed',      icon: '⏭️' },
};

/**
 * DISPLAY STATE RESOLVER
 *
 * Priority order:
 * 1. GIVEN → always Administered
 * 2. drift_reason='DEPENDENCY_MISSED' → Permanently Missed (strict chain broken)
 * 3. state='MISSED' (manual) → Missed
 * 4. age > catchup_max_days → Expired (age limit exceeded, no catchup possible)
 * 5. past calculated_end:
 *    - Strict dependency type → CATCHUP (needs urgent action)
 *    - Flexible → SKIPPED (window passed, but can still give if desired)
 * 6. otherwise → SCHEDULED
 */
function resolveDisplay(node: ScheduleNode, dobStr: string): DS {
  if (node.state === 'GIVEN') return 'GIVEN';

  if (node.state === 'MISSED') {
    if (node.drift_reason === 'EXPIRED_DUE_TO_CASCADE_DELAY' || node.drift_reason === 'PERMANENTLY_MISSED_WINDOW_EXCEEDED') return 'EXPIRED';
    return node.drift_reason === 'DEPENDENCY_MISSED' ? 'PERM_MISSED' : 'MISSED';
  }

  const now = Date.now();
  const ageInDays = (now - new Date(dobStr).getTime()) / 86_400_000;

  // Age exceeded the absolute maximum window → expired, can no longer give
  if (ageInDays > node.max_age_days) return 'EXPIRED';

  const windowEnd = new Date(node.calculated_end).getTime();
  if (now > windowEnd) {
    // Past the recommended window — catchup vs skipped depends on dependency type
    return node.dependency_type === 'Strict' ? 'CATCHUP' : 'SKIPPED';
  }

  return 'SCHEDULED';
}

function addDays(d: string, days: number): string {
  const dt = new Date(d);
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().split('T')[0];
}

function fmt(d?: string) {
  if (!d) return '—';
  return new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

function drift(node: ScheduleNode) {
  if (!node.original_start || !node.calculated_start) return 0;
  return Math.round((new Date(node.calculated_start).getTime() - new Date(node.original_start).getTime()) / 86_400_000);
}

// ─────────────────────────────────────────────────────────────
interface Props { child: Child; }

export const ScheduleDashboard: React.FC<Props> = ({ child }) => {
  const [schedule, setSchedule] = useState<ScheduleNode[]>([]);
  const [loading, setLoading] = useState(true);
  const [dates, setDates] = useState<Record<string, string>>({});
  const [filter, setFilter] = useState<'all' | DS>('all');
  const [busy, setBusy] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const data = await api.getSchedule(child.id);
    setSchedule(data);
    setLoading(false);
  }, [child.id]);

  useEffect(() => { load(); }, [load]);

  const act = async (nodeId: string, action: 'GIVEN' | 'MISSED' | 'DEFER') => {
    setBusy(nodeId + action);
    const date = dates[nodeId] || new Date().toISOString().split('T')[0];
    const res = await api.recordAction(child.id, nodeId, date, action);
    if (res.success) { 
      setSchedule(res.schedule); 
      setDates({}); 
    } else if ((res as any).error) {
      alert((res as any).error);
    }
    setBusy(null);
  };

  const doReset = async () => {
    if (!window.confirm('Reset all vaccination records for this child?')) return;
    setBusy('reset');
    const res = await api.resetSchedule(child.id);
    if (res.success) { setSchedule(res.schedule); setDates({}); }
    setBusy(null);
  };

  // Enrich
  const enriched = schedule.map(n => ({ ...n, ds: resolveDisplay(n, child.dob) }));

  // Stats
  const counts = enriched.reduce((acc, n) => {
    acc[n.ds] = (acc[n.ds] || 0) + 1; return acc;
  }, {} as Record<string, number>);

  const alerts = enriched.filter(n => n.ds === 'CATCHUP' || n.ds === 'PERM_MISSED');

  const ageInDays = Math.floor((Date.now() - new Date(child.dob).getTime()) / 86_400_000);
  const ageLabel = ageInDays < 30
    ? `${ageInDays} days old`
    : ageInDays < 365
      ? `${Math.floor(ageInDays / 30)} months old`
      : `${Math.floor(ageInDays / 365)}y ${Math.floor((ageInDays % 365) / 30)}mo old`;

  const FILTERS: Array<{ k: 'all' | DS; label: string }> = [
    { k: 'all', label: `All (${enriched.length})` },
    { k: 'SCHEDULED', label: `Upcoming (${counts.SCHEDULED || 0})` },
    { k: 'CATCHUP', label: `Catch-up (${counts.CATCHUP || 0})` },
    { k: 'GIVEN', label: `Given (${counts.GIVEN || 0})` },
    { k: 'MISSED', label: `Missed (${counts.MISSED || 0})` },
    { k: 'PERM_MISSED', label: `Perm. Missed (${counts.PERM_MISSED || 0})` },
    { k: 'EXPIRED', label: `Expired (${counts.EXPIRED || 0})` },
    { k: 'SKIPPED', label: `Skipped (${counts.SKIPPED || 0})` },
  ];

  const visible = filter === 'all' ? enriched : enriched.filter(n => n.ds === filter);

  // Group by series
  const grouped = visible.reduce((acc, n) => {
    const k = n.series_id || 'other';
    if (!acc[k]) acc[k] = [];
    acc[k].push(n);
    return acc;
  }, {} as Record<string, typeof enriched>);

  if (loading) return (
    <div className="flex items-center justify-center h-64">
      <div className="text-center">
        <div className="w-8 h-8 border-2 border-violet-500 border-t-transparent rounded-full animate-spin mx-auto mb-3" />
        <p className="text-xs text-slate-400 font-mono">Recalculating schedule...</p>
      </div>
    </div>
  );

  return (
    <div>
      {/* ── Header ── */}
      <div className="flex items-start justify-between mb-5">
        <div>
          <h2 className="text-xl font-black text-white tracking-tight">{child.name}</h2>
          <p className="text-xs text-slate-400 mt-0.5">
            {ageLabel} · DOB: {fmt(child.dob)} · {child.gender}
          </p>
          {child.guardian && <p className="text-xs text-slate-500">Guardian: {child.guardian}</p>}
        </div>
        <button onClick={doReset} disabled={busy === 'reset'}
          className="px-3 py-1.5 text-xs font-bold text-rose-400 border border-rose-800/50 rounded-lg hover:bg-rose-950/50 transition disabled:opacity-40">
          {busy === 'reset' ? '↺ Resetting...' : '↺ Reset Schedule'}
        </button>
      </div>

      {/* ── Stats Grid ── */}
      <div className="grid grid-cols-4 gap-2 mb-5">
        {[
          { label: 'Upcoming',    val: counts.SCHEDULED || 0,    color: 'text-violet-400',  bg: 'bg-violet-900/20' },
          { label: 'Given',       val: counts.GIVEN || 0,         color: 'text-emerald-400', bg: 'bg-emerald-900/20' },
          { label: 'Catch-up ⚠️', val: counts.CATCHUP || 0,      color: 'text-amber-400',   bg: 'bg-amber-900/20' },
          { label: 'Perm. Missed',val: counts.PERM_MISSED || 0,  color: 'text-rose-400',    bg: 'bg-rose-900/20' },
        ].map(s => (
          <div key={s.label} className={`${s.bg} border border-slate-700/40 rounded-xl p-3 text-center`}>
            <p className={`text-2xl font-black ${s.color}`}>{s.val}</p>
            <p className="text-[10px] text-slate-500 mt-0.5 leading-tight">{s.label}</p>
          </div>
        ))}
      </div>

      {/* ── Alert Banner ── */}
      {alerts.length > 0 && (
        <div className="mb-4 p-3.5 bg-amber-950/40 border border-amber-700/40 rounded-xl">
          <p className="text-xs font-black text-amber-400 mb-2 uppercase tracking-wider">
            ⚠️ Action Required — {alerts.length} vaccine{alerts.length > 1 ? 's' : ''}
          </p>
          <div className="space-y-1">
            {alerts.map(a => (
              <div key={a.id} className="flex items-center justify-between text-xs">
                <span className="text-slate-300">{a.name}</span>
                <span className={a.ds === 'CATCHUP' ? 'text-amber-400 font-bold' : 'text-rose-400 font-bold'}>
                  {a.ds === 'CATCHUP' ? '🔴 Catch-up overdue' : '💀 Permanently missed – chain broken'}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ── Filter Pills ── */}
      <div className="flex gap-1.5 mb-4 overflow-x-auto pb-1 scrollbar-none">
        {FILTERS.map(f => (
          <button key={f.k} onClick={() => setFilter(f.k)}
            className={`flex-shrink-0 px-3 py-1 text-[11px] font-bold rounded-full transition
              ${filter === f.k
                ? 'bg-violet-600 text-white shadow-md shadow-violet-900/40'
                : 'bg-slate-800 text-slate-400 hover:bg-slate-700'}`}>
            {f.label}
          </button>
        ))}
      </div>

      {/* ── Grouped Schedule ── */}
      <div className="space-y-5 max-h-[55vh] overflow-y-auto pr-1">
        {Object.entries(grouped).map(([seriesId, nodes]) => (
          <div key={seriesId}>
            {/* Series header */}
            <div className="flex items-center gap-2 mb-2">
              <span className="text-[10px] font-black uppercase tracking-widest text-slate-500">{seriesId}</span>
              <div className="flex-1 h-px bg-slate-800" />
              <span className="text-[10px] text-slate-600">{nodes.length} dose{nodes.length > 1 ? 's' : ''}</span>
            </div>

            <div className="space-y-1.5">
              {nodes.map((node, i) => {
                const st = STYLE[node.ds];
                const isExpanded = expandedId === node.id;
                const canAct = !['GIVEN', 'PERM_MISSED', 'EXPIRED'].includes(node.ds);
                const d = drift(node);
                const isBusy = (a: string) => busy === node.id + a;

                return (
                  <React.Fragment key={node.id}>
                    {/* Visual Gap/Connector between doses in a series */}
                    {i > 0 && node.min_interval_days > 0 && (
                      <div className="flex items-center gap-3 px-8 -my-1">
                        <div className="w-1.5 h-6 bg-slate-800 border-x border-slate-700/50" />
                        <span className="text-[10px] font-mono text-slate-500 bg-slate-900/80 px-2 py-0.5 rounded-full border border-slate-800 flex items-center gap-1.5 shadow-sm">
                          <span className="text-violet-500/70">⏱</span> Mandatory interval: <b className="text-slate-400">{node.min_interval_days} days</b>
                        </span>
                      </div>
                    )}

                    <div className={`relative group border rounded-2xl overflow-hidden transition-all duration-300 ${st.row} ${isExpanded ? 'ring-1 ring-violet-500/30' : 'hover:border-slate-600'}`}>
                      <div className={`h-0.5 ${st.bar}`} />
                      
                      {/* Main row */}
                      <div className="flex items-center gap-3 px-3.5 py-2.5 cursor-pointer"
                        onClick={() => setExpandedId(isExpanded ? null : node.id)}>
                        <span className="text-base flex-shrink-0">{st.icon}</span>

                        <div className="flex-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-sm font-bold text-white">{node.name}</span>
                            <span className={`text-[9px] font-black uppercase px-1.5 py-0.5 rounded-full ${st.badge}`}>
                              {st.label}
                            </span>
                            {node.priority === 'High' && (
                              <span className="text-[9px] px-1 py-0.5 bg-rose-500/10 text-rose-400 rounded font-bold">HIGH</span>
                            )}
                            {d > 0 && (
                              <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-orange-900/40 text-orange-400 font-bold">
                                +{d}d shifted
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-slate-500 mt-0.5">
                            Window: {fmt(node.calculated_start)} → {fmt(node.calculated_end)}
                            {node.actual_date && <span className="text-emerald-400 ml-2">· Given {fmt(node.actual_date)}</span>}
                          </p>
                        </div>

                        {canAct && (
                          <div className="flex items-center gap-1 flex-shrink-0" onClick={e => e.stopPropagation()}>
                            <button onClick={() => act(node.id, 'GIVEN')} disabled={!!busy}
                              className="px-2.5 py-1 text-[10px] font-bold bg-emerald-700 text-white rounded-lg hover:bg-emerald-600">
                              {isBusy('GIVEN') ? '...' : '✓ Given'}
                            </button>
                            <button onClick={() => act(node.id, 'DEFER')} disabled={!!busy}
                              className="px-2 py-1 text-[10px] font-bold bg-slate-700 text-slate-300 rounded-lg hover:bg-slate-600">
                              {isBusy('DEFER') ? '...' : '+7d'}
                            </button>
                            <button onClick={() => act(node.id, 'MISSED')} disabled={!!busy}
                              className="px-2 py-1 text-[10px] font-bold bg-rose-900/60 text-rose-400 rounded-lg hover:bg-rose-800/60">
                              {isBusy('MISSED') ? '...' : 'Miss'}
                            </button>
                          </div>
                        )}
                      </div>

                      {isExpanded && (
                        <div className="px-4 pb-3 pt-0 border-t border-slate-800/60">
                         <div className="grid grid-cols-2 gap-x-6 gap-y-1 mt-2 text-[11px] text-slate-400">
                            <span>Window Duration: <b className="text-slate-300">{node.max_interval_days} days</b></span>
                            <span>Absolute Limit: <b className="text-rose-400">{fmt(addDays(child.dob, node.max_age_days))}</b></span>
                            <span>Priority: <b className="text-slate-300">{node.priority}</b></span>
                            <span>Original Target: <b className="text-slate-300">{fmt(node.original_start)}</b></span>
                          </div>
                          {node.drift_reason && !['DEPENDENCY_MISSED', 'MANUAL_MISSED'].includes(node.drift_reason) && (
                            <p className="mt-2 text-[11px] text-orange-400/80 italic">⟳ {node.drift_reason}</p>
                          )}
                          {node.drift_reason === 'DEPENDENCY_MISSED' && (
                            <p className="mt-2 text-[11px] text-rose-400 font-bold">❌ Auto-missed: parent dose missed.</p>
                          )}
                          {node.ds === 'EXPIRED' && (
                            <p className="mt-2 text-[11px] text-slate-400 italic">* Age limit exceeded ({node.max_age_days}d).</p>
                          )}
                          {node.ds === 'SKIPPED' && (
                            <p className="mt-2 text-[11px] text-indigo-400 italic">⏭ Window passed but flexible.</p>
                          )}
                          
                          {canAct && (
                            <div className="mt-3 pt-2 border-t border-slate-800/50 space-y-2">
                               <div className="flex items-center justify-between">
                                  <span className="text-[10px] text-slate-500 uppercase font-bold tracking-tight">Select Administration Date</span>
                                  <span className="text-[9px] text-slate-600 font-mono">Interval: {fmt(node.calculated_start)} — {fmt(node.calculated_end)}</span>
                               </div>
                               <input type="date" value={dates[node.id] || ''}
                                 onChange={e => setDates(p => ({ ...p, [node.id]: e.target.value }))}
                                 className={`text-[11px] bg-slate-800 border ${
                                   (dates[node.id] && (dates[node.id] < node.calculated_start || dates[node.id] > node.calculated_end))
                                     ? 'border-rose-500 ring-1 ring-rose-500/50' : 'border-slate-700'
                                 } rounded-lg px-2.5 py-1.5 text-white outline-none w-full`} />
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </React.Fragment>
                );
              })}
            </div>
          </div>
        ))}

        {visible.length === 0 && (
          <div className="text-center py-12 text-slate-500 text-sm">
            No vaccines in this category.
          </div>
        )}
      </div>

      {/* ── Legend ── */}
      <div className="mt-4 pt-3 border-t border-slate-800/50">
        <p className="text-[10px] font-black uppercase tracking-widest text-slate-600 mb-2">State Legend</p>
        <div className="flex flex-wrap gap-2">
          {(Object.entries(STYLE) as [DS, typeof STYLE[DS]][]).map(([k, v]) => (
            <span key={k} className={`text-[9px] font-bold px-2 py-0.5 rounded-full ${v.badge}`}>
              {v.icon} {v.label}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
};
