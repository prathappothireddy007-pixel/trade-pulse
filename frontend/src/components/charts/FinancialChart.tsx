import React, { useEffect, useRef, useState } from 'react';
import { createChart, IChartApi, ISeriesApi, LineStyle, SeriesMarker, Time } from 'lightweight-charts';
import { Camera, Maximize2, Minimize2, Plus, Trash2, SlidersHorizontal } from 'lucide-react';
import { apiRequest } from '../../services/api';
import { useAppStore } from '../../store/useAppStore';
import { CandleItem, PositionItem } from '../../types';

interface FinancialChartProps {
  symbol: string;
  interval: string;
  onIntervalChange: (tf: string) => void;
  chartType: string;
  onChartTypeChange: (ct: string) => void;
  openPositions?: PositionItem[];
  height?: number;
}

const INTERVALS = ['1m', '3m', '5m', '10m', '15m', '30m', '1h', '4h', '1d', '1w', '1M'];
const CHART_TYPES = [
  { id: 'candlestick', label: 'Candles' },
  { id: 'heikin_ashi', label: 'Heikin-Ashi' },
  { id: 'ohlc', label: 'OHLC Bars' },
  { id: 'line', label: 'Line' },
  { id: 'area', label: 'Area' },
];

const OVERLAY_OPTIONS = [
  { id: 'EMA_9', label: 'EMA 9', type: 'EMA', params: { period: 9 }, color: '#3B82F6' },
  { id: 'EMA_21', label: 'EMA 21', type: 'EMA', params: { period: 21 }, color: '#F59E0B' },
  { id: 'SMA_50', label: 'SMA 50', type: 'SMA', params: { period: 50 }, color: '#A855F7' },
  { id: 'VWAP', label: 'VWAP', type: 'VWAP', params: {}, color: '#06B6D4' },
  { id: 'BOLLINGER', label: 'Bollinger (20,2)', type: 'BOLLINGER', params: { period: 20, std_dev: 2 }, color: '#EC4899' },
  { id: 'SUPERTREND', label: 'Supertrend (10,3)', type: 'SUPERTREND', params: { period: 10, multiplier: 3 }, color: '#10B981' },
];

