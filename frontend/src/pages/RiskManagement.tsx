import React, { useEffect, useState } from 'react';
import { CheckCircle2, Save, ShieldAlert, XCircle } from 'lucide-react';
import { apiRequest } from '../services/api';
import { useAppStore } from '../store/useAppStore';

export const RiskManagement: React.FC = () => {
  const { refreshCoreData } = useAppStore();
  const [cfg, setCfg] = useState<any>(null);
  const [readiness, setReadiness] = useState<any>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const load = async () => {
    const [c, r] = await Promise.all([
      apiRequest('/api/risk/config'),
      apiRequest('/api/risk/live-readiness'),
    ]);
    setCfg(c);
    setReadiness(r);
  };

  useEffect(() => {
    load().catch(() => {});
  }, []);

  const save = async () => {
    await apiRequest('/api/risk/config', {
      method: 'PUT',
      body: JSON.stringify(cfg),
    });
    setMsg('Risk limits saved and enforced immediately.');
    await load();
    await refreshCoreData();
    setTimeout(() => setMsg(null), 3500);
  };

  if (!cfg) return <div className="text-sm text-terminal-muted">Loading risk configuration...</div>;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-terminal-fg flex items-center gap-2">
            <ShieldAlert className="w-5 h-5 text-amber-500" /> Risk Management System
          </h1>
          <p className="text-xs text-terminal-muted">
            Risk controls have strict priority over every strategy. No strategy can bypass these limits.
          </p>
        </div>
        <button onClick={save} className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white">
          <Save className="w-4 h-4" /> Save Risk Rules
        </button>
      </div>

      {msg && <div className="p-2.5 rounded-lg bg-emerald-500/15 border border-emerald-500/40 text-xs text-emerald-500">{msg}</div>}

      {readiness && (
        <div className="p-4 rounded-xl bg-terminal-surface border border-terminal-border space-y-2 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-terminal-fg">Live Trading Safety Gate Checklist</span>
            <span className={`px-2 py-0.5 rounded font-semibold ${readiness.ready_for_live ? 'bg-emerald-500/20 text-emerald-500' : 'bg-amber-500/20 text-amber-500'}`}>
              {readiness.ready_for_live ? 'READY' : 'LIVE BLOCKED (SAFE)'}
            </span>
          </div>
          <div className="grid sm:grid-cols-2 gap-2">
            {readiness.checks.map((ch: any, i: number) => (
              <div key={i} className="flex items-center gap-2 p-2 rounded bg-terminal-bg border border-terminal-border">
                {ch.passed ? <CheckCircle2 className="w-4 h-4 text-emerald-500" /> : <XCircle className="w-4 h-4 text-red-500" />}
                <span className="text-terminal-fg">{ch.label}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="p-4 rounded-xl bg-terminal-surface border border-terminal-border grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
        <div>
          <label className="text-terminal-muted block mb-1">Stop-Loss Mode</label>
          <select value={cfg.stop_loss_type} onChange={(e) => setCfg({ ...cfg, stop_loss_type: e.target.value })} className="w-full px-3 py-2 rounded bg-terminal-bg border border-terminal-border text-terminal-fg">
            <option value="PERCENTAGE">Percentage (%)</option>
            <option value="FIXED">Fixed Points (₹)</option>
            <option value="ATR">ATR-Based (1.5x ATR)</option>
          </select>
        </div>
        {[
          ['stop_loss_value', 'Stop-Loss Value'],
          ['target_value', 'Target Profit (%)'],
          ['trailing_sl_pct', 'Trailing SL (%)'],
          ['max_daily_loss', 'Max Daily Loss (₹)'],
          ['max_capital_exposure', 'Max Capital Exposure (₹)'],
          ['max_loss_per_trade', 'Max Loss Per Trade (₹)'],
          ['max_position_qty', 'Max Position Quantity'],
          ['max_simultaneous_positions', 'Max Simultaneous Positions'],
          ['max_daily_trades', 'Max Daily Trades'],
          ['max_orders_per_minute', 'Max Orders / Minute'],
          ['consecutive_loss_limit', 'Consecutive Loss Limit'],
          ['cooldown_minutes', 'Cooldown Minutes'],
          ['min_account_balance', 'Min Account Balance (₹)'],
          ['max_slippage_pct', 'Max Slippage (%)'],
          ['min_option_volume', 'Min Option Volume'],
          ['min_option_oi', 'Min Option OI'],
          ['max_bid_ask_spread_pct', 'Max Bid-Ask Spread (%)'],
          ['max_data_age_seconds', 'Max Stale Data Age (s)'],
        ].map(([k, label]) => (
          <div key={k}>
            <label className="text-terminal-muted block mb-1">{label}</label>
            <input
              type="number"
              value={cfg[k]}
              onChange={(e) => setCfg({ ...cfg, [k]: Number(e.target.value) })}
              className="w-full px-3 py-2 rounded bg-terminal-bg border border-terminal-border text-terminal-fg font-mono"
            />
          </div>
        ))}

        <div>
          <label className="text-terminal-muted block mb-1">Session Start (IST)</label>
          <input value={cfg.allowed_start_time} onChange={(e) => setCfg({ ...cfg, allowed_start_time: e.target.value })} className="w-full px-3 py-2 rounded bg-terminal-bg border border-terminal-border text-terminal-fg font-mono" />
        </div>
        <div>
          <label className="text-terminal-muted block mb-1">Session End (IST)</label>
          <input value={cfg.allowed_end_time} onChange={(e) => setCfg({ ...cfg, allowed_end_time: e.target.value })} className="w-full px-3 py-2 rounded bg-terminal-bg border border-terminal-border text-terminal-fg font-mono" />
        </div>
        <div className="sm:col-span-2">
          <label className="text-terminal-muted block mb-1">Allowed Instruments Whitelist (comma-separated, blank = all)</label>
          <input
            value={(cfg.allowed_instruments || []).join(', ')}
            onChange={(e) =>
              setCfg({
                ...cfg,
                allowed_instruments: e.target.value
                  .split(',')
                  .map((s) => s.trim().toUpperCase())
                  .filter(Boolean),
              })
            }
            placeholder="e.g. NIFTY 50, BANKNIFTY, RELIANCE"
            className="w-full px-3 py-2 rounded bg-terminal-bg border border-terminal-border text-terminal-fg font-mono"
          />
        </div>
      </div>

      <div className="p-4 rounded-xl bg-terminal-surface border border-terminal-border flex flex-wrap gap-5 text-xs">
        <label className="flex items-center gap-2 text-terminal-fg cursor-pointer">
          <input type="checkbox" checked={cfg.prefer_broker_hosted_sl ?? true} onChange={(e) => setCfg({ ...cfg, prefer_broker_hosted_sl: e.target.checked })} />
          Prefer Broker-Hosted Protective Stop-Loss When Supported
        </label>
        <label className="flex items-center gap-2 text-terminal-fg cursor-pointer">
          <input type="checkbox" checked={cfg.trailing_sl_enabled} onChange={(e) => setCfg({ ...cfg, trailing_sl_enabled: e.target.checked })} />
          Enable Trailing Stop-Loss
        </label>
        <label className="flex items-center gap-2 text-terminal-fg cursor-pointer">
          <input type="checkbox" checked={cfg.block_expiry_day_new_entries} onChange={(e) => setCfg({ ...cfg, block_expiry_day_new_entries: e.target.checked })} />
          Block Automated Entries on Expiry Day
        </label>
        <label className="flex items-center gap-2 text-red-500 cursor-pointer">
          <input type="checkbox" checked={cfg.allow_uncovered_short_options} onChange={(e) => setCfg({ ...cfg, allow_uncovered_short_options: e.target.checked })} />
          Allow Uncovered Short Options (Disabled by Default)
        </label>
        <label className="flex items-center gap-2 text-amber-500 cursor-pointer">
          <input type="checkbox" checked={cfg.is_configured_for_live} onChange={(e) => setCfg({ ...cfg, is_configured_for_live: e.target.checked })} />
          Confirm Risk Limits Reviewed for Live Mode
        </label>
      </div>

      <p className="text-xs text-amber-500 italic">{cfg.stop_loss_disclaimer}</p>
    </div>
  );
};
