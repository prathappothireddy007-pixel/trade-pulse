import React, { useState } from 'react';
import { Briefcase } from 'lucide-react';
import { apiRequest } from '../services/api';
import { useAppStore } from '../store/useAppStore';
import { ConfirmModal } from '../components/common/ConfirmModal';
import { PositionItem } from '../types';

export const OpenPositions: React.FC = () => {
  const { portfolioSummary, refreshCoreData } = useAppStore();
  const [closingTarget, setClosingTarget] = useState<PositionItem | null>(null);
  const [partialQty, setPartialQty] = useState<string>('');
  const [editingPos, setEditingPos] = useState<PositionItem | null>(null);
  const [slInput, setSlInput] = useState('');
  const [tgtInput, setTgtInput] = useState('');
  const [editError, setEditError] = useState<string | null>(null);

  const openPositions: PositionItem[] = portfolioSummary?.open_positions || [];
  const closedPositions: PositionItem[] = portfolioSummary?.closed_positions || [];

  const handleClose = async (pos: PositionItem) => {
    const q = partialQty ? Number(partialQty) : pos.quantity;
    const qp = q > 0 && q < pos.quantity ? `&quantity=${q}` : '';
    await apiRequest(`/api/trading/positions/${pos.id}/close?confirm=true${qp}`, { method: 'POST' });
    setClosingTarget(null);
    setPartialQty('');
    await refreshCoreData();
  };

  const formatDuration = (openedAt?: string) => {
    if (!openedAt) return '-';
    const mins = Math.max(0, Math.floor((Date.now() - new Date(openedAt).getTime()) / 60000));
    if (mins < 60) return `${mins}m`;
    return `${Math.floor(mins / 60)}h ${mins % 60}m`;
  };

  const saveSlTarget = async () => {
    if (!editingPos) return;
    setEditError(null);
    try {
      await apiRequest(`/api/trading/positions/${editingPos.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          stop_loss: slInput ? Number(slInput) : null,
          target_price: tgtInput ? Number(tgtInput) : null,
        }),
      });
      setEditingPos(null);
      await refreshCoreData();
    } catch (err: any) {
      setEditError(err.message);
    }
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-lg font-bold text-terminal-fg flex items-center gap-2">
          <Briefcase className="w-5 h-5 text-emerald-500" /> Open & Closed Positions
        </h1>
        <p className="text-xs text-terminal-muted">
          Live mark-to-market tracking with automatic stop-loss, trailing stop-loss, and target protection.
        </p>
      </div>

      <div className="rounded-xl bg-terminal-surface border border-terminal-border overflow-x-auto">
        <div className="px-4 py-2.5 border-b border-terminal-border text-sm font-semibold text-terminal-fg">
          Open Positions ({openPositions.length})
        </div>
        <table className="w-full text-xs text-left">
          <thead className="bg-terminal-card text-terminal-muted border-b border-terminal-border whitespace-nowrap">
            <tr>
              <th className="px-3 py-2">Instrument</th>
              <th className="px-3 py-2">Side / Qty</th>
              <th className="px-3 py-2 text-right">Entry</th>
              <th className="px-3 py-2 text-right">LTP</th>
              <th className="px-3 py-2 text-right">Stop-Loss / Target</th>
              <th className="px-3 py-2 text-right">Margin / Dur</th>
              <th className="px-3 py-2 text-right">Unrealized P&L</th>
              <th className="px-3 py-2">Strategy / Mode</th>
              <th className="px-3 py-2 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-terminal-border/60">
            {openPositions.length === 0 ? (
              <tr>
                <td colSpan={9} className="px-4 py-6 text-center text-terminal-muted">
                  No open positions right now.
                </td>
              </tr>
            ) : (
              openPositions.map((p) => (
                <tr key={p.id} className="hover:bg-terminal-card/50">
                  <td className="px-3 py-2.5 font-semibold text-terminal-fg">
                    {p.trading_symbol}
                    <div className="text-[10px] text-terminal-muted">{p.contract_type} · {p.exchange}</div>
                  </td>
                  <td className="px-3 py-2.5 font-mono">
                    <span className={p.side === 'LONG' ? 'text-emerald-500' : 'text-red-500'}>{p.side}</span> · {p.quantity}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono">₹{p.entry_price}</td>
                  <td className="px-3 py-2.5 text-right font-mono text-terminal-fg">₹{p.current_price}</td>
                  <td className="px-3 py-2.5 text-right font-mono">
                    <span className="text-red-500">₹{p.stop_loss ?? '-'}</span> /{' '}
                    <span className="text-emerald-500">₹{p.target_price ?? '-'}</span>
                    <div className="text-[9px] text-terminal-muted">{p.protection_mode || 'BACKEND_MONITORED'}</div>
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono text-terminal-muted">
                    <div>₹{(p.entry_price * p.quantity).toLocaleString('en-IN')}</div>
                    <div className="text-[10px]">{formatDuration(p.opened_at)}</div>
                  </td>
                  <td className={`px-3 py-2.5 text-right font-mono font-bold ${p.unrealized_pnl >= 0 ? 'text-emerald-500' : 'text-red-500'}`}>
                    ₹{p.unrealized_pnl.toLocaleString('en-IN')}
                  </td>
                  <td className="px-3 py-2.5 text-terminal-fg">
                    {p.strategy_name}
                    <div className="text-[10px] text-amber-500">{p.execution_mode}</div>
                  </td>
                  <td className="px-3 py-2.5 text-right space-x-1.5 whitespace-nowrap">
                    <button
                      onClick={() => {
                        setEditingPos(p);
                        setEditError(null);
                        setSlInput(String(p.stop_loss || ''));
                        setTgtInput(String(p.target_price || ''));
                      }}
                      className="px-2 py-1 rounded bg-terminal-card border border-terminal-border text-terminal-fg"
                    >
                      Edit SL/Tgt
                    </button>
                    <button
                      onClick={() => {
                        setPartialQty(String(p.quantity));
                        setClosingTarget(p);
                      }}
                      className="px-2.5 py-1 rounded bg-red-600 hover:bg-red-500 text-white font-semibold"
                    >
                      Exit
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {editingPos && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-sm rounded-xl bg-terminal-surface border border-terminal-border p-4 space-y-3 text-xs">
            <h3 className="text-sm font-bold text-terminal-fg">Modify SL / Target: {editingPos.trading_symbol}</h3>
            <div>
              <label className="text-terminal-muted block mb-1">Stop-Loss (₹)</label>
              <input type="number" step="0.05" value={slInput} onChange={(e) => setSlInput(e.target.value)} className="w-full px-3 py-2 rounded bg-terminal-bg border border-terminal-border text-terminal-fg font-mono" />
            </div>
            <div>
              <label className="text-terminal-muted block mb-1">Target Price (₹)</label>
              <input type="number" step="0.05" value={tgtInput} onChange={(e) => setTgtInput(e.target.value)} className="w-full px-3 py-2 rounded bg-terminal-bg border border-terminal-border text-terminal-fg font-mono" />
            </div>
            {editError && <div className="p-2 rounded bg-red-500/15 border border-red-500/40 text-red-400">{editError}</div>}
            <div className="flex justify-end gap-2">
              <button onClick={() => setEditingPos(null)} className="px-3 py-1.5 rounded bg-terminal-card border border-terminal-border text-terminal-fg">Cancel</button>
              <button onClick={saveSlTarget} className="px-3 py-1.5 rounded bg-blue-600 text-white font-semibold">Save</button>
            </div>
          </div>
        </div>
      )}

      <div className="rounded-xl bg-terminal-surface border border-terminal-border overflow-x-auto">
        <div className="px-4 py-2.5 border-b border-terminal-border text-sm font-semibold text-terminal-fg">
          Closed Positions ({closedPositions.length})
        </div>
        <table className="w-full text-xs text-left">
          <thead className="bg-terminal-card text-terminal-muted border-b border-terminal-border whitespace-nowrap">
            <tr>
              <th className="px-3 py-2">Instrument</th>
              <th className="px-3 py-2">Qty</th>
              <th className="px-3 py-2 text-right">Entry</th>
              <th className="px-3 py-2 text-right">Exit</th>
              <th className="px-3 py-2 text-right">Charges</th>
              <th className="px-3 py-2 text-right">Net Realized P&L</th>
              <th className="px-3 py-2">Exit Reason</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-terminal-border/60">
            {closedPositions.map((p) => (
              <tr key={p.id}>
                <td className="px-3 py-2 font-semibold text-terminal-fg">{p.trading_symbol}</td>
                <td className="px-3 py-2 font-mono">{p.quantity}</td>
                <td className="px-3 py-2 text-right font-mono">₹{p.entry_price}</td>
                <td className="px-3 py-2 text-right font-mono">₹{p.exit_price ?? '-'}</td>
                <td className="px-3 py-2 text-right font-mono text-terminal-muted">₹{p.charges}</td>
                <td className={`px-3 py-2 text-right font-mono font-bold ${p.realized_pnl >= 0 ? 'text-emerald-500' : 'text-red-500'}`}>
                  ₹{p.realized_pnl.toLocaleString('en-IN')}
                </td>
                <td className="px-3 py-2 text-terminal-muted">{p.exit_reason}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {closingTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-sm rounded-xl bg-terminal-surface border border-red-500/50 p-4 space-y-3 text-xs">
            <h3 className="text-sm font-bold text-red-400">Confirm Exit: {closingTarget.trading_symbol}</h3>
            <p className="text-terminal-muted">
              Open quantity: <strong>{closingTarget.quantity}</strong> ({closingTarget.execution_mode}). Position remains open until execution is confirmed.
            </p>
            <div>
              <label className="text-terminal-muted block mb-1">Exit Quantity (Full or Partial Exit)</label>
              <input
                type="number"
                min={1}
                max={closingTarget.quantity}
                value={partialQty}
                onChange={(e) => setPartialQty(e.target.value)}
                className="w-full px-3 py-2 rounded bg-terminal-bg border border-terminal-border font-mono text-terminal-fg"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button onClick={() => setClosingTarget(null)} className="px-3 py-1.5 rounded bg-terminal-card border border-terminal-border text-terminal-fg">
                Cancel
              </button>
              <button onClick={() => handleClose(closingTarget)} className="px-3 py-1.5 rounded bg-red-600 hover:bg-red-500 text-white font-bold">
                Confirm Exit ({partialQty || closingTarget.quantity} qty)
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
