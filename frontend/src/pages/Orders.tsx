import React, { useEffect, useState } from 'react';
import { ListOrdered, RefreshCw } from 'lucide-react';
import { apiRequest } from '../services/api';
import { OrderItem } from '../types';

export const Orders: React.FC = () => {
  const [orders, setOrders] = useState<OrderItem[]>([]);
  const [filter, setFilter] = useState('ALL');

  const load = async () => {
    const res = await apiRequest<OrderItem[]>('/api/trading/orders');
    setOrders(res);
  };

  useEffect(() => {
    load().catch(() => {});
  }, []);

  const cancel = async (id: number) => {
    await apiRequest(`/api/trading/orders/${id}/cancel`, { method: 'POST' });
    await load();
  };

  const shown = filter === 'ALL' ? orders : orders.filter((o) => o.status === filter);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-white flex items-center gap-2">
            <ListOrdered className="w-5 h-5 text-blue-400" /> Order Management System (OMS)
          </h1>
          <p className="text-xs text-slate-400">
            Idempotent persistent order states with Paper/Live isolation, client order IDs, and rejection audit details.
          </p>
        </div>
        <div className="flex gap-2 text-xs">
          <select value={filter} onChange={(e) => setFilter(e.target.value)} className="px-3 py-1.5 rounded-lg bg-[#111827] border border-[#23304A] text-white">
            <option value="ALL">All States</option>
            <option value="FULLY_FILLED">Fully Filled</option>
            <option value="PENDING">Pending</option>
            <option value="REJECTED">Rejected</option>
            <option value="CANCELLED">Cancelled</option>
          </select>
          <button onClick={() => load()} className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#161F33] border border-[#23304A] text-slate-200">
            <RefreshCw className="w-3.5 h-3.5" /> Refresh
          </button>
        </div>
      </div>

      <div className="rounded-xl bg-[#111827] border border-[#23304A] overflow-x-auto">
        <table className="w-full text-xs text-left">
          <thead className="bg-[#161F33] text-slate-400 border-b border-[#23304A]">
            <tr>
              <th className="px-3 py-2.5">Client Order ID</th>
              <th className="px-3 py-2.5">Symbol</th>
              <th className="px-3 py-2.5">Side / Intent</th>
              <th className="px-3 py-2.5">Type</th>
              <th className="px-3 py-2.5 text-right">Qty (Filled)</th>
              <th className="px-3 py-2.5 text-right">Fill Price</th>
              <th className="px-3 py-2.5">Status</th>
              <th className="px-3 py-2.5">Reason</th>
              <th className="px-3 py-2.5 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#23304A]/60">
            {shown.length === 0 ? (
              <tr>
                <td colSpan={9} className="px-4 py-8 text-center text-slate-400">
                  No orders recorded yet in this mode.
                </td>
              </tr>
            ) : (
              shown.map((o) => (
                <tr key={o.id} className="hover:bg-[#161F33]/50">
                  <td className="px-3 py-2.5 font-mono text-[11px] text-slate-300">{o.client_order_id}</td>
                  <td className="px-3 py-2.5 font-semibold text-white">
                    {o.trading_symbol}
                    <div className="text-[10px] text-amber-300">{o.execution_mode}</div>
                  </td>
                  <td className="px-3 py-2.5">
                    <span className={o.transaction_type === 'BUY' ? 'text-emerald-400 font-bold' : 'text-red-400 font-bold'}>
                      {o.transaction_type}
                    </span>
                    <div className="text-[10px] text-slate-400">{o.intent}</div>
                  </td>
                  <td className="px-3 py-2.5 font-mono">{o.order_type}</td>
                  <td className="px-3 py-2.5 text-right font-mono">
                    {o.filled_quantity} / {o.quantity}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono text-white">
                    {o.average_fill_price ? `₹${o.average_fill_price}` : '-'}
                  </td>
                  <td className="px-3 py-2.5">
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                        o.status === 'FULLY_FILLED'
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : o.status === 'REJECTED'
                          ? 'bg-red-500/20 text-red-300'
                          : 'bg-amber-500/20 text-amber-300'
                      }`}
                    >
                      {o.status}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 text-slate-300 max-w-xs">
                    <div>{o.reason}</div>
                    {o.rejection_reason && <div className="text-red-400 text-[11px]">{o.rejection_reason}</div>}
                  </td>
                  <td className="px-3 py-2.5 text-right">
                    {['PENDING', 'SUBMITTED', 'ACKNOWLEDGED'].includes(o.status) && (
                      <button onClick={() => cancel(o.id)} className="px-2 py-1 rounded bg-red-600/80 text-white text-[11px]">
                        Cancel
                      </button>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
