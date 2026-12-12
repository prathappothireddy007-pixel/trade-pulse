import React, { useEffect, useState } from 'react';
import { CheckCircle2, Save, ShieldAlert, XCircle } from 'lucide-react';
import { apiRequest } from '../services/api';
import { useAppStore } from '../store/useAppStore';
import { Badge, Button, Card, CardSkeleton, Input, PageHeader, Select, toast } from '../components/ui';

export const RiskManagement: React.FC = () => {
  const { refreshCoreData } = useAppStore();
  const [cfg, setCfg] = useState<any>(null);
  const [readiness, setReadiness] = useState<any>(null);
  const [saving, setSaving] = useState(false);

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
    setSaving(true);
    try {
      await apiRequest('/api/risk/config', {
        method: 'PUT',
        body: JSON.stringify(cfg),
      });
      toast.success('Risk limits saved and enforced immediately.');
      await load();
      await refreshCoreData();
    } catch (err: any) {
      toast.error(err.message || 'Unable to save risk rules.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Risk Management System"
        icon={<ShieldAlert className="w-5 h-5" />}
        subtitle="Risk controls have strict priority over every strategy. No strategy can bypass these limits."
        actions={
          <Button variant="success" loading={saving} leftIcon={<Save className="w-4 h-4" />} onClick={save}>
            Save Risk Rules
          </Button>
        }
      />

      {!cfg ? (
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {Array.from({ length: 4 }).map((_, i) => <CardSkeleton key={i} />)}
        </div>
      ) : (
        <>
          {readiness && (
            <Card
              title="Live Trading Safety Gate Checklist"
              actions={
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge variant={readiness.ready_for_live ? 'bull' : 'warn'}>
                    {readiness.ready_for_live ? 'MANUAL LIVE READY' : 'MANUAL LIVE LOCKED'}
                  </Badge>
                  <Badge variant={readiness.eligible_auto_live ? 'bull' : 'neutral'}>
                    {readiness.eligible_auto_live ? 'AUTO LIVE READY' : 'AUTO LIVE LOCKED'}
                  </Badge>
                </div>
              }
            >
              <div className="grid sm:grid-cols-2 gap-2.5 text-xs">
                {readiness.checks.map((ch: any, i: number) => (
                  <div key={i} className="flex items-start gap-2.5 p-2.5 rounded-xl bg-terminal-bg border border-terminal-border">
                    {ch.passed ? (
                      <CheckCircle2 className="w-4 h-4 text-bull shrink-0 mt-0.5" />
                    ) : (
                      <XCircle className="w-4 h-4 text-bear shrink-0 mt-0.5" />
                    )}
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-medium text-terminal-fg">{ch.label}</span>
                        {Array.isArray(ch.required_for) && !ch.required_for.includes('MANUAL_LIVE') && (
                          <span className="px-1.5 py-0.2 rounded bg-terminal-card text-[10px] text-terminal-muted">Auto Live only</span>
                        )}
                      </div>
                      {ch.detail && (
                        <div className={ch.passed ? 'text-2xs text-terminal-muted' : 'text-2xs text-warn'}>
                          {ch.detail}
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          )}

          <Card title="Hard Risk Limits & Pre-Trade Controls">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              <Select
                label="Stop-Loss Mode"
                value={cfg.stop_loss_type}
                onChange={(e) => setCfg({ ...cfg, stop_loss_type: e.target.value })}
                options={[
                  { value: 'PERCENTAGE', label: 'Percentage (%)' },
                  { value: 'FIXED', label: 'Fixed Points (₹)' },
                  { value: 'ATR', label: 'ATR-Based (1.5x ATR)' },
                ]}
              />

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
                <Input
                  key={k}
                  label={label}
                  type="number"
                  mono
                  value={cfg[k]}
                  onChange={(e) => setCfg({ ...cfg, [k]: Number(e.target.value) })}
                />
              ))}

              <Input
                label="Session Start (IST)"
                mono
                value={cfg.allowed_start_time}
                onChange={(e) => setCfg({ ...cfg, allowed_start_time: e.target.value })}
              />
              <Input
                label="Session End (IST)"
                mono
                value={cfg.allowed_end_time}
                onChange={(e) => setCfg({ ...cfg, allowed_end_time: e.target.value })}
              />
              <div className="sm:col-span-2">
                <Input
                  label="Allowed Instruments Whitelist (comma-separated, blank = all)"
                  mono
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
                />
              </div>
            </div>
          </Card>

          <Card title="Safety Policies & Authorizations">
            <div className="flex flex-wrap gap-5 text-xs">
              <label className="flex items-center gap-2 text-terminal-fg cursor-pointer">
                <input
                  type="checkbox"
                  checked={cfg.prefer_broker_hosted_sl ?? true}
                  onChange={(e) => setCfg({ ...cfg, prefer_broker_hosted_sl: e.target.checked })}
                />
                Prefer Broker-Hosted Protective Stop-Loss When Supported
              </label>
              <label className="flex items-center gap-2 text-terminal-fg cursor-pointer">
                <input
                  type="checkbox"
                  checked={cfg.trailing_sl_enabled}
                  onChange={(e) => setCfg({ ...cfg, trailing_sl_enabled: e.target.checked })}
                />
                Enable Trailing Stop-Loss
              </label>
              <label className="flex items-center gap-2 text-terminal-fg cursor-pointer">
                <input
                  type="checkbox"
                  checked={cfg.block_expiry_day_new_entries}
                  onChange={(e) => setCfg({ ...cfg, block_expiry_day_new_entries: e.target.checked })}
                />
                Block Automated Entries on Expiry Day
              </label>
              <label className="flex items-center gap-2 text-bear cursor-pointer font-medium">
                <input
                  type="checkbox"
                  checked={cfg.allow_uncovered_short_options}
                  onChange={(e) => setCfg({ ...cfg, allow_uncovered_short_options: e.target.checked })}
                />
                Allow Uncovered Short Options (Disabled by Default)
              </label>
              <label className="flex items-center gap-2 text-warn cursor-pointer font-medium">
                <input
                  type="checkbox"
                  checked={cfg.is_configured_for_live}
                  onChange={(e) => setCfg({ ...cfg, is_configured_for_live: e.target.checked })}
                />
                Confirm Risk Limits Reviewed for Live Mode
              </label>
            </div>
            {cfg.stop_loss_disclaimer && (
              <p className="text-xs text-warn italic mt-3">{cfg.stop_loss_disclaimer}</p>
            )}
          </Card>
        </>
      )}
    </div>
  );
};
