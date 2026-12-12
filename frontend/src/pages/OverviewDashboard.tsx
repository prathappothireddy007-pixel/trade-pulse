import React, { useEffect, useState } from 'react';
import { ArrowDownRight, ArrowUpRight, Activity, ShieldCheck, Zap } from 'lucide-react';
import { apiRequest } from '../services/api';
import { useAppStore } from '../store/useAppStore';
import { FinancialChart } from '../components/charts/FinancialChart';
import { InfoTooltip } from '../components/common/InfoTooltip';
import { TRANSLATIONS } from '../i18n/translations';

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
    recentOrders,
    openOrderTicket,
    brokerConnections,
    marketStatus,
  } = useAppStore();

  const [chartType, setChartType] = useState('candlestick');
  const [signals, setSignals] = useState<any[]>([]);
  const [ticketOptions, setTicketOptions] = useState<{ trading_symbol: string; label: string; lot_size: number }[]>([]);
  const [orderSymbol, setOrderSymbol] = useState('RELIANCE');
  const [orderQty, setOrderQty] = useState(10);
  const [orderSide, setOrderSide] = useState<'BUY' | 'SELL'>('BUY');
  const [preview, setPreview] = useState<any>(null);
  const [orderFeedback, setOrderFeedback] = useState<string | null>(null);

  const t = TRANSLATIONS[language];
  const indices = ['NIFTY 50', 'BANKNIFTY', 'FINNIFTY', 'SENSEX', 'BANKEX', 'MIDCPNIFTY'];

  useEffect(() => {
    apiRequest('/api/strategies/signals?limit=6').then(setSignals).catch(() => {});
    // Build ticket instrument choices: ATM option for NIFTY 50 + popular NSE stocks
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
    setOrderFeedback(null);
    const mode = user?.trading_mode || 'PAPER';
    const isLive = mode === 'MANUAL_LIVE' || mode === 'AUTO_LIVE' || mode === 'LIVE';
    if (isLive && !window.confirm(`Confirm REAL-MONEY LIVE ${orderSide} order: ${orderQty} qty of ${orderSymbol}?`)) {
      return;
    }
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
      setOrderFeedback(`${res.status}: ${res.trading_symbol} (${res.filled_quantity}/${res.quantity})`);
      await refreshCoreData();
    } catch (err: any) {
      setOrderFeedback(`Error: ${err.message}`);
    }
  };

  const openPositions = portfolioSummary?.open_positions || [];
  const maxAllowed = preview?.max_qty ?? 0;
  const selQuote = quotes[selectedSymbol];
  const activeLiveBroker = brokerConnections.find((b) => b.broker_name !== 'SIMULATED' && b.is_enabled && b.status === 'CONNECTED');

  return (
    <div className="space-y-4">
      {/* KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
        {indices.map((sym) => {
          const q = quotes[sym];
          if (!q) return null;
          const pos = q.change >= 0;
          return (
            <button
              key={sym}
              onClick={() => setSelectedSymbol(sym)}
              className={`text-left p-3 rounded-xl border transition ${
                selectedSymbol === sym
                  ? 'bg-terminal-card border-blue-500/70'
                  : 'bg-terminal-surface border-terminal-border hover:border-blue-500/40'
              }`}
            >
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-terminal-muted">{sym}</span>
                <span className="text-[10px] text-terminal-muted">{q.exchange}</span>
              </div>
              <div className="mt-1.5 text-base font-bold font-mono tabular-nums text-terminal-fg">
                {q.ltp.toLocaleString('en-IN')}
              </div>
              <div className={`mt-0.5 flex items-center gap-1 text-xs font-mono ${pos ? 'text-emerald-500' : 'text-red-500'}`}>
                {pos ? <ArrowUpRight className="w-3.5 h-3.5" /> : <ArrowDownRight className="w-3.5 h-3.5" />}
                <span>
                  {pos ? '+' : ''}
                  {q.change.toFixed(2)} ({q.change_pct.toFixed(2)}%)
                </span>
              </div>
            </button>
          );
        })}
      </div>

      {/* Account Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="p-3.5 rounded-xl bg-terminal-surface border border-terminal-border">
          <div className="text-xs text-terminal-muted flex items-center">
            {t.availableFunds}
            <InfoTooltip text="Virtual cash balance available for opening new paper positions." />
          </div>
          <div className="mt-1 text-lg font-bold font-mono text-terminal-fg">
            ₹{(tradingFunds?.available_margin ?? portfolioSummary?.available_funds ?? 1000000).toLocaleString('en-IN')}
          </div>
          <div className="text-[10px] text-terminal-muted">
            {activeLiveBroker ? activeLiveBroker.display_name : 'Paper Sim'}
          </div>
        </div>
        <div className="p-3.5 rounded-xl bg-terminal-surface border border-terminal-border">
          <div className="text-xs text-terminal-muted">{t.usedMargin}</div>
          <div className="mt-1 text-lg font-bold font-mono text-amber-500">
            ₹{(portfolioSummary?.used_margin ?? 0).toLocaleString('en-IN')}
          </div>
        </div>
        <div className="p-3.5 rounded-xl bg-terminal-surface border border-terminal-border">
          <div className="text-xs text-terminal-muted">{t.accountEquity}</div>
          <div className="mt-1 text-lg font-bold font-mono text-blue-500">
            ₹{(portfolioSummary?.account_equity ?? 1000000).toLocaleString('en-IN')}
          </div>
        </div>
        <div className="p-3.5 rounded-xl bg-terminal-surface border border-terminal-border">
          <div className="text-xs text-terminal-muted">{t.todayPnl}</div>
          <div
            className={`mt-1 text-lg font-bold font-mono ${
              (portfolioSummary?.today_pnl ?? 0) >= 0 ? 'text-emerald-500' : 'text-red-500'
            }`}
          >
            ₹{(portfolioSummary?.today_pnl ?? 0).toLocaleString('en-IN')}
          </div>
        </div>
        <div className="p-3.5 rounded-xl bg-terminal-surface border border-terminal-border">
          <div className="text-xs text-terminal-muted">{t.openPositions}</div>
          <div className="mt-1 text-lg font-bold font-mono text-terminal-fg flex items-center justify-between">
            <span>{openPositions.length}</span>
            <button onClick={() => setActivePage('positions')} className="text-xs font-sans text-blue-500 hover:underline">
              Manage →
            </button>
          </div>
        </div>
      </div>

      {/* Main Grid: 5m Chart + Quick Ticket / Signals */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <div className="xl:col-span-8 min-w-0">
          <FinancialChart
            symbol={selectedSymbol}
            interval={selectedTimeframe}
            onIntervalChange={setSelectedTimeframe}
            chartType={chartType}
            onChartTypeChange={setChartType}
            openPositions={openPositions}
            height={440}
          />
        </div>

        <div className="xl:col-span-4 space-y-4 min-w-0">
          <div className="p-4 rounded-xl bg-terminal-surface border border-terminal-border space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-terminal-fg flex items-center gap-1.5">
                <Zap className="w-4 h-4 text-amber-500" /> Quick Order Ticket
              </h3>
              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => openOrderTicket({ symbol: orderSymbol, side: orderSide })}
                  className="px-2 py-0.5 rounded bg-blue-600 text-white text-[10px] font-semibold"
                >
                  Advanced Ticket
                </button>
                <span className="px-2 py-0.5 rounded bg-amber-500/15 text-amber-500 text-[10px] font-semibold">
                  {user?.trading_mode || 'PAPER'}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={() => setOrderSide('BUY')}
                className={`py-2 rounded-lg text-xs font-bold ${
                  orderSide === 'BUY' ? 'bg-emerald-600 text-white' : 'bg-terminal-bg text-terminal-muted border border-terminal-border'
                }`}
              >
                BUY
              </button>
              <button
                onClick={() => setOrderSide('SELL')}
                className={`py-2 rounded-lg text-xs font-bold ${
                  orderSide === 'SELL' ? 'bg-red-600 text-white' : 'bg-terminal-bg text-terminal-muted border border-terminal-border'
                }`}
              >
                SELL
              </button>
            </div>

            <div className="space-y-2 text-xs">
              <div>
                <label className="text-terminal-muted block mb-1">Instrument</label>
                <select
                  value={orderSymbol}
                  onChange={(e) => {
                    const sym = e.target.value;
                    setOrderSymbol(sym);
                    const found = ticketOptions.find((o) => o.trading_symbol === sym);
                    if (found) setOrderQty(found.lot_size);
                  }}
                  className="w-full px-3 py-2 rounded-lg bg-terminal-bg border border-terminal-border text-terminal-fg font-mono"
                >
                  {ticketOptions.map((o) => (
                    <option key={o.trading_symbol} value={o.trading_symbol}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-terminal-muted block mb-1">
                  Quantity {preview?.lot_size > 1 ? `(Lot: ${preview.lot_size})` : ''}
                </label>
                <input
                  type="number"
                  min={1}
                  value={orderQty}
                  onChange={(e) => {
                    const v = Math.max(0, Number(e.target.value));
                    setOrderQty(maxAllowed > 0 ? Math.min(v, maxAllowed) : v);
                  }}
                  className="w-full px-3 py-2 rounded-lg bg-terminal-bg border border-terminal-border text-terminal-fg font-mono"
                />
                {preview && (
                  <div className="mt-1 flex flex-wrap justify-between gap-1 text-[11px] text-terminal-muted">
                    <span>
                      Max allowed now: <strong className="text-terminal-fg">{maxAllowed} qty</strong> (limit ₹
                      {Number(preview.max_capital_exposure).toLocaleString('en-IN')} exposure)
                    </span>
                    <span className="font-mono">Est: ₹{Number(preview.estimated_value).toLocaleString('en-IN')}</span>
                  </div>
                )}
              </div>
            </div>

            {preview && !preview.within_limits && preview.blockers?.length > 0 && (
              <div className="p-2.5 rounded-lg bg-red-500/15 border border-red-500/40 text-[11px] text-red-400 space-y-1">
                {preview.blockers.map((b: string, idx: number) => (
                  <div key={idx}>{b}</div>
                ))}
              </div>
            )}

            <button
              onClick={placeQuickPaperOrder}
              disabled={!preview?.within_limits}
              className={`w-full py-2.5 rounded-lg text-xs font-bold text-white disabled:opacity-40 disabled:cursor-not-allowed ${
                orderSide === 'BUY' ? 'bg-emerald-600 hover:bg-emerald-500' : 'bg-red-600 hover:bg-red-500'
              }`}
            >
              Submit {orderSide} ({user?.trading_mode || 'PAPER'})
            </button>
            {orderFeedback && (
              <div className="p-2 rounded bg-terminal-bg border border-terminal-border text-xs text-terminal-fg">
                {orderFeedback}
              </div>
            )}
          </div>

          <div className="p-4 rounded-xl bg-terminal-surface border border-terminal-border space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-terminal-fg flex items-center gap-1.5">
                <Activity className="w-4 h-4 text-blue-500" /> Recent Signals & Alerts
              </h3>
              <button onClick={() => setActivePage('alerts')} className="text-xs text-blue-500 hover:underline">
                View All
              </button>
            </div>
            <div className="space-y-2 max-h-60 overflow-y-auto">
              {signals.slice(0, 3).map((s) => (
                <div key={s.id} className="p-2.5 rounded-lg bg-terminal-bg border border-terminal-border text-xs">
                  <div className="flex justify-between font-semibold">
                    <span className={s.action.includes('BUY') ? 'text-emerald-500' : 'text-red-500'}>
                      {s.action} {s.trading_symbol}
                    </span>
                    <span className="text-terminal-muted">{s.status}</span>
                  </div>
                  <p className="mt-1 text-terminal-muted line-clamp-2">{s.reason}</p>
                </div>
              ))}
              {alerts.slice(0, 4).map((a) => (
                <div key={a.id} className="p-2.5 rounded-lg bg-terminal-bg border border-terminal-border text-xs">
                  <div className="flex justify-between font-semibold">
                    <span className="text-terminal-fg">{a.title}</span>
                    <span className="text-[10px] text-amber-500">{a.category}</span>
                  </div>
                  <p className="mt-0.5 text-terminal-muted line-clamp-2">{a.message}</p>
                </div>
              ))}
            </div>
          </div>

          {/* Live Market Depth & Recent Orders Strip */}
          <div className="p-4 rounded-xl bg-terminal-surface border border-terminal-border space-y-2.5 text-xs">
            <div className="flex items-center justify-between">
              <h3 className="font-semibold text-terminal-fg">Market Depth & Recent Orders ({selectedSymbol})</h3>
              <button onClick={() => setActivePage('orders')} className="text-blue-500 hover:underline">
                Order Book →
              </button>
            </div>
            {selQuote && (
              <div className="grid grid-cols-2 gap-2 p-2.5 rounded-lg bg-terminal-bg border border-terminal-border font-mono text-[11px]">
                <div>
                  <div className="text-[10px] text-emerald-500">Top Bid</div>
                  <div className="text-terminal-fg font-bold">₹{selQuote.bid_price?.toLocaleString('en-IN') ?? '-'}</div>
                </div>
                <div className="text-right">
                  <div className="text-[10px] text-red-500">Top Ask</div>
                  <div className="text-terminal-fg font-bold">₹{selQuote.ask_price?.toLocaleString('en-IN') ?? '-'}</div>
                </div>
              </div>
            )}
            <div className="space-y-1.5 max-h-36 overflow-y-auto">
              {recentOrders.slice(0, 4).map((o) => (
                <div key={o.id} className="flex items-center justify-between p-2 rounded bg-terminal-bg border border-terminal-border font-mono text-[11px]">
                  <span className="truncate text-terminal-fg">
                    <strong className={o.transaction_type === 'BUY' ? 'text-emerald-500' : 'text-red-500'}>{o.transaction_type}</strong> {o.trading_symbol} ({o.filled_quantity}/{o.quantity})
                  </span>
                  <span className="text-[10px] text-amber-500 shrink-0 ml-2">{o.status}</span>
                </div>
              ))}
              {recentOrders.length === 0 && <div className="text-terminal-muted">No orders placed yet in current mode.</div>}
            </div>
          </div>
        </div>
      </div>

      <div className="p-3 rounded-xl bg-terminal-surface border border-terminal-border flex items-center gap-2 text-xs text-terminal-muted">
        <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0" />
        <span>
          {marketStatus?.data_provider === 'YAHOO_FINANCE'
            ? 'Equity & index prices shown above are collected via YAHOO_FINANCE public exchange charts (last session / intraday). Option chain contracts & Greeks remain simulated/theoretical until an authorized broker data feed is active.'
            : 'Market quotes shown above come from the clearly labeled Historical Replay simulation feed until Live Sync or an authorized broker API is configured.'}{' '}
          Technical indicators and patterns are analytical tools, not guaranteed predictors.
        </span>
      </div>
    </div>
  );
};
