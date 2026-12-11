import React from 'react';
import { PieChart } from 'lucide-react';
import { useAppStore } from '../store/useAppStore';

export const Portfolio: React.FC = () => {
  const { portfolioSummary, setActivePage } = useAppStore();
  const p = portfolioSummary;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-lg font-bold text-white flex items-center gap-2">
            <PieChart className="w-5 h-5 text-blue-400" /> Portfolio Overview
          </h1>
          <p className="text-xs text-slate-400">
            Complete breakdown of funds, margin, equity, exposure, realized/unrealized P&L, and holdings.
          </p>
        </div>
        <span className="px-3 py-1 rounded-full bg-amber-500/15 border border-amber-500/40 text-xs font-semibold text-amber-300">
          {p?.execution_mode || 'PAPER'} PORTFOLIO
        </span>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
        {[
          ['Available Funds', `₹${(p?.available_funds ?? 0).toLocaleString('en-IN')}`, 'text-emerald-400'],
          ['Used Margin', `₹${(p?.used_margin ?? 0).toLocaleString('en-IN')}`, 'text-amber-300'],
          ['Account Equity', `₹${(p?.account_equity ?? 0).toLocaleString('en-IN')}`, 'text-blue-300'],
          ['Capital Exposure', `₹${(p?.capital_exposure ?? 0).toLocaleString('en-IN')}`, 'text-white'],
          ["Today's P&L", `₹${(p?.today_pnl ?? 0).toLocaleString('en-IN')}`, (p?.today_pnl ?? 0) >= 0 ? 'text-emerald-400' : 'text-red-400'],
          ['Overall P&L', `₹${(p?.overall_pnl ?? 0).toLocaleString('en-IN')}`, (p?.overall_pnl ?? 0) >= 0 ? 'text-emerald-400' : 'text-red-400'],
          ['Realized P&L', `₹${(p?.realized_pnl ?? 0).toLocaleString('en-IN')}`, (p?.realized_pnl ?? 0) >= 0 ? 'text-emerald-400' : 'text-red-400'],
          ['Estimated Charges', `₹${(p?.estimated_charges ?? 0).toLocaleString('en-IN')}`, 'text-slate-300'],
        ].map(([label, val, cls]) => (
          <div key={String(label)} className="p-3.5 rounded-xl bg-[#111827] border border-[#23304A]">
            <div className="text-slate-400">{label}</div>
            <div className={`mt-1 text-base font-bold font-mono ${cls}`}>{val}</div>
          </div>
        ))}
      </div>

      <div className="p-4 rounded-xl bg-[#111827] border border-[#23304A] flex items-center justify-between text-xs">
        <span className="text-slate-300">
          Open Positions: <strong className="text-white">{p?.open_positions?.length ?? 0}</strong> | Closed Trades:{' '}
          <strong className="text-white">{p?.closed_positions?.length ?? 0}</strong> | Holdings:{' '}
          <strong className="text-white">{p?.holdings?.length ?? 0}</strong>
        </span>
        <button onClick={() => setActivePage('positions')} className="px-3 py-1.5 rounded-lg bg-blue-600 text-white font-semibold">
          Open Position Manager
        </button>
      </div>
    </div>
  );
};