export const FinancialChart: React.FC<FinancialChartProps> = ({
  symbol,
  interval,
  onIntervalChange,
  chartType,
  onChartTypeChange,
  openPositions = [],
  height = 460,
}) => {
  const { theme, marketStatus, openOrderTicket, recentOrders, refreshCoreData } = useAppStore();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);

  const [candles, setCandles] = useState<CandleItem[]>([]);
  const [freshness, setFreshness] = useState<any>(null);
  const [activeOverlays, setActiveOverlays] = useState<string[]>(['EMA_9', 'EMA_21', 'VWAP']);
  const [showPatterns, setShowPatterns] = useState(true);
  const [showSessionLevels, setShowSessionLevels] = useState(true);
  const [horizontalLines, setHorizontalLines] = useState<number[]>([]);
  const [lineInput, setLineInput] = useState('');
  const [fullscreen, setFullscreen] = useState(false);
  const [chartHeight, setChartHeight] = useState(height);
  const [crosshairInfo, setCrosshairInfo] = useState<CandleItem | null>(null);
  const [patterns, setPatterns] = useState<any[]>([]);
  const [rsiLatest, setRsiLatest] = useState<number | null>(null);
  const [chartEditPos, setChartEditPos] = useState<{ pos: PositionItem; sl: string; tgt: string } | null>(null);
  const [chartTradeMsg, setChartTradeMsg] = useState<string | null>(null);

  const replayActive = marketStatus?.replay_active ?? false;

  const fetchChartData = async () => {
    try {
      const [cRes, pRes] = await Promise.all([
        apiRequest<{ candles: CandleItem[]; freshness: any }>(
          `/api/market/candles?symbol=${encodeURIComponent(symbol)}&interval=${interval}&chart_type=${chartType}&limit=250`
        ),
        apiRequest<{ patterns: any[] }>(
          `/api/market/patterns?symbol=${encodeURIComponent(symbol)}&interval=${interval}`
        ),
      ]);
      setCandles(cRes.candles || []);
      setFreshness(cRes.freshness);
      setPatterns(pRes.patterns || []);
      if (cRes.candles?.length) {
        setCrosshairInfo(cRes.candles[cRes.candles.length - 1]);
      }
    } catch {
      // handled
    }
  };

  useEffect(() => {
    fetchChartData();
    const timer = window.setInterval(() => {
      if (!document.hidden) fetchChartData();
    }, 6000);
    return () => clearInterval(timer);
  }, [symbol, interval, chartType]);

  useEffect(() => {
    if (!containerRef.current || candles.length === 0) return;

    const el = containerRef.current;
    const h = fullscreen ? window.innerHeight - 160 : chartHeight;
    const isLight = theme === 'light';

    const chart = createChart(el, {
      width: el.clientWidth,
      height: h,
      layout: {
        background: { color: isLight ? '#FFFFFF' : '#0B1120' },
        textColor: isLight ? '#334155' : '#94A3B8',
        fontFamily: 'JetBrains Mono, monospace',
        fontSize: 11,
      },
      grid: {
        vertLines: { color: isLight ? 'rgba(203, 213, 225, 0.55)' : 'rgba(35, 48, 74, 0.45)' },
        horzLines: { color: isLight ? 'rgba(203, 213, 225, 0.55)' : 'rgba(35, 48, 74, 0.45)' },
      },
      crosshair: { mode: 1 },
      rightPriceScale: { borderColor: isLight ? '#CBD5E1' : '#23304A' },
      timeScale: {
        borderColor: isLight ? '#CBD5E1' : '#23304A',
        timeVisible: true,
        secondsVisible: false,
      },
    });
    chartRef.current = chart;

    let series: ISeriesApi<any>;
    if (chartType === 'line') {
      series = chart.addLineSeries({ color: '#3B82F6', lineWidth: 2 });
      series.setData(candles.map((c) => ({ time: c.time as Time, value: c.close })));
    } else if (chartType === 'area') {
      series = chart.addAreaSeries({
        lineColor: '#3B82F6',
        topColor: 'rgba(59, 130, 246, 0.35)',
        bottomColor: 'rgba(59, 130, 246, 0.02)',
      });
      series.setData(candles.map((c) => ({ time: c.time as Time, value: c.close })));
    } else if (chartType === 'ohlc') {
      series = chart.addBarSeries({ upColor: '#10B981', downColor: '#EF4444' });
      series.setData(
        candles.map((c) => ({ time: c.time as Time, open: c.open, high: c.high, low: c.low, close: c.close }))
      );
    } else {
      series = chart.addCandlestickSeries({
        upColor: '#10B981',
        downColor: '#EF4444',
        borderUpColor: '#10B981',
        borderDownColor: '#EF4444',
        wickUpColor: '#10B981',
        wickDownColor: '#EF4444',
      });
      series.setData(
        candles.map((c) => ({ time: c.time as Time, open: c.open, high: c.high, low: c.low, close: c.close }))
      );
    }

    const volSeries = chart.addHistogramSeries({
      priceFormat: { type: 'volume' },
      priceScaleId: '',
    });
    volSeries.priceScale().applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
    volSeries.setData(
      candles.map((c) => ({
        time: c.time as Time,
        value: c.volume,
        color: c.close >= c.open ? 'rgba(16, 185, 129, 0.28)' : 'rgba(239, 68, 68, 0.28)',
      }))
    );

    if (showPatterns && patterns.length > 0 && (chartType === 'candlestick' || chartType === 'heikin_ashi')) {
      const markers: SeriesMarker<Time>[] = patterns
        .filter((p) => p.time)
        .slice(-15)
        .map((p) => ({
          time: p.time as Time,
          position: p.bias === 'BEARISH' ? 'aboveBar' : 'belowBar',
          color: p.bias === 'BULLISH' ? '#10B981' : p.bias === 'BEARISH' ? '#EF4444' : '#F59E0B',
          shape: p.bias === 'BULLISH' ? 'arrowUp' : p.bias === 'BEARISH' ? 'arrowDown' : 'circle',
          text: p.pattern,
        }));
      markers.sort((a, b) => Number(a.time) - Number(b.time));
      series.setMarkers(markers);
    }

    if (showSessionLevels && candles.length > 10) {
      const recent = candles.slice(-75);
      const prevHigh = Math.max(...recent.map((c) => c.high));
      const prevLow = Math.min(...recent.map((c) => c.low));
      const orbHigh = Math.max(...recent.slice(0, 3).map((c) => c.high));
      series.createPriceLine({ price: prevHigh, color: '#64748B', lineWidth: 1, lineStyle: LineStyle.Dashed, title: 'Session High' });
      series.createPriceLine({ price: prevLow, color: '#64748B', lineWidth: 1, lineStyle: LineStyle.Dashed, title: 'Session Low' });
      series.createPriceLine({ price: orbHigh, color: '#F59E0B', lineWidth: 1, lineStyle: LineStyle.Dotted, title: 'ORB High' });
    }

    horizontalLines.forEach((lvl, idx) => {
      series.createPriceLine({ price: lvl, color: '#38BDF8', lineWidth: 1, lineStyle: LineStyle.Solid, title: `S/R #${idx + 1}` });
    });

    openPositions
      .filter((p) => p.underlying_symbol === symbol || p.trading_symbol === symbol)
      .forEach((p) => {
        if (p.trading_symbol === symbol) {
          series.createPriceLine({ price: p.entry_price, color: '#3B82F6', lineWidth: 1, lineStyle: LineStyle.Solid, title: `Entry ${p.side}` });
          if (p.stop_loss) series.createPriceLine({ price: p.stop_loss, color: '#EF4444', lineWidth: 1, lineStyle: LineStyle.Dashed, title: 'SL' });
          if (p.target_price) series.createPriceLine({ price: p.target_price, color: '#10B981', lineWidth: 1, lineStyle: LineStyle.Dashed, title: 'Target' });
        }
      });

    recentOrders
      .filter((o) => o.trading_symbol === symbol && ['PENDING', 'SUBMITTED', 'ACKNOWLEDGED'].includes(o.status) && o.price > 0)
      .forEach((o) => {
        series.createPriceLine({
          price: o.price,
          color: '#F59E0B',
          lineWidth: 1,
          lineStyle: LineStyle.Dotted,
          title: `${o.transaction_type} ${o.order_type}`,
        });
      });

    const loadOverlays = async () => {
      const specs = OVERLAY_OPTIONS.filter((o) => activeOverlays.includes(o.id)).map((o) => ({
        key: o.id,
        type: o.type,
        params: o.params,
      }));
      specs.push({ key: 'RSI_14', type: 'RSI', params: { period: 14 } });
      try {
        const res = await apiRequest<{ results: Record<string, any> }>('/api/market/indicators', {
          method: 'POST',
          body: JSON.stringify({ symbol, interval, indicators: specs }),
        });
        const results = res.results || {};
        if (results.RSI_14?.series?.value) {
          const vals = results.RSI_14.series.value.filter((v: any) => v !== null);
          setRsiLatest(vals.length ? vals[vals.length - 1] : null);
        }
        OVERLAY_OPTIONS.forEach((opt) => {
          if (!activeOverlays.includes(opt.id) || !results[opt.id]) return;
          const times: number[] = results[opt.id].times;
          const sMap = results[opt.id].series;
          if (opt.id === 'BOLLINGER') {
            ['upper', 'lower'].forEach((band) => {
              const ls = chart.addLineSeries({ color: opt.color, lineWidth: 1, lineStyle: LineStyle.Dashed, priceLineVisible: false });
              ls.setData(
                times
                  .map((tm, i) => (sMap[band][i] !== null ? { time: tm as Time, value: sMap[band][i] } : null))
                  .filter(Boolean) as any
              );
            });
          } else {
            const arr = sMap.value || sMap.supertrend;
            if (!arr) return;
            const ls = chart.addLineSeries({ color: opt.color, lineWidth: 1, priceLineVisible: false });
            ls.setData(
              times
                .map((tm, i) => (arr[i] !== null ? { time: tm as Time, value: arr[i] } : null))
                .filter(Boolean) as any
            );
          }
        });
      } catch {
        // ignore
      }
    };
    loadOverlays();

    chart.subscribeCrosshairMove((param) => {
      if (!param.time) return;
      const found = candles.find((c) => c.time === Number(param.time));
      if (found) setCrosshairInfo(found);
    });

    const handleResize = () => {
      if (containerRef.current) {
        chart.applyOptions({ width: containerRef.current.clientWidth });
      }
    };
    window.addEventListener('resize', handleResize);
    return () => {
      window.removeEventListener('resize', handleResize);
      chart.remove();
    };
  }, [candles, chartType, activeOverlays, showPatterns, showSessionLevels, horizontalLines, fullscreen, chartHeight, theme]);

  const exportScreenshot = () => {
    if (!chartRef.current) return;
    const canvas = chartRef.current.takeScreenshot();
    const url = canvas.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = `${symbol}_${interval}_chart.png`;
    a.click();
  };

  const toggleOverlay = (id: string) => {
    setActiveOverlays((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  return (
    <div
      className={`rounded-xl border border-terminal-border bg-terminal-surface overflow-hidden ${
        fullscreen ? 'fixed inset-3 z-50 flex flex-col' : ''
      }`}
    >
      {/* Toolbar */}
      <div className="px-3 py-2 border-b border-terminal-border flex flex-wrap items-center justify-between gap-2 bg-terminal-card">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-bold text-terminal-fg">{symbol}</span>
          <span className="px-1.5 py-0.5 rounded bg-blue-500/20 text-blue-500 text-[11px] font-mono font-semibold">
            {interval}
          </span>
          {freshness && (
            <span
              className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${
                !replayActive
                  ? 'bg-terminal-bg text-terminal-muted border border-terminal-border'
                  : freshness.is_fresh
                  ? 'bg-emerald-500/15 text-emerald-500'
                  : 'bg-red-500/20 text-red-500'
              }`}
            >
              {!replayActive ? 'Session closed - replay paused' : `${freshness.status} (${freshness.provider})`}
            </span>
          )}

          {/* Intervals */}
          <div className="flex flex-wrap items-center gap-0.5 bg-terminal-bg p-0.5 rounded-lg border border-terminal-border">
            {INTERVALS.map((tf) => (
              <button
                key={tf}
                onClick={() => onIntervalChange(tf)}
                className={`px-2 py-0.5 rounded text-[11px] font-mono ${
                  interval === tf ? 'bg-blue-600 text-white font-semibold' : 'text-terminal-muted hover:text-terminal-fg'
                }`}
              >
                {tf}
              </button>
            ))}
          </div>

          <select
            value={chartType}
            onChange={(e) => onChartTypeChange(e.target.value)}
            className="px-2 py-1 rounded-lg bg-terminal-bg border border-terminal-border text-xs text-terminal-fg"
          >
            {CHART_TYPES.map((ct) => (
              <option key={ct.id} value={ct.id}>
                {ct.label}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            onClick={() => openOrderTicket({ symbol, side: 'BUY', intent: 'OPEN_LONG', price: crosshairInfo?.close })}
            className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold"
          >
            Buy
          </button>
          <button
            onClick={() => openOrderTicket({ symbol, side: 'SELL', intent: 'CLOSE_LONG', price: crosshairInfo?.close })}
            className="px-2.5 py-1 rounded bg-red-600 hover:bg-red-500 text-white text-[11px] font-bold"
          >
            Sell
          </button>
          <button
            onClick={() => setShowPatterns((v) => !v)}
            className={`px-2 py-1 rounded text-[11px] border ${
              showPatterns ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-500' : 'border-terminal-border text-terminal-muted'
            }`}
          >
            Patterns
          </button>
          <button
            onClick={() => setShowSessionLevels((v) => !v)}
            className={`px-2 py-1 rounded text-[11px] border ${
              showSessionLevels ? 'bg-amber-500/15 border-amber-500/40 text-amber-500' : 'border-terminal-border text-terminal-muted'
            }`}
          >
            Session H/L
          </button>
          <button
            onClick={exportScreenshot}
            className="p-1.5 rounded bg-terminal-bg border border-terminal-border text-terminal-muted hover:text-terminal-fg"
            title="Export Chart PNG"
          >
            <Camera className="w-3.5 h-3.5" />
          </button>
          {!fullscreen && (
            <button
              onClick={() => setChartHeight((h) => (h >= 600 ? 420 : h + 90))}
              className="p-1.5 rounded bg-terminal-bg border border-terminal-border text-terminal-muted hover:text-terminal-fg"
              title="Resize Chart Height"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            onClick={() => setFullscreen((f) => !f)}
            className="p-1.5 rounded bg-terminal-bg border border-terminal-border text-terminal-muted hover:text-terminal-fg"
            title="Toggle Fullscreen Chart"
          >
            {fullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {/* Indicator Pills + Drawing */}
      <div className="px-3 py-1.5 border-b border-terminal-border flex flex-wrap items-center justify-between gap-2 text-[11px] bg-terminal-bg">
        <div className="flex flex-wrap items-center gap-1.5">
          {OVERLAY_OPTIONS.map((o) => {
            const active = activeOverlays.includes(o.id);
            return (
              <button
                key={o.id}
                onClick={() => toggleOverlay(o.id)}
                className={`px-2 py-0.5 rounded border transition ${
                  active ? 'bg-terminal-card text-terminal-fg border-blue-500/50' : 'text-terminal-muted border-terminal-border hover:text-terminal-fg'
                }`}
              >
                <span className="inline-block w-2 h-2 rounded-full mr-1" style={{ backgroundColor: o.color }} />
                {o.label}
              </button>
            );
          })}
          {rsiLatest !== null && (
            <span className="px-2 py-0.5 rounded bg-terminal-card border border-terminal-border font-mono text-terminal-fg">
              RSI(14): <strong className={rsiLatest > 70 ? 'text-red-500' : rsiLatest < 30 ? 'text-emerald-500' : 'text-blue-500'}>{rsiLatest.toFixed(1)}</strong>
            </span>
          )}
        </div>

        <div className="flex items-center gap-1">
          <input
            type="number"
            value={lineInput}
            onChange={(e) => setLineInput(e.target.value)}
            placeholder="Draw S/R price..."
            className="w-28 px-2 py-0.5 rounded bg-terminal-surface border border-terminal-border text-xs font-mono text-terminal-fg"
          />
          <button
            onClick={() => {
              const v = parseFloat(lineInput);
              if (!isNaN(v) && v > 0) {
                setHorizontalLines((p) => [...p, v]);
                setLineInput('');
              }
            }}
            className="p-1 rounded bg-blue-600 text-white"
            title="Add Horizontal Level"
          >
            <Plus className="w-3 h-3" />
          </button>
          {horizontalLines.length > 0 && (
            <button
              onClick={() => setHorizontalLines([])}
              className="p-1 rounded bg-terminal-card text-red-500"
              title="Clear Drawings"
            >
              <Trash2 className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>

      {/* OHLCV Readout */}
      {crosshairInfo && (
        <div className="px-3 py-1 bg-terminal-bg border-b border-terminal-border flex flex-wrap items-center gap-4 text-[11px] font-mono text-terminal-muted">
          <span>
            O <strong className="text-terminal-fg">{crosshairInfo.open}</strong>
          </span>
          <span>
            H <strong className="text-emerald-500">{crosshairInfo.high}</strong>
          </span>
          <span>
            L <strong className="text-red-500">{crosshairInfo.low}</strong>
          </span>
          <span>
            C <strong className={crosshairInfo.close >= crosshairInfo.open ? 'text-emerald-500' : 'text-red-500'}>{crosshairInfo.close}</strong>
          </span>
          <span>
            Vol <strong className="text-terminal-fg">{crosshairInfo.volume.toLocaleString('en-IN')}</strong>
          </span>
          <span className={!replayActive ? 'text-terminal-muted' : crosshairInfo.is_completed ? 'text-terminal-muted' : 'text-amber-500 font-semibold'}>
            {!replayActive
              ? 'Session closed - replay paused'
              : crosshairInfo.is_completed
              ? 'Completed Candle'
              : 'Forming Candle (Live)'}
          </span>
        </div>
      )}

      {/* Interactive Chart Positions & Pending Orders Strip */}
      {(openPositions.some((p) => p.trading_symbol === symbol || p.underlying_symbol === symbol) ||
        recentOrders.some((o) => o.trading_symbol === symbol && ['PENDING', 'SUBMITTED', 'ACKNOWLEDGED'].includes(o.status))) && (
        <div className="px-3 py-1.5 bg-terminal-card border-b border-terminal-border flex flex-wrap items-center gap-2 text-[11px]">
          {openPositions
            .filter((p) => p.trading_symbol === symbol || p.underlying_symbol === symbol)
            .map((p) => (
              <div key={p.id} className="flex flex-wrap items-center gap-2 px-2 py-1 rounded bg-terminal-bg border border-terminal-border">
                <span className="font-semibold text-terminal-fg">
                  {p.trading_symbol} ({p.side} {p.quantity})
                </span>
                <span className="font-mono text-terminal-muted">Entry ₹{p.entry_price}</span>
                <span className={`font-mono font-bold ${p.unrealized_pnl >= 0 ? 'text-emerald-500' : 'text-red-500'}`}>
                  ₹{p.unrealized_pnl.toFixed(2)}
                </span>
                <button
                  onClick={() => setChartEditPos({ pos: p, sl: String(p.stop_loss || ''), tgt: String(p.target_price || '') })}
                  className="px-1.5 py-0.5 rounded bg-terminal-surface border border-terminal-border text-blue-400"
                >
                  Modify SL/Tgt
                </button>
                <button
                  onClick={async () => {
                    if (!window.confirm(`Confirm exit of ${p.trading_symbol} (${p.quantity} qty)?`)) return;
                    await apiRequest(`/api/trading/positions/${p.id}/close?confirm=true`, { method: 'POST' });
                    setChartTradeMsg(`Exit submitted for ${p.trading_symbol}.`);
                    await refreshCoreData();
                  }}
                  className="px-1.5 py-0.5 rounded bg-red-600 text-white font-semibold"
                >
                  Close
                </button>
              </div>
            ))}
          {recentOrders
            .filter((o) => o.trading_symbol === symbol && ['PENDING', 'SUBMITTED', 'ACKNOWLEDGED'].includes(o.status))
            .map((o) => (
              <div key={o.id} className="flex items-center gap-2 px-2 py-1 rounded bg-amber-500/10 border border-amber-500/40">
                <span className="font-mono text-amber-400">
                  {o.transaction_type} {o.quantity} @ ₹{o.price || 'MKT'} ({o.status})
                </span>
                <button
                  onClick={async () => {
                    if (!window.confirm(`Cancel order ${o.client_order_id}?`)) return;
                    await apiRequest(`/api/trading/orders/${o.id}/cancel`, { method: 'POST' });
                    await refreshCoreData();
                  }}
                  className="px-1.5 py-0.5 rounded bg-red-600 text-white"
                >
                  Cancel
                </button>
              </div>
            ))}
        </div>
      )}

      {chartEditPos && (
        <div className="px-3 py-2 bg-amber-500/10 border-b border-amber-500/40 flex flex-wrap items-center gap-2 text-xs">
          <span className="font-semibold text-terminal-fg">Modify {chartEditPos.pos.trading_symbol} SL/Tgt (Confirm Preview):</span>
          <input
            type="number"
            step="0.05"
            value={chartEditPos.sl}
            onChange={(e) => setChartEditPos({ ...chartEditPos, sl: e.target.value })}
            placeholder="SL"
            className="w-24 px-2 py-1 rounded bg-terminal-bg border border-terminal-border font-mono"
          />
          <input
            type="number"
            step="0.05"
            value={chartEditPos.tgt}
            onChange={(e) => setChartEditPos({ ...chartEditPos, tgt: e.target.value })}
            placeholder="Target"
            className="w-24 px-2 py-1 rounded bg-terminal-bg border border-terminal-border font-mono"
          />
          <button
            onClick={async () => {
              try {
                await apiRequest(`/api/trading/positions/${chartEditPos.pos.id}`, {
                  method: 'PATCH',
                  body: JSON.stringify({
                    stop_loss: chartEditPos.sl ? Number(chartEditPos.sl) : null,
                    target_price: chartEditPos.tgt ? Number(chartEditPos.tgt) : null,
                  }),
                });
                setChartTradeMsg(`Confirmed SL/Target update for ${chartEditPos.pos.trading_symbol}.`);
                setChartEditPos(null);
                await refreshCoreData();
              } catch (err: any) {
                setChartTradeMsg(`Error: ${err.message}`);
              }
            }}
            className="px-2.5 py-1 rounded bg-blue-600 text-white font-semibold"
          >
            Confirm Change
          </button>
          <button onClick={() => setChartEditPos(null)} className="px-2 py-1 rounded bg-terminal-bg border border-terminal-border">
            Cancel
          </button>
        </div>
      )}

      {chartTradeMsg && (
        <div className="px-3 py-1 bg-blue-500/15 text-blue-400 text-[11px] flex justify-between">
          <span>{chartTradeMsg}</span>
          <button onClick={() => setChartTradeMsg(null)}>×</button>
        </div>
      )}

      {/* Chart Canvas */}
      <div ref={containerRef} className="w-full flex-1 bg-terminal-bg" />
    </div>
  );
};
