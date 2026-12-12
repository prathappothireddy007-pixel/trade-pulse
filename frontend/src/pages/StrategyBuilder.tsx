import React, { useEffect, useState } from 'react';
import { Copy, Download, Plus, Save, Trash2, Upload, Wrench } from 'lucide-react';
import { apiRequest } from '../services/api';
import { StrategyCondition, StrategyItem } from '../types';
import { cn } from '../lib/cn';
import { Badge, Button, Card, EmptyState, Input, PageHeader, Select, toast } from '../components/ui';

const INDICATORS = ['EMA', 'SMA', 'WMA', 'RSI', 'MACD', 'SUPERTREND', 'ADX', 'BOLLINGER', 'ATR', 'VWAP', 'CCI', 'MFI', 'ROC', 'DONCHIAN', 'KELTNER', 'OBV', 'VOLUME_SMA'];
const OPERATORS = [
  { id: 'gt', label: 'Greater Than (>)' },
  { id: 'lt', label: 'Less Than (<)' },
  { id: 'eq', label: 'Equal To (=)' },
  { id: 'crosses_above', label: 'Crosses Above' },
  { id: 'crosses_below', label: 'Crosses Below' },
  { id: 'increasing', label: 'Increasing' },
  { id: 'decreasing', label: 'Decreasing' },
  { id: 'within_range', label: 'Within Range' },
];

const emptyCondition = (): StrategyCondition => ({
  group_type: 'ENTRY',
  logic_operator: 'AND',
  left_operand_json: { source: 'INDICATOR', indicator: 'EMA', params: { period: 9 }, field: 'value' },
  operator: 'crosses_above',
  right_operand_json: { source: 'INDICATOR', indicator: 'EMA', params: { period: 21 }, field: 'value' },
});

