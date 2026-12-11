import React, { useState } from 'react';
import { Briefcase } from 'lucide-react';
import { apiRequest } from '../services/api';
import { useAppStore } from '../store/useAppStore';
import { ConfirmModal } from '../components/common/ConfirmModal';
import { PositionItem } from '../types';

export const OpenPositions: React.FC = () => {
  const { portfolioSummary, refreshCoreData } = useAppStore();
  const [closingTarget, setClosingTarget] = useState<PositionItem | null>(null);
  const [editingPos, setEditingPos] = useState<PositionItem | null>(null);
  const [slInput, setSlInput] = useState('');
  const [tgtInput, setTgtInput] = useState('');

  const openPositions: PositionItem[] = portfolioSummary?.open_positions || [];
  const closedPositions: PositionItem[] = portfolioSummary?.closed_positions || [];

  const handleClose = async (pos: PositionItem) => {
    await apiRequest(`/api/trading/positions/${pos.id}/close?confirm=true`, { method: 'POST' });
    setClosingTarget(null);
    await refreshCoreData();
  };

  const saveSlTarget = async () => {
    if (!editingPos) return;
    await apiRequest(`/api/trading/positions/${editingPos.id}`, {
      method: 'PATCH',
      body: JSON.stringify({
        stop_loss: slInput ? Number(slInput) : null,
        target_price: tgtInput ? Number(tgtInput) : null,
      }),
    });
    setEditingPos(null);
    await refreshCoreData();
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-lg font-bold text-white flex items-center gap-2">
          <Briefcase className="w-5 h-5 text-emerald-400" /> Open & Closed Positions
        </h1>
        <p className="text-xs text-slate-400">
          Live mark-to-market tracking with automatic stop-loss, trailing stop-loss, and target protection.
        </p>
      </div>

      {/* Open Positions */}
      <div className="rounded-xl bg-[#111827] border border-[#23304A] overflow-x-auto">
        <div className="px-4 py-2.5 border-b border-[#23304A] text-sm font-semibold text-white">
          Open Positions ({openPositions.length})
        </div>
        <table className="w-full text-xs text-left">
          <thead className="bg-[#161F33] text-slate-400 border-b border-[#23304A]">
            <tr>
              <th className="px-3 py-2">Instrument</th>
              <th className="px-3 py-2">Side / Qty</th>
              <th className="px-3 py-2 text-right">Entry</th>
              <th className="px-3 py-2 text-right">LTP</th>
              <th className="px-3 py-2 text-right">Stop-Loss / Target</th>
              <th className="px-3 py-2 text-right">Unrealized P&L</th>
              <th className="px-3 py-2">Strategy / Mode</th>
              <th className="px-3 py-2 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#23304A]/60">
            {openPositions.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-4 py-6 text-center text-slate-400">
                  No open positions right now.
                </td>
              </tr>
            ) : (
              openPositions.map((p) => (
                <tr key={p.id} className="hover:bg-[#161F33]/50">
                  <td className="px-3 py-2.5 font-semibold text-white">
                    {p.trading_symbol}
                    <div className="text-[10px] text-slate-400">{p.contract_type} · {p.exchange}</div>
                  </td>
                  <td className="px-3 py-2.5 font-mono">
                    <span className={p.side === 'LONG' ? 'text-emerald-400' : 'text-red-400'}>{p.side}</span> · {p.quantity}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono">₹{p.entry_price}</td>
                  <td className="px-3 py-2.5 text-right font-mono text-white">₹{p.current_price}</td>
                  <td className="px-3 py-2.5 text-right font-mono">
                    <span className="text-red-400">₹{p.stop_loss ?? '-'}</span> /{' '}
                    <span className="text-emerald-400">₹{p.target_price ?? '-'}</span>
                  </td>
                  <td className={`px-3 py-2.5 text-right font-mono font-bold ${p.unrealized_pnl >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                    ₹{p.unrealized_pnl.toLocaleString('en-IN')}
                  </td>
                  <td className="px-3 py-2.5 text-slate-300">
                    {p.strategy_name}
                    <div className="text-[10px] text-amber-300">{p.execution_mode}</div>
                  </td>
                  <td className="px-3 py-2.5 text-right space-x-1.5">
                    <button
                      onClick={() => {
                        setEditingPos(p);
                        setSlInput(String(p.stop_loss || ''));
                        setTgtInput(String(p.target_price || ''));
                      }}
                      className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200"
                    >
                      Edit SL/Tgt
                    </button>
                    <button
                      onClick={() => setClosingTarget(p)}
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

      {/* Edit SL/Target Modal */}
      {editingPos && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-sm rounded-xl bg-[#161F33] border border-[#23304A] p-4 space-y-3 text-xs">
            <h3 className="text-sm font-bold text-white">Modify SL / Target: {editingPos.trading_symbol}</h3>
            <div>
              <label className="text-slate-400 block mb-1">Stop-Loss (₹)</label>
              <input type="number" step="0.05" value={slInput} onChange={(e) => setSlInput(e.target.value)} className="w-full px-3 py-2 rounded bg-[#0B1120] border border-[#23304A] text-white font-mono" />
            </div>
            <div>
              <label className="text-slate-400 block mb-1">Target Price (₹)</label>
              <input type="number" step="0.05" value={tgtInput} onChange={(e) => setTgtInput(e.target.value)} className="w-full px-3 py-2 rounded bg-[#0B1120] border border-[#23304A] text-white font-mono" />
            </div>
            <div className="flex justify-end gap-2">
              <button onClick={() => setEditingPos(null)} className="px-3 py-1.5 rounded bg-slate-800 text-slate-200">Cancel</button>
              <button onClick={saveSlTarget} className="px-3 py-1.5 rounded bg-blue-600 text-white font-semibold">Save</button>
            </div>
          </div>
        </div>
      )}

      {/* Closed Positions */}
      <div className="rounded-xl bg-[#111827] border border-[#23304A] overflow-x-auto">
        <div className="px-4 py-2.5 border-b border-[#23304A] text-sm font-semibold text-white">
          Closed Positions ({closedPositions.length})
        </div>
        <table className="w-full text-xs text-left">
          <thead className="bg-[#161F33] text-slate-400 border-b border-[#23304A]">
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
          <tbody className="divide-y divide-[#23304A]/60">
            {closedPositions.map((p) => (
              <tr key={p.id}>
                <td className="px-3 py-2 font-semibold text-white">{p.trading_symbol}</td>
                <td className="px-3 py-2 font-mono">{p.quantity}</td>
                <td className="px-3 py-2 text-right font-mono">₹{p.entry_price}</td>
                <td className="px-3 py-2 text-right font-mono">₹{p.exit_price ?? '-'}</td>
                <td className="px-3 py-2 text-right font-mono text-slate-400">₹{p.charges}</td>
                <td className={`px-3 py-2 text-right font-mono font-bold ${p.realized_pnl >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                  ₹{p.realized_pnl.toLocaleString('en-IN')}
                </td>
                <td className="px-3 py-2 text-slate-300">{p.exit_reason}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <ConfirmModal
        open={Boolean(closingTarget)}
        danger
        title={`Confirm Exit: ${closingTarget?.trading_symbol}`}
        description={`Submit a market exit order for ${closingTarget?.quantity} qty? Position stays open until exit execution is confirmed.`}
        confirmLabel="Confirm Exit"
        onCancel={() => setClosingTarget(null)}
        onConfirm={() => closingTarget && handleClose(closingTarget)}
      />
    </div>
  );
};
