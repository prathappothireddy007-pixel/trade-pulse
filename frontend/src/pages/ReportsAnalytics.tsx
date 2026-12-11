import React, { useEffect, useState } from 'react';
import { BarChart3, Download } from 'lucide-react';
import { apiRequest, downloadWithAuth } from '../services/api';

export const ReportsAnalytics: React.FC = () => {
  const [modeFilter, setModeFilter] = useState<'PAPER' | 'LIVE'>('PAPER');
  const [data, setData] = useState<any>(null);

  const load = async () => {
    const res = await apiRequest(`/api/portfolio/analytics?mode=${modeFilter}`);
    setData(res);
  };

  useEffect(() => {
    load().catch(() => {});
  }, [modeFilter]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-terminal-fg flex items-center gap-2">
            <BarChart3 className="w-5 h-5 text-blue-500" /> Reports & Trading Performance Analytics
          </h1>
          <p className="text-xs text-terminal-muted">
            Simulated Paper performance and Real Live performance are strictly separated. Computed from confirmed records only.
          </p>
        </div>
        <div className="flex flex-wrap gap-2 text-xs">
          <select value={modeFilter} onChange={(e) => setModeFilter(e.target.value as any)} className="px-3 py-1.5 rounded-lg bg-terminal-surface border border-terminal-border text-terminal-fg">
            <option value="PAPER">Paper Trading (Simulated)</option>
            <option value="LIVE">Live Trading (Real)</option>
          </select>
          <button
            onClick={() => downloadWithAuth(`/api/portfolio/reports/export/csv?mode=${modeFilter}`, `analytics_${modeFilter.toLowerCase()}.csv`)}
            className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-terminal-card border border-terminal-border text-terminal-fg"
          >
            <Download className="w-3.5 h-3.5" /> CSV
          </button>
          <button
            onClick={() => downloadWithAuth(`/api/portfolio/reports/export/pdf?mode=${modeFilter}`, `analytics_${modeFilter.toLowerCase()}.pdf`)}
            className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-terminal-card border border-terminal-border text-terminal-fg"
          >
            <Download className="w-3.5 h-3.5" /> PDF
          </button>
        </div>
      </div>

      {data && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
            <div className="p-3.5 rounded-xl bg-terminal-surface border border-terminal-border">
              <div className="text-terminal-muted">Closed Trades</div>
              <div className="mt-1 text-base font-bold font-mono text-terminal-fg">{data.total_closed_trades}</div>
            </div>
            <div className="p-3.5 rounded-xl bg-terminal-surface border border-terminal-border">
              <div className="text-terminal-muted">Win Rate</div>
              <div className="mt-1 text-base font-bold font-mono text-blue-500">{data.win_rate}%</div>
            </div>
            <div className="p-3.5 rounded-xl bg-terminal-surface border border-terminal-border">
              <div className="text-terminal-muted">Net Realized P&L</div>
              <div className={`mt-1 text-base font-bold font-mono ${data.net_realized_pnl >= 0 ? 'text-emerald-500' : 'text-red-500'}`}>
                ₹{data.net_realized_pnl.toLocaleString('en-IN')}
              </div>
            </div>
            <div className="p-3.5 rounded-xl bg-terminal-surface border border-terminal-border">
              <div className="text-terminal-muted">Costs & Slippage</div>
              <div className="mt-1 text-xs font-mono text-amber-500">
                Charges: ₹{data.total_transaction_costs} | Slip: ₹{data.total_slippage}
              </div>
            </div>
          </div>

          <div className="grid md:grid-cols-2 gap-4 text-xs">
            <div className="p-4 rounded-xl bg-terminal-surface border border-terminal-border overflow-x-auto">
              <h3 className="text-sm font-semibold text-terminal-fg mb-2">Strategy-Wise Performance</h3>
              {data.strategy_performance.length === 0 ? (
                <p className="text-terminal-muted">No closed strategy trades yet.</p>
              ) : (
                <div className="space-y-1.5">
                  {data.strategy_performance.map((sp: any) => (
                    <div key={sp.strategy} className="flex justify-between p-2 rounded bg-terminal-bg border border-terminal-border">
                      <span className="text-terminal-fg font-medium">{sp.strategy} ({sp.trades})</span>
                      <span className={`font-mono font-semibold ${sp.net_pnl >= 0 ? 'text-emerald-500' : 'text-red-500'}`}>
                        ₹{sp.net_pnl} ({sp.win_rate}% WR)
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="p-4 rounded-xl bg-terminal-surface border border-terminal-border overflow-x-auto">
              <h3 className="text-sm font-semibold text-terminal-fg mb-2">Daily P&L Calendar Heatmap</h3>
              {data.daily_pnl.length === 0 ? (
                <p className="text-terminal-muted">Close trades to populate daily heatmap blocks.</p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {data.daily_pnl.map((d: any) => (
                    <div
                      key={d.date}
                      className={`px-3 py-2 rounded-lg border font-mono ${
                        d.pnl >= 0
                          ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-500'
                          : 'bg-red-500/15 border-red-500/40 text-red-500'
                      }`}
                    >
                      <div className="text-[10px] opacity-80">{d.date}</div>
                      <div className="font-bold">₹{d.pnl}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
};
