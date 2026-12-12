import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ColorType, createChart, IChartApi, ISeriesApi, LineStyle, SeriesMarker, Time } from 'lightweight-charts';
import { motion } from 'framer-motion';
import {
  Activity,
  AreaChart,
  BarChart2,
  Camera,
  CandlestickChart,
  Layers,
  Maximize2,
  Minimize2,
  Plus,
  SlidersHorizontal,
  Trash2,
  TrendingUp,
} from 'lucide-react';
import { apiRequest } from '../../services/api';
import { useAppStore } from '../../store/useAppStore';
import { CandleItem, PositionItem } from '../../types';
import { cn } from '../../lib/cn';
import { inr } from '../../lib/format';
import { Badge, Button, ChartSkeleton, SegmentedTabs, toast } from '../ui';

interface FinancialChartProps {
  symbol: string;
  interval: string;
  onIntervalChange: (tf: string) => void;
  chartType: string;
  onChartTypeChange: (ct: string) => void;
  openPositions?: PositionItem[];
  height?: number;
}

const PRIMARY_INTERVALS = [
  { value: '1m', label: '1m' },
  { value: '3m', label: '3m' },
  { value: '5m', label: '5m' },
  { value: '15m', label: '15m' },
  { value: '1h', label: '1h' },
  { value: '1d', label: '1d' },
];

const ALL_INTERVALS = ['1m', '3m', '5m', '10m', '15m', '30m', '1h', '4h', '1d', '1w', '1M'];

const CHART_TYPES = [
  { id: 'candlestick', label: 'Candles', Icon: CandlestickChart },
  { id: 'heikin_ashi', label: 'Heikin-Ashi', Icon: Activity },
  { id: 'ohlc', label: 'OHLC Bars', Icon: BarChart2 },
  { id: 'line', label: 'Line', Icon: TrendingUp },
  { id: 'area', label: 'Area', Icon: AreaChart },
];

