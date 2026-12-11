import React, { useEffect, useState } from 'react';
import { apiRequest } from '../services/api';
import { useAppStore } from '../store/useAppStore';
import { FinancialChart } from '../components/charts/FinancialChart';

export const LiveCharts: React.FC = () => {
  const { selectedSymbol, setSelectedSymbol, selectedTimeframe, setSelectedTimeframe, portfolioSummary } = useAppStore();
  const [chartType, setChartType] = useState('candlestick');
  const [instruments, setInstruments] = useState<any[]>([]);
  const [patterns, setPatterns] = useState<any[]>([]);

  useEffect(() => {
    apiRequest('/api/market/instruments').then(setInstruments).catch(() => {});
  }, []);

  useEffect(() => {
    apiRequest<{ patterns: any[] }>(`/api/market/patterns?symbol=${encodeURIComponent(selectedSymbol)}&interval=${selectedTimeframe}`)
      .then((res) => setPatterns(res.patterns || []))
      .catch(() => {});
  }, [selectedSymbol, selectedTimeframe]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-terminal-fg">Live Candlestick Chart & Technical Analysis</h1>
          <p className="text-xs text-terminal-muted">
            Exchange-session aligned IST candles (5-minute default). Forming candle is separated from closed bars.
          </p>
        </div>
        <select
          value={selectedSymbol}
          onChange={(e) => setSelectedSymbol(e.target.value)}
          className="px-3 py-2 rounded-lg bg-terminal-surface border border-terminal-border text-sm font-semibold text-terminal-fg"
        >
          {instruments.map((inst) => (
            <option key={inst.trading_symbol} value={inst.trading_symbol}>
              {inst.trading_symbol} ({inst.exchange})
            </option>
          ))}
        </select>
      </div>

      <FinancialChart
        symbol={selectedSymbol}
        interval={selectedTimeframe}
        onIntervalChange={setSelectedTimeframe}
        chartType={chartType}
        onChartTypeChange={setChartType}
        openPositions={portfolioSummary?.open_positions || []}
        height={540}
      />

      <div className="rounded-xl bg-terminal-surface border border-terminal-border p-4">
        <h3 className="text-sm font-semibold text-terminal-fg mb-2">
          Detected Candlestick Patterns ({selectedSymbol} · {selectedTimeframe})
        </h3>
        {patterns.length === 0 ? (
          <p className="text-xs text-terminal-muted">No classic patterns detected in recent candles.</p>
        ) : (
          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {patterns
              .slice(-9)
              .reverse()
              .map((p, idx) => (
                <div key={idx} className="p-3 rounded-lg bg-terminal-bg border border-terminal-border text-xs">
                  <div className="flex items-center justify-between">
                    <span
                      className={`font-bold ${
                        p.bias === 'BULLISH' ? 'text-emerald-500' : p.bias === 'BEARISH' ? 'text-red-500' : 'text-amber-500'
                      }`}
                    >
                      {p.pattern}
                    </span>
                    <span className="text-[10px] text-terminal-muted">{p.volume_confirmed ? 'Vol Confirmed' : 'Low Vol'}</span>
                  </div>
                  <div className="text-[10px] text-terminal-muted mt-0.5">{p.start_time}</div>
                  <p className="mt-1 text-terminal-fg">{p.explanation}</p>
                </div>
              ))}
          </div>
        )}
      </div>
    </div>
  );
};
