import React, { useEffect, useState } from 'react';
import { RefreshCw, Wallet } from 'lucide-react';
import { apiRequest } from '../services/api';
import { useAppStore } from '../store/useAppStore';

export const PaperTrading: React.FC = () => {
  const { refreshCoreData, portfolioSummary } = useAppStore();
  const [acct, setAcct] = useState<any>(null);
  const [options, setOptions] = useState<any[]>([]);
  const [selectedContract, setSelectedContract] = useState('');
  const [actionType, setActionType] = useState<'BUY_CE' | 'BUY_PE' | 'SELL_CE' | 'SELL_PE'>('BUY_CE');
  const [lots, setLots] = useState(1);
  const [orderType, setOrderType] = useState('MARKET');
  const [limitPrice, setLimitPrice] = useState(0);
  const [resetBalance, setResetBalance] = useState(1000000);
  const [slippageBps, setSlippageBps] = useState(5);
  const [feedback, setFeedback] = useState<string | null>(null);

  const load = async () => {
    const [a, chain] = await Promise.all([
      apiRequest('/api/trading/paper-account'),
      apiRequest('/api/options/chain?underlying=NIFTY%2050&strikes=6'),
    ]);
    setAcct(a);
    setResetBalance(a.starting_balance);
    setSlippageBps(a.slippage_bps);

    const flat: any[] = [];
    for (const r of chain.rows || []) {
      if (r.ce) flat.push(r.ce);
      if (r.pe) flat.push(r.pe);
    }
    setOptions(flat);
    if (!selectedContract && flat.length) {
      setSelectedContract(flat[0].trading_symbol);
    }
  };

  useEffect(() => {
    load().catch(() => {});
  }, []);

  const filteredContracts = options.filter((o) =>
    actionType.endsWith('CE') ? o.option_type === 'CE' : o.option_type === 'PE'
  );
  const activeObj = filteredContracts.find((o) => o.trading_symbol === selectedContract) || filteredContracts[0];

  const submitPaperOrder = async () => {
    if (!activeObj) return;
    setFeedback(null);
    const isBuy = actionType.startsWith('BUY');
    const intent = isBuy ? 'OPEN_LONG' : 'OPEN_SHORT';
    try {
      const res = await apiRequest('/api/trading/orders', {
        method: 'POST',
        body: JSON.stringify({
          trading_symbol: activeObj.trading_symbol,
          transaction_type: isBuy ? 'BUY' : 'SELL',
          intent,
          quantity: lots * activeObj.lot_size,
          order_type: orderType,
          price: limitPrice,
          reason: `Simulated ${actionType} via Paper Trading desk`,
        }),
      });
      setFeedback(
        res.status === 'REJECTED'
          ? `Blocked by Risk Engine: ${res.rejection_reason}`
          : `Order ${res.status}: ${res.trading_symbol} (${res.filled_quantity} qty @ ₹${res.average_fill_price || limitPrice})`
      );
      await load();
      await refreshCoreData();
    } catch (err: any) {
      setFeedback(`Error: ${err.message}`);
    }
  };

  const resetAccount = async () => {
    await apiRequest('/api/trading/paper-account/reset', {
      method: 'POST',
      body: JSON.stringify({ starting_balance: resetBalance, slippage_bps: slippageBps, brokerage_per_order: 20 }),
    });
    setFeedback(`Virtual paper account reset to ₹${resetBalance.toLocaleString('en-IN')}.`);
    await load();
    await refreshCoreData();
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-white flex items-center gap-2">
            <Wallet className="w-5 h-5 text-amber-400" /> Paper Trading Virtual Desk (Simulated)
          </h1>
          <p className="text-xs text-slate-400">
            Strictly isolated from real brokers. Simulates bid-ask spread, slippage, Indian STT/brokerage/GST, and SL/Target monitoring.
          </p>
        </div>
        <span className="px-3 py-1 rounded-full bg-amber-500/15 border border-amber-500/40 text-xs font-semibold text-amber-300">
          VIRTUAL FUNDS ONLY
        </span>
      </div>

      {/* Virtual Account Cards */}
      {acct && (
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3 text-xs">
          <div className="p-3.5 rounded-xl bg-[#111827] border border-[#23304A]">
            <div className="text-slate-400">Starting Capital</div>
            <div className="mt-1 text-base font-bold font-mono text-white">₹{acct.starting_balance.toLocaleString('en-IN')}</div>
          </div>
          <div className="p-3.5 rounded-xl bg-[#111827] border border-[#23304A]">
            <div className="text-slate-400">Available Virtual Cash</div>
            <div className="mt-1 text-base font-bold font-mono text-emerald-400">₹{acct.available_balance.toLocaleString('en-IN')}</div>
          </div>
          <div className="p-3.5 rounded-xl bg-[#111827] border border-[#23304A]">
            <div className="text-slate-400">Used Margin</div>
            <div className="mt-1 text-base font-bold font-mono text-amber-300">₹{acct.used_margin.toLocaleString('en-IN')}</div>
          </div>
          <div className="p-3.5 rounded-xl bg-[#111827] border border-[#23304A]">
            <div className="text-slate-400">Realized Paper P&L</div>
            <div className={`mt-1 text-base font-bold font-mono ${acct.realized_pnl >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
              ₹{acct.realized_pnl.toLocaleString('en-IN')}
            </div>
          </div>
          <div className="p-3.5 rounded-xl bg-[#111827] border border-[#23304A]">
            <div className="text-slate-400">Simulated Charges</div>
            <div className="mt-1 text-base font-bold font-mono text-slate-300">₹{acct.total_charges.toLocaleString('en-IN')}</div>
          </div>
        </div>
      )}

      <div className="grid md:grid-cols-2 gap-4">
        {/* 4 Distinct Option Actions Ticket */}
        <div className="p-4 rounded-xl bg-[#111827] border border-[#23304A] space-y-3 text-xs">
          <h3 className="text-sm font-semibold text-white">Simulated Options Order Ticket</h3>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
            {[
              { id: 'BUY_CE', label: 'Buy Call (CE)', color: 'bg-emerald-600' },
              { id: 'BUY_PE', label: 'Buy Put (PE)', color: 'bg-emerald-600' },
              { id: 'SELL_CE', label: 'Sell Call (CE)', color: 'bg-red-600' },
              { id: 'SELL_PE', label: 'Sell Put (PE)', color: 'bg-red-600' },
            ].map((a) => (
              <button
                key={a.id}
                onClick={() => setActionType(a.id as any)}
                className={`py-2 rounded-lg font-semibold ${
                  actionType === a.id ? `${a.color} text-white` : 'bg-[#0B1120] border border-[#23304A] text-slate-300'
                }`}
              >
                {a.label}
              </button>
            ))}
          </div>

          <div className="space-y-2.5">
            <div>
              <label className="text-slate-400 block mb-1">Select Option Contract</label>
              <select
                value={activeObj?.trading_symbol || ''}
                onChange={(e) => setSelectedContract(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-[#0B1120] border border-[#23304A] text-white font-mono"
              >
                {filteredContracts.map((c) => (
                  <option key={c.trading_symbol} value={c.trading_symbol}>
                    {c.trading_symbol} (LTP ₹{c.ltp} · Lot {c.lot_size})
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="text-slate-400 block mb-1">Lots ({activeObj?.lot_size || 75}/lot)</label>
                <input
                  type="number"
                  min={1}
                  value={lots}
                  onChange={(e) => setLots(Math.max(1, Number(e.target.value)))}
                  className="w-full px-3 py-2 rounded-lg bg-[#0B1120] border border-[#23304A] text-white font-mono"
                />
              </div>
              <div>
                <label className="text-slate-400 block mb-1">Order Type</label>
                <select value={orderType} onChange={(e) => setOrderType(e.target.value)} className="w-full px-3 py-2 rounded-lg bg-[#0B1120] border border-[#23304A] text-white">
                  <option value="MARKET">MARKET</option>
                  <option value="LIMIT">LIMIT</option>
                </select>
              </div>
              <div>
                <label className="text-slate-400 block mb-1">Limit Price</label>
                <input
                  type="number"
                  disabled={orderType === 'MARKET'}
                  value={limitPrice}
                  onChange={(e) => setLimitPrice(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-lg bg-[#0B1120] border border-[#23304A] text-white font-mono disabled:opacity-40"
                />
              </div>
            </div>

            <button
              onClick={submitPaperOrder}
              className="w-full py-2.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-bold"
            >
              Execute Simulated {actionType} ({lots * (activeObj?.lot_size || 75)} qty)
            </button>
            {feedback && (
              <div className="p-2.5 rounded bg-[#0B1120] border border-[#23304A] text-slate-200">{feedback}</div>
            )}
          </div>
        </div>

        {/* Account Configuration & Reset */}
        <div className="p-4 rounded-xl bg-[#111827] border border-[#23304A] space-y-3 text-xs">
          <h3 className="text-sm font-semibold text-white">Virtual Account Configuration & Reset</h3>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-slate-400 block mb-1">Virtual Starting Capital (₹)</label>
              <input
                type="number"
                value={resetBalance}
                onChange={(e) => setResetBalance(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-lg bg-[#0B1120] border border-[#23304A] text-white font-mono"
              />
            </div>
            <div>
              <label className="text-slate-400 block mb-1">Simulated Slippage (bps)</label>
              <input
                type="number"
                value={slippageBps}
                onChange={(e) => setSlippageBps(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-lg bg-[#0B1120] border border-[#23304A] text-white font-mono"
              />
            </div>
          </div>
          <button
            onClick={resetAccount}
            className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-semibold"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Reset Virtual Account
          </button>
          <p className="text-slate-400 leading-relaxed">
            Note: Uncovered short option sales (Sell Call / Sell Put) are blocked by default in Risk Management unless explicitly enabled by you.
            Open paper positions count: <strong className="text-white">{portfolioSummary?.open_positions?.length ?? 0}</strong>.
          </p>
        </div>
      </div>
    </div>
  );
};
