import React, { useEffect, useState } from 'react';
import { Download, History, Play } from 'lucide-react';
import { apiRequest, downloadWithAuth } from '../services/api';
import { StrategyItem } from '../types';

export const Backtesting: React.FC = () => {
  const [strategies, setStrategies] = useState<StrategyItem[]>([]);
  const [strategyId, setStrategyId] = useState<number>(0);
  const [symbol, setSymbol] = useState('NIFTY 50');
  const [interval, setInterval] = useState('5m');
  const [capital, setCapital] = useState(500000);
  const [quantity, setQuantity] = useState(75);
  const [slPct, setSlPct] = useState(1.5);
  const [tgtPct, setTgtPct] = useState(3.0);
  const [slippageBps, setSlippageBps] = useState(5);
  const [result, setResult] = useState<any>(null);
  const [history, setHistory] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);

  const loadInit = async () => {
    const [st, hist] = await Promise.all([
      apiRequest<StrategyItem[]>('/api/strategies'),
      apiRequest<any[]>('/api/backtest/history'),
    ]);
    setStrategies(st);
    if (st.length && !strategyId) setStrategyId(st[0].id);
    setHistory(hist);
    if (hist.length && !result) setResult({ id: hist[0].id, ...hist[0].metrics });
  };

  useEffect(() => {
    loadInit().catch(() => {});
  }, []);

  const run = async () => {
    setLoading(true);
    try {
      const res = await apiRequest('/api/backtest/run', {
        method: 'POST',
        body: JSON.stringify({
          strategy_id: strategyId,
          trading_symbol: symbol,
          interval,
          starting_capital: capital,
          quantity,
          slippage_bps: slippageBps,
          stop_loss_pct: slPct,
          target_pct: tgtPct,
          walk_forward_split: 0.7,
        }),
      });
      setResult(res);
      const hist = await apiRequest<any[]>('/api/backtest/history');
      setHistory(hist);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-lg font-bold text-white flex items-center gap-2">
          <History className="w-5 h-5 text-blue-400" /> Historical Strategy Backtesting & Walk-Forward Engine
        </h1>
        <p className="text-xs text-slate-400">
          Zero look-ahead bias: signals computed on bar i close execute at bar i+1 open with slippage and transaction costs.
        </p>
      </div>

      {/* Config Panel */}
      <div className="p-4 rounded-xl bg-[#111827] border border-[#23304A] grid grid-cols-2 md:grid-cols-4 lg:grid-cols-8 gap-3 text-xs items-end">
        <div className="col-span-2">
          <label className="text-slate-400 block mb-1">Strategy</label>
          <select value={strategyId} onChange={(e) => setStrategyId(Number(e.target.value))} className="w-full px-2.5 py-2 rounded-lg bg-[#0B1120] border border-[#23304A] text-white">
            {strategies.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="text-slate-400 block mb-1">Instrument</label>
          <select value={symbol} onChange={(e) => setSymbol(e.target.value)} className="w-full px-2.5 py-2 rounded-lg bg-[#0B1120] border border-[#23304A] text-white">
            <option value="NIFTY 50">NIFTY 50</option>
            <option value="BANKNIFTY">BANKNIFTY</option>
            <option value="FINNIFTY">FINNIFTY</option>
            <option value="RELIANCE">RELIANCE</option>
            <option value="HDFCBANK">HDFCBANK</option>
          </select>
        </div>
        <div>
          <label className="text-slate-400 block mb-1">Interval</label>
          <select value={interval} onChange={(e) => setInterval(e.target.value)} className="w-full px-2.5 py-2 rounded-lg bg-[#0B1120] border border-[#23304A] text-white">
            <option value="5m">5m</option>
            <option value="15m">15m</option>
            <option value="1h">1h</option>
          </select>
        </div>
        <div>
          <label className="text-slate-400 block mb-1">Capital (₹)</label>
          <input type="number" value={capital} onChange={(e) => setCapital(Number(e.target.value))} className="w-full px-2.5 py-2 rounded-lg bg-[#0B1120] border border-[#23304A] text-white font-mono" />
        </div>
        <div>
          <label className="text-slate-400 block mb-1">Qty</label>
          <input type="number" value={quantity} onChange={(e) => setQuantity(Number(e.target.value))} className="w-full px-2.5 py-2 rounded-lg bg-[#0B1120] border border-[#23304A] text-white font-mono" />
        </div>
        <div>
          <label className="text-slate-400 block mb-1">SL% / Tgt%</label>
          <div className="flex gap-1">
            <input type="number" step="0.5" value={slPct} onChange={(e) => setSlPct(Number(e.target.value))} className="w-1/2 px-2 py-2 rounded-lg bg-[#0B1120] border border-[#23304A] text-white font-mono" />
            <input type="number" step="0.5" value={tgtPct} onChange={(e) => setTgtPct(Number(e.target.value))} className="w-1/2 px-2 py-2 rounded-lg bg-[#0B1120] border border-[#23304A] text-white font-mono" />
          </div>
        </div>
        <button
          onClick={run}
          disabled={loading}
          className="flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold"
        >
          <Play className="w-3.5 h-3.5" /> {loading ? 'Running...' : 'Run Backtest'}
        </button>
      </div>

      {result && (
        <>
          {/* Metrics */}
          <div className="grid grid-cols-2 md:grid-cols-6 gap-3 text-xs">
            <div className="p-3 rounded-xl bg-[#111827] border border-[#23304A]">
              <div className="text-slate-400">Net P&L</div>
              <div className={`mt-1 text-base font-bold font-mono ${result.net_pnl >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                ₹{result.net_pnl?.toLocaleString('en-IN')} ({result.return_pct}%)
              </div>
            </div>
            <div className="p-3 rounded-xl bg-[#111827] border border-[#23304A]">
              <div className="text-slate-400">Total Trades</div>
              <div className="mt-1 text-base font-bold font-mono text-white">
                {result.total_trades} ({result.winning_trades}W / {result.losing_trades}L)
              </div>
            </div>
            <div className="p-3 rounded-xl bg-[#111827] border border-[#23304A]">
              <div className="text-slate-400">Win Rate</div>
              <div className="mt-1 text-base font-bold font-mono text-blue-300">{result.win_rate}%</div>
            </div>
            <div className="p-3 rounded-xl bg-[#111827] border border-[#23304A]">
              <div className="text-slate-400">Profit Factor</div>
              <div className="mt-1 text-base font-bold font-mono text-white">{result.profit_factor}</div>
            </div>
            <div className="p-3 rounded-xl bg-[#111827] border border-[#23304A]">
              <div className="text-slate-400">Max Drawdown</div>
              <div className="mt-1 text-base font-bold font-mono text-red-400">{result.max_drawdown_pct}%</div>
            </div>
            <div className="p-3 rounded-xl bg-[#111827] border border-[#23304A]">
              <div className="text-slate-400">Walk-Forward (OOS)</div>
              <div className="mt-1 text-xs font-mono text-amber-300">
                IS: ₹{result.walk_forward?.in_sample_pnl} | OOS: ₹{result.walk_forward?.out_of_sample_pnl}
              </div>
            </div>
          </div>

          {/* Equity Curve & Export */}
          <div className="p-4 rounded-xl bg-[#111827] border border-[#23304A] space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-white">Equity Curve & Export</h3>
              {result.id && (
                <div className="flex gap-2 text-xs">
                  <button
                    onClick={() => downloadWithAuth(`/api/backtest/${result.id}/export/csv`, `backtest_${result.id}.csv`)}
                    className="flex items-center gap-1 px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200"
                  >
                    <Download className="w-3.5 h-3.5" /> CSV
                  </button>
                  <button
                    onClick={() => downloadWithAuth(`/api/backtest/${result.id}/export/pdf`, `backtest_${result.id}.pdf`)}
                    className="flex items-center gap-1 px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200"
                  >
                    <Download className="w-3.5 h-3.5" /> PDF
                  </button>
                </div>
              )}
            </div>

            <div className="h-32 flex items-end gap-0.5 pt-2 border-b border-[#23304A]">
              {(result.equity_curve || []).slice(-100).map((pt: any, i: number) => {
                const eqs = (result.equity_curve || []).slice(-100).map((x: any) => x.equity);
                const minEq = Math.min(...eqs);
                const maxEq = Math.max(...eqs);
                const span = Math.max(1, maxEq - minEq);
                const h = Math.max(8, Math.round(((pt.equity - minEq) / span) * 100));
                return (
                  <div
                    key={i}
                    title={`${pt.start_time}: ₹${pt.equity} (DD ${pt.drawdown_pct}%)`}
                    className={`flex-1 rounded-t ${pt.equity >= result.starting_capital ? 'bg-emerald-500/75' : 'bg-red-500/75'}`}
                    style={{ height: `${h}%` }}
                  />
                );
              })}
            </div>
            <p className="text-[11px] text-amber-300/90 italic">{result.disclaimer}</p>
          </div>

          {/* Simulated Trades Table */}
          <div className="rounded-xl bg-[#111827] border border-[#23304A] overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-[#161F33] text-slate-400 border-b border-[#23304A]">
                <tr>
                  <th className="px-3 py-2">Entry Time</th>
                  <th className="px-3 py-2">Exit Time</th>
                  <th className="px-3 py-2">Side</th>
                  <th className="px-3 py-2 text-right">Entry</th>
                  <th className="px-3 py-2 text-right">Exit</th>
                  <th className="px-3 py-2 text-right">Net P&L</th>
                  <th className="px-3 py-2">Reason</th>
                  <th className="px-3 py-2">Sample</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#23304A]/60">
                {(result.trades || []).map((t: any, i: number) => (
                  <tr key={i} className="hover:bg-[#161F33]/50">
                    <td className="px-3 py-2 font-mono text-[11px] text-slate-300">{t.entry_time}</td>
                    <td className="px-3 py-2 font-mono text-[11px] text-slate-300">{t.exit_time}</td>
                    <td className="px-3 py-2 font-semibold text-white">{t.side}</td>
                    <td className="px-3 py-2 text-right font-mono">₹{t.entry_price}</td>
                    <td className="px-3 py-2 text-right font-mono">₹{t.exit_price}</td>
                    <td className={`px-3 py-2 text-right font-mono font-semibold ${t.pnl >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                      ₹{t.pnl}
                    </td>
                    <td className="px-3 py-2 text-slate-300">{t.exit_reason}</td>
                    <td className="px-3 py-2 text-[10px] text-amber-300">{t.sample}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
};