export const StrategyBuilder: React.FC = () => {
  const [strategies, setStrategies] = useState<StrategyItem[]>([]);
  const [instruments, setInstruments] = useState<any[]>([]);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [name, setName] = useState('My Custom 5m Options Strategy');
  const [description, setDescription] = useState('Custom rule-based strategy on 5m candles.');
  const [underlying, setUnderlying] = useState('NIFTY 50');
  const [timeframe, setTimeframe] = useState('5m');
  const [direction, setDirection] = useState('BUY_CE');
  const [conditions, setConditions] = useState<StrategyCondition[]>([emptyCondition()]);
  const [saving, setSaving] = useState(false);

  const load = async () => {
    const [res, insts] = await Promise.all([
      apiRequest<StrategyItem[]>('/api/strategies'),
      apiRequest<any[]>('/api/market/instruments'),
    ]);
    setStrategies(res);
    setInstruments(insts);
  };

  useEffect(() => {
    load().catch((err) => toast.error(err.message));
  }, []);

  const loadIntoEditor = (s: StrategyItem) => {
    setEditingId(s.id);
    setName(s.name);
    setDescription(s.description);
    setUnderlying(s.underlying_symbol);
    setTimeframe(s.timeframe);
    setDirection(s.trade_direction);
    setConditions(s.conditions.length ? s.conditions : [emptyCondition()]);
  };

  const saveStrategy = async () => {
    setSaving(true);
    try {
      const payload = {
        name,
        description,
        exchange: underlying === 'SENSEX' || underlying === 'BANKEX' ? 'BSE' : 'NSE',
        underlying_symbol: underlying,
        timeframe,
        trade_direction: direction,
        evaluate_intrabar: false,
        conditions,
        change_note: editingId ? 'Updated via Strategy Builder' : 'Created via Strategy Builder',
      };
      if (editingId) {
        await apiRequest(`/api/strategies/${editingId}`, { method: 'PUT', body: JSON.stringify(payload) });
        toast.success('Strategy updated and new version saved.');
      } else {
        const created = await apiRequest<StrategyItem>('/api/strategies', { method: 'POST', body: JSON.stringify(payload) });
        setEditingId(created.id);
        toast.success('New strategy created (disabled by default until enabled).');
      }
      await load();
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  const duplicate = async (id: number) => {
    try {
      const copy = await apiRequest<StrategyItem>(`/api/strategies/${id}/duplicate`, { method: 'POST' });
      await load();
      loadIntoEditor(copy);
      toast.success(`Cloned strategy "${copy.name}".`);
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const deleteStrat = async (s: StrategyItem) => {
    if (!window.confirm(`Delete strategy "${s.name}"?`)) return;
    try {
      await apiRequest(`/api/strategies/${s.id}`, { method: 'DELETE' });
      if (editingId === s.id) setEditingId(null);
      toast.info(`Deleted "${s.name}".`);
      await load();
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const exportJson = () => {
    const blob = new Blob([JSON.stringify({ name, description, underlying, timeframe, direction, conditions }, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${name.replace(/\s+/g, '_').toLowerCase()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success('Exported strategy configuration JSON.');
  };

  const importJson = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        setEditingId(null);
        setName(parsed.name || 'Imported Strategy');
        setDescription(parsed.description || '');
        setUnderlying(parsed.underlying || 'NIFTY 50');
        setTimeframe(parsed.timeframe || '5m');
        setDirection(parsed.direction || 'BUY_CE');
        setConditions(parsed.conditions || [emptyCondition()]);
        toast.info('Configuration imported into editor. Click Save to persist.');
      } catch {
        toast.error('Invalid JSON strategy file.');
      }
    };
    reader.readAsText(f);
  };

  const updateCond = (idx: number, patch: Partial<StrategyCondition>) => {
    setConditions((prev) => prev.map((c, i) => (i === idx ? { ...c, ...patch } : c)));
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="No-Code Strategy Builder & Templates"
        icon={<Wrench className="w-5 h-5" />}
        subtitle="Configure indicators, operators, AND/OR groups, and option direction without code. Every edit creates a version snapshot."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              size="sm"
              leftIcon={<Plus className="w-3.5 h-3.5" />}
              onClick={() => {
                setEditingId(null);
                setName('New Custom Strategy');
                setConditions([emptyCondition()]);
              }}
            >
              New Strategy
            </Button>
            <Button variant="secondary" size="sm" leftIcon={<Download className="w-3.5 h-3.5" />} onClick={exportJson}>
              Export JSON
            </Button>
            <label className="h-8 px-2.5 rounded-md bg-terminal-card border border-terminal-border hover:border-terminal-border-hi text-xs font-semibold text-terminal-fg inline-flex items-center gap-1.5 cursor-pointer">
              <Upload className="w-3.5 h-3.5" /> Import JSON
              <input type="file" accept=".json" onChange={importJson} className="hidden" />
            </label>
          </div>
        }
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <Card title={`Strategies & Templates (${strategies.length})`} padding="sm" className="lg:col-span-4 max-h-[650px] overflow-y-auto">
          <div className="space-y-2">
            {strategies.length === 0 ? (
              <EmptyState icon={<Wrench className="w-5 h-5" />} title="No strategies yet" description="Create a custom strategy on the right." />
            ) : (
              strategies.map((s) => (
                <div
                  key={s.id}
                  onClick={() => loadIntoEditor(s)}
                  className={cn(
                    'p-3 rounded-xl border cursor-pointer transition-colors',
                    editingId === s.id
                      ? 'bg-terminal-card-hi border-accent/60'
                      : 'bg-terminal-bg border-terminal-border hover:border-terminal-border-hi'
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-terminal-fg truncate">{s.name}</span>
                    <Badge variant="neutral">v{s.active_version}</Badge>
                  </div>
                  <div className="mt-1.5 flex items-center justify-between text-2xs text-terminal-muted">
                    <span className="tp-num">{s.underlying_symbol} · {s.timeframe} · {s.trade_direction}</span>
                    <div className="inline-flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          duplicate(s.id);
                        }}
                        className="text-accent hover:underline inline-flex items-center gap-0.5 cursor-pointer"
                      >
                        <Copy className="w-3 h-3" /> Clone
                      </button>
                      {!s.is_template && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            deleteStrat(s);
                          }}
                          className="text-bear hover:underline inline-flex items-center gap-0.5 cursor-pointer"
                          title="Delete Strategy"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </Card>

        <Card title={editingId ? `Editing Strategy #${editingId}` : 'Strategy Rule Editor'} className="lg:col-span-8">
          <div className="space-y-4">
            <div className="grid sm:grid-cols-2 gap-3 text-xs">
              <Input label="Strategy Name" value={name} onChange={(e) => setName(e.target.value)} />
              <Select
                label="Underlying Instrument"
                value={underlying}
                onChange={(e) => setUnderlying(e.target.value)}
                options={
                  instruments.length === 0
                    ? [{ value: 'NIFTY 50', label: 'NIFTY 50' }]
                    : instruments.map((inst) => ({
                        value: inst.trading_symbol,
                        label: `${inst.trading_symbol} — ${inst.name}`,
                      }))
                }
              />
              <Select
                label="Candle Timeframe"
                value={timeframe}
                onChange={(e) => setTimeframe(e.target.value)}
                options={[
                  { value: '5m', label: '5 Minutes (Default)' },
                  { value: '1m', label: '1 Minute' },
                  { value: '3m', label: '3 Minutes' },
                  { value: '15m', label: '15 Minutes' },
                  { value: '1h', label: '1 Hour' },
                ]}
              />
              <Select
                label="Trade Direction / Option Action"
                value={direction}
                onChange={(e) => setDirection(e.target.value)}
                options={[
                  { value: 'BUY_CE', label: 'Buy Call Option (CE)' },
                  { value: 'BUY_PE', label: 'Buy Put Option (PE)' },
                  { value: 'BOTH', label: 'Both CE & PE' },
                  { value: 'LONG_EQ', label: 'Long Equity / Spot' },
                ]}
              />
            </div>

            <Input label="Description" value={description} onChange={(e) => setDescription(e.target.value)} />

            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="tp-label">Entry &amp; Exit Condition Rules</span>
                <Button size="sm" variant="primary" leftIcon={<Plus className="w-3.5 h-3.5" />} onClick={() => setConditions((c) => [...c, emptyCondition()])}>
                  Add Condition
                </Button>
              </div>

              {conditions.map((c, idx) => (
                <div key={idx} className="p-3 rounded-xl bg-terminal-bg border border-terminal-border grid grid-cols-1 md:grid-cols-12 gap-2 items-center text-xs">
                  <select
                    value={c.group_type}
                    onChange={(e) => updateCond(idx, { group_type: e.target.value as 'ENTRY' | 'EXIT' })}
                    className="md:col-span-2 h-9 px-2 rounded-lg bg-terminal-card border border-terminal-border text-warn font-semibold"
                  >
                    <option value="ENTRY">ENTRY</option>
                    <option value="EXIT">EXIT</option>
                  </select>

                  <select
                    value={c.logic_operator}
                    onChange={(e) => updateCond(idx, { logic_operator: e.target.value as 'AND' | 'OR' })}
                    className="md:col-span-1 h-9 px-1.5 rounded-lg bg-terminal-card border border-terminal-border text-terminal-fg"
                  >
                    <option value="AND">AND</option>
                    <option value="OR">OR</option>
                  </select>

                  <div className="md:col-span-3 flex gap-1">
                    <select
                      value={c.left_operand_json.indicator || 'CLOSE'}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (val === 'CLOSE') {
                          updateCond(idx, { left_operand_json: { source: 'PRICE', field: 'close' } });
                        } else {
                          updateCond(idx, { left_operand_json: { source: 'INDICATOR', indicator: val, params: { period: 14 }, field: 'value' } });
                        }
                      }}
                      className="flex-1 h-9 px-2 rounded-lg bg-terminal-card border border-terminal-border text-terminal-fg"
                    >
                      <option value="CLOSE">Price.Close</option>
                      {INDICATORS.map((ind) => (
                        <option key={ind} value={ind}>{ind}</option>
                      ))}
                    </select>
                    {c.left_operand_json.source === 'INDICATOR' && (
                      <input
                        type="number"
                        value={c.left_operand_json.params?.period ?? 14}
                        onChange={(e) =>
                          updateCond(idx, {
                            left_operand_json: {
                              ...c.left_operand_json,
                              params: { ...(c.left_operand_json.params || {}), period: Number(e.target.value) },
                            },
                          })
                        }
                        className="w-14 h-9 px-2 rounded-lg bg-terminal-card border border-terminal-border text-terminal-fg tp-num"
                      />
                    )}
                  </div>

                  <select
                    value={c.operator}
                    onChange={(e) => updateCond(idx, { operator: e.target.value })}
                    className="md:col-span-2 h-9 px-2 rounded-lg bg-terminal-card border border-terminal-border text-accent"
                  >
                    {OPERATORS.map((op) => (
                      <option key={op.id} value={op.id}>{op.label}</option>
                    ))}
                  </select>

                  <div className="md:col-span-3 flex gap-1">
                    <select
                      value={c.right_operand_json.source || 'CONSTANT'}
                      onChange={(e) => {
                        const src = e.target.value;
                        if (src === 'CONSTANT') {
                          updateCond(idx, { right_operand_json: { source: 'CONSTANT', value: 50 } });
                        } else if (src === 'RANGE') {
                          updateCond(idx, { right_operand_json: { source: 'RANGE', min: 40, max: 60 } });
                        } else {
                          updateCond(idx, { right_operand_json: { source: 'INDICATOR', indicator: 'EMA', params: { period: 21 }, field: 'value' } });
                        }
                      }}
                      className="h-9 px-2 rounded-lg bg-terminal-card border border-terminal-border text-terminal-fg"
                    >
                      <option value="INDICATOR">Indicator</option>
                      <option value="CONSTANT">Number</option>
                      <option value="RANGE">Range</option>
                    </select>
                    {c.right_operand_json.source === 'CONSTANT' && (
                      <input
                        type="number"
                        value={c.right_operand_json.value ?? 50}
                        onChange={(e) => updateCond(idx, { right_operand_json: { source: 'CONSTANT', value: Number(e.target.value) } })}
                        className="w-20 h-9 px-2 rounded-lg bg-terminal-card border border-terminal-border text-terminal-fg tp-num"
                      />
                    )}
                    {c.right_operand_json.source === 'INDICATOR' && (
                      <input
                        type="number"
                        value={c.right_operand_json.params?.period ?? 21}
                        onChange={(e) =>
                          updateCond(idx, {
                            right_operand_json: {
                              ...c.right_operand_json,
                              params: { ...(c.right_operand_json.params || {}), period: Number(e.target.value) },
                            },
                          })
                        }
                        className="w-16 h-9 px-2 rounded-lg bg-terminal-card border border-terminal-border text-terminal-fg tp-num"
                      />
                    )}
                  </div>

                  <button
                    type="button"
                    aria-label="Remove condition"
                    onClick={() => setConditions((prev) => prev.filter((_, i) => i !== idx))}
                    className="md:col-span-1 p-1.5 text-bear hover:bg-terminal-card rounded justify-self-end cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button variant="success" loading={saving} leftIcon={<Save className="w-4 h-4" />} onClick={saveStrategy}>
                Save Strategy Version
              </Button>
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
};
