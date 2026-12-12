import React, { useEffect, useState } from 'react';
import { Copy, Download, Plus, Save, Trash2, Upload, Wrench } from 'lucide-react';
import { apiRequest } from '../services/api';
import { StrategyCondition, StrategyItem } from '../types';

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
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const load = async () => {
    const [res, insts] = await Promise.all([
      apiRequest<StrategyItem[]>('/api/strategies'),
      apiRequest<any[]>('/api/market/instruments'),
    ]);
    setStrategies(res);
    setInstruments(insts);
  };

  useEffect(() => {
    load().catch((err) => setMsg({ type: 'err', text: err.message }));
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
    setMsg(null);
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
        setMsg({ type: 'ok', text: 'Strategy updated and new version saved.' });
      } else {
        const created = await apiRequest<StrategyItem>('/api/strategies', { method: 'POST', body: JSON.stringify(payload) });
        setEditingId(created.id);
        setMsg({ type: 'ok', text: 'New strategy created (disabled by default until you enable it).' });
      }
      await load();
    } catch (err: any) {
      setMsg({ type: 'err', text: err.message });
    }
  };

  const duplicate = async (id: number) => {
    try {
      const copy = await apiRequest<StrategyItem>(`/api/strategies/${id}/duplicate`, { method: 'POST' });
      await load();
      loadIntoEditor(copy);
      setMsg({ type: 'ok', text: `Cloned strategy "${copy.name}".` });
    } catch (err: any) {
      setMsg({ type: 'err', text: err.message });
    }
  };

  const deleteStrat = async (s: StrategyItem) => {
    if (!window.confirm(`Delete strategy "${s.name}"?`)) return;
    try {
      await apiRequest(`/api/strategies/${s.id}`, { method: 'DELETE' });
      if (editingId === s.id) setEditingId(null);
      setMsg({ type: 'ok', text: `Deleted "${s.name}".` });
      await load();
    } catch (err: any) {
      setMsg({ type: 'err', text: err.message });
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
        setMsg({ type: 'ok', text: 'Configuration imported into editor. Click Save to persist.' });
      } catch {
        setMsg({ type: 'err', text: 'Invalid JSON strategy file.' });
      }
    };
    reader.readAsText(f);
  };

  const updateCond = (idx: number, patch: Partial<StrategyCondition>) => {
    setConditions((prev) => prev.map((c, i) => (i === idx ? { ...c, ...patch } : c)));
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-terminal-fg flex items-center gap-2">
            <Wrench className="w-5 h-5 text-blue-500" /> No-Code Strategy Builder & Templates
          </h1>
          <p className="text-xs text-terminal-muted">
            Configure indicators, operators, AND/OR groups, and option direction without programming. Every edit creates a version snapshot.
          </p>
        </div>
        <div className="flex flex-wrap gap-2 text-xs">
          <button
            onClick={() => {
              setEditingId(null);
              setName('New Custom Strategy');
              setConditions([emptyCondition()]);
            }}
            className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-terminal-card border border-terminal-border text-terminal-fg"
          >
            <Plus className="w-3.5 h-3.5" /> New Strategy
          </button>
          <button onClick={exportJson} className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-terminal-card border border-terminal-border text-terminal-fg">
            <Download className="w-3.5 h-3.5" /> Export JSON
          </button>
          <label className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-terminal-card border border-terminal-border text-terminal-fg cursor-pointer">
            <Upload className="w-3.5 h-3.5" /> Import JSON
            <input type="file" accept=".json" onChange={importJson} className="hidden" />
          </label>
        </div>
      </div>

      {msg && (
        <div className={`p-3 rounded-lg text-xs border ${msg.type === 'ok' ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-500' : 'bg-red-500/15 border-red-500/40 text-red-500'}`}>
          {msg.text}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-4 rounded-xl bg-terminal-surface border border-terminal-border p-3 space-y-2 max-h-[650px] overflow-y-auto">
          <div className="text-xs font-semibold text-terminal-muted px-1">Strategies & Educational Templates ({strategies.length})</div>
          {strategies.map((s) => (
            <div
              key={s.id}
              onClick={() => loadIntoEditor(s)}
              className={`p-2.5 rounded-lg border cursor-pointer transition ${
                editingId === s.id ? 'bg-terminal-card border-blue-500/60' : 'bg-terminal-bg border-terminal-border hover:border-blue-500/40'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-terminal-fg truncate">{s.name}</span>
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-terminal-card text-terminal-muted">v{s.active_version}</span>
              </div>
              <div className="mt-1 flex items-center justify-between text-[10px] text-terminal-muted">
                <span>{s.underlying_symbol} · {s.timeframe} · {s.trade_direction}</span>
                <div className="inline-flex items-center gap-2">
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      duplicate(s.id);
                    }}
                    className="text-blue-500 hover:underline inline-flex items-center gap-0.5"
                  >
                    <Copy className="w-3 h-3" /> Clone
                  </button>
                  {!s.is_template && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        deleteStrat(s);
                      }}
                      className="text-red-500 hover:underline inline-flex items-center gap-0.5"
                      title="Delete Strategy"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>

        <div className="lg:col-span-8 rounded-xl bg-terminal-surface border border-terminal-border p-4 space-y-4">
          <div className="grid sm:grid-cols-2 gap-3 text-xs">
            <div>
              <label className="text-terminal-muted block mb-1">Strategy Name</label>
              <input value={name} onChange={(e) => setName(e.target.value)} className="w-full px-3 py-2 rounded-lg bg-terminal-bg border border-terminal-border text-terminal-fg" />
            </div>
            <div>
              <label className="text-terminal-muted block mb-1">Underlying Instrument</label>
              <select value={underlying} onChange={(e) => setUnderlying(e.target.value)} className="w-full px-3 py-2 rounded-lg bg-terminal-bg border border-terminal-border text-terminal-fg">
                {instruments.length === 0 && <option value="NIFTY 50">NIFTY 50</option>}
                {instruments.map((inst) => (
                  <option key={inst.trading_symbol} value={inst.trading_symbol}>
                    {inst.trading_symbol} — {inst.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-terminal-muted block mb-1">Candle Timeframe</label>
              <select value={timeframe} onChange={(e) => setTimeframe(e.target.value)} className="w-full px-3 py-2 rounded-lg bg-terminal-bg border border-terminal-border text-terminal-fg">
                <option value="5m">5 Minutes (Default)</option>
                <option value="1m">1 Minute</option>
                <option value="3m">3 Minutes</option>
                <option value="15m">15 Minutes</option>
                <option value="1h">1 Hour</option>
              </select>
            </div>
            <div>
              <label className="text-terminal-muted block mb-1">Trade Direction / Option Action</label>
              <select value={direction} onChange={(e) => setDirection(e.target.value)} className="w-full px-3 py-2 rounded-lg bg-terminal-bg border border-terminal-border text-terminal-fg">
                <option value="BUY_CE">Buy Call Option (CE)</option>
                <option value="BUY_PE">Buy Put Option (PE)</option>
                <option value="BOTH">Both CE & PE</option>
                <option value="LONG_EQ">Long Equity / Spot</option>
              </select>
            </div>
          </div>

          <div className="text-xs">
            <label className="text-terminal-muted block mb-1">Description</label>
            <input value={description} onChange={(e) => setDescription(e.target.value)} className="w-full px-3 py-2 rounded-lg bg-terminal-bg border border-terminal-border text-terminal-fg" />
          </div>

          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-terminal-fg">Entry & Exit Condition Rules</span>
              <button
                onClick={() => setConditions((c) => [...c, emptyCondition()])}
                className="flex items-center gap-1 px-2.5 py-1 rounded bg-blue-600 text-xs font-semibold text-white"
              >
                <Plus className="w-3.5 h-3.5" /> Add Condition
              </button>
            </div>

            {conditions.map((c, idx) => (
              <div key={idx} className="p-3 rounded-lg bg-terminal-bg border border-terminal-border grid grid-cols-1 md:grid-cols-12 gap-2 items-center text-xs">
                <select
                  value={c.group_type}
                  onChange={(e) => updateCond(idx, { group_type: e.target.value as 'ENTRY' | 'EXIT' })}
                  className="md:col-span-2 px-2 py-1.5 rounded bg-terminal-card border border-terminal-border text-amber-500 font-semibold"
                >
                  <option value="ENTRY">ENTRY</option>
                  <option value="EXIT">EXIT</option>
                </select>

                <select
                  value={c.logic_operator}
                  onChange={(e) => updateCond(idx, { logic_operator: e.target.value as 'AND' | 'OR' })}
                  className="md:col-span-1 px-1.5 py-1.5 rounded bg-terminal-card border border-terminal-border text-terminal-fg"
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
                    className="flex-1 px-2 py-1.5 rounded bg-terminal-card border border-terminal-border text-terminal-fg"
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
                      className="w-14 px-2 py-1.5 rounded bg-terminal-card border border-terminal-border text-terminal-fg font-mono"
                    />
                  )}
                </div>

                <select
                  value={c.operator}
                  onChange={(e) => updateCond(idx, { operator: e.target.value })}
                  className="md:col-span-2 px-2 py-1.5 rounded bg-terminal-card border border-terminal-border text-blue-500"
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
                    className="px-2 py-1.5 rounded bg-terminal-card border border-terminal-border text-terminal-fg"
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
                      className="w-20 px-2 py-1.5 rounded bg-terminal-card border border-terminal-border text-terminal-fg font-mono"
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
                      className="w-16 px-2 py-1.5 rounded bg-terminal-card border border-terminal-border text-terminal-fg font-mono"
                    />
                  )}
                </div>

                <button
                  onClick={() => setConditions((prev) => prev.filter((_, i) => i !== idx))}
                  className="md:col-span-1 p-1.5 text-red-500 hover:bg-terminal-card rounded justify-self-end"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              onClick={saveStrategy}
              className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white"
            >
              <Save className="w-4 h-4" /> Save Strategy Version
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
