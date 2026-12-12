import React from 'react';
import { Briefcase, PieChart } from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import { compactInr, inr } from '../lib/format';
import { Badge, Button, Card, CardSkeleton, DataTable, DataTableColumn, EmptyState, PageHeader, StatTile } from '../components/ui';

export const Portfolio: React.FC = () => {
  const { portfolioSummary, setActivePage } = useAppStore();
  const p = portfolioSummary;

  const holdings: any[] = p?.holdings || [];

  const holdingCols: DataTableColumn<any>[] = [
    {
      key: 'symbol',
      header: 'Symbol',
      sortValue: (h) => h.trading_symbol,
      csvValue: (h) => h.trading_symbol,
      render: (h) => (
        <div>
          <div className="font-semibold text-terminal-fg">{h.trading_symbol}</div>
          <div className="text-2xs text-terminal-muted">{h.exchange || 'NSE'}</div>
        </div>
      ),
    },
    { key: 'qty', header: 'Qty', numeric: true, sortValue: (h) => h.quantity, csvValue: (h) => h.quantity, render: (h) => h.quantity },
    { key: 'avg', header: 'Avg Price', numeric: true, csvValue: (h) => h.average_price, render: (h) => inr(h.average_price) },
    { key: 'ltp', header: 'Last Price', numeric: true, csvValue: (h) => h.last_price, render: (h) => inr(h.last_price) },
    {
      key: 'pnl',
      header: 'P&L',
      numeric: true,
      csvValue: (h) => ((h.last_price || 0) - (h.average_price || 0)) * (h.quantity || 0),
      render: (h) => {
        const pnl = ((h.last_price || 0) - (h.average_price || 0)) * (h.quantity || 0);
        return <span className={pnl >= 0 ? 'text-bull font-semibold' : 'text-bear font-semibold'}>{inr(pnl)}</span>;
      },
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Portfolio Overview"
        icon={<PieChart className="w-5 h-5" />}
        subtitle="Complete breakdown of available funds, margin, equity, exposure, realized/unrealized P&L, and holdings."
        actions={<Badge variant="warn">{p?.execution_mode || 'PAPER'} PORTFOLIO</Badge>}
      />

      {!p ? (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          {Array.from({ length: 8 }).map((_, i) => <CardSkeleton key={i} />)}
        </div>
      ) : (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <StatTile label="Available Funds" value={compactInr(p.available_funds)} accent="bull" />
          <StatTile label="Used Margin" value={compactInr(p.used_margin)} />
          <StatTile label="Account Equity" value={compactInr(p.account_equity)} />
          <StatTile label="Capital Exposure" value={compactInr(p.capital_exposure)} />
          <StatTile label="Today's P&L" value={inr(p.today_pnl)} accent={(p.today_pnl ?? 0) >= 0 ? 'bull' : 'bear'} />
          <StatTile label="Overall P&L" value={inr(p.overall_pnl)} accent={(p.overall_pnl ?? 0) >= 0 ? 'bull' : 'bear'} />
          <StatTile label="Realized P&L" value={inr(p.realized_pnl)} accent={(p.realized_pnl ?? 0) >= 0 ? 'bull' : 'bear'} />
          <StatTile label="Estimated Charges" value={inr(p.estimated_charges)} />
        </div>
      )}

      <Card
        title={`Portfolio Summary & Holdings (${holdings.length})`}
        actions={
          <Button variant="primary" size="sm" leftIcon={<Briefcase className="w-3.5 h-3.5" />} onClick={() => setActivePage('positions')}>
            Open Position Manager
          </Button>
        }
      >
        <div className="mb-3 text-xs text-terminal-muted flex flex-wrap gap-4">
          <span>Open Positions: <strong className="text-terminal-fg tp-num">{p?.open_positions?.length ?? 0}</strong></span>
          <span>Closed Trades: <strong className="text-terminal-fg tp-num">{p?.closed_positions?.length ?? 0}</strong></span>
          <span>Holdings: <strong className="text-terminal-fg tp-num">{holdings.length}</strong></span>
        </div>

        <DataTable
          columns={holdingCols}
          data={holdings}
          rowKey={(h, i) => `${h.trading_symbol}-${i}`}
          exportFileName="tradepulse-holdings.csv"
          emptyState={
            <EmptyState
              icon={<PieChart className="w-5 h-5" />}
              title="No equity delivery holdings"
              description="Synced broker holdings or long-term CNC equity holdings will appear here."
              action={
                <Button size="sm" variant="secondary" onClick={() => setActivePage('positions')}>
                  View Active Positions
                </Button>
              }
            />
          }
        />
      </Card>
    </div>
  );
};
