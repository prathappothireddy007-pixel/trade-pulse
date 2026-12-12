import React, { useEffect, useState } from 'react';
import { AlertTriangle, Download, History, Play } from 'lucide-react';
import { apiRequest, downloadWithAuth } from '../services/api';
import { StrategyItem } from '../types';
import { cn } from '../lib/cn';
import { inr, pct, signClass } from '../lib/format';
import {
  Badge,
  Button,
  Card,
  DataTable,
  DataTableColumn,
  EmptyState,
  Input,
  PageHeader,
  Select,
  StatTile,
  toast,
} from '../components/ui';

export const Backtesting: React.FC = () => {
  const [strategies, setStrategies] = useState<StrategyItem[]>([]);
  const [strategyId, setStrategyId] = useState<number>(0);
  const [symbol, setSymbol] = useState('NIFTY 50');
  const [interval, setInterval] = useState('5m');
  const [capital, setCapital] = useState(500000);
  const [quantity, setQuantity] = useState(75);
  const [slPct, setSlPct] = useState(1.5);
  const [tgtPct, setTgtPct] = useState(3.0);
  const [dataInfo, setDataInfo] = useState<{ data_days: number; data_bars: number; start_date?: string; end_date?: string } | null>(null);
  const [result, setResult] = useState<any>(null);
  const [loading, setLoading] = useState(false);

  const loadInit = async () => {
    const [st, hist] = await Promise.all([
      apiRequest<StrategyItem[]>('/api/strategies'),
      apiRequest<any[]>('/api/backtest/history'),
    ]);
    setStrategies(st);
    if (st.length && !strategyId) setStrategyId(st[0].id);
    if (hist.length && !result) setResult({ id: hist[0].id, ...hist[0].metrics });
  };

  useEffect(() => {
    loadInit().catch(() => {});
  }, []);

  useEffect(() => {
    apiRequest(`/api/backtest/data-info?symbol=${encodeURIComponent(symbol)}&interval=${interval}`)
      .then(setDataInfo)
      .catch(() => {});
  }, [symbol, interval]);

  const run = async () => {
    setLoading(true);
    try {
      const res = await apiRequest('/api/backtest/run', {
        method: 'POST',
        body: JSON.stringify({
          strategy_id: strategyId,
          trading_symbol: symbol,
          interval,
          starting_capital: capital,
          quantity,
          slippage_bps: 5,
          stop_loss_pct: slPct,
          target_pct: tgtPct,
          walk_forward_split: 0.7,
        }),
      });
      setResult(res);
      toast.success(`Backtest completed (${res.total_trades} trades over ${res.data_days ?? '-'} days).`);
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  };

  const insufficientBars = (dataInfo?.data_bars ?? 0) < 30;

  const tradeCols: DataTableColumn<any>[] = [
    { key: 'entry_time', header: 'Entry Time', render: (t) => <span className="tp-num text-2xs text-terminal-muted">{t.entry_time}</span> },
    { key: 'exit_time', header: 'Exit Time', render: (t) => <span className="tp-num text-2xs text-terminal-muted">{t.exit_time}</span> },
    { key: 'side', header: 'Side', render: (t) => <Badge variant={t.side === 'LONG' ? 'bull' : 'bear'}>{t.side}</Badge> },
    { key: 'entry', header: 'Entry', numeric: true, render: (t) => inr(t.entry_price) },
    { key: 'exit', header: 'Exit', numeric: true, render: (t) => inr(t.exit_price) },
    { key: 'pnl', header: 'Net P&L', numeric: true, sortValue: (t) => t.pnl, render: (t) => <span className={signClass(t.pnl)}>{inr(t.pnl)}</span> },
    { key: 'reason', header: 'Exit Reason', render: (t) => t.exit_reason },
    { key: 'sample', header: 'Sample', render: (t) => <Badge variant="warn">{t.sample}</Badge> },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Historical Backtesting & Walk-Forward"
        icon={<History className="w-5 h-5" />}
        subtitle="Zero look-ahead bias: signals computed on bar i close execute at bar i+1 open with slippage and transaction costs."
      />

      <Card padding="md" className="space-y-3">
        <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-8 gap-3 text-xs items-end">
          <div className="col-span-2">
            <Select
              label="Strategy"
              value={String(strategyId)}
              onChange={(e) => setStrategyId(Number(e.target.value))}
              options={strategies.map((s) => ({ value: String(s.id), label: s.name }))}
            />
          </div>
          <Select
            label="Instrument"
            value={symbol}
            onChange={(e) => setSymbol(e.target.value)}
            options={[
              { value: 'NIFTY 50', label: 'NIFTY 50' },
              { value: 'BANKNIFTY', label: 'BANKNIFTY' },
              { value: 'FINNIFTY', label: 'FINNIFTY' },
              { value: 'RELIANCE', label: 'RELIANCE' },
              { value: 'HDFCBANK', label: 'HDFCBANK' },
            ]}
          />
          <Select
            label="Interval"
            value={interval}
            onChange={(e) => setInterval(e.target.value)}
            options={[
              { value: '5m', label: '5m' },
              { value: '15m', label: '15m' },
              { value: '1h', label: '1h' },
            ]}
          />
          <Input label="Capital (₹)" type="number" mono value={capital} onChange={(e) => setCapital(Number(e.target.value))} />
          <Input label="Qty" type="number" mono value={quantity} onChange={(e) => setQuantity(Number(e.target.value))} />
          <div className="grid grid-cols-2 gap-1.5">
            <Input label="SL%" type="number" step="0.5" mono value={slPct} onChange={(e) => setSlPct(Number(e.target.value))} />
            <Input label="Tgt%" type="number" step="0.5" mono value={tgtPct} onChange={(e) => setTgtPct(Number(e.target.value))} />
          </div>
          <Button variant="success" size="md" loading={loading} disabled={loading || insufficientBars} leftIcon={<Play className="w-3.5 h-3.5" />} onClick={run} className="w-full">
            {loading ? 'Running...' : 'Run'}
          </Button>
        </div>

        {dataInfo && (
          <div className="text-2xs text-terminal-muted flex justify-end">
            <span>
              Data available: <strong className="text-terminal-fg tp-num">{dataInfo.data_days} days</strong> ({dataInfo.data_bars} bars
              {dataInfo.start_date && dataInfo.end_date ? `, ${dataInfo.start_date} to ${dataInfo.end_date}` : ''})
              {insufficientBars ? ' — minimum 30 bars required' : ''}
            </span>
          </div>
        )}
      </Card>

      {result && (
        <>
          <div className="text-xs font-semibold text-terminal-fg tp-num">
            Tested {result.start_date} to {result.end_date} · {result.total_trades} trades ({result.data_days ?? '-'} trading days / {result.data_bars ?? '-'} bars)
          </div>

          {result.sample_warning && (
            <div className="p-3.5 rounded-xl bg-warn/15 border border-warn/40 text-xs text-warn flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{result.sample_warning}</span>
            </div>
          )}

          <div className="grid grid-cols-2 md:grid-cols-6 gap-3">
            <StatTile label="Net P&L" value={inr(result.net_pnl)} delta={pct(result.return_pct)} deltaPositive={result.net_pnl >= 0} />
            <StatTile label="Trades" value={`${result.total_trades} (${result.winning_trades}W/${result.losing_trades}L)`} />
            <StatTile label="Win Rate" value={pct(result.win_rate, 1, false)} />
            <StatTile
              label="Profit Factor"
              value={result.profit_factor === null || result.profit_factor === undefined ? '-' : String(result.profit_factor)}
            />
            <StatTile label="Max Drawdown" value={pct(result.max_drawdown_pct, 2, false)} accent="bear" />
            <StatTile
              label="Walk-Forward OOS"
              value={inr(result.walk_forward?.out_of_sample_pnl ?? 0)}
              hint={`IS: ${inr(result.walk_forward?.in_sample_pnl ?? 0)}`}
            />
          </div>

          <Card
            title="Equity Curve & Export"
            actions={
              result.id ? (
                <div className="flex gap-2">
                  <Button size="sm" variant="secondary" leftIcon={<Download className="w-3.5 h-3.5" />} onClick={() => downloadWithAuth(`/api/backtest/${result.id}/export/csv`, `backtest_${result.id}.csv`)}>
                    CSV
                  </Button>
                  <Button size="sm" variant="secondary" leftIcon={<Download className="w-3.5 h-3.5" />} onClick={() => downloadWithAuth(`/api/backtest/${result.id}/export/pdf`, `backtest_${result.id}.pdf`)}>
                    PDF
                  </Button>
                </div>
              ) : undefined
            }
          >
            <div className="h-32 flex items-end gap-0.5 pt-2 border-b border-terminal-border">
              {(result.equity_curve || []).slice(-100).map((pt: any, i: number) => {
                const eqs = (result.equity_curve || []).slice(-100).map((x: any) => x.equity);
                const minEq = Math.min(...eqs);
                const maxEq = Math.max(...eqs);
                const span = Math.max(1, maxEq - minEq);
                const h = Math.max(8, Math.round(((pt.equity - minEq) / span) * 100));
                return (
                  <div
                    key={i}
                    title={`${pt.start_time}: ${inr(pt.equity)} (DD ${pt.drawdown_pct}%)`}
                    className={cn('flex-1 rounded-t', pt.equity >= result.starting_capital ? 'bg-bull/75' : 'bg-bear/75')}
                    style={{ height: `${h}%` }}
                  />
                );
              })}
            </div>
            <p className="text-2xs text-warn italic mt-2">{result.disclaimer}</p>
          </Card>

          <DataTable
            columns={tradeCols}
            data={result.trades || []}
            rowKey={(_, i) => i}
            emptyState={
              <EmptyState
                icon={<History className="w-5 h-5" />}
                title="No historical trades triggered"
                description="This strategy produced zero completed entries in the available historical sample."
              />
            }
          />
        </>
      )}
    </div>
  );
};
