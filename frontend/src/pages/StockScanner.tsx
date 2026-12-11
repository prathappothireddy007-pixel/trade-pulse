import React, { useEffect, useState } from 'react';
import { CandlestickChart, Filter, Radar } from 'lucide-react';
import { apiRequest } from '../services/api';
import { useAppStore } from '../store/useAppStore';

export const StockScanner: React.FC = () => {
  const { setSelectedSymbol, setActivePage } = useAppStore();
  const [vwapRel, setVwapRel] = useState('');
  const [stDir, setStDir] = useState('');
  const [rsiMin, setRsiMin] = useState('');
  const [rsiMax, setRsiMax] = useState('');
  const [unusualVol, setUnusualVol] = useState(false);
  const [rows, setRows] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);

  const runScan = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (vwapRel) params.set('vwap_relation', vwapRel);
      if (stDir) params.set('supertrend_dir', stDir);
      if (rsiMin) params.set('rsi_min', rsiMin);
      if (rsiMax) params.set('rsi_max', rsiMax);
      if (unusualVol) params.set('unusual_volume', 'true');
      const res = await apiRequest(`/api/market/scanner?${params.toString()}`);
      setRows(res.results || []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    runScan();
  }, []);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-terminal-fg flex items-center gap-2">
            <Radar className="w-5 h-5 text-emerald-500" /> Stock Scanner & Market Screener
          </h1>
          <p className="text-xs text-terminal-muted">
            Scan Indian indices & stocks across 5m VWAP, Supertrend, RSI, volume surges, breakouts, and candlestick patterns.
          </p>
        </div>
        <button
          onClick={runScan}
          className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white"
        >
          {loading ? 'Scanning...' : 'Refresh Scan'}
        </button>
      </div>

      <div className="p-3.5 rounded-xl bg-terminal-surface border border-terminal-border flex flex-wrap items-center gap-3 text-xs">
        <Filter className="w-4 h-4 text-terminal-muted" />
        <select value={vwapRel} onChange={(e) => setVwapRel(e.target.value)} className="px-2.5 py-1.5 rounded bg-terminal-bg border border-terminal-border text-terminal-fg">
          <option value="">VWAP: Any</option>
          <option value="ABOVE">Price Above VWAP</option>
          <option value="BELOW">Price Below VWAP</option>
        </select>
        <select value={stDir} onChange={(e) => setStDir(e.target.value)} className="px-2.5 py-1.5 rounded bg-terminal-bg border border-terminal-border text-terminal-fg">
          <option value="">Supertrend: Any</option>
          <option value="BULLISH">Supertrend Bullish</option>
          <option value="BEARISH">Supertrend Bearish</option>
        </select>
        <input
          type="number"
          placeholder="Min RSI"
          value={rsiMin}
          onChange={(e) => setRsiMin(e.target.value)}
          className="w-24 px-2.5 py-1.5 rounded bg-terminal-bg border border-terminal-border text-terminal-fg"
        />
        <input
          type="number"
          placeholder="Max RSI"
          value={rsiMax}
          onChange={(e) => setRsiMax(e.target.value)}
          className="w-24 px-2.5 py-1.5 rounded bg-terminal-bg border border-terminal-border text-terminal-fg"
        />
        <label className="flex items-center gap-1.5 text-terminal-fg cursor-pointer">
          <input type="checkbox" checked={unusualVol} onChange={(e) => setUnusualVol(e.target.checked)} />
          Unusual Volume (≥1.2x)
        </label>
        <button onClick={runScan} className="px-3 py-1.5 rounded bg-emerald-600 text-white font-semibold">
          Apply Filters
        </button>
      </div>

      <div className="rounded-xl bg-terminal-surface border border-terminal-border overflow-x-auto">
        <table className="w-full text-xs text-left">
          <thead className="bg-terminal-card text-terminal-muted border-b border-terminal-border whitespace-nowrap">
            <tr>
              <th className="px-3 py-2.5">Symbol</th>
              <th className="px-3 py-2.5 text-right">LTP</th>
              <th className="px-3 py-2.5 text-right">% Chg</th>
              <th className="px-3 py-2.5 text-right">RSI (14)</th>
              <th className="px-3 py-2.5 text-right">VWAP</th>
              <th className="px-3 py-2.5">Supertrend</th>
              <th className="px-3 py-2.5 text-right">Vol Ratio</th>
              <th className="px-3 py-2.5">Breakout / Pattern</th>
              <th className="px-3 py-2.5">Source</th>
              <th className="px-3 py-2.5 text-right">Chart</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-terminal-border/60">
            {rows.map((r) => (
              <tr key={r.trading_symbol} className="hover:bg-terminal-card/50">
                <td className="px-3 py-2.5">
                  <div className="font-semibold text-terminal-fg">{r.trading_symbol}</div>
                  <div className="text-[10px] text-terminal-muted">{r.exchange}</div>
                </td>
                <td className="px-3 py-2.5 text-right font-mono text-terminal-fg">₹{r.ltp}</td>
                <td className={`px-3 py-2.5 text-right font-mono ${r.change_pct >= 0 ? 'text-emerald-500' : 'text-red-500'}`}>
                  {r.change_pct >= 0 ? '+' : ''}{r.change_pct}%
                </td>
                <td className="px-3 py-2.5 text-right font-mono text-terminal-fg">{r.rsi_14}</td>
                <td className="px-3 py-2.5 text-right font-mono">
                  <span className={r.vwap_status === 'ABOVE' ? 'text-emerald-500' : 'text-red-500'}>
                    ₹{r.vwap} ({r.vwap_status})
                  </span>
                </td>
                <td className="px-3 py-2.5">
                  <span className={`px-2 py-0.5 rounded text-[10px] font-semibold ${r.supertrend === 'BULLISH' ? 'bg-emerald-500/15 text-emerald-500' : 'bg-red-500/15 text-red-500'}`}>
                    {r.supertrend}
                  </span>
                </td>
                <td className="px-3 py-2.5 text-right font-mono text-terminal-muted">{r.volume_ratio}x</td>
                <td className="px-3 py-2.5 text-terminal-fg">
                  {r.breakout !== 'NONE' && <span className="text-amber-500 mr-1">{r.breakout}</span>}
                  {r.recent_pattern && <span className="text-blue-500">{r.recent_pattern}</span>}
                </td>
                <td className="px-3 py-2.5 text-[10px] text-terminal-muted">{r.source}</td>
                <td className="px-3 py-2.5 text-right">
                  <button
                    onClick={() => {
                      setSelectedSymbol(r.trading_symbol);
                      setActivePage('charts');
                    }}
                    className="p-1.5 rounded hover:bg-terminal-card text-blue-500"
                  >
                    <CandlestickChart className="w-4 h-4" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