const OVERLAY_OPTIONS = [
  { id: 'EMA_9', label: 'EMA 9', type: 'EMA', params: { period: 9 }, color: '#5B8CFF' },
  { id: 'EMA_21', label: 'EMA 21', type: 'EMA', params: { period: 21 }, color: '#F59E0B' },
  { id: 'SMA_50', label: 'SMA 50', type: 'SMA', params: { period: 50 }, color: '#A855F7' },
  { id: 'VWAP', label: 'VWAP', type: 'VWAP', params: {}, color: '#22D3EE' },
  { id: 'BOLLINGER', label: 'Bollinger (20,2)', type: 'BOLLINGER', params: { period: 20, std_dev: 2 }, color: '#EC4899' },
  { id: 'SUPERTREND', label: 'Supertrend (10,3)', type: 'SUPERTREND', params: { period: 10, multiplier: 3 }, color: '#16C784' },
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
  const [loading, setLoading] = useState(true);
  const [freshness, setFreshness] = useState<any>(null);
  const [activeOverlays, setActiveOverlays] = useState<string[]>(['EMA_9', 'EMA_21', 'VWAP']);
  const [showPatterns, setShowPatterns] = useState(true);
  const [showSessionLevels, setShowSessionLevels] = useState(true);
  const [indicatorsOpen, setIndicatorsOpen] = useState(false);
  const [horizontalLines, setHorizontalLines] = useState<number[]>([]);
  const [lineInput, setLineInput] = useState('');
  const [fullscreen, setFullscreen] = useState(false);
  const [chartHeight, setChartHeight] = useState(height);
  const [crosshairInfo, setCrosshairInfo] = useState<CandleItem | null>(null);
  const [hovered, setHovered] = useState(false);
  const [patterns, setPatterns] = useState<any[]>([]);
  const [rsiLatest, setRsiLatest] = useState<number | null>(null);
  const [chartEditPos, setChartEditPos] = useState<{ pos: PositionItem; sl: string; tgt: string } | null>(null);

  const replayActive = marketStatus?.replay_active ?? false;
  const popoverRef = useRef<HTMLDivElement>(null);
  const popoverMenuRef = useRef<HTMLDivElement>(null);
  const [popoverCoords, setPopoverCoords] = useState<{ top: number; left: number; width: number; maxHeight: number } | null>(null);

  const updatePopoverPosition = () => {
    const anchor = popoverRef.current;
    if (!anchor) return;
    const rect = anchor.getBoundingClientRect();
    const width = Math.min(304, Math.max(240, window.innerWidth - 24));
    const preferredLeft = rect.right - width >= 12 ? rect.right - width : rect.left;
    const left = Math.max(12, Math.min(preferredLeft, window.innerWidth - width - 12));
    const spaceBelow = window.innerHeight - rect.bottom - 12;
    const openUpward = spaceBelow < 220 && rect.top > spaceBelow;
    const top = openUpward
      ? Math.max(12, rect.top - Math.min(340, rect.top - 12) - 6)
      : rect.bottom + 6;
    const maxHeight = openUpward
      ? Math.max(180, rect.top - top - 6)
      : Math.max(180, window.innerHeight - top - 12);
    setPopoverCoords({ top, left, width, maxHeight });
  };

  useEffect(() => {
    if (!indicatorsOpen) return;
    updatePopoverPosition();
    const handleOut = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        popoverRef.current &&
        !popoverRef.current.contains(target) &&
        (!popoverMenuRef.current || !popoverMenuRef.current.contains(target))
      ) {
        setIndicatorsOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIndicatorsOpen(false);
    };
    document.addEventListener('mousedown', handleOut);
    document.addEventListener('keydown', handleKey);
    window.addEventListener('resize', updatePopoverPosition);
    window.addEventListener('scroll', updatePopoverPosition, true);
    return () => {
      document.removeEventListener('mousedown', handleOut);
      document.removeEventListener('keydown', handleKey);
      window.removeEventListener('resize', updatePopoverPosition);
      window.removeEventListener('scroll', updatePopoverPosition, true);
    };
  }, [indicatorsOpen]);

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
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setLoading(candles.length === 0);
    fetchChartData();
    const timer = window.setInterval(() => {
      if (!document.hidden) fetchChartData();
    }, 6000);
    return () => clearInterval(timer);
  }, [symbol, interval, chartType]);

  useEffect(() => {
    if (!containerRef.current || candles.length === 0) return;

    const el = containerRef.current;
    const h = fullscreen ? Math.max(420, window.innerHeight - 170) : chartHeight;
    const isLight = theme === 'light';
    const accentColor = isLight ? '#2563EB' : '#5B8CFF';
    const bullColor = isLight ? '#059669' : '#16C784';
    const bearColor = isLight ? '#DC2626' : '#F6465D';
    const gridHorz = isLight ? 'rgba(11, 18, 32, 0.04)' : 'rgba(242, 245, 250, 0.04)';
    const borderCol = isLight ? '#E2E8F2' : '#1E2634';

    const chart = createChart(el, {
      width: el.clientWidth,
      height: h,
      layout: {
        background: { type: ColorType.Solid, color: 'transparent' },
        textColor: isLight ? '#5A6A80' : '#8A97AC',
        fontFamily: 'JetBrains Mono, monospace',
        fontSize: 11,
      },
      watermark: {
        visible: true,
        fontSize: 40,
        horzAlign: 'center',
        vertAlign: 'center',
        color: isLight ? 'rgba(11, 18, 32, 0.06)' : 'rgba(242, 245, 250, 0.06)',
        text: `${symbol} · ${interval}`,
      },
      grid: {
        vertLines: { visible: false },
        horzLines: { color: gridHorz },
      },
      crosshair: {
        mode: 1,
        vertLine: { color: isLight ? 'rgba(37, 99, 235, 0.35)' : 'rgba(91, 140, 255, 0.35)', width: 1, style: LineStyle.Dashed },
        horzLine: { color: isLight ? 'rgba(37, 99, 235, 0.35)' : 'rgba(91, 140, 255, 0.35)', width: 1, style: LineStyle.Dashed },
      },
      rightPriceScale: { borderColor: borderCol },
      timeScale: {
        borderColor: borderCol,
        timeVisible: true,
        secondsVisible: false,
      },
    });
    chartRef.current = chart;

    let series: ISeriesApi<any>;
    if (chartType === 'line') {
      series = chart.addLineSeries({ color: accentColor, lineWidth: 2, lastValueVisible: true, priceLineVisible: false });
      series.setData(candles.map((c) => ({ time: c.time as Time, value: c.close })));
    } else if (chartType === 'area') {
      series = chart.addAreaSeries({
        lineColor: accentColor,
        topColor: isLight ? 'rgba(37, 99, 235, 0.28)' : 'rgba(91, 140, 255, 0.3)',
        bottomColor: 'rgba(91, 140, 255, 0.01)',
        lastValueVisible: true,
        priceLineVisible: false,
      });
      series.setData(candles.map((c) => ({ time: c.time as Time, value: c.close })));
    } else if (chartType === 'ohlc') {
      series = chart.addBarSeries({ upColor: bullColor, downColor: bearColor, priceLineVisible: false });
      series.setData(candles.map((c) => ({ time: c.time as Time, open: c.open, high: c.high, low: c.low, close: c.close })));
    } else {
      series = chart.addCandlestickSeries({
        upColor: bullColor,
        downColor: bearColor,
        borderUpColor: bullColor,
        borderDownColor: bearColor,
        wickUpColor: bullColor,
        wickDownColor: bearColor,
        priceLineVisible: false,
      });
      series.setData(candles.map((c) => ({ time: c.time as Time, open: c.open, high: c.high, low: c.low, close: c.close })));
    }

    const lastCandle = candles[candles.length - 1];
    if (lastCandle) {
      series.createPriceLine({
        price: lastCandle.close,
        color: accentColor,
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: true,
        title: 'LTP',
      });
    }

    const volSeries = chart.addHistogramSeries({
      priceFormat: { type: 'volume' },
      priceScaleId: '',
    });
    volSeries.priceScale().applyOptions({ scaleMargins: { top: 0.83, bottom: 0 } });
    volSeries.setData(
      candles.map((c) => ({
        time: c.time as Time,
        value: c.volume,
        color: c.close >= c.open ? 'rgba(22, 199, 132, 0.28)' : 'rgba(246, 70, 93, 0.28)',
      }))
    );

    if (showPatterns && patterns.length > 0 && (chartType === 'candlestick' || chartType === 'heikin_ashi')) {
      const markers: SeriesMarker<Time>[] = patterns
        .filter((p) => p.time)
        .slice(-15)
        .map((p) => ({
          time: p.time as Time,
          position: p.bias === 'BEARISH' ? 'aboveBar' : 'belowBar',
          color: p.bias === 'BULLISH' ? bullColor : p.bias === 'BEARISH' ? bearColor : '#F59E0B',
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
      series.createPriceLine({ price: lvl, color: '#22D3EE', lineWidth: 1, lineStyle: LineStyle.Solid, title: `S/R #${idx + 1}` });
    });

    openPositions
      .filter((p) => p.underlying_symbol === symbol || p.trading_symbol === symbol)
      .forEach((p) => {
        if (p.trading_symbol === symbol) {
          series.createPriceLine({ price: p.entry_price, color: accentColor, lineWidth: 1, lineStyle: LineStyle.Solid, title: `Entry ${p.side}` });
          if (p.stop_loss) series.createPriceLine({ price: p.stop_loss, color: bearColor, lineWidth: 1, lineStyle: LineStyle.Dashed, title: 'SL' });
          if (p.target_price) series.createPriceLine({ price: p.target_price, color: bullColor, lineWidth: 1, lineStyle: LineStyle.Dashed, title: 'Target' });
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
  }, [candles, chartType, activeOverlays, showPatterns, showSessionLevels, horizontalLines, fullscreen, chartHeight, theme, symbol, interval]);

  const exportScreenshot = () => {
    if (!chartRef.current) return;
    const canvas = chartRef.current.takeScreenshot();
    const url = canvas.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = `${symbol}_${interval}_chart.png`;
    a.click();
    toast.success(`Exported ${symbol} (${interval}) chart PNG`);
  };

  const toggleOverlay = (id: string) => {
    setActiveOverlays((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const latestCandle = candles[candles.length - 1];
  const isPrimaryTf = PRIMARY_INTERVALS.some((t) => t.value === interval);

  return (
    <div
      className={cn(
        'tp-card overflow-hidden flex flex-col',
        fullscreen && 'fixed inset-3 z-50 bg-terminal-surface shadow-card-hover'
      )}
    >
      {/* Clean Chart Toolbar */}
      <div className="px-3.5 py-2.5 border-b border-terminal-border flex flex-wrap items-center justify-between gap-2 bg-terminal-card/50">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <div className="flex items-center gap-2">
            <span className="font-display text-sm font-bold text-terminal-fg">{symbol}</span>
            {latestCandle && (
              <span className="inline-flex items-center gap-1.5 tp-num text-xs font-semibold text-terminal-fg">
                <span
                  className={cn(
                    'w-1.5 h-1.5 rounded-full shrink-0',
                    replayActive ? 'bg-bull text-bull tp-pulse-dot' : 'bg-terminal-muted'
                  )}
                />
                {inr(latestCandle.close)}
              </span>
            )}
            {freshness && (
              <Badge variant={!replayActive ? 'neutral' : freshness.is_fresh ? 'bull' : 'bear'}>
                {!replayActive ? 'Session closed - replay paused' : freshness.provider}
              </Badge>
            )}
          </div>

          <SegmentedTabs
            layoutId="chart-tf-tabs"
            options={PRIMARY_INTERVALS}
            value={isPrimaryTf ? interval : ''}
            onChange={onIntervalChange}
            size="sm"
          />

          <select
            aria-label="More chart intervals"
            value={interval}
            onChange={(e) => onIntervalChange(e.target.value)}
            className="h-7 px-2 rounded-md bg-terminal-bg border border-terminal-border text-2xs tp-num text-terminal-fg cursor-pointer"
          >
            {ALL_INTERVALS.map((tf) => (
              <option key={tf} value={tf}>
                {tf}
              </option>
            ))}
          </select>

          <div className="hidden sm:flex items-center p-0.5 rounded-lg bg-terminal-bg border border-terminal-border gap-0.5">
            {CHART_TYPES.map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                aria-label={label}
                title={label}
                onClick={() => onChartTypeChange(id)}
                className={cn(
                  'p-1.5 rounded-md transition-colors cursor-pointer',
                  chartType === id ? 'bg-terminal-card-hi text-accent' : 'text-terminal-muted hover:text-terminal-fg'
                )}
              >
                <Icon className="w-3.5 h-3.5" />
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            variant="success"
            size="sm"
            onClick={() => openOrderTicket({ symbol, side: 'BUY', intent: 'OPEN_LONG', price: crosshairInfo?.close })}
          >
            Buy
          </Button>
          <Button
            variant="danger"
            size="sm"
            onClick={() => openOrderTicket({ symbol, side: 'SELL', intent: 'CLOSE_LONG', price: crosshairInfo?.close })}
          >
            Sell
          </Button>

          {/* Indicators & Drawing Popover */}
          <div ref={popoverRef} className="relative">
            <Button
              variant="secondary"
              size="sm"
              leftIcon={<Layers className="w-3.5 h-3.5" />}
              onClick={() => setIndicatorsOpen((o) => !o)}
            >
              Indicators ({activeOverlays.length})
            </Button>

            {indicatorsOpen && popoverCoords && createPortal(
              <div
                ref={popoverMenuRef}
                style={{
                  position: 'fixed',
                  top: popoverCoords.top,
                  left: popoverCoords.left,
                  width: popoverCoords.width,
                  maxHeight: popoverCoords.maxHeight,
                }}
                className="z-[70] overflow-y-auto rounded-xl bg-terminal-surface border border-terminal-border-hi shadow-card-hover p-3 space-y-3 text-xs"
              >
                <div>
                  <div className="tp-label mb-1.5">Overlays &amp; Studies</div>
                  <div className="flex flex-wrap gap-1.5">
                    {OVERLAY_OPTIONS.map((o) => {
                      const active = activeOverlays.includes(o.id);
                      return (
                        <button
                          key={o.id}
                          type="button"
                          onClick={() => toggleOverlay(o.id)}
                          className={cn(
                            'px-2 py-1 rounded-md border text-2xs transition cursor-pointer inline-flex items-center gap-1.5',
                            active ? 'bg-terminal-card-hi border-accent/50 text-terminal-fg font-semibold' : 'border-terminal-border text-terminal-muted hover:text-terminal-fg'
                          )}
                        >
                          <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: o.color }} />
                          {o.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="flex flex-wrap gap-1.5 pt-2 border-t border-terminal-border">
                  <button
                    type="button"
                    onClick={() => setShowPatterns((v) => !v)}
                    className={cn(
                      'px-2 py-1 rounded-md border text-2xs cursor-pointer',
                      showPatterns ? 'bg-bull/15 border-bull/40 text-bull font-semibold' : 'border-terminal-border text-terminal-muted'
                    )}
                  >
                    Patterns
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowSessionLevels((v) => !v)}
                    className={cn(
                      'px-2 py-1 rounded-md border text-2xs cursor-pointer',
                      showSessionLevels ? 'bg-warn/15 border-warn/40 text-warn font-semibold' : 'border-terminal-border text-terminal-muted'
                    )}
                  >
                    Session H/L &amp; ORB
                  </button>
                </div>

                <div className="pt-2 border-t border-terminal-border space-y-1.5">
                  <div className="tp-label">Horizontal S/R Price Line</div>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="number"
                      value={lineInput}
                      onChange={(e) => setLineInput(e.target.value)}
                      placeholder="Price..."
                      className="h-7 flex-1 min-w-0 px-2 rounded-md bg-terminal-bg border border-terminal-border text-xs tp-num text-terminal-fg"
                    />
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={() => {
                        const v = parseFloat(lineInput);
                        if (!isNaN(v) && v > 0) {
                          setHorizontalLines((p) => [...p, v]);
                          setLineInput('');
                        }
                      }}
                    >
                      <Plus className="w-3 h-3" />
                    </Button>
                    {horizontalLines.length > 0 && (
                      <Button size="sm" variant="ghost" aria-label="Clear drawings" onClick={() => setHorizontalLines([])}>
                        <Trash2 className="w-3.5 h-3.5 text-bear" />
                      </Button>
                    )}
                  </div>
                </div>
              </div>,
              document.body
            )}
          </div>

          <Button variant="secondary" size="sm" aria-label="Export Chart PNG" onClick={exportScreenshot}>
            <Camera className="w-3.5 h-3.5" />
          </Button>
          {!fullscreen && (
            <Button
              variant="secondary"
              size="sm"
              aria-label="Resize Chart Height"
              onClick={() => setChartHeight((h) => (h >= 600 ? 420 : h + 90))}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
            </Button>
          )}
          <Button
            variant="secondary"
            size="sm"
            aria-label="Toggle Fullscreen Chart"
            onClick={() => setFullscreen((f) => !f)}
          >
            {fullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </Button>
        </div>
      </div>

      {/* Interactive Chart Positions & Pending Orders Strip */}
      {(openPositions.some((p) => p.trading_symbol === symbol || p.underlying_symbol === symbol) ||
        recentOrders.some((o) => o.trading_symbol === symbol && ['PENDING', 'SUBMITTED', 'ACKNOWLEDGED'].includes(o.status))) && (
        <div className="px-3.5 py-1.5 bg-terminal-card/70 border-b border-terminal-border flex flex-wrap items-center gap-2 text-2xs">
          {openPositions
            .filter((p) => p.trading_symbol === symbol || p.underlying_symbol === symbol)
            .map((p) => (
              <div key={p.id} className="flex flex-wrap items-center gap-2 px-2.5 py-1 rounded-lg bg-terminal-bg border border-terminal-border">
                <span className="font-semibold text-terminal-fg">
                  {p.trading_symbol} ({p.side} {p.quantity})
                </span>
                <span className="tp-num text-terminal-muted">Entry ₹{p.entry_price}</span>
                <span className={cn('tp-num font-bold', p.unrealized_pnl >= 0 ? 'text-bull' : 'text-bear')}>
                  {inr(p.unrealized_pnl)}
                </span>
                <button
                  type="button"
                  onClick={() => setChartEditPos({ pos: p, sl: String(p.stop_loss || ''), tgt: String(p.target_price || '') })}
                  className="px-1.5 py-0.5 rounded bg-terminal-surface border border-terminal-border text-accent cursor-pointer"
                >
                  Modify SL/Tgt
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await apiRequest(`/api/trading/positions/${p.id}/close?confirm=true`, { method: 'POST' });
                      toast.success(`Exit submitted for ${p.trading_symbol}.`);
                      await refreshCoreData();
                    } catch (err: any) {
                      toast.error(err.message);
                    }
                  }}
                  className="px-1.5 py-0.5 rounded bg-bear text-white font-semibold cursor-pointer"
                >
                  Close
                </button>
              </div>
            ))}
          {recentOrders
            .filter((o) => o.trading_symbol === symbol && ['PENDING', 'SUBMITTED', 'ACKNOWLEDGED'].includes(o.status))
            .map((o) => (
              <div key={o.id} className="flex items-center gap-2 px-2.5 py-1 rounded-lg bg-warn/10 border border-warn/30">
                <span className="tp-num text-warn">
                  {o.transaction_type} {o.quantity} @ ₹{o.price || 'MKT'} ({o.status})
                </span>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await apiRequest(`/api/trading/orders/${o.id}/cancel`, { method: 'POST' });
                      toast.info(`Order ${o.client_order_id} cancelled.`);
                      await refreshCoreData();
                    } catch (err: any) {
                      toast.error(err.message);
                    }
                  }}
                  className="px-1.5 py-0.5 rounded bg-bear text-white cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            ))}
        </div>
      )}

      {chartEditPos && (
        <div className="px-3.5 py-2 bg-warn/10 border-b border-warn/30 flex flex-wrap items-center gap-2 text-xs">
          <span className="font-semibold text-terminal-fg">Modify {chartEditPos.pos.trading_symbol} SL/Tgt:</span>
          <input
            type="number"
            step="0.05"
            value={chartEditPos.sl}
            onChange={(e) => setChartEditPos({ ...chartEditPos, sl: e.target.value })}
            placeholder="SL"
            className="w-24 h-7 px-2 rounded-md bg-terminal-bg border border-terminal-border tp-num text-terminal-fg"
          />
          <input
            type="number"
            step="0.05"
            value={chartEditPos.tgt}
            onChange={(e) => setChartEditPos({ ...chartEditPos, tgt: e.target.value })}
            placeholder="Target"
            className="w-24 h-7 px-2 rounded-md bg-terminal-bg border border-terminal-border tp-num text-terminal-fg"
          />
          <Button
            variant="primary"
            size="sm"
            onClick={async () => {
              try {
                await apiRequest(`/api/trading/positions/${chartEditPos.pos.id}`, {
                  method: 'PATCH',
                  body: JSON.stringify({
                    stop_loss: chartEditPos.sl ? Number(chartEditPos.sl) : null,
                    target_price: chartEditPos.tgt ? Number(chartEditPos.tgt) : null,
                  }),
                });
                toast.success(`Updated SL/Target for ${chartEditPos.pos.trading_symbol}.`);
                setChartEditPos(null);
                await refreshCoreData();
              } catch (err: any) {
                toast.error(err.message);
              }
            }}
          >
            Confirm Change
          </Button>
          <Button variant="ghost" size="sm" onClick={() => setChartEditPos(null)}>
            Cancel
          </Button>
        </div>
      )}

      {/* Chart Canvas with glass OHLC overlay & 220ms symbol crossfade */}
      <div
        className="relative flex-1 bg-transparent"
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
      >
        {loading && candles.length === 0 ? (
          <ChartSkeleton height={fullscreen ? 520 : chartHeight} className="border-0 rounded-none shadow-none" />
        ) : (
          <motion.div
            key={`${symbol}-${interval}-${chartType}`}
            initial={{ opacity: 0.35 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.22 }}
            className="w-full"
          >
            <div ref={containerRef} className="w-full" />
          </motion.div>
        )}

        {crosshairInfo && (
          <div
            className={cn(
              'pointer-events-none absolute top-2.5 left-3 z-20 flex flex-wrap items-center gap-3 px-2.5 py-1 rounded-lg border border-terminal-border-hi bg-terminal-surface/85 backdrop-blur-md text-2xs tp-num text-terminal-muted transition-opacity duration-120',
              hovered ? 'opacity-100' : 'opacity-85'
            )}
          >
            <span>
              O <strong className="text-terminal-fg">{crosshairInfo.open}</strong>
            </span>
            <span>
              H <strong className="text-bull">{crosshairInfo.high}</strong>
            </span>
            <span>
              L <strong className="text-bear">{crosshairInfo.low}</strong>
            </span>
            <span>
              C <strong className={crosshairInfo.close >= crosshairInfo.open ? 'text-bull' : 'text-bear'}>{crosshairInfo.close}</strong>
            </span>
            <span>
              Vol <strong className="text-terminal-fg">{crosshairInfo.volume.toLocaleString('en-IN')}</strong>
            </span>
            {rsiLatest !== null && (
              <span>
                RSI(14) <strong className={rsiLatest > 70 ? 'text-bear' : rsiLatest < 30 ? 'text-bull' : 'text-accent'}>{rsiLatest.toFixed(1)}</strong>
              </span>
            )}
            <span className={cn(!replayActive ? 'text-terminal-muted' : crosshairInfo.is_completed ? 'text-terminal-muted' : 'text-warn font-semibold')}>
              {!replayActive
                ? 'Session closed - replay paused'
                : crosshairInfo.is_completed
                ? 'Completed Candle'
                : 'Forming Candle (Live)'}
            </span>
          </div>
        )}
      </div>
    </div>
  );
};
