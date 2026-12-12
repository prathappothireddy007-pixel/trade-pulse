import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ListOrdered, RefreshCw } from 'lucide-react';
import { apiRequest } from '../services/api';
import { useAppStore } from '../store/useAppStore';
import { OrderItem } from '../types';
import { inr, relativeTime } from '../lib/format';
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
  SegmentedTabs,
  Sheet,
  StatTile,
  toast,
} from '../components/ui';

const TABS = [
  { value: 'ALL', label: 'All' },
  { value: 'PENDING', label: 'Pending' },
  { value: 'OPEN', label: 'Open' },
  { value: 'FULLY_FILLED', label: 'Completed' },
  { value: 'PARTIALLY_FILLED', label: 'Partial' },
  { value: 'REJECTED', label: 'Rejected' },
  { value: 'CANCELLED', label: 'Cancelled' },
];

export const Orders: React.FC = () => {
  const { user, refreshCoreData } = useAppStore();
  const [orders, setOrders] = useState<OrderItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('ALL');
  const [editing, setEditing] = useState<{ order: OrderItem; price: string; trigger: string; qty: string } | null>(null);
  const [reconciling, setReconciling] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const res = await apiRequest<OrderItem[]>('/api/trading/orders');
      setOrders(res);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load().catch(() => {});
  }, []);

  const cancel = async (o: OrderItem) => {
    if (!window.confirm(`Confirm cancellation of ${o.transaction_type} ${o.trading_symbol} (${o.client_order_id})?`)) return;
    try {
      await apiRequest(`/api/trading/orders/${o.id}/cancel`, { method: 'POST' });
      toast.info(`Order ${o.client_order_id} cancelled.`);
      await load();
      await refreshCoreData();
    } catch (err: any) {
      toast.error(`Cancel failed: ${err.message}`);
    }
  };

  const saveModify = async () => {
    if (!editing) return;
    try {
      await apiRequest(`/api/trading/orders/${editing.order.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          price: editing.price ? Number(editing.price) : null,
          trigger_price: editing.trigger ? Number(editing.trigger) : null,
          quantity: editing.qty ? Number(editing.qty) : null,
        }),
      });
      toast.success(`Order ${editing.order.client_order_id} modified.`);
      setEditing(null);
      await load();
      await refreshCoreData();
    } catch (err: any) {
      toast.error(`Modify failed: ${err.message}`);
    }
  };

  const reconcile = async () => {
    setReconciling(true);
    try {
      const res = await apiRequest('/api/trading/reconcile', { method: 'POST' });
      toast.success(`Reconciled ${res.updated_orders?.length || 0} orders. Healthy: ${res.live_reconciliation_ok ? 'YES' : 'NO'}`);
      await load();
      await refreshCoreData();
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setReconciling(false);
    }
  };

  const shown = useMemo(
    () =>
      filter === 'ALL'
        ? orders
        : filter === 'OPEN'
        ? orders.filter((o) => ['PENDING', 'SUBMITTED', 'ACKNOWLEDGED', 'PARTIALLY_FILLED', 'UNKNOWN'].includes(o.status))
        : orders.filter((o) => o.status === filter),
    [orders, filter]
  );

  const filledCount = orders.filter((o) => o.status === 'FULLY_FILLED').length;
  const openCount = orders.filter((o) => ['PENDING', 'SUBMITTED', 'ACKNOWLEDGED', 'PARTIALLY_FILLED'].includes(o.status)).length;
  const rejectedCount = orders.filter((o) => o.status === 'REJECTED').length;
  const unknownCount = orders.filter((o) => o.status === 'UNKNOWN').length;

  const columns: DataTableColumn<OrderItem>[] = [
    {
      key: 'id',
      header: 'Order / Broker Ref',
      csvValue: (o) => o.broker_order_id || o.client_order_id,
      render: (o) => (
        <div className="tp-num text-2xs">
          <div className="text-terminal-fg font-semibold">{o.broker_order_id || o.client_order_id}</div>
          <div className="text-terminal-muted">{o.client_order_id}</div>
        </div>
      ),
    },
    {
      key: 'symbol',
      header: 'Symbol',
      sortValue: (o) => o.trading_symbol,
      csvValue: (o) => o.trading_symbol,
      render: (o) => (
        <div>
          <div className="font-semibold text-terminal-fg">{o.trading_symbol}</div>
          <div className="text-2xs text-warn">{o.execution_mode} · {o.product || 'MIS'} · {o.exchange}</div>
        </div>
      ),
    },
    {
      key: 'side',
      header: 'Side / Intent',
      csvValue: (o) => o.transaction_type,
      render: (o) => (
        <div>
          <Badge variant={o.transaction_type === 'BUY' ? 'bull' : 'bear'}>{o.transaction_type}</Badge>
          <div className="text-2xs text-terminal-muted mt-0.5">{o.intent}</div>
        </div>
      ),
    },
    {
      key: 'type',
      header: 'Order / Price',
      hideMobile: true,
      render: (o) => (
        <div className="tp-num text-2xs">
          <div>{o.order_type}</div>
          <div className="text-terminal-muted">{o.price > 0 ? inr(o.price) : 'MKT'}</div>
        </div>
      ),
    },
    {
      key: 'qty',
      header: 'Qty (Filled)',
      numeric: true,
      sortValue: (o) => o.quantity,
      csvValue: (o) => `${o.filled_quantity}/${o.quantity}`,
      render: (o) => `${o.filled_quantity} / ${o.quantity}`,
    },
    {
      key: 'fill',
      header: 'Avg Fill',
      numeric: true,
      sortValue: (o) => o.average_fill_price || 0,
      csvValue: (o) => o.average_fill_price || 0,
      render: (o) => (o.average_fill_price ? inr(o.average_fill_price) : '-'),
    },
    {
      key: 'status',
      header: 'Status',
      sortValue: (o) => o.status,
      csvValue: (o) => o.status,
      render: (o) => (
        <Badge variant={o.status === 'FULLY_FILLED' ? 'bull' : o.status === 'REJECTED' || o.status === 'UNKNOWN' ? 'bear' : 'warn'}>
          {o.status}
        </Badge>
      ),
    },
    {
      key: 'time',
      header: 'Reason / Time',
      render: (o) => (
        <div className="max-w-xs text-2xs">
          <div className="text-terminal-fg truncate">{o.reason}</div>
          {o.rejection_reason && <div className="text-bear truncate">{o.rejection_reason}</div>}
          {o.created_at && <div className="text-terminal-muted">{relativeTime(o.created_at)}</div>}
        </div>
      ),
    },
    {
      key: 'actions',
      header: 'Action',
      align: 'right',
      render: (o) =>
        ['PENDING', 'SUBMITTED', 'ACKNOWLEDGED', 'PARTIALLY_FILLED'].includes(o.status) ? (
          <div className="inline-flex gap-1 whitespace-nowrap">
            <Button
              size="sm"
              variant="secondary"
              onClick={() =>
                setEditing({
                  order: o,
                  price: String(o.price || ''),
                  trigger: String(o.trigger_price || ''),
                  qty: String(o.quantity),
                })
              }
            >
              Modify
            </Button>
            <Button size="sm" variant="danger" onClick={() => cancel(o)}>
              Cancel
            </Button>
          </div>
        ) : null,
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Broker-Synchronized Order Book"
        icon={<ListOrdered className="w-5 h-5" />}
        subtitle={`Idempotent order states, broker references, algo tagging, modification, and reconciliation (${user?.trading_mode || 'PAPER'}).`}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" loading={reconciling} onClick={reconcile}>
              Reconcile Live OMS
            </Button>
            <Button variant="secondary" leftIcon={<RefreshCw className="w-3.5 h-3.5" />} onClick={load}>
              Refresh
            </Button>
          </div>
        }
      />

      {loading && orders.length === 0 ? (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          {Array.from({ length: 4 }).map((_, i) => <CardSkeleton key={i} />)}
        </div>
      ) : (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <StatTile label="Total Orders" value={String(orders.length)} />
          <StatTile label="Filled" value={String(filledCount)} accent="bull" />
          <StatTile label="Open / Working" value={String(openCount)} />
          <StatTile label="Rejected" value={String(rejectedCount)} accent={rejectedCount > 0 ? 'bear' : 'default'} />
        </div>
      )}

      {unknownCount > 0 && (
        <div className="p-3.5 rounded-xl bg-bear/15 border border-bear/40 text-xs text-bear flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>
            {unknownCount} order(s) have UNKNOWN execution status due to timeout/disconnect. Automated entries are blocked until reconciled.
          </span>
        </div>
      )}

      <div className="overflow-x-auto pb-1">
        <SegmentedTabs layoutId="orderbook-filter-tabs" value={filter} onChange={setFilter} options={TABS} />
      </div>

      <DataTable
        columns={columns}
        data={shown}
        rowKey={(o) => o.id}
        loading={loading && orders.length === 0}
        exportFileName="tradepulse-orders.csv"
        emptyState={
          <EmptyState
            icon={<ListOrdered className="w-5 h-5" />}
            title="No orders in this filter"
            description="Orders placed from Quick Ticket, Paper Desk, or Options Chain appear here."
          />
        }
      />

      <Sheet
        open={Boolean(editing)}
        onClose={() => setEditing(null)}
        title={`Modify Order: ${editing?.order.trading_symbol || ''}`}
        subtitle={editing?.order.client_order_id}
      >
        {editing && (
          <div className="space-y-4">
            <Input
              label="Price (₹)"
              type="number"
              step="0.05"
              mono
              value={editing.price}
              onChange={(e) => setEditing({ ...editing, price: e.target.value })}
            />
            <Input
              label="Trigger Price (₹)"
              type="number"
              step="0.05"
              mono
              value={editing.trigger}
              onChange={(e) => setEditing({ ...editing, trigger: e.target.value })}
            />
            <Input
              label="Quantity"
              type="number"
              mono
              value={editing.qty}
              onChange={(e) => setEditing({ ...editing, qty: e.target.value })}
            />
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="secondary" onClick={() => setEditing(null)}>Cancel</Button>
              <Button variant="primary" onClick={saveModify}>Confirm Modify</Button>
            </div>
          </div>
        )}
      </Sheet>
    </div>
  );
};
