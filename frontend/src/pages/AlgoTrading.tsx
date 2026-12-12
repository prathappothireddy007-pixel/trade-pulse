import React, { useEffect, useState } from 'react';
import { AlertTriangle, Cpu, Play, Power, RefreshCw } from 'lucide-react';
import { apiRequest } from '../services/api';
import { useAppStore } from '../store/useAppStore';
import { StrategyItem } from '../types';

function formatRelativeAge(iso?: string | null): string | null {
  if (!iso) return null;
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  const mins = Math.floor(diffSec / 60);
  return `${mins}m ago`;
}

export const AlgoTrading: React.FC = () => {
  const { user, refreshCoreData, portfolioSummary, recentOrders, riskConfig, openPreliveModal, systemHealth } = useAppStore();
  const [strategies, setStrategies] = useState<StrategyItem[]>([]);
  const [signals, setSignals] = useState<any[]>([]);
  const [worker, setWorker] = useState<any>(null);
  const [dryRunResult, setDryRunResult] = useState<string | null>(null);
  const [toggleWarning, setToggleWarning] = useState<string | null>(null);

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

  const automationActive = Boolean(worker?.running || worker?.runs_on_cron);
  const lastCronAge = formatRelativeAge(worker?.last_cron_ist);

  const toggleStrategy = async (s: StrategyItem) => {
    const nextEnabled = !s.is_enabled;
    await apiRequest(`/api/strategies/${s.id}/toggle?enabled=${nextEnabled}`, { method: 'POST' });
    if (nextEnabled && !automationActive) {
      setToggleWarning(
        `Enabled "${s.name}", but backend automation is not currently running/scheduled. Strategies will not auto-fire when your browser is closed until scheduled cron or local worker is active.`
      );
    } else {
      setToggleWarning(null);
    }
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
          <h1 className="text-lg font-bold text-terminal-fg flex items-center gap-2">
            <Cpu className="w-5 h-5 text-blue-500" /> Automated Options Trading Engine
          </h1>
          <p className="text-xs text-terminal-muted">
            {worker?.running
              ? 'Local background worker is running independently of browser tabs.'
              : worker?.runs_on_cron
              ? 'Scheduled via Vercel Cron during market hours (09:00-15:35 IST). Note: Vercel Hobby runs schedules at up to 15-minute intervals.'
              : 'No background worker or cron scheduler is currently active. Strategies only evaluate on manual Test Bar or when a scheduled cron tick runs.'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => openPreliveModal('AUTO_LIVE')}
            className="px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-bold"
          >
            Activate Auto Live
          </button>
          <button
            onClick={async () => {
              await apiRequest(`/api/trading/emergency/pause?paused=${!riskConfig?.automation_paused}`, { method: 'POST' });
              await load();
              await refreshCoreData();
            }}
            className="px-3 py-1.5 rounded-lg bg-amber-500/15 border border-amber-500/40 text-amber-400 text-xs font-semibold"
          >
            {riskConfig?.automation_paused ? 'Resume Automation' : 'Pause New Entries'}
          </button>
          <button onClick={() => load()} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-terminal-card border border-terminal-border text-xs text-terminal-fg">
            <RefreshCw className="w-3.5 h-3.5" /> Refresh
          </button>
        </div>
      </div>

      {/* Automated Control Center Telemetry Strip */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
        <div className="p-3 rounded-xl bg-terminal-surface border border-terminal-border">
          <div className="text-terminal-muted">Automation Engine</div>
          <div
            className={`mt-1 font-bold ${
              worker?.running
                ? 'text-emerald-500'
                : worker?.runs_on_cron
                ? 'text-blue-500'
                : 'text-amber-500'
            }`}
          >
            {worker?.running
              ? 'Worker: active'
              : worker?.runs_on_cron
              ? `Scheduled: active${lastCronAge ? ` (last run ${lastCronAge})` : ''}`
              : 'Not scheduled - automation will not run'}
          </div>
        </div>
        <div className="p-3 rounded-xl bg-terminal-surface border border-terminal-border">
          <div className="text-terminal-muted">Execution Mode</div>
          <div className="mt-1 font-bold text-amber-500">{user?.trading_mode || 'PAPER'}</div>
        </div>
        <div className="p-3 rounded-xl bg-terminal-surface border border-terminal-border">
          <div className="text-terminal-muted">Last Market Tick</div>
          <div className="mt-1 font-mono text-terminal-fg truncate">
            {worker?.last_tick_ist ? new Date(worker.last_tick_ist).toLocaleTimeString('en-IN') : '-'}
          </div>
        </div>
        <div className="p-3 rounded-xl bg-terminal-surface border border-terminal-border">
          <div className="text-terminal-muted">Orders / Open Pos</div>
          <div className="mt-1 font-mono font-bold text-terminal-fg">
            {recentOrders.length} orders · {portfolioSummary?.open_positions?.length ?? 0} pos
          </div>
        </div>
        <div className="p-3 rounded-xl bg-terminal-surface border border-terminal-border">
          <div className="text-terminal-muted">Current Risk Exposure</div>
          <div className="mt-1 font-mono font-bold text-amber-500">
            ₹{(portfolioSummary?.capital_exposure ?? 0).toLocaleString('en-IN')}
          </div>
        </div>
        <div className="p-3 rounded-xl bg-terminal-surface border border-terminal-border">
          <div className="text-terminal-muted">Enabled / Backend</div>
          <div className="mt-1 font-mono font-bold text-blue-500">
            {strategies.filter((s) => s.is_enabled).length}/{strategies.length} · {systemHealth?.database === 'HEALTHY' ? 'DB OK' : 'CHECK'}
          </div>
        </div>
      </div>

      {toggleWarning && (
        <div className="p-3 rounded-lg bg-amber-500/15 border border-amber-500/40 text-xs text-amber-500 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{toggleWarning}</span>
        </div>
      )}

      {dryRunResult && (
        <div className="p-3 rounded-lg bg-blue-500/15 border border-blue-500/40 text-xs text-blue-500">{dryRunResult}</div>
      )}

      <div className="rounded-xl bg-terminal-surface border border-terminal-border overflow-x-auto">
        <div className="px-4 py-3 border-b border-terminal-border text-sm font-semibold text-terminal-fg">
          Strategy Automation Controls (All Educational Templates Disabled by Default)
        </div>
        <table className="w-full text-xs text-left">
          <thead className="bg-terminal-card text-terminal-muted border-b border-terminal-border whitespace-nowrap">
            <tr>
              <th className="px-3 py-2">Strategy</th>
              <th className="px-3 py-2">Underlying</th>
              <th className="px-3 py-2">Direction</th>
              <th className="px-3 py-2">Timeframe</th>
              <th className="px-3 py-2">Status</th>
              <th className="px-3 py-2 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-terminal-border/60">
            {strategies.map((s) => (
              <tr key={s.id} className="hover:bg-terminal-card/50">
                <td className="px-3 py-2.5">
                  <div className="font-semibold text-terminal-fg">{s.name}</div>
                  <div className="text-[10px] text-terminal-muted">{s.description}</div>
                </td>
                <td className="px-3 py-2.5 font-mono text-terminal-fg">{s.underlying_symbol}</td>
                <td className="px-3 py-2.5 font-mono text-amber-500">{s.trade_direction}</td>
                <td className="px-3 py-2.5 font-mono text-terminal-muted">{s.timeframe}</td>
                <td className="px-3 py-2.5">
                  <span className={`px-2 py-0.5 rounded text-[10px] font-semibold ${s.is_enabled ? 'bg-emerald-500/20 text-emerald-500' : 'bg-terminal-card text-terminal-muted'}`}>
                    {s.is_enabled ? 'ENABLED' : 'DISABLED'}
                  </span>
                  {s.is_enabled && !automationActive && (
                    <span className="ml-1.5 text-[10px] text-amber-500 font-medium">(Scheduler inactive)</span>
                  )}
                </td>
                <td className="px-3 py-2.5 text-right space-x-1.5 whitespace-nowrap">
                  <button
                    onClick={() => dryRun(s)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-terminal-card border border-terminal-border text-terminal-fg"
                  >
                    <Play className="w-3 h-3" /> Test Bar
                  </button>
                  <button
                    onClick={() => toggleStrategy(s)}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded font-semibold ${
                      s.is_enabled ? 'bg-red-600 hover:bg-red-500 text-white' : 'bg-emerald-600 hover:bg-emerald-500 text-white'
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

      <div className="rounded-xl bg-terminal-surface border border-terminal-border p-4 space-y-2">
        <h3 className="text-sm font-semibold text-terminal-fg">Generated Trading Signals & Decision Audit</h3>
        {signals.length === 0 ? (
          <p className="text-xs text-terminal-muted">No signals generated yet. Enable a strategy or click Test Bar above.</p>
        ) : (
          <div className="space-y-2 max-h-80 overflow-y-auto">
            {signals.map((sig) => (
              <div key={sig.id} className="p-3 rounded-lg bg-terminal-bg border border-terminal-border text-xs">
                <div className="flex flex-wrap justify-between gap-2">
                  <span className="font-bold text-terminal-fg">
                    {sig.action} · {sig.trading_symbol} @ ₹{sig.signal_price}
                  </span>
                  <span className="text-terminal-muted font-mono">
                    {sig.execution_mode} · {sig.status} · {sig.candle_start_time}
                  </span>
                </div>
                <p className="mt-1 text-terminal-fg">{sig.reason}</p>
                {sig.block_reason && <p className="mt-1 text-amber-500">Blocked: {sig.block_reason}</p>}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
