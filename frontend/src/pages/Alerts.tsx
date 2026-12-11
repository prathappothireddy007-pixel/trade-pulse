import React, { useEffect, useState } from 'react';
import { BellRing, CheckCheck, Plus, Trash2 } from 'lucide-react';
import { apiRequest } from '../services/api';
import { useAppStore } from '../store/useAppStore';

export const Alerts: React.FC = () => {
  const { alerts, refreshCoreData } = useAppStore();
  const [rules, setRules] = useState<any[]>([]);
  const [symbol, setSymbol] = useState('NIFTY 50');
  const [condition, setCondition] = useState<'ABOVE' | 'BELOW'>('ABOVE');
  const [targetPrice, setTargetPrice] = useState(24400);

  const loadRules = async () => {
    const res = await apiRequest('/api/alerts/price-rules');
    setRules(res);
  };

  useEffect(() => {
    loadRules().catch(() => {});
  }, []);

  const addRule = async () => {
    await apiRequest('/api/alerts/price-rules', {
      method: 'POST',
      body: JSON.stringify({ trading_symbol: symbol, condition, target_price: targetPrice }),
    });
    await loadRules();
  };

  const delRule = async (id: number) => {
    await apiRequest(`/api/alerts/price-rules/${id}`, { method: 'DELETE' });
    await loadRules();
  };

  const markAllRead = async () => {
    await apiRequest('/api/alerts/read-all', { method: 'POST' });
    await refreshCoreData();
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-white flex items-center gap-2">
            <BellRing className="w-5 h-5 text-amber-400" /> Real-Time Notifications & Price Alerts
          </h1>
          <p className="text-xs text-slate-400">
            Signals, order updates, risk blocks, feed interruptions, and custom price triggers. Alerts are informational, not fill confirmations.
          </p>
        </div>
        <button onClick={markAllRead} className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-800 text-xs text-slate-200">
          <CheckCheck className="w-3.5 h-3.5" /> Mark All Read
        </button>
      </div>

      {/* Price Alert Creator */}
      <div className="p-4 rounded-xl bg-[#111827] border border-[#23304A] flex flex-wrap items-end gap-3 text-xs">
        <div>
          <label className="text-slate-400 block mb-1">Symbol</label>
          <input value={symbol} onChange={(e) => setSymbol(e.target.value)} className="px-3 py-1.5 rounded bg-[#0B1120] border border-[#23304A] text-white" />
        </div>
        <div>
          <label className="text-slate-400 block mb-1">Condition</label>
          <select value={condition} onChange={(e) => setCondition(e.target.value as any)} className="px-3 py-1.5 rounded bg-[#0B1120] border border-[#23304A] text-white">
            <option value="ABOVE">Crosses Above</option>
            <option value="BELOW">Crosses Below</option>
          </select>
        </div>
        <div>
          <label className="text-slate-400 block mb-1">Target Price (₹)</label>
          <input type="number" value={targetPrice} onChange={(e) => setTargetPrice(Number(e.target.value))} className="px-3 py-1.5 rounded bg-[#0B1120] border border-[#23304A] text-white font-mono" />
        </div>
        <button onClick={addRule} className="flex items-center gap-1 px-4 py-1.5 rounded bg-blue-600 text-white font-semibold">
          <Plus className="w-3.5 h-3.5" /> Create Price Alert
        </button>
      </div>

      <div className="grid md:grid-cols-2 gap-4">
        <div className="p-4 rounded-xl bg-[#111827] border border-[#23304A] space-y-2">
          <h3 className="text-sm font-semibold text-white">Notification Feed</h3>
          <div className="space-y-2 max-h-96 overflow-y-auto">
            {alerts.map((a) => (
              <div key={a.id} className={`p-3 rounded-lg border text-xs ${a.is_read ? 'bg-[#0B1120] border-[#23304A]' : 'bg-[#161F33] border-blue-500/40'}`}>
                <div className="flex justify-between font-semibold">
                  <span className="text-white">{a.title}</span>
                  <span className="text-[10px] text-amber-300">{a.category}</span>
                </div>
                <p className="mt-1 text-slate-300">{a.message}</p>
              </div>
            ))}
          </div>
        </div>

        <div className="p-4 rounded-xl bg-[#111827] border border-[#23304A] space-y-2">
          <h3 className="text-sm font-semibold text-white">Active Price Alert Rules</h3>
          {rules.length === 0 ? (
            <p className="text-xs text-slate-400">No price alerts configured.</p>
          ) : (
            <div className="space-y-2">
              {rules.map((r) => (
                <div key={r.id} className="p-2.5 rounded-lg bg-[#0B1120] border border-[#23304A] flex items-center justify-between text-xs">
                  <div>
                    <strong className="text-white">{r.trading_symbol}</strong>{' '}
                    <span className="text-slate-300">{r.condition} ₹{r.target_price}</span>
                    <div className="text-[10px] text-slate-400">{r.is_active ? 'Active' : `Triggered: ${r.triggered_at}`}</div>
                  </div>
                  <button onClick={() => delRule(r.id)} className="p-1 text-red-400 hover:bg-slate-800 rounded">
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
