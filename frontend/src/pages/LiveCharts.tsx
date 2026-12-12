import React, { useEffect, useMemo, useState } from 'react';
import { CandlestickChart } from 'lucide-react';
import { apiRequest } from '../services/api';
import { useAppStore } from '../store/useAppStore';
import { FinancialChart } from '../components/charts/FinancialChart';
import { Badge, Card, Combobox, EmptyState, PageHeader } from '../components/ui';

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

  const symbolOptions = useMemo(
    () =>
      instruments.map((inst) => ({
        value: inst.trading_symbol,
        label: `${inst.trading_symbol} (${inst.exchange})`,
        meta: inst.instrument_type,
      })),
    [instruments]
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Live Candlestick Chart & Technical Analysis"
        icon={<CandlestickChart className="w-5 h-5" />}
        subtitle="Exchange-session aligned IST candles (5-minute default). Forming candle is separated from closed bars."
        actions={
          <div className="w-60">
            <Combobox
              ariaLabel="Select chart symbol"
              mono
              value={selectedSymbol}
              onChange={setSelectedSymbol}
              options={symbolOptions}
            />
          </div>
        }
      />

      <FinancialChart
        symbol={selectedSymbol}
        interval={selectedTimeframe}
        onIntervalChange={setSelectedTimeframe}
        chartType={chartType}
        onChartTypeChange={setChartType}
        openPositions={portfolioSummary?.open_positions || []}
        height={540}
      />

      <Card title={`Detected Candlestick Patterns (${selectedSymbol} · ${selectedTimeframe})`}>
        {patterns.length === 0 ? (
          <EmptyState
            icon={<CandlestickChart className="w-5 h-5" />}
            title="No recent candlestick patterns detected"
            description="Classic reversal and continuation patterns appear automatically as bars complete."
          />
        ) : (
          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-3">
            {patterns
              .slice(-9)
              .reverse()
              .map((p, idx) => (
                <div key={idx} className="p-3 rounded-xl bg-terminal-bg border border-terminal-border text-xs space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`font-bold ${
                        p.bias === 'BULLISH' ? 'text-bull' : p.bias === 'BEARISH' ? 'text-bear' : 'text-warn'
                      }`}
                    >
                      {p.pattern}
                    </span>
                    <Badge variant={p.volume_confirmed ? 'bull' : 'neutral'}>
                      {p.volume_confirmed ? 'Vol Confirmed' : 'Low Vol'}
                    </Badge>
                  </div>
                  <div className="text-2xs text-terminal-muted tp-num">{p.start_time}</div>
                  <p className="text-terminal-fg leading-snug">{p.explanation}</p>
                </div>
              ))}
          </div>
        )}
      </Card>
    </div>
  );
};
