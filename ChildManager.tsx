"use client";
import React, { useState, useEffect, useCallback } from 'react';
import * as api from './api';
import type { Child } from './api';

const GENDERS = ['Male', 'Female', 'Other', 'Unknown'];

function genId(name: string) {
  return `child_${name.toLowerCase().replace(/\s+/g, '_')}_${Date.now()}`;
}

interface Props {
  onSelect: (child: Child) => void;
  selectedId?: string;
}

export const ChildManager: React.FC<Props> = ({ onSelect, selectedId }) => {
  const [children, setChildren] = useState<Child[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<Child | null>(null);
  const [form, setForm] = useState({ name: '', dob: '', gender: 'Unknown', guardian: '' });
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const data = await api.getChildren();
    setChildren(data);
  }, []);

  useEffect(() => { load(); }, [load]);

  const openNew = () => { setEditing(null); setForm({ name: '', dob: '', gender: 'Unknown', guardian: '' }); setShowForm(true); };
  const openEdit = (c: Child) => { setEditing(c); setForm({ name: c.name, dob: c.dob, gender: c.gender, guardian: c.guardian }); setShowForm(true); };

  const save = async () => {
    if (!form.name || !form.dob) return;
    setBusy(true);
    if (editing) {
      await api.updateChild(editing.id, form);
    } else {
      await api.createChild({ id: genId(form.name), ...form });
    }
    await load(); setShowForm(false); setBusy(false);
  };

  const remove = async (c: Child) => {
    if (!window.confirm(`Delete ${c.name}? This will remove all their vaccination records.`)) return;
    await api.deleteChild(c.id);
    await load();
  };

  const ageLabel = (dob: string) => {
    const days = Math.floor((Date.now() - new Date(dob).getTime()) / 86400000);
    if (days < 30) return `${days}d`;
    if (days < 365) return `${Math.floor(days / 30)}mo`;
    return `${Math.floor(days / 365)}y ${Math.floor((days % 365) / 30)}mo`;
  };

  return (
    <div>
      <div className="flex items-center justify-between mb-5">
        <div>
          <h2 className="text-lg font-bold text-white">Children</h2>
          <p className="text-xs text-slate-400">{children.length} registered</p>
        </div>
        <button onClick={openNew}
          className="flex items-center gap-1.5 px-3 py-1.5 bg-violet-600 hover:bg-violet-500 text-white text-xs font-bold rounded-lg transition">
          + Add Child
        </button>
      </div>

      <div className="space-y-2">
        {children.length === 0 && (
          <div className="text-center py-12 text-slate-500 text-sm">
            No children yet. Click <span className="text-violet-400 font-semibold">+ Add Child</span> to begin.
          </div>
        )}
        {children.map(c => (
          <div key={c.id}
            onClick={() => onSelect(c)}
            className={`group flex items-center justify-between p-3.5 rounded-xl border cursor-pointer transition-all
              ${selectedId === c.id
                ? 'bg-violet-600/20 border-violet-500 shadow-lg shadow-violet-900/20'
                : 'bg-slate-800/60 border-slate-700/50 hover:border-violet-500/50 hover:bg-slate-800'}`}>
            <div className="flex items-center gap-3">
              <div className={`w-9 h-9 rounded-full flex items-center justify-center text-sm font-black
                ${c.gender === 'Male' ? 'bg-blue-500/20 text-blue-400' : c.gender === 'Female' ? 'bg-pink-500/20 text-pink-400' : 'bg-slate-600/40 text-slate-400'}`}>
                {c.name.charAt(0).toUpperCase()}
              </div>
              <div>
                <p className="text-sm font-semibold text-white">{c.name}</p>
                <p className="text-xs text-slate-400">{c.gender} · Age {ageLabel(c.dob)}</p>
              </div>
            </div>
            <div className="flex items-center gap-1.5 opacity-0 group-hover:opacity-100 transition">
              <button onClick={e => { e.stopPropagation(); openEdit(c); }}
                className="p-1.5 text-slate-400 hover:text-violet-400 transition text-xs">✏️</button>
              <button onClick={e => { e.stopPropagation(); remove(c); }}
                className="p-1.5 text-slate-400 hover:text-rose-400 transition text-xs">🗑️</button>
            </div>
          </div>
        ))}
      </div>

      {showForm && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl p-6 w-full max-w-md shadow-2xl">
            <h3 className="text-base font-bold text-white mb-4">{editing ? 'Edit Child' : 'Add New Child'}</h3>
            <div className="space-y-3">
              {[
                { label: 'Full Name *', key: 'name', type: 'text', placeholder: 'e.g. Aarav Singh' },
                { label: 'Date of Birth *', key: 'dob', type: 'date', placeholder: '' },
                { label: "Guardian's Name", key: 'guardian', type: 'text', placeholder: 'e.g. Rajesh Singh' },
              ].map(f => (
                <div key={f.key}>
                  <label className="block text-xs text-slate-400 mb-1">{f.label}</label>
                  <input type={f.type} value={(form as any)[f.key]} placeholder={f.placeholder}
                    onChange={e => setForm(p => ({ ...p, [f.key]: e.target.value }))}
                    className="w-full bg-slate-800 border border-slate-600 rounded-lg px-3 py-2 text-sm text-white focus:border-violet-500 outline-none transition" />
                </div>
              ))}
              <div>
                <label className="block text-xs text-slate-400 mb-1">Gender</label>
                <select value={form.gender} onChange={e => setForm(p => ({ ...p, gender: e.target.value }))}
                  className="w-full bg-slate-800 border border-slate-600 rounded-lg px-3 py-2 text-sm text-white focus:border-violet-500 outline-none">
                  {GENDERS.map(g => <option key={g}>{g}</option>)}
                </select>
              </div>
            </div>
            <div className="flex gap-2 mt-5">
              <button onClick={() => setShowForm(false)} className="flex-1 py-2 text-sm text-slate-400 border border-slate-700 rounded-lg hover:border-slate-500 transition">Cancel</button>
              <button onClick={save} disabled={busy || !form.name || !form.dob}
                className="flex-1 py-2 text-sm font-bold text-white bg-violet-600 rounded-lg hover:bg-violet-500 disabled:opacity-50 transition">
                {busy ? 'Saving...' : editing ? 'Update' : 'Add Child'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
