import React, { useEffect, useState } from 'react';
import { AlertTriangle, Download, History, Play } from 'lucide-react';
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
  const [dataInfo, setDataInfo] = useState<{ data_days: number; data_bars: number; start_date?: string; end_date?: string } | null>(null);
  const [result, setResult] = useState<any>(null);
  const [loading, setLoading] = useState(false);

  const loadInit = async () => {
    const [st, hist] = await Promise.all([
      apiRequest<StrategyItem[]>('/api/strategies'),
      apiRequest<any[]>('/api/backtest/history'),
    ]);
    setStrategies(st);
    if (st.length && !strategyId) setStrategyId(st[0].id);
    if (hist.length && !result) setResult({ id: hist[0].id, ...hist[0].metrics });
  };

  useEffect(() => {
    loadInit().catch(() => {});
  }, []);

  useEffect(() => {
    apiRequest(`/api/backtest/data-info?symbol=${encodeURIComponent(symbol)}&interval=${interval}`)
      .then(setDataInfo)
      .catch(() => {});
  }, [symbol, interval]);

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
          slippage_bps: 5,
          stop_loss_pct: slPct,
          target_pct: tgtPct,
          walk_forward_split: 0.7,
        }),
      });
      setResult(res);
    } finally {
      setLoading(false);
    }
  };

  const insufficientBars = (dataInfo?.data_bars ?? 0) < 30;

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-lg font-bold text-terminal-fg flex items-center gap-2">
          <History className="w-5 h-5 text-blue-500" /> Historical Strategy Backtesting & Walk-Forward Engine
        </h1>
        <p className="text-xs text-terminal-muted">
          Zero look-ahead bias: signals computed on bar i close execute at bar i+1 open with slippage and transaction costs.
        </p>
      </div>

      <div className="p-4 rounded-xl bg-terminal-surface border border-terminal-border space-y-2">
        <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-8 gap-3 text-xs items-end">
          <div className="col-span-2">
            <label className="text-terminal-muted block mb-1">Strategy</label>
            <select value={strategyId} onChange={(e) => setStrategyId(Number(e.target.value))} className="w-full px-2.5 py-2 rounded-lg bg-terminal-bg border border-terminal-border text-terminal-fg">
              {strategies.map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="text-terminal-muted block mb-1">Instrument</label>
            <select value={symbol} onChange={(e) => setSymbol(e.target.value)} className="w-full px-2.5 py-2 rounded-lg bg-terminal-bg border border-terminal-border text-terminal-fg">
              <option value="NIFTY 50">NIFTY 50</option>
              <option value="BANKNIFTY">BANKNIFTY</option>
              <option value="FINNIFTY">FINNIFTY</option>
              <option value="RELIANCE">RELIANCE</option>
              <option value="HDFCBANK">HDFCBANK</option>
            </select>
          </div>
          <div>
            <label className="text-terminal-muted block mb-1">Interval</label>
            <select value={interval} onChange={(e) => setInterval(e.target.value)} className="w-full px-2.5 py-2 rounded-lg bg-terminal-bg border border-terminal-border text-terminal-fg">
              <option value="5m">5m</option>
              <option value="15m">15m</option>
              <option value="1h">1h</option>
            </select>
          </div>
          <div>
            <label className="text-terminal-muted block mb-1">Capital (₹)</label>
            <input type="number" value={capital} onChange={(e) => setCapital(Number(e.target.value))} className="w-full px-2.5 py-2 rounded-lg bg-terminal-bg border border-terminal-border text-terminal-fg font-mono" />
          </div>
          <div>
            <label className="text-terminal-muted block mb-1">Qty</label>
            <input type="number" value={quantity} onChange={(e) => setQuantity(Number(e.target.value))} className="w-full px-2.5 py-2 rounded-lg bg-terminal-bg border border-terminal-border text-terminal-fg font-mono" />
          </div>
          <div>
            <label className="text-terminal-muted block mb-1">SL% / Tgt%</label>
            <div className="flex gap-1">
              <input type="number" step="0.5" value={slPct} onChange={(e) => setSlPct(Number(e.target.value))} className="w-1/2 px-2 py-2 rounded-lg bg-terminal-bg border border-terminal-border text-terminal-fg font-mono" />
              <input type="number" step="0.5" value={tgtPct} onChange={(e) => setTgtPct(Number(e.target.value))} className="w-1/2 px-2 py-2 rounded-lg bg-terminal-bg border border-terminal-border text-terminal-fg font-mono" />
            </div>
          </div>
          <div>
            <button
              onClick={run}
              disabled={loading || insufficientBars}
              className="w-full flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <Play className="w-3.5 h-3.5" /> {loading ? 'Running...' : 'Run Backtest'}
            </button>
          </div>
        </div>
        {dataInfo && (
          <div className="text-[11px] text-terminal-muted flex justify-end">
            <span>
              Data available: <strong className="text-terminal-fg">{dataInfo.data_days} days</strong> ({dataInfo.data_bars} bars
              {dataInfo.start_date && dataInfo.end_date ? `, ${dataInfo.start_date} to ${dataInfo.end_date}` : ''})
              {insufficientBars ? ' — minimum 30 bars required' : ''}
            </span>
          </div>
        )}
      </div>

      {result && (
        <>
          <div className="text-xs font-semibold text-terminal-fg">
            Tested {result.start_date} to {result.end_date} · {result.total_trades} trades ({result.data_days ?? '-'} trading days / {result.data_bars ?? '-'} bars)
          </div>

          {result.sample_warning && (
            <div className="p-3 rounded-xl bg-amber-500/15 border border-amber-500/40 text-xs text-amber-500 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{result.sample_warning}</span>
            </div>
          )}

          <div className="grid grid-cols-2 md:grid-cols-6 gap-3 text-xs">
            <div className="p-3 rounded-xl bg-terminal-surface border border-terminal-border">
              <div className="text-terminal-muted">Net P&L</div>
              <div className={`mt-1 text-base font-bold font-mono ${result.net_pnl >= 0 ? 'text-emerald-500' : 'text-red-500'}`}>
                ₹{result.net_pnl?.toLocaleString('en-IN')} ({result.return_pct}%)
              </div>
            </div>
            <div className="p-3 rounded-xl bg-terminal-surface border border-terminal-border">
              <div className="text-terminal-muted">Total Trades</div>
              <div className="mt-1 text-base font-bold font-mono text-terminal-fg">
                {result.total_trades} ({result.winning_trades}W / {result.losing_trades}L)
              </div>
            </div>
            <div className="p-3 rounded-xl bg-terminal-surface border border-terminal-border">
              <div className="text-terminal-muted">Win Rate</div>
              <div className="mt-1 text-base font-bold font-mono text-blue-500">{result.win_rate}%</div>
            </div>
            <div className="p-3 rounded-xl bg-terminal-surface border border-terminal-border">
              <div className="text-terminal-muted">Profit Factor</div>
              <div className="mt-1 text-base font-bold font-mono text-terminal-fg">
                {result.profit_factor === null || result.profit_factor === undefined ? '-' : result.profit_factor}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-terminal-surface border border-terminal-border">
              <div className="text-terminal-muted">Max Drawdown</div>
              <div className="mt-1 text-base font-bold font-mono text-red-500">{result.max_drawdown_pct}%</div>
            </div>
            <div className="p-3 rounded-xl bg-terminal-surface border border-terminal-border">
              <div className="text-terminal-muted">Walk-Forward (OOS)</div>
              <div className="mt-1 text-xs font-mono text-amber-500">
                IS: ₹{result.walk_forward?.in_sample_pnl} | OOS: ₹{result.walk_forward?.out_of_sample_pnl}
              </div>
            </div>
          </div>

          <div className="p-4 rounded-xl bg-terminal-surface border border-terminal-border space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-terminal-fg">Equity Curve & Export</h3>
              {result.id && (
                <div className="flex gap-2 text-xs">
                  <button
                    onClick={() => downloadWithAuth(`/api/backtest/${result.id}/export/csv`, `backtest_${result.id}.csv`)}
                    className="flex items-center gap-1 px-3 py-1.5 rounded bg-terminal-card border border-terminal-border text-terminal-fg"
                  >
                    <Download className="w-3.5 h-3.5" /> CSV
                  </button>
                  <button
                    onClick={() => downloadWithAuth(`/api/backtest/${result.id}/export/pdf`, `backtest_${result.id}.pdf`)}
                    className="flex items-center gap-1 px-3 py-1.5 rounded bg-terminal-card border border-terminal-border text-terminal-fg"
                  >
                    <Download className="w-3.5 h-3.5" /> PDF
                  </button>
                </div>
              )}
            </div>

            <div className="h-32 flex items-end gap-0.5 pt-2 border-b border-terminal-border">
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
            <p className="text-[11px] text-amber-500 italic">{result.disclaimer}</p>
          </div>

          <div className="rounded-xl bg-terminal-surface border border-terminal-border overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-terminal-card text-terminal-muted border-b border-terminal-border whitespace-nowrap">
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
              <tbody className="divide-y divide-terminal-border/60">
                {(result.trades || []).map((t: any, i: number) => (
                  <tr key={i} className="hover:bg-terminal-card/50">
                    <td className="px-3 py-2 font-mono text-[11px] text-terminal-muted">{t.entry_time}</td>
                    <td className="px-3 py-2 font-mono text-[11px] text-terminal-muted">{t.exit_time}</td>
                    <td className="px-3 py-2 font-semibold text-terminal-fg">{t.side}</td>
                    <td className="px-3 py-2 text-right font-mono">₹{t.entry_price}</td>
                    <td className="px-3 py-2 text-right font-mono">₹{t.exit_price}</td>
                    <td className={`px-3 py-2 text-right font-mono font-semibold ${t.pnl >= 0 ? 'text-emerald-500' : 'text-red-500'}`}>
                      ₹{t.pnl}
                    </td>
                    <td className="px-3 py-2 text-terminal-fg">{t.exit_reason}</td>
                    <td className="px-3 py-2 text-[10px] text-amber-500">{t.sample}</td>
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
