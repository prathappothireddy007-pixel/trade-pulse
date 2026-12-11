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
  } = useAppStore();

  const [chartType, setChartType] = useState('candlestick');
  const [signals, setSignals] = useState<any[]>([]);
  const [orderQty, setOrderQty] = useState(75);
  const [orderSide, setOrderSide] = useState<'BUY' | 'SELL'>('BUY');
  const [orderSymbol, setOrderSymbol] = useState('NIFTY 50');
  const [orderFeedback, setOrderFeedback] = useState<string | null>(null);

  const t = TRANSLATIONS[language];
  const indices = ['NIFTY 50', 'BANKNIFTY', 'FINNIFTY', 'SENSEX', 'BANKEX', 'MIDCPNIFTY'];

  useEffect(() => {
    setOrderSymbol(selectedSymbol);
    apiRequest('/api/strategies/signals?limit=6')
      .then(setSignals)
      .catch(() => {});
  }, [selectedSymbol]);

  const placeQuickPaperOrder = async () => {
    setOrderFeedback(null);
    try {
      const res = await apiRequest('/api/trading/orders', {
        method: 'POST',
        body: JSON.stringify({
          trading_symbol: orderSymbol,
          transaction_type: orderSide,
          quantity: orderQty,
          order_type: 'MARKET',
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
                  ? 'bg-[#161F33] border-blue-500/70'
                  : 'bg-[#111827] border-[#23304A] hover:border-slate-600'
              }`}
            >
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-300">{sym}</span>
                <span className="text-[10px] text-slate-500">{q.exchange}</span>
              </div>
              <div className="mt-1.5 text-base font-bold font-mono tabular-nums text-white">
                {q.ltp.toLocaleString('en-IN')}
              </div>
              <div className={`mt-0.5 flex items-center gap-1 text-xs font-mono ${pos ? 'text-emerald-400' : 'text-red-400'}`}>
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
        <div className="p-3.5 rounded-xl bg-[#111827] border border-[#23304A]">
          <div className="text-xs text-slate-400 flex items-center">
            {t.availableFunds}
            <InfoTooltip text="Virtual cash balance available for opening new paper positions." />
          </div>
          <div className="mt-1 text-lg font-bold font-mono text-white">
            ₹{(portfolioSummary?.available_funds ?? 1000000).toLocaleString('en-IN')}
          </div>
        </div>
        <div className="p-3.5 rounded-xl bg-[#111827] border border-[#23304A]">
          <div className="text-xs text-slate-400">{t.usedMargin}</div>
          <div className="mt-1 text-lg font-bold font-mono text-amber-300">
            ₹{(portfolioSummary?.used_margin ?? 0).toLocaleString('en-IN')}
          </div>
        </div>
        <div className="p-3.5 rounded-xl bg-[#111827] border border-[#23304A]">
          <div className="text-xs text-slate-400">{t.accountEquity}</div>
          <div className="mt-1 text-lg font-bold font-mono text-blue-300">
            ₹{(portfolioSummary?.account_equity ?? 1000000).toLocaleString('en-IN')}
          </div>
        </div>
        <div className="p-3.5 rounded-xl bg-[#111827] border border-[#23304A]">
          <div className="text-xs text-slate-400">{t.todayPnl}</div>
          <div
            className={`mt-1 text-lg font-bold font-mono ${
              (portfolioSummary?.today_pnl ?? 0) >= 0 ? 'text-emerald-400' : 'text-red-400'
            }`}
          >
            ₹{(portfolioSummary?.today_pnl ?? 0).toLocaleString('en-IN')}
          </div>
        </div>
        <div className="p-3.5 rounded-xl bg-[#111827] border border-[#23304A]">
          <div className="text-xs text-slate-400">{t.openPositions}</div>
          <div className="mt-1 text-lg font-bold font-mono text-white flex items-center justify-between">
            <span>{openPositions.length}</span>
            <button
              onClick={() => setActivePage('positions')}
              className="text-xs font-sans text-blue-400 hover:underline"
            >
              Manage →
            </button>
          </div>
        </div>
      </div>

      {/* Main Grid: 5m Chart + Quick Ticket / Signals */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <div className="xl:col-span-8">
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

        <div className="xl:col-span-4 space-y-4">
          {/* Quick Paper Ticket */}
          <div className="p-4 rounded-xl bg-[#111827] border border-[#23304A] space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-white flex items-center gap-1.5">
                <Zap className="w-4 h-4 text-amber-400" /> Quick Order Ticket
              </h3>
              <span className="px-2 py-0.5 rounded bg-amber-500/15 text-amber-300 text-[10px] font-semibold">
                {user?.trading_mode || 'PAPER'}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={() => setOrderSide('BUY')}
                className={`py-2 rounded-lg text-xs font-bold ${
                  orderSide === 'BUY' ? 'bg-emerald-600 text-white' : 'bg-[#0B1120] text-slate-400 border border-[#23304A]'
                }`}
              >
                BUY
              </button>
              <button
                onClick={() => setOrderSide('SELL')}
                className={`py-2 rounded-lg text-xs font-bold ${
                  orderSide === 'SELL' ? 'bg-red-600 text-white' : 'bg-[#0B1120] text-slate-400 border border-[#23304A]'
                }`}
              >
                SELL
              </button>
            </div>

            <div className="space-y-2 text-xs">
              <div>
                <label className="text-slate-400 block mb-1">Instrument</label>
                <input
                  value={orderSymbol}
                  onChange={(e) => setOrderSymbol(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-[#0B1120] border border-[#23304A] text-white font-mono"
                />
              </div>
              <div>
                <label className="text-slate-400 block mb-1">Quantity (Multiple of Lot Size)</label>
                <input
                  type="number"
                  value={orderQty}
                  onChange={(e) => setOrderQty(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-lg bg-[#0B1120] border border-[#23304A] text-white font-mono"
                />
              </div>
            </div>

            <button
              onClick={placeQuickPaperOrder}
              className={`w-full py-2.5 rounded-lg text-xs font-bold text-white ${
                orderSide === 'BUY' ? 'bg-emerald-600 hover:bg-emerald-500' : 'bg-red-600 hover:bg-red-500'
              }`}
            >
              Submit {orderSide} ({user?.trading_mode || 'PAPER'})
            </button>
            {orderFeedback && (
              <div className="p-2 rounded bg-[#0B1120] border border-[#23304A] text-xs text-slate-200">
                {orderFeedback}
              </div>
            )}
          </div>

          {/* Latest Signals & Alerts */}
          <div className="p-4 rounded-xl bg-[#111827] border border-[#23304A] space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-white flex items-center gap-1.5">
                <Activity className="w-4 h-4 text-blue-400" /> Recent Signals & Alerts
              </h3>
              <button onClick={() => setActivePage('alerts')} className="text-xs text-blue-400 hover:underline">
                View All
              </button>
            </div>
            <div className="space-y-2 max-h-60 overflow-y-auto">
              {signals.slice(0, 3).map((s) => (
                <div key={s.id} className="p-2.5 rounded-lg bg-[#0B1120] border border-[#23304A] text-xs">
                  <div className="flex justify-between font-semibold">
                    <span className={s.action.includes('BUY') ? 'text-emerald-400' : 'text-red-400'}>
                      {s.action} {s.trading_symbol}
                    </span>
                    <span className="text-slate-400">{s.status}</span>
                  </div>
                  <p className="mt-1 text-slate-400 line-clamp-2">{s.reason}</p>
                </div>
              ))}
              {alerts.slice(0, 4).map((a) => (
                <div key={a.id} className="p-2.5 rounded-lg bg-[#0B1120] border border-[#23304A] text-xs">
                  <div className="flex justify-between font-semibold">
                    <span className="text-slate-200">{a.title}</span>
                    <span className="text-[10px] text-amber-400">{a.category}</span>
                  </div>
                  <p className="mt-0.5 text-slate-400 line-clamp-2">{a.message}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Disclaimer Footer */}
      <div className="p-3 rounded-xl bg-[#111827] border border-[#23304A] flex items-center gap-2 text-xs text-slate-400">
        <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
        <span>
          Market quotes shown above come from the clearly labeled Historical Replay simulation feed until an authorized broker API is configured.
          Technical indicators and patterns are analytical tools, not guaranteed predictors.
        </span>
      </div>
    </div>
  );
};
