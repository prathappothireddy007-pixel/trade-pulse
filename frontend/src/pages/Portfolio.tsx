import React from 'react';
import { PieChart } from 'lucide-react';
import { useAppStore } from '../store/useAppStore';

export const Portfolio: React.FC = () => {
  const { portfolioSummary, setActivePage } = useAppStore();
  const p = portfolioSummary;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-bold text-terminal-fg flex items-center gap-2">
            <PieChart className="w-5 h-5 text-blue-500" /> Portfolio Overview
          </h1>
          <p className="text-xs text-terminal-muted">
            Complete breakdown of funds, margin, equity, exposure, realized/unrealized P&L, and holdings.
          </p>
        </div>
        <span className="px-3 py-1 rounded-full bg-amber-500/15 border border-amber-500/40 text-xs font-semibold text-amber-500">
          {p?.execution_mode || 'PAPER'} PORTFOLIO
        </span>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
        {[
          ['Available Funds', `₹${(p?.available_funds ?? 0).toLocaleString('en-IN')}`, 'text-emerald-500'],
          ['Used Margin', `₹${(p?.used_margin ?? 0).toLocaleString('en-IN')}`, 'text-amber-500'],
          ['Account Equity', `₹${(p?.account_equity ?? 0).toLocaleString('en-IN')}`, 'text-blue-500'],
          ['Capital Exposure', `₹${(p?.capital_exposure ?? 0).toLocaleString('en-IN')}`, 'text-terminal-fg'],
          ["Today's P&L", `₹${(p?.today_pnl ?? 0).toLocaleString('en-IN')}`, (p?.today_pnl ?? 0) >= 0 ? 'text-emerald-500' : 'text-red-500'],
          ['Overall P&L', `₹${(p?.overall_pnl ?? 0).toLocaleString('en-IN')}`, (p?.overall_pnl ?? 0) >= 0 ? 'text-emerald-500' : 'text-red-500'],
          ['Realized P&L', `₹${(p?.realized_pnl ?? 0).toLocaleString('en-IN')}`, (p?.realized_pnl ?? 0) >= 0 ? 'text-emerald-500' : 'text-red-500'],
          ['Estimated Charges', `₹${(p?.estimated_charges ?? 0).toLocaleString('en-IN')}`, 'text-terminal-muted'],
        ].map(([label, val, cls]) => (
          <div key={String(label)} className="p-3.5 rounded-xl bg-terminal-surface border border-terminal-border">
            <div className="text-terminal-muted">{label}</div>
            <div className={`mt-1 text-base font-bold font-mono ${cls}`}>{val}</div>
          </div>
        ))}
      </div>

      <div className="p-4 rounded-xl bg-terminal-surface border border-terminal-border flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="text-terminal-muted">
          Open Positions: <strong className="text-terminal-fg">{p?.open_positions?.length ?? 0}</strong> | Closed Trades:{' '}
          <strong className="text-terminal-fg">{p?.closed_positions?.length ?? 0}</strong> | Holdings:{' '}
          <strong className="text-terminal-fg">{p?.holdings?.length ?? 0}</strong>
        </span>
        <button onClick={() => setActivePage('positions')} className="px-3 py-1.5 rounded-lg bg-blue-600 text-white font-semibold">
          Open Position Manager
        </button>
      </div>
    </div>
  );
};
