import React, { useState } from 'react';
import { ChildManager } from './ChildManager';
import { VaccineDBManager } from './VaccineDBManager';
import { ScheduleDashboard } from './ScheduleDashboard';
import type { Child } from './api';

type Tab = 'children' | 'vaccines' | 'schedule';

const App = () => {
  const [tab, setTab] = useState<Tab>('children');
  const [selectedChild, setSelectedChild] = useState<Child | null>(null);

  const handleSelectChild = (child: Child) => {
    setSelectedChild(child);
    setTab('schedule');
  };

  const NAV = [
    { id: 'children' as Tab, icon: '👶', label: 'Children' },
    { id: 'vaccines' as Tab, icon: '💉', label: 'Vaccine DB' },
    { id: 'schedule' as Tab, icon: '📋', label: 'Schedule', disabled: !selectedChild },
  ];

  return (
    <div className="min-h-screen bg-slate-950 text-white flex flex-col" style={{ fontFamily: "'Inter', sans-serif" }}>
      {/* Top bar */}
      <header className="border-b border-slate-800/80 bg-slate-900/80 backdrop-blur-md sticky top-0 z-40">
        <div className="max-w-6xl mx-auto px-6 py-3 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-violet-500 to-indigo-600 flex items-center justify-center text-sm font-black shadow-lg shadow-violet-900/40">
              W
            </div>
            <div>
              <h1 className="text-sm font-black tracking-tight text-white">WombTo18</h1>
              <p className="text-[10px] text-slate-400 -mt-0.5">Immunization Scheduling Engine</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <div className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
            <span className="text-[10px] text-slate-400 font-mono">SQLite Active</span>
          </div>
        </div>
      </header>

      <div className="max-w-6xl mx-auto w-full flex flex-1 gap-0 px-4 py-6">
        {/* Sidebar */}
        <aside className="w-56 flex-shrink-0 mr-5">
          <nav className="space-y-1 sticky top-24">
            {NAV.map(n => (
              <button key={n.id} onClick={() => !n.disabled && setTab(n.id)}
                disabled={n.disabled}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-semibold transition-all
                  ${n.disabled ? 'opacity-30 cursor-not-allowed text-slate-500'
                  : tab === n.id
                    ? 'bg-violet-600 text-white shadow-lg shadow-violet-900/40'
                    : 'text-slate-400 hover:text-white hover:bg-slate-800'}`}>
                <span className="text-base">{n.icon}</span>
                {n.label}
                {n.id === 'schedule' && selectedChild && (
                  <span className="ml-auto text-[10px] bg-white/10 px-1.5 py-0.5 rounded-full truncate max-w-[60px]">
                    {selectedChild.name.split(' ')[0]}
                  </span>
                )}
              </button>
            ))}

            {selectedChild && (
              <div className="mt-4 p-3 bg-slate-800/60 border border-slate-700/50 rounded-xl">
                <p className="text-[9px] font-black uppercase tracking-widest text-slate-500 mb-1">Active Child</p>
                <p className="text-xs font-bold text-violet-300">{selectedChild.name}</p>
                <p className="text-[10px] text-slate-500">{selectedChild.gender}</p>
                <button onClick={() => { setSelectedChild(null); setTab('children'); }}
                  className="mt-2 text-[9px] text-rose-400 hover:text-rose-300 transition font-bold">
                  × Deselect
                </button>
              </div>
            )}

            {/* Info box */}
            <div className="mt-6 p-3 bg-gradient-to-br from-violet-900/30 to-indigo-900/20 border border-violet-700/30 rounded-xl">
              <p className="text-[9px] font-black uppercase tracking-widest text-violet-400 mb-1">How it works</p>
              <p className="text-[10px] text-slate-400 leading-relaxed">
                Add children → select one → view their dynamic schedule. Administer, defer, or mark vaccines missed with automatic cascading reflow.
              </p>
            </div>
          </nav>
        </aside>

        {/* Main Content */}
        <main className="flex-1 min-w-0 bg-slate-900/50 border border-slate-800/60 rounded-2xl p-6 shadow-xl">
          {tab === 'children' && (
            <ChildManager onSelect={handleSelectChild} selectedId={selectedChild?.id} />
          )}
          {tab === 'vaccines' && (
            <VaccineDBManager />
          )}
          {tab === 'schedule' && selectedChild && (
            <ScheduleDashboard child={selectedChild} />
          )}
          {tab === 'schedule' && !selectedChild && (
            <div className="flex flex-col items-center justify-center h-64 text-center">
              <div className="text-4xl mb-3">👈</div>
              <p className="text-slate-400 text-sm">Select a child from the Children tab to view their schedule.</p>
            </div>
          )}
        </main>
      </div>
    </div>
  );
};

export default App;
