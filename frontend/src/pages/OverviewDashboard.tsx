import React, { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { Activity, ArrowDownRight, ArrowUpRight, Check, Minus, Plus, Zap } from 'lucide-react';
import { apiRequest } from '../services/api';
import { useAppStore } from '../store/useAppStore';
import { FinancialChart } from '../components/charts/FinancialChart';
import { InfoTooltip } from '../components/ui/Tooltip';
import { TRANSLATIONS } from '../i18n/translations';
import { cn } from '../lib/cn';
import { compactInr, inr, pct, relativeTime, signClass } from '../lib/format';
import { fadeUp, staggerContainer } from '../lib/motion';
import {
  Badge,
  Button,
  Card,
  CardSkeleton,
  Combobox,
  EmptyState,
  SegmentedTabs,
  StatTile,
  toast,
} from '../components/ui';

export const OverviewDashboard: React.FC = () => {
  const {
    quotes,
    selectedSymbol,
    setSelectedSymbol,
    selectedTimeframe,
    setSelectedTimeframe,
    portfolioSummary,
    alerts,
    refreshCoreData,
    setActivePage,
    language,
    user,
    tradingFunds,
    openOrderTicket,
    brokerConnections,
    setLastFilledPositionId,
  } = useAppStore();

  const [chartType, setChartType] = useState('candlestick');
  const [signals, setSignals] = useState<any[]>([]);
  const [ticketOptions, setTicketOptions] = useState<{ trading_symbol: string; label: string; lot_size: number }[]>([]);
  const [orderSymbol, setOrderSymbol] = useState('RELIANCE');
  const [orderQty, setOrderQty] = useState(1);
  const [orderSide, setOrderSide] = useState<'BUY' | 'SELL'>('BUY');
  const [preview, setPreview] = useState<any>(null);
  const [submitting, setSubmitting] = useState(false);
  const [orderSuccessDraw, setOrderSuccessDraw] = useState(false);

  const t = TRANSLATIONS[language];
  const indices = ['NIFTY 50', 'BANKNIFTY', 'FINNIFTY', 'SENSEX', 'BANKEX', 'MIDCPNIFTY'];

  useEffect(() => {
    apiRequest('/api/strategies/signals?limit=6').then(setSignals).catch(() => {});
    Promise.all([
      apiRequest('/api/options/chain?underlying=NIFTY%2050&strikes=2').catch(() => null),
      apiRequest('/api/market/instruments').catch(() => []),
    ]).then(([chain, insts]) => {
      const opts: { trading_symbol: string; label: string; lot_size: number }[] = [];
      const atmRow = (chain?.rows || []).find((r: any) => r.is_atm) || chain?.rows?.[0];
      if (atmRow?.ce) {
        opts.push({ trading_symbol: atmRow.ce.trading_symbol, label: `${atmRow.ce.trading_symbol} (ATM Call)`, lot_size: atmRow.ce.lot_size });
      }
      if (atmRow?.pe) {
        opts.push({ trading_symbol: atmRow.pe.trading_symbol, label: `${atmRow.pe.trading_symbol} (ATM Put)`, lot_size: atmRow.pe.lot_size });
      }
      for (const i of insts || []) {
        opts.push({ trading_symbol: i.trading_symbol, label: `${i.trading_symbol} (${i.exchange})`, lot_size: i.lot_size });
      }
      setTicketOptions(opts);
      if (atmRow?.ce) {
        setOrderSymbol(atmRow.ce.trading_symbol);
        setOrderQty(atmRow.ce.lot_size);
      }
    });
  }, []);

  // Keyboard shortcuts: B -> BUY, S -> SELL when focus is outside inputs
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key.toLowerCase() === 'b') setOrderSide('BUY');
      if (e.key.toLowerCase() === 's') setOrderSide('SELL');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    if (!orderSymbol) return;
    const params = new URLSearchParams({
      trading_symbol: orderSymbol,
      transaction_type: orderSide,
      quantity: String(Math.max(0, orderQty)),
      order_type: 'MARKET',
    });
    apiRequest(`/api/trading/order-preview?${params.toString()}`)
      .then(setPreview)
      .catch(() => {});
  }, [orderSymbol, orderSide, orderQty]);

  const placeQuickPaperOrder = async () => {
    const mode = user?.trading_mode || 'PAPER';
    const isLive = mode === 'MANUAL_LIVE' || mode === 'AUTO_LIVE' || mode === 'LIVE';
    if (isLive && !window.confirm(`Confirm REAL-MONEY LIVE ${orderSide} order: ${orderQty} qty of ${orderSymbol}?`)) {
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiRequest('/api/trading/orders', {
        method: 'POST',
        body: JSON.stringify({
          trading_symbol: orderSymbol,
          transaction_type: orderSide,
          quantity: orderQty,
          order_type: 'MARKET',
          confirm_live: isLive,
          reason: 'Quick Dashboard Order',
        }),
      });
      setOrderSuccessDraw(true);
      setTimeout(() => setOrderSuccessDraw(false), 1400);
      toast.success(`${res.status}: ${res.trading_symbol} (${res.filled_quantity}/${res.quantity} filled)`);
      await refreshCoreData();
      const updated = useAppStore.getState().portfolioSummary?.open_positions || [];
      const matched = updated.find((p: any) => p.trading_symbol === res.trading_symbol);
      if (matched?.id) {
        setLastFilledPositionId(matched.id);
        setTimeout(() => setLastFilledPositionId(null), 2600);
      }
    } catch (err: any) {
      toast.error(err.message || 'Order rejected.');
    } finally {
      setSubmitting(false);
    }
  };

  const openPositions = portfolioSummary?.open_positions || [];
  const maxAllowed = preview?.max_qty ?? 0;
  const lotSize = Math.max(1, Number(preview?.lot_size || 1));
  const selQuote = quotes[selectedSymbol];
  const activeLiveBroker = brokerConnections.find(
    (b) => b.broker_name !== 'SIMULATED' && b.is_enabled && b.status === 'CONNECTED'
  );

  const comboboxOptions = useMemo(
    () =>
      ticketOptions.map((o) => ({
        value: o.trading_symbol,
        label: o.label,
        meta: o.lot_size > 1 ? `Lot ${o.lot_size}` : undefined,
      })),
    [ticketOptions]
  );

  const equityVal = Number(portfolioSummary?.account_equity ?? 1000000);
  const todayPnlVal = Number(portfolioSummary?.today_pnl ?? 0);
  const availMarginVal = Number(tradingFunds?.available_margin ?? portfolioSummary?.available_funds ?? 1000000);
  const usedMarginVal = Number(portfolioSummary?.used_margin ?? 0);

  const niftyHist = useMemo(() => {
    const base = quotes['NIFTY 50']?.prev_close || 25000;
    const cur = quotes['NIFTY 50']?.ltp || base;
    return [base * 0.996, base, (base + cur) / 2, cur * 0.998, cur];
  }, [quotes]);

  const bidPrice = Number(selQuote?.bid_price || selQuote?.ltp || 0);
  const askPrice = Number(selQuote?.ask_price || selQuote?.ltp || 0);
  const spread = Math.max(0, askPrice - bidPrice);
  const dayRangeSpan = Math.max((selQuote?.high || 1) - (selQuote?.low || 0), 0.01);
  const dayPositionPct = selQuote
    ? Math.min(100, Math.max(0, ((selQuote.ltp - selQuote.low) / dayRangeSpan) * 100))
    : 50;

  return (
    <motion.div variants={staggerContainer} initial="initial" animate="animate" className="space-y-6">
      {/* Row 1: 4 Hero KPI StatTiles */}
      <motion.div variants={fadeUp} className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {!portfolioSummary ? (
          <>
            <CardSkeleton />
            <CardSkeleton />
            <CardSkeleton />
            <CardSkeleton />
          </>
        ) : (
          <>
            <StatTile
              label={t.accountEquity}
              value={compactInr(equityVal)}
              numericValue={equityVal}
              formatValue={(n) => inr(n)}
              delta={pct(((equityVal - 1000000) / 1000000) * 100)}
              deltaPositive={equityVal >= 1000000}
              sparkline={[1000000, equityVal * 0.998, equityVal]}
              hint={activeLiveBroker ? `${activeLiveBroker.display_name} Live` : 'Virtual ₹10L Paper Account'}
              onClick={() => setActivePage('portfolio')}
            />
            <StatTile
              label={t.todayPnl}
              value={inr(todayPnlVal)}
              numericValue={todayPnlVal}
              formatValue={(n) => inr(n)}
              delta={todayPnlVal >= 0 ? 'Profit' : 'Drawdown'}
              deltaPositive={todayPnlVal >= 0}
              sparkline={[0, todayPnlVal * 0.4, todayPnlVal * 0.85, todayPnlVal]}
              hint={`Used Margin: ${compactInr(usedMarginVal)}`}
              accent={todayPnlVal >= 0 ? 'bull' : 'bear'}
              onClick={() => setActivePage('analytics')}
            />
            <StatTile
              label={t.availableFunds}
              value={compactInr(availMarginVal)}
              numericValue={availMarginVal}
              formatValue={(n) => inr(n)}
              delta={activeLiveBroker ? 'Synced' : 'Ready'}
              deltaPositive={true}
              sparkline={niftyHist}
              hint={`${t.usedMargin}: ${inr(usedMarginVal)}`}
              onClick={() => setActivePage('risk')}
            />
            <StatTile
              label={t.openPositions}
              value={String(openPositions.length)}
              numericValue={openPositions.length}
              formatValue={(n) => String(Math.round(n))}
              delta={openPositions.length > 0 ? 'Active' : 'Flat'}
              deltaPositive={openPositions.length > 0 ? null : true}
              hint="Click to manage live positions"
              onClick={() => setActivePage('positions')}
            />
          </>
        )}
      </motion.div>

      {/* Row 2: Compact Horizontal Index Strip */}
      <motion.div variants={fadeUp} className="flex items-center gap-2.5 overflow-x-auto pb-1">
        {indices.map((sym) => {
          const q = quotes[sym];
          if (!q) return null;
          const pos = q.change >= 0;
          const active = selectedSymbol === sym;
          return (
            <button
              key={sym}
              type="button"
              onClick={() => setSelectedSymbol(sym)}
              className={cn(
                'shrink-0 flex items-center gap-3 px-3.5 py-2 rounded-xl border transition-all cursor-pointer text-left',
                active
                  ? 'bg-terminal-card-hi border-accent/60 shadow-glow'
                  : 'bg-terminal-surface border-terminal-border hover:border-terminal-border-hi'
              )}
            >
              <div>
                <div className="tp-label">{sym}</div>
                <div className="tp-num text-sm font-bold text-terminal-fg mt-0.5">{inr(q.ltp)}</div>
              </div>
              <div className={cn('tp-num text-xs font-semibold flex items-center gap-0.5', pos ? 'text-bull' : 'text-bear')}>
                {pos ? <ArrowUpRight className="w-3.5 h-3.5" /> : <ArrowDownRight className="w-3.5 h-3.5" />}
                <span>{pct(q.change_pct)}</span>
              </div>
            </button>
          );
        })}
      </motion.div>

      {/* Row 3: 5m Chart (8 cols) + Quick Order Ticket (4 cols) */}
      <motion.div variants={fadeUp} className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        <div className="xl:col-span-8 min-w-0">
          <FinancialChart
            symbol={selectedSymbol}
            interval={selectedTimeframe}
            onIntervalChange={setSelectedTimeframe}
            chartType={chartType}
            onChartTypeChange={setChartType}
            openPositions={openPositions}
            height={460}
          />
        </div>

        <div className="xl:col-span-4 space-y-4 min-w-0">
          <Card
            title="Quick Order Ticket"
            icon={<Zap className="w-4 h-4 text-warn" />}
            actions={
              <div className="flex items-center gap-1.5">
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => openOrderTicket({ symbol: orderSymbol, side: orderSide })}
                >
                  Full Ticket
                </Button>
                <Badge variant={user?.trading_mode === 'PAPER' ? 'warn' : 'info'}>
                  {user?.trading_mode || 'PAPER'}
                </Badge>
              </div>
            }
          >
            <div className="space-y-3">
              <Combobox
                label="Instrument"
                mono
                options={comboboxOptions}
                value={orderSymbol}
                onChange={(sym) => {
                  setOrderSymbol(sym);
                  const found = ticketOptions.find((o) => o.trading_symbol === sym);
                  if (found) setOrderQty(found.lot_size);
                }}
              />

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <span className="tp-label">Side (B / S)</span>
                </div>
                <SegmentedTabs
                  layoutId="overview-ticket-side"
                  fullWidth
                  size="md"
                  value={orderSide}
                  onChange={(v) => setOrderSide(v as 'BUY' | 'SELL')}
                  options={[
                    { value: 'BUY', label: 'BUY', tone: 'bull' },
                    { value: 'SELL', label: 'SELL', tone: 'bear' },
                  ]}
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <span className="tp-label">
                    Quantity {lotSize > 1 ? `(Lot ${lotSize})` : ''}
                  </span>
                  {preview && (
                    <span className="text-2xs text-terminal-muted tp-num">
                      Max: <strong className="text-terminal-fg">{maxAllowed}</strong> qty
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-1.5">
                  <Button
                    variant="secondary"
                    size="md"
                    aria-label="Decrease lot quantity"
                    onClick={() => setOrderQty((q) => Math.max(lotSize, q - lotSize))}
                  >
                    <Minus className="w-3.5 h-3.5" />
                  </Button>
                  <input
                    type="number"
                    min={1}
                    value={orderQty}
                    onChange={(e) => {
                      const v = Math.max(0, Number(e.target.value));
                      setOrderQty(maxAllowed > 0 ? Math.min(v, maxAllowed) : v);
                    }}
                    className="h-9 flex-1 rounded-lg bg-terminal-bg border border-terminal-border px-3 text-center tp-num text-sm font-semibold text-terminal-fg"
                  />
                  <Button
                    variant="secondary"
                    size="md"
                    aria-label="Increase lot quantity"
                    onClick={() =>
                      setOrderQty((q) =>
                        maxAllowed > 0 ? Math.min(maxAllowed, q + lotSize) : q + lotSize
                      )
                    }
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </Button>
                </div>

                {preview && (
                  <div className="mt-2 p-2.5 rounded-xl bg-terminal-bg border border-terminal-border grid grid-cols-2 gap-2 text-2xs">
                    <div>
                      <div className="text-terminal-muted">Estimated Value</div>
                      <div className="tp-num font-bold text-terminal-fg mt-0.5">{inr(preview.estimated_value)}</div>
                    </div>
                    <div>
                      <div className="text-terminal-muted inline-flex items-center gap-1">
                        Margin Required
                        <InfoTooltip text={`Exposure cap: ${inr(preview.max_capital_exposure)}`} />
                      </div>
                      <div className="tp-num font-bold text-terminal-fg mt-0.5">{inr(preview.margin_required)}</div>
                    </div>
                  </div>
                )}
              </div>

              {preview && !preview.within_limits && preview.blockers?.length > 0 && (
                <div className="flex flex-wrap gap-1.5" aria-live="polite">
                  {preview.blockers.map((b: string, idx: number) => (
                    <Badge key={idx} variant="bear">
                      {b}
                    </Badge>
                  ))}
                </div>
              )}

              <Button
                variant={orderSide === 'BUY' ? 'success' : 'danger'}
                size="lg"
                loading={submitting}
                disabled={!preview?.within_limits || submitting}
                onClick={placeQuickPaperOrder}
                className="w-full"
              >
                {orderSuccessDraw ? (
                  <span className="inline-flex items-center gap-1.5">
                    <motion.span
                      initial={{ scale: 0.5, opacity: 0 }}
                      animate={{ scale: 1, opacity: 1 }}
                      transition={{ duration: 0.3 }}
                    >
                      <Check className="w-4 h-4" />
                    </motion.span>
                    Order Filled
                  </span>
                ) : (
                  `Submit ${orderSide} (${user?.trading_mode || 'PAPER'})`
                )}
              </Button>
            </div>
          </Card>

          {/* Market Depth & Quote Range Card */}
          {selQuote && (
            <Card title={`${selectedSymbol} Market Depth`} subtitle={`${selQuote.exchange} · ${selQuote.provider}`}>
              <div className="space-y-3 text-xs">
                <div className="space-y-1.5">
                  <div className="flex justify-between text-2xs tp-num">
                    <span className="text-bull font-semibold">Bid: {inr(bidPrice)}</span>
                    <span className="text-terminal-muted">Spread: {inr(spread)}</span>
                    <span className="text-bear font-semibold">Ask: {inr(askPrice)}</span>
                  </div>
                  <div className="h-2 rounded-full bg-terminal-bg border border-terminal-border overflow-hidden flex">
                    <div className="bg-bull/75 h-full" style={{ width: '50%' }} />
                    <div className="bg-bear/75 h-full" style={{ width: '50%' }} />
                  </div>
                </div>

                <div className="space-y-1">
                  <div className="flex justify-between text-2xs tp-num text-terminal-muted">
                    <span>Day Low: {inr(selQuote.low)}</span>
                    <span>LTP: {inr(selQuote.ltp)}</span>
                    <span>Day High: {inr(selQuote.high)}</span>
                  </div>
                  <div className="h-1.5 rounded-full bg-terminal-bg border border-terminal-border relative overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-r from-bear via-accent to-bull"
                      style={{ width: `${dayPositionPct}%` }}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 pt-1 text-2xs">
                  <div className="p-2 rounded-lg bg-terminal-bg border border-terminal-border">
                    <div className="text-terminal-muted">Volume</div>
                    <div className="tp-num font-semibold text-terminal-fg mt-0.5">
                      {(selQuote.volume || 0).toLocaleString('en-IN')}
                    </div>
                  </div>
                  <div className="p-2 rounded-lg bg-terminal-bg border border-terminal-border">
                    <div className="text-terminal-muted">Open Interest</div>
                    <div className="tp-num font-semibold text-terminal-fg mt-0.5">
                      {(selQuote.open_interest || 0).toLocaleString('en-IN')}
                    </div>
                  </div>
                </div>
              </div>
            </Card>
          )}
        </div>
      </motion.div>

      {/* Row 4: Signals & Recent Activity Feed */}
      <motion.div variants={fadeUp} className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card
          title="Recent Signals"
          icon={<Activity className="w-4 h-4 text-accent" />}
          actions={
            <Button variant="ghost" size="sm" onClick={() => setActivePage('algo')}>
              Algo Console
            </Button>
          }
        >
          {signals.length === 0 ? (
            <EmptyState
              icon={<Activity className="w-5 h-5" />}
              title="No strategy signals yet"
              description="Enable a rule or run backtesting to inspect generated signals."
              action={
                <Button size="sm" variant="secondary" onClick={() => setActivePage('algo')}>
                  Open Algo Trading
                </Button>
              }
            />
          ) : (
            <div className="space-y-2 max-h-64 overflow-y-auto">
              {signals.slice(0, 5).map((s) => (
                <div key={s.id} className="p-2.5 rounded-xl bg-terminal-bg border border-terminal-border text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className={cn('font-semibold', s.action.includes('BUY') ? 'text-bull' : 'text-bear')}>
                      {s.action} · {s.trading_symbol}
                    </span>
                    <span className="text-2xs text-terminal-muted tp-num">
                      {relativeTime(s.created_at)}
                    </span>
                  </div>
                  <p className="text-terminal-muted mt-1 leading-snug">{s.explanation}</p>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card
          title="Recent Alerts & Executions"
          actions={
            <Button variant="ghost" size="sm" onClick={() => setActivePage('alerts')}>
              View All
            </Button>
          }
        >
          {alerts.length === 0 ? (
            <EmptyState
              icon={<Zap className="w-5 h-5" />}
              title="No recent notifications"
              description="Order fills, risk triggers, and price alerts appear here."
            />
          ) : (
            <div className="space-y-2 max-h-64 overflow-y-auto">
              {alerts.slice(0, 5).map((a) => (
                <div key={a.id} className="p-2.5 rounded-xl bg-terminal-bg border border-terminal-border text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-terminal-fg truncate">{a.title}</span>
                    <span className="text-2xs text-terminal-muted shrink-0">
                      {relativeTime(a.created_at)}
                    </span>
                  </div>
                  <p className="text-terminal-muted mt-0.5 truncate">{a.message}</p>
                </div>
              ))}
            </div>
          )}
        </Card>
      </motion.div>
    </motion.div>
  );
};
