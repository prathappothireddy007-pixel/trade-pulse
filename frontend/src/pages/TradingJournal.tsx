import React, { useEffect, useState } from 'react';
import { BookOpen, Download, Plus, Save } from 'lucide-react';
import { apiRequest, downloadWithAuth } from '../services/api';

export const TradingJournal: React.FC = () => {
  const [entries, setEntries] = useState<any[]>([]);
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<any>(null);
  const [comments, setComments] = useState('');
  const [mistakes, setMistakes] = useState('');
  const [lessons, setLessons] = useState('');

  const load = async (q = '') => {
    const res = await apiRequest(`/api/portfolio/journal${q ? `?q=${encodeURIComponent(q)}` : ''}`);
    setEntries(res);
  };

  useEffect(() => {
    load().catch(() => {});
  }, []);

  const saveEdit = async () => {
    if (!editing) return;
    await apiRequest(`/api/portfolio/journal/${editing.id}`, {
      method: 'PUT',
      body: JSON.stringify({
        user_comments: comments,
        mistakes,
        lessons_learned: lessons,
        tags: editing.tags || [],
      }),
    });
    setEditing(null);
    await load(search);
  };

  const addManualNote = async () => {
    await apiRequest('/api/portfolio/journal', {
      method: 'POST',
      body: JSON.stringify({
        trading_symbol: 'NIFTY 50',
        strategy_name: 'Manual Review',
        entry_price: 24300,
        pnl: 0,
        entry_reason: 'Session observation',
        user_comments: 'Logged manual market note.',
        tags: ['REVIEW'],
      }),
    });
    await load(search);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-terminal-fg flex items-center gap-2">
            <BookOpen className="w-5 h-5 text-blue-500" /> Trading Journal
          </h1>
          <p className="text-xs text-terminal-muted">
            Closed trades are logged automatically with entry/exit reasoning and risk context. Annotate mistakes and lessons learned.
          </p>
        </div>
        <div className="flex flex-wrap gap-2 text-xs">
          <input
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              load(e.target.value).catch(() => {});
            }}
            placeholder="Filter journal..."
            className="px-3 py-1.5 rounded-lg bg-terminal-surface border border-terminal-border text-terminal-fg"
          />
          <button onClick={addManualNote} className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-blue-600 text-white font-semibold">
            <Plus className="w-3.5 h-3.5" /> Add Note
          </button>
          <button
            onClick={() => downloadWithAuth('/api/portfolio/journal/export/csv', 'trading_journal.csv')}
            className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-terminal-card border border-terminal-border text-terminal-fg"
          >
            <Download className="w-3.5 h-3.5" /> CSV
          </button>
        </div>
      </div>

      <div className="space-y-3 overflow-x-auto">
        {entries.length === 0 ? (
          <div className="p-6 rounded-xl bg-terminal-surface border border-terminal-border text-center text-xs text-terminal-muted">
            No journal entries yet. Close a paper trade or click Add Note to create an entry.
          </div>
        ) : (
          entries.map((e) => (
            <div key={e.id} className="p-4 rounded-xl bg-terminal-surface border border-terminal-border space-y-2 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-bold text-terminal-fg text-sm">{e.trading_symbol}</span>
                  <span className="px-2 py-0.5 rounded bg-terminal-card border border-terminal-border text-terminal-muted">{e.strategy_name}</span>
                  <span className="text-terminal-muted">{e.trade_date}</span>
                </div>
                <div className="flex items-center gap-3">
                  <span className={`font-mono font-bold ${e.pnl >= 0 ? 'text-emerald-500' : 'text-red-500'}`}>
                    P&L: ₹{e.pnl}
                  </span>
                  <button
                    onClick={() => {
                      setEditing(e);
                      setComments(e.user_comments || '');
                      setMistakes(e.mistakes || '');
                      setLessons(e.lessons_learned || '');
                    }}
                    className="px-2.5 py-1 rounded bg-terminal-card border border-terminal-border text-blue-500"
                  >
                    Edit Reflection
                  </button>
                </div>
              </div>
              <div className="grid md:grid-cols-2 gap-2 text-terminal-fg">
                <div><strong className="text-terminal-muted">Entry Reason:</strong> {e.entry_reason || '-'}</div>
                <div><strong className="text-terminal-muted">Exit Reason:</strong> {e.exit_reason || '-'}</div>
                <div><strong className="text-terminal-muted">Comments:</strong> {e.user_comments || '-'}</div>
                <div><strong className="text-terminal-muted">Lessons:</strong> {e.lessons_learned || '-'}</div>
              </div>
            </div>
          ))
        )}
      </div>

      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-lg rounded-xl bg-terminal-surface border border-terminal-border p-4 space-y-3 text-xs">
            <h3 className="text-sm font-bold text-terminal-fg">Edit Journal: {editing.trading_symbol}</h3>
            <div>
              <label className="text-terminal-muted block mb-1">Trader Comments</label>
              <textarea value={comments} onChange={(e) => setComments(e.target.value)} rows={2} className="w-full p-2 rounded bg-terminal-bg border border-terminal-border text-terminal-fg" />
            </div>
            <div>
              <label className="text-terminal-muted block mb-1">Mistakes Observed</label>
              <textarea value={mistakes} onChange={(e) => setMistakes(e.target.value)} rows={2} className="w-full p-2 rounded bg-terminal-bg border border-terminal-border text-terminal-fg" />
            </div>
            <div>
              <label className="text-terminal-muted block mb-1">Lessons Learned</label>
              <textarea value={lessons} onChange={(e) => setLessons(e.target.value)} rows={2} className="w-full p-2 rounded bg-terminal-bg border border-terminal-border text-terminal-fg" />
            </div>
            <div className="flex justify-end gap-2">
              <button onClick={() => setEditing(null)} className="px-3 py-1.5 rounded bg-terminal-card border border-terminal-border text-terminal-fg">Cancel</button>
              <button onClick={saveEdit} className="flex items-center gap-1 px-3 py-1.5 rounded bg-emerald-600 text-white font-semibold">
                <Save className="w-3.5 h-3.5" /> Save
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
