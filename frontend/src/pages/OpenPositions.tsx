import React, { useState } from 'react';
import { Briefcase } from 'lucide-react';
import { apiRequest } from '../services/api';
import { useAppStore } from '../store/useAppStore';
import { PositionItem } from '../types';
import { compactInr, inr, signClass } from '../lib/format';
import {
  Badge,
  Button,
  Card,
  CardSkeleton,
  DataTable,
  DataTableColumn,
  EmptyState,
  Input,
  PageHeader,
  Sheet,
  StatTile,
  toast,
} from '../components/ui';

export const OpenPositions: React.FC = () => {
  const { portfolioSummary, refreshCoreData, lastFilledPositionId } = useAppStore();
  const [closingTarget, setClosingTarget] = useState<PositionItem | null>(null);
  const [partialQty, setPartialQty] = useState<string>('');
  const [editingPos, setEditingPos] = useState<PositionItem | null>(null);
  const [slInput, setSlInput] = useState('');
  const [tgtInput, setTgtInput] = useState('');
  const [busy, setBusy] = useState(false);

  const openPositions: PositionItem[] = portfolioSummary?.open_positions || [];
  const closedPositions: PositionItem[] = portfolioSummary?.closed_positions || [];
  const totalUnrealized = openPositions.reduce((s, p) => s + Number(p.unrealized_pnl || 0), 0);
  const totalRealized = closedPositions.reduce((s, p) => s + Number(p.realized_pnl || 0), 0);

  const handleClose = async (pos: PositionItem) => {
    setBusy(true);
    try {
      const q = partialQty ? Number(partialQty) : pos.quantity;
      const qp = q > 0 && q < pos.quantity ? `&quantity=${q}` : '';
      await apiRequest(`/api/trading/positions/${pos.id}/close?confirm=true${qp}`, { method: 'POST' });
      toast.success(`Exit submitted for ${pos.trading_symbol} (${q} qty).`);
      setClosingTarget(null);
      setPartialQty('');
      await refreshCoreData();
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };

  const formatDuration = (openedAt?: string) => {
    if (!openedAt) return '-';
    const mins = Math.max(0, Math.floor((Date.now() - new Date(openedAt).getTime()) / 60000));
    if (mins < 60) return `${mins}m`;
    return `${Math.floor(mins / 60)}h ${mins % 60}m`;
  };

  const saveSlTarget = async () => {
    if (!editingPos) return;
    setBusy(true);
    try {
      await apiRequest(`/api/trading/positions/${editingPos.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          stop_loss: slInput ? Number(slInput) : null,
          target_price: tgtInput ? Number(tgtInput) : null,
        }),
      });
      toast.success(`Updated SL/Target for ${editingPos.trading_symbol}.`);
      setEditingPos(null);
      await refreshCoreData();
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };

  const openCols: DataTableColumn<PositionItem>[] = [
    {
      key: 'symbol',
      header: 'Instrument',
      sortValue: (p) => p.trading_symbol,
      csvValue: (p) => p.trading_symbol,
      render: (p) => (
        <div>
          <div className="font-semibold text-terminal-fg">{p.trading_symbol}</div>
          <div className="text-2xs text-terminal-muted">{p.contract_type} · {p.exchange}</div>
        </div>
      ),
    },
    {
      key: 'side',
      header: 'Side / Qty',
      csvValue: (p) => `${p.side} ${p.quantity}`,
      render: (p) => (
        <span className="tp-num">
          <Badge variant={p.side === 'LONG' ? 'bull' : 'bear'}>{p.side}</Badge> · {p.quantity}
        </span>
      ),
    },
    {
      key: 'entry',
      header: 'Entry',
      numeric: true,
      sortValue: (p) => p.entry_price,
      csvValue: (p) => p.entry_price,
      render: (p) => inr(p.entry_price),
    },
    {
      key: 'ltp',
      header: 'LTP',
      numeric: true,
      sortValue: (p) => p.current_price,
      csvValue: (p) => p.current_price,
      render: (p) => <span className="font-semibold text-terminal-fg">{inr(p.current_price)}</span>,
    },
    {
      key: 'protection',
      header: 'SL / Target',
      numeric: true,
      render: (p) => (
        <div className="tp-num">
          <span className="text-bear">{p.stop_loss ? inr(p.stop_loss) : '-'}</span> /{' '}
          <span className="text-bull">{p.target_price ? inr(p.target_price) : '-'}</span>
        </div>
      ),
    },
    {
      key: 'duration',
      header: 'Notional / Dur',
      numeric: true,
      hideMobile: true,
      render: (p) => (
        <div className="tp-num text-terminal-muted">
          <div>{compactInr(p.entry_price * p.quantity)}</div>
          <div className="text-2xs">{formatDuration(p.opened_at)}</div>
        </div>
      ),
    },
    {
      key: 'pnl',
      header: 'Unrealized P&L',
      numeric: true,
      sortValue: (p) => p.unrealized_pnl,
      csvValue: (p) => p.unrealized_pnl,
      render: (p) => <span className={signClass(p.unrealized_pnl)}>{inr(p.unrealized_pnl)}</span>,
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (p) => (
        <div className="inline-flex gap-1.5 whitespace-nowrap">
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              setEditingPos(p);
              setSlInput(String(p.stop_loss || ''));
              setTgtInput(String(p.target_price || ''));
            }}
          >
            Edit SL/Tgt
          </Button>
          <Button
            size="sm"
            variant="danger"
            onClick={() => {
              setPartialQty(String(p.quantity));
              setClosingTarget(p);
            }}
          >
            Exit
          </Button>
        </div>
      ),
    },
  ];

  const closedCols: DataTableColumn<PositionItem>[] = [
    { key: 'symbol', header: 'Instrument', sortValue: (p) => p.trading_symbol, csvValue: (p) => p.trading_symbol, render: (p) => <span className="font-semibold">{p.trading_symbol}</span> },
    { key: 'qty', header: 'Qty', numeric: true, csvValue: (p) => p.quantity, render: (p) => p.quantity },
    { key: 'entry', header: 'Entry', numeric: true, csvValue: (p) => p.entry_price, render: (p) => inr(p.entry_price) },
    { key: 'exit', header: 'Exit', numeric: true, csvValue: (p) => p.exit_price ?? '-', render: (p) => (p.exit_price ? inr(p.exit_price) : '-') },
    { key: 'charges', header: 'Charges', numeric: true, csvValue: (p) => p.charges, render: (p) => <span className="text-terminal-muted">{inr(p.charges)}</span> },
    { key: 'pnl', header: 'Net Realized P&L', numeric: true, sortValue: (p) => p.realized_pnl, csvValue: (p) => p.realized_pnl, render: (p) => <span className={signClass(p.realized_pnl)}>{inr(p.realized_pnl)}</span> },
    { key: 'reason', header: 'Exit Reason', csvValue: (p) => p.exit_reason, render: (p) => <span className="text-terminal-muted">{p.exit_reason}</span> },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Open & Closed Positions"
        icon={<Briefcase className="w-5 h-5" />}
        subtitle="Live mark-to-market tracking with automatic stop-loss, trailing stop-loss, and target protection."
      />

      {!portfolioSummary ? (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          {Array.from({ length: 4 }).map((_, i) => <CardSkeleton key={i} />)}
        </div>
      ) : (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <StatTile label="Open Positions" value={String(openPositions.length)} />
          <StatTile label="Unrealized P&L" value={inr(totalUnrealized)} accent={totalUnrealized >= 0 ? 'bull' : 'bear'} />
          <StatTile label="Closed Trades" value={String(closedPositions.length)} />
          <StatTile label="Realized P&L" value={inr(totalRealized)} accent={totalRealized >= 0 ? 'bull' : 'bear'} />
        </div>
      )}

      <Card title={`Open Positions (${openPositions.length})`} padding="none">
        <div className="p-3">
          <DataTable
            columns={openCols}
            data={openPositions}
            rowKey={(p) => p.id}
            highlightRowKey={lastFilledPositionId}
            exportFileName="tradepulse-open-positions.csv"
            emptyState={
              <EmptyState
                icon={<Briefcase className="w-5 h-5" />}
                title="No open positions right now"
                description="Place a simulated or authorized order to monitor live mark-to-market positions."
              />
            }
          />
        </div>
      </Card>

      <Card title={`Closed Positions (${closedPositions.length})`} padding="none">
        <div className="p-3">
          <DataTable
            columns={closedCols}
            data={closedPositions}
            rowKey={(p) => p.id}
            exportFileName="tradepulse-closed-positions.csv"
            emptyState={
              <EmptyState
                icon={<Briefcase className="w-5 h-5" />}
                title="No closed trades yet"
                description="Exited positions and net realized P&L after charges will be logged here."
              />
            }
          />
        </div>
      </Card>

      <Sheet
        open={Boolean(editingPos)}
        onClose={() => setEditingPos(null)}
        title={`Modify SL / Target: ${editingPos?.trading_symbol || ''}`}
      >
        <div className="space-y-4">
          <Input label="Stop-Loss (₹)" type="number" step="0.05" mono value={slInput} onChange={(e) => setSlInput(e.target.value)} />
          <Input label="Target Price (₹)" type="number" step="0.05" mono value={tgtInput} onChange={(e) => setTgtInput(e.target.value)} />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setEditingPos(null)}>Cancel</Button>
            <Button variant="primary" loading={busy} onClick={saveSlTarget}>Save</Button>
          </div>
        </div>
      </Sheet>

      <Sheet
        open={Boolean(closingTarget)}
        onClose={() => setClosingTarget(null)}
        title={`Confirm Exit: ${closingTarget?.trading_symbol || ''}`}
        subtitle={closingTarget ? `Open qty: ${closingTarget.quantity} (${closingTarget.execution_mode})` : undefined}
      >
        {closingTarget && (
          <div className="space-y-4 text-xs">
            <p className="text-terminal-muted leading-relaxed">
              Positions remain marked open until the exit fill is confirmed by the execution engine.
            </p>
            <Input
              label="Exit Quantity (Full or Partial)"
              type="number"
              min={1}
              max={closingTarget.quantity}
              mono
              value={partialQty}
              onChange={(e) => setPartialQty(e.target.value)}
            />
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setClosingTarget(null)}>Cancel</Button>
              <Button variant="danger" loading={busy} onClick={() => handleClose(closingTarget)}>
                Confirm Exit ({partialQty || closingTarget.quantity} qty)
              </Button>
            </div>
          </div>
        )}
      </Sheet>
    </div>
  );
};
