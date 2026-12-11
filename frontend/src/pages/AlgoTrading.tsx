import React, { useEffect, useState } from 'react';
import { Cpu, Play, Power, RefreshCw } from 'lucide-react';
import { apiRequest } from '../services/api';
import { useAppStore } from '../store/useAppStore';
import { StrategyItem } from '../types';

export const AlgoTrading: React.FC = () => {
  const { user, refreshCoreData } = useAppStore();
  const [strategies, setStrategies] = useState<StrategyItem[]>([]);
  const [signals, setSignals] = useState<any[]>([]);
  const [worker, setWorker] = useState<any>(null);
  const [dryRunResult, setDryRunResult] = useState<string | null>(null);

  const load = async () => {
    const [st, sig, wk] = await Promise.all([
      apiRequest<StrategyItem[]>('/api/strategies'),
      apiRequest<any[]>('/api/strategies/signals?limit=30'),
      apiRequest('/api/trading/worker/status'),
    ]);
    setStrategies(st);
    setSignals(sig);
    setWorker(wk);
  };

  useEffect(() => {
    load().catch(() => {});
  }, []);

  const toggleStrategy = async (s: StrategyItem) => {
    await apiRequest(`/api/strategies/${s.id}/toggle?enabled=${!s.is_enabled}`, { method: 'POST' });
    await load();
    await refreshCoreData();
  };

  const dryRun = async (s: StrategyItem) => {
    const res = await apiRequest(`/api/strategies/${s.id}/evaluate`, { method: 'POST' });
    setDryRunResult(
      res.signal
        ? `Signal Detected: ${res.signal.action} @ ₹${res.signal.signal_price} — ${res.signal.reason}`
        : `No signal triggered on the latest completed 5m candle for ${s.underlying_symbol}.`
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-white flex items-center gap-2">
            <Cpu className="w-5 h-5 text-blue-400" /> Automated Options Trading Engine
          </h1>
          <p className="text-xs text-slate-400">
            Executes on backend independent of browser tabs. Strategies evaluate after 5m candle close and pass mandatory Risk Engine checks.
          </p>
        </div>
        <button onClick={() => load()} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#161F33] border border-[#23304A] text-xs text-slate-200">
          <RefreshCw className="w-3.5 h-3.5" /> Refresh
        </button>
      </div>

      {/* Worker Health Strip */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
        <div className="p-3 rounded-xl bg-[#111827] border border-[#23304A]">
          <div className="text-slate-400">Backend Engine</div>
          <div className={`mt-1 font-bold ${worker?.running ? 'text-emerald-400' : 'text-red-400'}`}>
            {worker?.running ? 'RUNNING' : 'STOPPED'}
          </div>
        </div>
        <div className="p-3 rounded-xl bg-[#111827] border border-[#23304A]">
          <div className="text-slate-400">Execution Mode</div>
          <div className="mt-1 font-bold text-amber-300">{user?.trading_mode || 'PAPER'}</div>
        </div>
        <div className="p-3 rounded-xl bg-[#111827] border border-[#23304A]">
          <div className="text-slate-400">Processed Cycles</div>
          <div className="mt-1 font-mono font-bold text-white">{worker?.cycle_count ?? 0}</div>
        </div>
        <div className="p-3 rounded-xl bg-[#111827] border border-[#23304A]">
          <div className="text-slate-400">Enabled Strategies</div>
          <div className="mt-1 font-mono font-bold text-blue-400">
            {strategies.filter((s) => s.is_enabled).length} / {strategies.length}
          </div>
        </div>
      </div>

      {dryRunResult && (
        <div className="p-3 rounded-lg bg-blue-500/15 border border-blue-500/40 text-xs text-blue-200">{dryRunResult}</div>
      )}

      {/* Strategy Control Table */}
      <div className="rounded-xl bg-[#111827] border border-[#23304A] overflow-x-auto">
        <div className="px-4 py-3 border-b border-[#23304A] text-sm font-semibold text-white">
          Strategy Automation Controls (All Educational Templates Disabled by Default)
        </div>
        <table className="w-full text-xs text-left">
          <thead className="bg-[#161F33] text-slate-400 border-b border-[#23304A]">
            <tr>
              <th className="px-3 py-2">Strategy</th>
              <th className="px-3 py-2">Underlying</th>
              <th className="px-3 py-2">Direction</th>
              <th className="px-3 py-2">Timeframe</th>
              <th className="px-3 py-2">Status</th>
              <th className="px-3 py-2 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#23304A]/60">
            {strategies.map((s) => (
              <tr key={s.id} className="hover:bg-[#161F33]/50">
                <td className="px-3 py-2.5">
                  <div className="font-semibold text-white">{s.name}</div>
                  <div className="text-[10px] text-slate-400">{s.description}</div>
                </td>
                <td className="px-3 py-2.5 font-mono text-slate-200">{s.underlying_symbol}</td>
                <td className="px-3 py-2.5 font-mono text-amber-300">{s.trade_direction}</td>
                <td className="px-3 py-2.5 font-mono text-slate-300">{s.timeframe}</td>
                <td className="px-3 py-2.5">
                  <span className={`px-2 py-0.5 rounded text-[10px] font-semibold ${s.is_enabled ? 'bg-emerald-500/20 text-emerald-300' : 'bg-slate-800 text-slate-400'}`}>
                    {s.is_enabled ? 'ENABLED' : 'DISABLED'}
                  </span>
                </td>
                <td className="px-3 py-2.5 text-right space-x-1.5 whitespace-nowrap">
                  <button
                    onClick={() => dryRun(s)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200"
                  >
                    <Play className="w-3 h-3" /> Test Bar
                  </button>
                  <button
                    onClick={() => toggleStrategy(s)}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded font-semibold ${
                      s.is_enabled ? 'bg-red-600/80 hover:bg-red-500 text-white' : 'bg-emerald-600/80 hover:bg-emerald-500 text-white'
                    }`}
                  >
                    <Power className="w-3 h-3" /> {s.is_enabled ? 'Disable' : 'Enable'}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Explainable Signal Log */}
      <div className="rounded-xl bg-[#111827] border border-[#23304A] p-4 space-y-2">
        <h3 className="text-sm font-semibold text-white">Generated Trading Signals & Decision Audit</h3>
        {signals.length === 0 ? (
          <p className="text-xs text-slate-400">No signals generated yet. Enable a strategy or click Test Bar above.</p>
        ) : (
          <div className="space-y-2 max-h-80 overflow-y-auto">
            {signals.map((sig) => (
              <div key={sig.id} className="p-3 rounded-lg bg-[#0B1120] border border-[#23304A] text-xs">
                <div className="flex flex-wrap justify-between gap-2">
                  <span className="font-bold text-white">
                    {sig.action} · {sig.trading_symbol} @ ₹{sig.signal_price}
                  </span>
                  <span className="text-slate-400 font-mono">
                    {sig.execution_mode} · {sig.status} · {sig.candle_start_time}
                  </span>
                </div>
                <p className="mt-1 text-slate-300">{sig.reason}</p>
                {sig.block_reason && <p className="mt-1 text-amber-400">Blocked: {sig.block_reason}</p>}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
