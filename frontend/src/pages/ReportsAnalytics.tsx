import React, { useEffect, useState } from 'react';
import { BarChart3, Download } from 'lucide-react';
import { apiRequest, downloadWithAuth } from '../services/api';
import { cn } from '../lib/cn';
import { inr, pct, signClass } from '../lib/format';
import {
  Button,
  Card,
  CardSkeleton,
  DataTable,
  DataTableColumn,
  EmptyState,
  PageHeader,
  SegmentedTabs,
  StatTile,
  toast,
} from '../components/ui';

export const ReportsAnalytics: React.FC = () => {
  const [modeFilter, setModeFilter] = useState<'PAPER' | 'LIVE'>('PAPER');
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    try {
      const res = await apiRequest(`/api/portfolio/analytics?mode=${modeFilter}`);
      setData(res);
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load().catch(() => {});
  }, [modeFilter]);

  const strategyCols: DataTableColumn<any>[] = [
    { key: 'strategy', header: 'Strategy', sortValue: (s) => s.strategy, csvValue: (s) => s.strategy, render: (s) => <span className="font-semibold text-terminal-fg">{s.strategy}</span> },
    { key: 'trades', header: 'Trades', numeric: true, sortValue: (s) => s.trades, csvValue: (s) => s.trades, render: (s) => s.trades },
    { key: 'win_rate', header: 'Win Rate', numeric: true, sortValue: (s) => s.win_rate, csvValue: (s) => s.win_rate, render: (s) => pct(s.win_rate, 1, false) },
    { key: 'net_pnl', header: 'Net P&L', numeric: true, sortValue: (s) => s.net_pnl, csvValue: (s) => s.net_pnl, render: (s) => <span className={signClass(s.net_pnl)}>{inr(s.net_pnl)}</span> },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Reports & Performance Analytics"
        icon={<BarChart3 className="w-5 h-5" />}
        subtitle="Simulated Paper and Real Live performance remain strictly separated. Computed from confirmed records only."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <SegmentedTabs
              layoutId="analytics-mode-tabs"
              value={modeFilter}
              onChange={(v) => setModeFilter(v as 'PAPER' | 'LIVE')}
              options={[
                { value: 'PAPER', label: 'Paper (Simulated)' },
                { value: 'LIVE', label: 'Live (Real)' },
              ]}
            />
            <Button
              variant="secondary"
              size="sm"
              leftIcon={<Download className="w-3.5 h-3.5" />}
              onClick={() => downloadWithAuth(`/api/portfolio/reports/export/csv?mode=${modeFilter}`, `analytics_${modeFilter.toLowerCase()}.csv`)}
            >
              CSV
            </Button>
            <Button
              variant="secondary"
              size="sm"
              leftIcon={<Download className="w-3.5 h-3.5" />}
              onClick={() => downloadWithAuth(`/api/portfolio/reports/export/pdf?mode=${modeFilter}`, `analytics_${modeFilter.toLowerCase()}.pdf`)}
            >
              PDF
            </Button>
          </div>
        }
      />

      {loading && !data ? (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          {Array.from({ length: 4 }).map((_, i) => <CardSkeleton key={i} />)}
        </div>
      ) : data && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <StatTile label="Closed Trades" value={String(data.total_closed_trades)} />
            <StatTile label="Win Rate" value={pct(data.win_rate, 1, false)} accent={data.win_rate >= 50 ? 'bull' : 'default'} />
            <StatTile
              label="Net Realized P&L"
              value={inr(data.net_realized_pnl)}
              accent={data.net_realized_pnl >= 0 ? 'bull' : 'bear'}
            />
            <StatTile
              label="Costs & Slippage"
              value={inr(data.total_transaction_costs)}
              hint={`Slippage: ${inr(data.total_slippage)}`}
            />
          </div>

          <div className="grid md:grid-cols-2 gap-4">
            <Card title="Strategy-Wise Performance" padding="none">
              <div className="p-3">
                <DataTable
                  columns={strategyCols}
                  data={data.strategy_performance || []}
                  rowKey={(sp, i) => `${sp.strategy}-${i}`}
                  exportFileName={`strategy_perf_${modeFilter.toLowerCase()}.csv`}
                  emptyState={
                    <EmptyState
                      icon={<BarChart3 className="w-5 h-5" />}
                      title="No closed strategy trades yet"
                      description="Complete trades in Paper or Live mode to break down performance per strategy."
                    />
                  }
                />
              </div>
            </Card>

            <Card title="Daily P&L Calendar Heatmap">
              {data.daily_pnl.length === 0 ? (
                <EmptyState
                  icon={<BarChart3 className="w-5 h-5" />}
                  title="No daily P&L records yet"
                  description="Close trades to populate daily profit and drawdown heatmap blocks."
                />
              ) : (
                <div className="flex flex-wrap gap-2">
                  {data.daily_pnl.map((d: any) => (
                    <div
                      key={d.date}
                      className={cn(
                        'px-3 py-2 rounded-xl border tp-num text-xs',
                        d.pnl >= 0
                          ? 'bg-bull/15 border-bull/35 text-bull'
                          : 'bg-bear/15 border-bear/35 text-bear'
                      )}
                    >
                      <div className="text-2xs opacity-80">{d.date}</div>
                      <div className="font-bold mt-0.5">{inr(d.pnl)}</div>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </div>
        </>
      )}
    </div>
  );
};
