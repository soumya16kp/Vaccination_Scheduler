"use client";
import React, { useState, useEffect, useCallback } from 'react';
import * as api from './api';
import type { VaccineDef } from './api';

const PRIORITIES = ['High', 'Medium', 'Optional'];
const DEP_TYPES = ['Strict', 'Flexible'];

const emptyForm = (): Partial<VaccineDef> => ({
  id: '', name: '', series_id: '', dose_order: 1,
  min_age_days: 0, max_age_days: 30, max_interval_days: 14,
  min_interval_days: 0, priority: 'High', catch_up_eligible: 1,
  dependency_type: 'Strict', notes: ''
});

const PRIORITY_COLOR: Record<string, string> = {
  High: 'bg-rose-500/20 text-rose-400',
  Medium: 'bg-amber-500/20 text-amber-400',
  Optional: 'bg-slate-500/20 text-slate-400',
};

export const VaccineDBManager: React.FC = () => {
  const [vaccines, setVaccines] = useState<VaccineDef[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<VaccineDef | null>(null);
  const [form, setForm] = useState<Partial<VaccineDef>>(emptyForm());
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState('');

  const load = useCallback(async () => {
    const data = await api.getVaccines();
    setVaccines(data);
  }, []);

  useEffect(() => { load(); }, [load]);

  const openNew = () => { setEditing(null); setForm(emptyForm()); setShowForm(true); };
  const openEdit = (v: VaccineDef) => { setEditing(v); setForm({ ...v }); setShowForm(true); };

  const save = async () => {
    if (!form.name || !form.id) return;
    setBusy(true);
    if (editing) {
      await api.updateVaccine(editing.id, form);
    } else {
      await api.createVaccine(form as VaccineDef);
    }
    await load(); setShowForm(false); setBusy(false);
  };

  const remove = async (v: VaccineDef) => {
    if (!window.confirm(`Delete "${v.name}"? This will remove it from all children's schedules.`)) return;
    await api.deleteVaccine(v.id);
    await load();
  };

  const N = (k: keyof VaccineDef) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm(p => ({ ...p, [k]: Number(e.target.value) }));
  const S = (k: keyof VaccineDef) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setForm(p => ({ ...p, [k]: e.target.value }));

  const filtered = vaccines.filter(v =>
    v.name.toLowerCase().includes(search.toLowerCase()) ||
    v.series_id.toLowerCase().includes(search.toLowerCase())
  );

  // Group by series
  const grouped = filtered.reduce((acc, v) => {
    const k = v.series_id || 'other';
    if (!acc[k]) acc[k] = [];
    acc[k].push(v);
    return acc;
  }, {} as Record<string, VaccineDef[]>);

  return (
    <div>
      <div className="flex items-center justify-between mb-5">
        <div>
          <h2 className="text-lg font-bold text-white">Vaccine Database</h2>
          <p className="text-xs text-slate-400">{vaccines.length} definitions</p>
        </div>
        <button onClick={openNew}
          className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold rounded-lg transition">
          + New Vaccine
        </button>
      </div>

      <input value={search} onChange={e => setSearch(e.target.value)}
        placeholder="Search vaccines..."
        className="w-full mb-4 bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-violet-500 outline-none transition" />

      <div className="space-y-4 max-h-[60vh] overflow-y-auto pr-1">
        {Object.entries(grouped).map(([series, vaxes]) => (
          <div key={series}>
            <p className="text-[10px] font-black uppercase tracking-widest text-slate-500 mb-1.5 px-1">{series}</p>
            <div className="space-y-1.5">
              {vaxes.map(v => (
                <div key={v.id} className="group flex items-center justify-between bg-slate-800/70 border border-slate-700/50 rounded-xl px-3 py-2.5 hover:border-slate-600 transition">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-white truncate">{v.name}</span>
                      <span className={`text-[9px] font-black uppercase px-1.5 py-0.5 rounded-full ${PRIORITY_COLOR[v.priority] || PRIORITY_COLOR.Medium}`}>
                        {v.priority}
                      </span>
                      <span className="text-[9px] text-slate-500 font-mono">D{v.dose_order}</span>
                    </div>
                    <p className="text-[10px] text-slate-500 mt-0.5">
                      Age {v.min_age_days}–{v.max_age_days}d · Gap {v.min_interval_days}d · Window {v.max_interval_days}d
                    </p>
                  </div>
                  <div className="flex gap-1 opacity-0 group-hover:opacity-100 transition ml-2">
                    <button onClick={() => openEdit(v)} className="p-1.5 text-xs text-slate-400 hover:text-violet-400">✏️</button>
                    <button onClick={() => remove(v)} className="p-1.5 text-xs text-slate-400 hover:text-rose-400">🗑️</button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>

      {showForm && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-sm flex items-center justify-center z-50 p-4 overflow-y-auto">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl p-6 w-full max-w-lg shadow-2xl my-4">
            <h3 className="text-base font-bold text-white mb-4">{editing ? 'Edit Vaccine' : 'Add Vaccine'}</h3>
            <div className="grid grid-cols-2 gap-3">
              {[
                { label: 'ID *', k: 'id', type: 'text' },
                { label: 'Name *', k: 'name', type: 'text' },
                { label: 'Series ID', k: 'series_id', type: 'text' },
                { label: 'Dose Order', k: 'dose_order', type: 'number' },
                { label: 'Min Age (days)', k: 'min_age_days', type: 'number' },
                { label: 'Max Age (days)', k: 'max_age_days', type: 'number' },
                { label: 'Max Interval (days)', k: 'max_interval_days', type: 'number' },
                { label: 'Min Interval (days)', k: 'min_interval_days', type: 'number' },
              ].map(f => (
                <div key={f.k}>
                  <label className="block text-[10px] text-slate-400 mb-1">{f.label}</label>
                  <input type={f.type} value={(form as any)[f.k] ?? ''}
                    disabled={f.k === 'id' && !!editing}
                    onChange={f.type === 'number' ? N(f.k as keyof VaccineDef) : S(f.k as keyof VaccineDef)}
                    className="w-full bg-slate-800 border border-slate-600 rounded-lg px-2.5 py-1.5 text-sm text-white focus:border-violet-500 outline-none disabled:opacity-50 transition" />
                </div>
              ))}
              <div>
                <label className="block text-[10px] text-slate-400 mb-1">Priority</label>
                <select value={form.priority || 'High'} onChange={S('priority')}
                  className="w-full bg-slate-800 border border-slate-600 rounded-lg px-2.5 py-1.5 text-sm text-white focus:border-violet-500 outline-none">
                  {PRIORITIES.map(p => <option key={p}>{p}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-[10px] text-slate-400 mb-1">Dependency Type</label>
                <select value={form.dependency_type || 'Strict'} onChange={S('dependency_type')}
                  className="w-full bg-slate-800 border border-slate-600 rounded-lg px-2.5 py-1.5 text-sm text-white focus:border-violet-500 outline-none">
                  {DEP_TYPES.map(d => <option key={d}>{d}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-[10px] text-slate-400 mb-1">Catch-up Eligible</label>
                <select value={form.catch_up_eligible ?? 1}
                  onChange={e => setForm(p => ({ ...p, catch_up_eligible: Number(e.target.value) }))}
                  className="w-full bg-slate-800 border border-slate-600 rounded-lg px-2.5 py-1.5 text-sm text-white focus:border-violet-500 outline-none">
                  <option value={1}>Yes</option>
                  <option value={0}>No</option>
                </select>
              </div>
            </div>
            <div className="mt-3">
              <label className="block text-[10px] text-slate-400 mb-1">Notes</label>
              <textarea value={form.notes || ''} onChange={e => setForm(p => ({ ...p, notes: e.target.value }))} rows={2}
                className="w-full bg-slate-800 border border-slate-600 rounded-lg px-2.5 py-1.5 text-sm text-white focus:border-violet-500 outline-none resize-none transition" />
            </div>
            <div className="flex gap-2 mt-4">
              <button onClick={() => setShowForm(false)} className="flex-1 py-2 text-sm text-slate-400 border border-slate-700 rounded-lg hover:border-slate-500 transition">Cancel</button>
              <button onClick={save} disabled={busy || !form.name || !form.id}
                className="flex-1 py-2 text-sm font-bold bg-emerald-600 text-white rounded-lg hover:bg-emerald-500 disabled:opacity-50 transition">
                {busy ? 'Saving...' : editing ? 'Update' : 'Add Vaccine'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
