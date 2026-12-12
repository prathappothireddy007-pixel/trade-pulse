import React, { useEffect, useState } from 'react';
import { AlertTriangle, Cpu, Play, Power, RefreshCw } from 'lucide-react';
import { apiRequest } from '../services/api';
import { useAppStore } from '../store/useAppStore';
import { StrategyItem } from '../types';
import { compactInr, inr, relativeTime } from '../lib/format';
import {
  Badge,
  Button,
  Card,
  DataTable,
  DataTableColumn,
  EmptyState,
  PageHeader,
  StatTile,
  toast,
} from '../components/ui';

export const AlgoTrading: React.FC = () => {
  const { user, refreshCoreData, portfolioSummary, recentOrders, riskConfig, changeTradingMode, systemHealth } = useAppStore();
  const [strategies, setStrategies] = useState<StrategyItem[]>([]);
  const [signals, setSignals] = useState<any[]>([]);
  const [worker, setWorker] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [toggleWarning, setToggleWarning] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const [st, sig, wk] = await Promise.all([
        apiRequest<StrategyItem[]>('/api/strategies'),
        apiRequest<any[]>('/api/strategies/signals?limit=30'),
        apiRequest('/api/trading/worker/status'),
      ]);
      setStrategies(st);
      setSignals(sig);
      setWorker(wk);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load().catch(() => {});
  }, []);

  const automationActive = Boolean(worker?.running || worker?.runs_on_cron);
  const lastCronAge = worker?.last_cron_ist ? relativeTime(worker.last_cron_ist) : null;

  const toggleStrategy = async (s: StrategyItem) => {
    try {
      const nextEnabled = !s.is_enabled;
      await apiRequest(`/api/strategies/${s.id}/toggle?enabled=${nextEnabled}`, { method: 'POST' });
      if (nextEnabled && !automationActive) {
        setToggleWarning(
          `Enabled "${s.name}", but backend automation is not currently running/scheduled. Strategies will not auto-fire when your browser is closed until scheduled cron or local worker is active.`
        );
      } else {
        setToggleWarning(null);
      }
      toast.success(`${nextEnabled ? 'Enabled' : 'Disabled'} ${s.name}`);
      await load();
      await refreshCoreData();
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const dryRun = async (s: StrategyItem) => {
    try {
      const res = await apiRequest(`/api/strategies/${s.id}/evaluate`, { method: 'POST' });
      if (res.signal) {
        toast.success(`Signal Detected: ${res.signal.action} @ ${inr(res.signal.signal_price)} — ${res.signal.reason}`);
      } else {
        toast.info(`No signal triggered on the latest completed 5m candle for ${s.underlying_symbol}.`);
      }
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const strategyCols: DataTableColumn<StrategyItem>[] = [
    {
      key: 'name',
      header: 'Strategy',
      sortValue: (s) => s.name,
      render: (s) => (
        <div>
          <div className="font-semibold text-terminal-fg">{s.name}</div>
          <div className="text-2xs text-terminal-muted">{s.description}</div>
        </div>
      ),
    },
    { key: 'sym', header: 'Underlying', sortValue: (s) => s.underlying_symbol, render: (s) => <span className="tp-num font-semibold">{s.underlying_symbol}</span> },
    { key: 'dir', header: 'Direction', render: (s) => <Badge variant="warn">{s.trade_direction}</Badge> },
    { key: 'tf', header: 'Interval', render: (s) => <span className="tp-num text-terminal-muted">{s.timeframe}</span> },
    {
      key: 'status',
      header: 'Status',
      sortValue: (s) => (s.is_enabled ? 1 : 0),
      render: (s) => (
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge variant={s.is_enabled ? 'bull' : 'neutral'} dot={s.is_enabled} pulse={s.is_enabled}>
            {s.is_enabled ? 'ENABLED' : 'DISABLED'}
          </Badge>
          {s.is_enabled && !automationActive && (
            <span className="text-2xs text-warn font-medium">(Scheduler inactive)</span>
          )}
        </div>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (s) => (
        <div className="inline-flex gap-1.5 whitespace-nowrap">
          <Button size="sm" variant="secondary" leftIcon={<Play className="w-3 h-3" />} onClick={() => dryRun(s)}>
            Test Bar
          </Button>
          <Button
            size="sm"
            variant={s.is_enabled ? 'danger' : 'success'}
            leftIcon={<Power className="w-3 h-3" />}
            onClick={() => toggleStrategy(s)}
          >
            {s.is_enabled ? 'Disable' : 'Enable'}
          </Button>
        </div>
      ),
    },
  ];

  const engineStateLabel = worker?.running
    ? 'Worker: active'
    : worker?.runs_on_cron
    ? `Scheduled: active${lastCronAge ? ` (${lastCronAge})` : ''}`
    : 'Not scheduled';

  return (
    <div className="space-y-6">
      <PageHeader
        title="Automated Options Trading Engine"
        icon={<Cpu className="w-5 h-5" />}
        subtitle={
          worker?.running
            ? 'Local background worker is running independently of browser tabs.'
            : worker?.runs_on_cron
            ? 'Scheduled via Vercel Cron during market hours (09:00–15:35 IST, up to 15-minute intervals on Hobby).'
            : 'No background worker or cron scheduler is currently active. Strategies evaluate via Test Bar or scheduled cron ticks.'
        }
        actions={
          <div className="flex flex-wrap gap-2">
            <Button
              variant="danger"
              onClick={async () => {
                if (!systemHealth?.allow_live_trading) {
                  toast.info('Automated Live Trading is currently paused on this server. Paper Trading remains active.');
                  return;
                }
                try {
                  await changeTradingMode('AUTO_LIVE', true);
                  toast.success('Automated Live Trading activated.');
                } catch (err: any) {
                  toast.error(err.message || 'Cannot activate Automated Live Trading.');
                }
              }}
            >
              Activate Auto Live
            </Button>
            <Button
              variant="secondary"
              onClick={async () => {
                await apiRequest(`/api/trading/emergency/pause?paused=${!riskConfig?.automation_paused}`, { method: 'POST' });
                toast.info(riskConfig?.automation_paused ? 'Automation resumed' : 'New entries paused');
                await load();
                await refreshCoreData();
              }}
            >
              {riskConfig?.automation_paused ? 'Resume Automation' : 'Pause New Entries'}
            </Button>
            <Button variant="secondary" leftIcon={<RefreshCw className="w-3.5 h-3.5" />} onClick={load}>
              Refresh
            </Button>
          </div>
        }
      />

      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
        <StatTile label="Automation Engine" value={engineStateLabel} accent={automationActive ? 'bull' : 'default'} />
        <StatTile label="Execution Mode" value={user?.trading_mode || 'PAPER'} />
        <StatTile
          label="Last Market Tick"
          value={worker?.last_tick_ist ? new Date(worker.last_tick_ist).toLocaleTimeString('en-IN') : '-'}
        />
        <StatTile
          label="Orders / Pos"
          value={`${recentOrders.length} / ${portfolioSummary?.open_positions?.length ?? 0}`}
        />
        <StatTile label="Risk Exposure" value={compactInr(portfolioSummary?.capital_exposure ?? 0)} />
        <StatTile
          label="Enabled / Health"
          value={`${strategies.filter((s) => s.is_enabled).length}/${strategies.length}`}
          hint={systemHealth?.database === 'HEALTHY' ? 'Database Healthy' : 'Check Health'}
        />
      </div>

      {toggleWarning && (
        <div className="p-3.5 rounded-xl bg-warn/15 border border-warn/40 text-xs text-warn flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{toggleWarning}</span>
        </div>
      )}

      <Card title="Strategy Automation Controls (Educational Templates Disabled by Default)" padding="none">
        <div className="p-3">
          <DataTable
            columns={strategyCols}
            data={strategies}
            rowKey={(s) => s.id}
            loading={loading && strategies.length === 0}
            emptyState={
              <EmptyState
                icon={<Cpu className="w-5 h-5" />}
                title="No strategies configured"
                description="Create a strategy rule in Strategy Builder to automate 5m bar evaluation."
              />
            }
          />
        </div>
      </Card>

      <Card title="Generated Trading Signals & Decision Audit">
        {signals.length === 0 ? (
          <EmptyState
            icon={<Cpu className="w-5 h-5" />}
            title="No signals generated yet"
            description="Enable a strategy or click Test Bar above to evaluate the latest completed 5-minute candle."
          />
        ) : (
          <div className="space-y-2 max-h-80 overflow-y-auto">
            {signals.map((sig) => (
              <div key={sig.id} className="p-3 rounded-xl bg-terminal-bg border border-terminal-border text-xs">
                <div className="flex flex-wrap justify-between gap-2">
                  <span className="font-bold text-terminal-fg tp-num">
                    {sig.action} · {sig.trading_symbol} @ {inr(sig.signal_price)}
                  </span>
                  <span className="text-terminal-muted tp-num text-2xs">
                    {sig.execution_mode} · {sig.status} · {sig.candle_start_time}
                  </span>
                </div>
                <p className="mt-1 text-terminal-fg leading-snug">{sig.reason}</p>
                {sig.block_reason && <p className="mt-1 text-warn">Blocked: {sig.block_reason}</p>}
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
};
