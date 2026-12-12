import React, { useEffect, useState } from 'react';
import { AlertTriangle, ListOrdered, RefreshCw } from 'lucide-react';
import { apiRequest } from '../services/api';
import { useAppStore } from '../store/useAppStore';
import { OrderItem } from '../types';

const TABS = [
  { key: 'ALL', label: 'All' },
  { key: 'PENDING', label: 'Pending' },
  { key: 'OPEN', label: 'Open' },
  { key: 'FULLY_FILLED', label: 'Completed' },
  { key: 'PARTIALLY_FILLED', label: 'Partial' },
  { key: 'REJECTED', label: 'Rejected' },
  { key: 'CANCELLED', label: 'Cancelled' },
];

export const Orders: React.FC = () => {
  const { user, refreshCoreData } = useAppStore();
  const [orders, setOrders] = useState<OrderItem[]>([]);
  const [filter, setFilter] = useState('ALL');
  const [editing, setEditing] = useState<{ order: OrderItem; price: string; trigger: string; qty: string } | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const load = async () => {
    const res = await apiRequest<OrderItem[]>('/api/trading/orders');
    setOrders(res);
  };

  useEffect(() => {
    load().catch(() => {});
  }, []);

  const cancel = async (o: OrderItem) => {
    if (!window.confirm(`Confirm cancellation of ${o.transaction_type} ${o.trading_symbol} (${o.client_order_id})?`)) return;
    try {
      await apiRequest(`/api/trading/orders/${o.id}/cancel`, { method: 'POST' });
      setMsg(`Order ${o.client_order_id} cancelled.`);
      await load();
      await refreshCoreData();
    } catch (err: any) {
      setMsg(`Cancel failed: ${err.message}`);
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
      setMsg(`Order ${editing.order.client_order_id} modified.`);
      setEditing(null);
      await load();
      await refreshCoreData();
    } catch (err: any) {
      setMsg(`Modify failed: ${err.message}`);
    }
  };

  const reconcile = async () => {
    try {
      const res = await apiRequest('/api/trading/reconcile', { method: 'POST' });
      setMsg(`Reconciled ${res.updated_orders?.length || 0} orders. Healthy: ${res.live_reconciliation_ok ? 'YES' : 'NO'}`);
      await load();
      await refreshCoreData();
    } catch (err: any) {
      setMsg(err.message);
    }
  };

  const shown =
    filter === 'ALL'
      ? orders
      : filter === 'OPEN'
      ? orders.filter((o) => ['PENDING', 'SUBMITTED', 'ACKNOWLEDGED', 'PARTIALLY_FILLED', 'UNKNOWN'].includes(o.status))
      : orders.filter((o) => o.status === filter);

  const unknownCount = orders.filter((o) => o.status === 'UNKNOWN').length;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-terminal-fg flex items-center gap-2">
            <ListOrdered className="w-5 h-5 text-blue-500" /> Broker-Synchronized Order Book
          </h1>
          <p className="text-xs text-terminal-muted">
            Idempotent persistent order states with broker references, algo tagging, modification, and reconciliation ({user?.trading_mode || 'PAPER'}).
          </p>
        </div>
        <div className="flex flex-wrap gap-2 text-xs">
          <button onClick={reconcile} className="px-3 py-1.5 rounded-lg bg-amber-500/15 border border-amber-500/40 text-amber-400 font-semibold">
            Reconcile Live OMS
          </button>
          <button onClick={() => load()} className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-terminal-card border border-terminal-border text-terminal-fg">
            <RefreshCw className="w-3.5 h-3.5" /> Refresh
          </button>
        </div>
      </div>

      {unknownCount > 0 && (
        <div className="p-3 rounded-xl bg-red-500/15 border border-red-500/50 text-xs text-red-400 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>
            {unknownCount} order(s) have UNKNOWN execution status due to timeout/disconnect. Automated entries are blocked until reconciled.
          </span>
        </div>
      )}

      {msg && <div className="p-2.5 rounded-lg bg-blue-500/15 border border-blue-500/40 text-xs text-blue-400">{msg}</div>}

      {/* Tabs */}
      <div className="flex flex-wrap gap-1.5 text-xs">
        {TABS.map((tb) => (
          <button
            key={tb.key}
            onClick={() => setFilter(tb.key)}
            className={`px-3 py-1.5 rounded-lg border font-medium ${
              filter === tb.key ? 'bg-blue-600 text-white border-blue-600' : 'bg-terminal-surface border-terminal-border text-terminal-muted hover:text-terminal-fg'
            }`}
          >
            {tb.label}
          </button>
        ))}
      </div>

      <div className="rounded-xl bg-terminal-surface border border-terminal-border overflow-x-auto">
        <table className="w-full text-xs text-left">
          <thead className="bg-terminal-card text-terminal-muted border-b border-terminal-border whitespace-nowrap">
            <tr>
              <th className="px-3 py-2.5">Order / Broker / Exch ID</th>
              <th className="px-3 py-2.5">Symbol / Product</th>
              <th className="px-3 py-2.5">Side / Intent</th>
              <th className="px-3 py-2.5">Type / Limit / Trig</th>
              <th className="px-3 py-2.5 text-right">Qty (Filled)</th>
              <th className="px-3 py-2.5 text-right">Avg Fill</th>
              <th className="px-3 py-2.5">Status</th>
              <th className="px-3 py-2.5">Reason / Time</th>
              <th className="px-3 py-2.5 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-terminal-border/60">
            {shown.length === 0 ? (
              <tr>
                <td colSpan={9} className="px-4 py-8 text-center text-terminal-muted">
                  No orders in this filter tab.
                </td>
              </tr>
            ) : (
              shown.map((o) => (
                <tr key={o.id} className="hover:bg-terminal-card/50">
                  <td className="px-3 py-2.5 font-mono text-[11px] text-terminal-muted">
                    <div className="text-terminal-fg">{o.broker_order_id || o.client_order_id}</div>
                    <div className="text-[10px]">
                      {o.client_order_id}
                      {o.exchange_order_id ? ` · Ex:${o.exchange_order_id}` : ''}
                      {o.algo_id ? ` · Algo:${o.algo_id}` : ''}
                    </div>
                  </td>
                  <td className="px-3 py-2.5 font-semibold text-terminal-fg">
                    {o.trading_symbol}
                    <div className="text-[10px] text-amber-500">
                      {o.execution_mode} · {o.product || 'MIS'} · {o.exchange}
                    </div>
                  </td>
                  <td className="px-3 py-2.5">
                    <span className={o.transaction_type === 'BUY' ? 'text-emerald-500 font-bold' : 'text-red-500 font-bold'}>
                      {o.transaction_type}
                    </span>
                    <div className="text-[10px] text-terminal-muted">{o.intent}</div>
                  </td>
                  <td className="px-3 py-2.5 font-mono text-[11px]">
                    <div>{o.order_type}</div>
                    <div className="text-terminal-muted">
                      {o.price > 0 ? `₹${o.price}` : 'MKT'}
                      {o.trigger_price ? ` / Tr:₹${o.trigger_price}` : ''}
                    </div>
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono">
                    {o.filled_quantity} / {o.quantity}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono text-terminal-fg">
                    {o.average_fill_price ? `₹${o.average_fill_price}` : '-'}
                  </td>
                  <td className="px-3 py-2.5">
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                        o.status === 'FULLY_FILLED'
                          ? 'bg-emerald-500/20 text-emerald-500'
                          : o.status === 'REJECTED' || o.status === 'UNKNOWN' || o.status === 'FAILED'
                          ? 'bg-red-500/20 text-red-500'
                          : 'bg-amber-500/20 text-amber-500'
                      }`}
                    >
                      {o.status}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 text-terminal-fg max-w-xs">
                    <div>{o.reason}</div>
                    {o.rejection_reason && <div className="text-red-500 text-[11px]">{o.rejection_reason}</div>}
                    {o.created_at && <div className="text-[10px] text-terminal-muted">{new Date(o.created_at).toLocaleString('en-IN')}</div>}
                  </td>
                  <td className="px-3 py-2.5 text-right space-x-1 whitespace-nowrap">
                    {['PENDING', 'SUBMITTED', 'ACKNOWLEDGED', 'PARTIALLY_FILLED'].includes(o.status) && (
                      <>
                        <button
                          onClick={() =>
                            setEditing({
                              order: o,
                              price: String(o.price || ''),
                              trigger: String(o.trigger_price || ''),
                              qty: String(o.quantity),
                            })
                          }
                          className="px-2 py-1 rounded bg-terminal-card border border-terminal-border text-terminal-fg text-[11px]"
                        >
                          Modify
                        </button>
                        <button onClick={() => cancel(o)} className="px-2 py-1 rounded bg-red-600 text-white text-[11px]">
                          Cancel
                        </button>
                      </>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-sm rounded-xl bg-terminal-surface border border-terminal-border p-4 space-y-3 text-xs">
            <h3 className="text-sm font-bold text-terminal-fg">Modify Order: {editing.order.trading_symbol}</h3>
            <div>
              <label className="text-terminal-muted block mb-1">Price (₹)</label>
              <input type="number" step="0.05" value={editing.price} onChange={(e) => setEditing({ ...editing, price: e.target.value })} className="w-full px-3 py-2 rounded bg-terminal-bg border border-terminal-border font-mono" />
            </div>
            <div>
              <label className="text-terminal-muted block mb-1">Trigger Price (₹)</label>
              <input type="number" step="0.05" value={editing.trigger} onChange={(e) => setEditing({ ...editing, trigger: e.target.value })} className="w-full px-3 py-2 rounded bg-terminal-bg border border-terminal-border font-mono" />
            </div>
            <div>
              <label className="text-terminal-muted block mb-1">Quantity</label>
              <input type="number" value={editing.qty} onChange={(e) => setEditing({ ...editing, qty: e.target.value })} className="w-full px-3 py-2 rounded bg-terminal-bg border border-terminal-border font-mono" />
            </div>
            <div className="flex justify-end gap-2">
              <button onClick={() => setEditing(null)} className="px-3 py-1.5 rounded bg-terminal-bg border border-terminal-border">Cancel</button>
              <button onClick={saveModify} className="px-3 py-1.5 rounded bg-blue-600 text-white font-semibold">Confirm Modify</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
