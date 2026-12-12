import React, { useEffect, useState } from 'react';
import { BellRing, CheckCheck, Plus, Trash2 } from 'lucide-react';
import { apiRequest } from '../services/api';
import { useAppStore } from '../store/useAppStore';

export const Alerts: React.FC = () => {
  const { alerts, refreshCoreData } = useAppStore();
  const [rules, setRules] = useState<any[]>([]);
  const [instruments, setInstruments] = useState<any[]>([]);
  const [symbol, setSymbol] = useState('NIFTY 50');
  const [condition, setCondition] = useState<'ABOVE' | 'BELOW'>('ABOVE');
  const [targetPrice, setTargetPrice] = useState(25000);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const loadRules = async () => {
    const [res, insts] = await Promise.all([
      apiRequest('/api/alerts/price-rules'),
      apiRequest('/api/market/instruments'),
    ]);
    setRules(res);
    setInstruments(insts);
  };

  useEffect(() => {
    loadRules().catch(() => {});
  }, []);

  const addRule = async () => {
    setMsg(null);
    try {
      await apiRequest('/api/alerts/price-rules', {
        method: 'POST',
        body: JSON.stringify({ trading_symbol: symbol, condition, target_price: targetPrice }),
      });
      setMsg({ ok: true, text: `Created price alert for ${symbol} (${condition} ₹${targetPrice}).` });
      await loadRules();
    } catch (err: any) {
      setMsg({ ok: false, text: err.message });
    }
  };

  const delRule = async (id: number) => {
    try {
      await apiRequest(`/api/alerts/price-rules/${id}`, { method: 'DELETE' });
      await loadRules();
    } catch (err: any) {
      setMsg({ ok: false, text: err.message });
    }
  };

  const markAllRead = async () => {
    await apiRequest('/api/alerts/read-all', { method: 'POST' });
    setMsg({ ok: true, text: 'All notifications marked read.' });
    await refreshCoreData();
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-terminal-fg flex items-center gap-2">
            <BellRing className="w-5 h-5 text-amber-500" /> Real-Time Notifications & Price Alerts
          </h1>
          <p className="text-xs text-terminal-muted">
            Signals, order updates, risk blocks, feed interruptions, and custom price triggers. Alerts are informational, not fill confirmations.
          </p>
        </div>
        <button onClick={markAllRead} className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-terminal-card border border-terminal-border text-xs text-terminal-fg">
          <CheckCheck className="w-3.5 h-3.5" /> Mark All Read
        </button>
      </div>

      {msg && (
        <div className={`p-2.5 rounded-lg border text-xs ${msg.ok ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-500' : 'bg-red-500/15 border-red-500/40 text-red-400'}`}>
          {msg.text}
        </div>
      )}

      <div className="p-4 rounded-xl bg-terminal-surface border border-terminal-border flex flex-wrap items-end gap-3 text-xs">
        <div>
          <label className="text-terminal-muted block mb-1">Symbol ({instruments.length})</label>
          <input
            list="alert-symbols-list"
            value={symbol}
            onChange={(e) => setSymbol(e.target.value)}
            className="px-3 py-1.5 rounded bg-terminal-bg border border-terminal-border text-terminal-fg"
          />
          <datalist id="alert-symbols-list">
            {instruments.map((i) => (
              <option key={i.trading_symbol} value={i.trading_symbol}>
                {i.name}
              </option>
            ))}
          </datalist>
        </div>
        <div>
          <label className="text-terminal-muted block mb-1">Condition</label>
          <select value={condition} onChange={(e) => setCondition(e.target.value as any)} className="px-3 py-1.5 rounded bg-terminal-bg border border-terminal-border text-terminal-fg">
            <option value="ABOVE">Crosses Above</option>
            <option value="BELOW">Crosses Below</option>
          </select>
        </div>
        <div>
          <label className="text-terminal-muted block mb-1">Target Price (₹)</label>
          <input type="number" value={targetPrice} onChange={(e) => setTargetPrice(Number(e.target.value))} className="px-3 py-1.5 rounded bg-terminal-bg border border-terminal-border text-terminal-fg font-mono" />
        </div>
        <button onClick={addRule} className="flex items-center gap-1 px-4 py-1.5 rounded bg-blue-600 text-white font-semibold">
          <Plus className="w-3.5 h-3.5" /> Create Price Alert
        </button>
      </div>

      <div className="grid md:grid-cols-2 gap-4">
        <div className="p-4 rounded-xl bg-terminal-surface border border-terminal-border space-y-2">
          <h3 className="text-sm font-semibold text-terminal-fg">Notification Feed</h3>
          <div className="space-y-2 max-h-96 overflow-y-auto">
            {alerts.map((a) => (
              <div key={a.id} className={`p-3 rounded-lg border text-xs ${a.is_read ? 'bg-terminal-bg border-terminal-border' : 'bg-terminal-card border-blue-500/40'}`}>
                <div className="flex justify-between font-semibold">
                  <span className="text-terminal-fg">{a.title}</span>
                  <span className="text-[10px] text-amber-500">{a.category}</span>
                </div>
                <p className="mt-1 text-terminal-muted">{a.message}</p>
              </div>
            ))}
          </div>
        </div>

        <div className="p-4 rounded-xl bg-terminal-surface border border-terminal-border space-y-2">
          <h3 className="text-sm font-semibold text-terminal-fg">Active Price Alert Rules</h3>
          {rules.length === 0 ? (
            <p className="text-xs text-terminal-muted">No price alerts configured.</p>
          ) : (
            <div className="space-y-2">
              {rules.map((r) => (
                <div key={r.id} className="p-2.5 rounded-lg bg-terminal-bg border border-terminal-border flex items-center justify-between text-xs">
                  <div>
                    <strong className="text-terminal-fg">{r.trading_symbol}</strong>{' '}
                    <span className="text-terminal-muted">{r.condition} ₹{r.target_price}</span>
                    <div className="text-[10px] text-terminal-muted">{r.is_active ? 'Active' : `Triggered: ${r.triggered_at}`}</div>
                  </div>
                  <button onClick={() => delRule(r.id)} className="p-1 text-red-500 hover:bg-terminal-card rounded">
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
