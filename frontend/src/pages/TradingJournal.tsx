import React, { useEffect, useState } from 'react';
import { BookOpen, Download, Plus, Save, Search } from 'lucide-react';
import { apiRequest, downloadWithAuth } from '../services/api';
import { inr, signClass } from '../lib/format';
import { useDebounce } from '../hooks/useMotionEffects';
import { Badge, Button, Card, EmptyState, Input, PageHeader, Select, Sheet, toast } from '../components/ui';

export const TradingJournal: React.FC = () => {
  const [entries, setEntries] = useState<any[]>([]);
  const [instruments, setInstruments] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebounce(search, 250);
  const [editing, setEditing] = useState<any>(null);
  const [addingNote, setAddingNote] = useState(false);
  const [noteSym, setNoteSym] = useState('NIFTY 50');
  const [noteStrategy, setNoteStrategy] = useState('Manual Review');
  const [notePrice, setNotePrice] = useState('25000');
  const [noteReason, setNoteReason] = useState('Session observation');
  const [noteComments, setNoteComments] = useState('');
  const [comments, setComments] = useState('');
  const [mistakes, setMistakes] = useState('');
  const [lessons, setLessons] = useState('');
  const [saving, setSaving] = useState(false);

  const load = async (q = '') => {
    setLoading(true);
    try {
      const [res, insts] = await Promise.all([
        apiRequest(`/api/portfolio/journal${q ? `?q=${encodeURIComponent(q)}` : ''}`),
        apiRequest('/api/market/instruments'),
      ]);
      setEntries(res);
      setInstruments(insts);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load(debouncedSearch).catch(() => {});
  }, [debouncedSearch]);

  const saveEdit = async () => {
    if (!editing) return;
    setSaving(true);
    try {
      await apiRequest(`/api/portfolio/journal/${editing.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          user_comments: comments,
          mistakes,
          lessons_learned: lessons,
          tags: editing.tags || [],
        }),
      });
      toast.success('Journal reflection saved.');
      setEditing(null);
      await load(debouncedSearch);
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  const saveNewNote = async () => {
    setSaving(true);
    try {
      await apiRequest('/api/portfolio/journal', {
        method: 'POST',
        body: JSON.stringify({
          trading_symbol: noteSym,
          strategy_name: noteStrategy,
          entry_price: Number(notePrice || 0),
          pnl: 0,
          entry_reason: noteReason,
          user_comments: noteComments || 'Logged manual market note.',
          tags: ['REVIEW'],
        }),
      });
      toast.success('Added journal note.');
      setAddingNote(false);
      setNoteComments('');
      await load(debouncedSearch);
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Trading Journal"
        icon={<BookOpen className="w-5 h-5" />}
        subtitle="Closed trades are logged automatically with entry/exit reasoning and risk context. Annotate mistakes and lessons."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <div className="w-48">
              <Input
                leftIcon={<Search className="w-3.5 h-3.5" />}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter journal..."
              />
            </div>
            <Button variant="primary" size="md" leftIcon={<Plus className="w-3.5 h-3.5" />} onClick={() => setAddingNote(true)}>
              Add Note
            </Button>
            <Button
              variant="secondary"
              size="md"
              leftIcon={<Download className="w-3.5 h-3.5" />}
              onClick={() => downloadWithAuth('/api/portfolio/journal/export/csv', 'trading_journal.csv')}
            >
              CSV
            </Button>
          </div>
        }
      />

      {!loading && entries.length === 0 ? (
        <EmptyState
          icon={<BookOpen className="w-5 h-5" />}
          title="No journal entries yet"
          description="Close a trade or click Add Note to document setup observations and post-trade lessons."
          action={
            <Button size="sm" variant="primary" leftIcon={<Plus className="w-3.5 h-3.5" />} onClick={() => setAddingNote(true)}>
              Add Note
            </Button>
          }
        />
      ) : (
        <div className="space-y-3">
          {entries.map((e) => (
            <Card key={e.id} padding="md">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-display text-sm font-bold text-terminal-fg">{e.trading_symbol}</span>
                  <Badge variant="neutral">{e.strategy_name}</Badge>
                  <span className="text-2xs text-terminal-muted tp-num">{e.trade_date}</span>
                </div>
                <div className="flex items-center gap-3">
                  <span className={`tp-num font-bold text-sm ${signClass(e.pnl)}`}>
                    P&amp;L: {inr(e.pnl)}
                  </span>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      setEditing(e);
                      setComments(e.user_comments || '');
                      setMistakes(e.mistakes || '');
                      setLessons(e.lessons_learned || '');
                    }}
                  >
                    Edit Reflection
                  </Button>
                </div>
              </div>
              <div className="grid md:grid-cols-2 gap-2 text-xs text-terminal-fg">
                <div><strong className="text-terminal-muted">Entry Reason:</strong> {e.entry_reason || '-'}</div>
                <div><strong className="text-terminal-muted">Exit Reason:</strong> {e.exit_reason || '-'}</div>
                <div><strong className="text-terminal-muted">Comments:</strong> {e.user_comments || '-'}</div>
                <div><strong className="text-terminal-muted">Lessons:</strong> {e.lessons_learned || '-'}</div>
              </div>
            </Card>
          ))}
        </div>
      )}

      <Sheet open={addingNote} onClose={() => setAddingNote(false)} title="New Trading Journal Note">
        <div className="space-y-3 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <Select
              label="Instrument"
              value={noteSym}
              onChange={(e) => setNoteSym(e.target.value)}
              options={instruments.map((i) => ({ value: i.trading_symbol, label: i.trading_symbol }))}
            />
            <Input
              label="Reference Price (₹)"
              type="number"
              mono
              value={notePrice}
              onChange={(e) => setNotePrice(e.target.value)}
            />
          </div>
          <Input label="Strategy / Setup" value={noteStrategy} onChange={(e) => setNoteStrategy(e.target.value)} />
          <Input label="Reason / Observation" value={noteReason} onChange={(e) => setNoteReason(e.target.value)} />
          <div>
            <label className="tp-label block mb-1.5">Detailed Notes</label>
            <textarea
              value={noteComments}
              onChange={(e) => setNoteComments(e.target.value)}
              rows={3}
              className="w-full p-3 rounded-xl bg-terminal-bg border border-terminal-border text-sm text-terminal-fg"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setAddingNote(false)}>Cancel</Button>
            <Button variant="success" loading={saving} onClick={saveNewNote}>Save Note</Button>
          </div>
        </div>
      </Sheet>

      <Sheet open={Boolean(editing)} onClose={() => setEditing(null)} title={`Edit Reflection: ${editing?.trading_symbol || ''}`}>
        <div className="space-y-3 text-xs">
          <div>
            <label className="tp-label block mb-1.5">Trader Comments</label>
            <textarea
              value={comments}
              onChange={(e) => setComments(e.target.value)}
              rows={3}
              className="w-full p-3 rounded-xl bg-terminal-bg border border-terminal-border text-sm text-terminal-fg"
            />
          </div>
          <div>
            <label className="tp-label block mb-1.5">Mistakes Observed</label>
            <textarea
              value={mistakes}
              onChange={(e) => setMistakes(e.target.value)}
              rows={3}
              className="w-full p-3 rounded-xl bg-terminal-bg border border-terminal-border text-sm text-terminal-fg"
            />
          </div>
          <div>
            <label className="tp-label block mb-1.5">Lessons Learned</label>
            <textarea
              value={lessons}
              onChange={(e) => setLessons(e.target.value)}
              rows={3}
              className="w-full p-3 rounded-xl bg-terminal-bg border border-terminal-border text-sm text-terminal-fg"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setEditing(null)}>Cancel</Button>
            <Button variant="success" loading={saving} leftIcon={<Save className="w-3.5 h-3.5" />} onClick={saveEdit}>
              Save Reflection
            </Button>
          </div>
        </div>
      </Sheet>
    </div>
  );
};
