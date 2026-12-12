import React, { useEffect, useState } from 'react';
import { RefreshCw, Wallet } from 'lucide-react';
import { apiRequest } from '../services/api';
import { useAppStore } from '../store/useAppStore';
import { ConfirmModal } from '../components/common/ConfirmModal';

export const PaperTrading: React.FC = () => {
  const { refreshCoreData, portfolioSummary, user, changeTradingMode } = useAppStore();
  const [acct, setAcct] = useState<any>(null);
  const [options, setOptions] = useState<any[]>([]);
  const [selectedContract, setSelectedContract] = useState('');
  const [actionType, setActionType] = useState<'BUY_CE' | 'BUY_PE' | 'SELL_CE' | 'SELL_PE'>('BUY_CE');
  const [lots, setLots] = useState(1);
  const [orderType, setOrderType] = useState('MARKET');
  const [limitPrice, setLimitPrice] = useState(0);
  const [preview, setPreview] = useState<any>(null);
  const [resetBalance, setResetBalance] = useState(1000000);
  const [slippageBps, setSlippageBps] = useState(5);
  const [confirmReset, setConfirmReset] = useState(false);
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

  useEffect(() => {
    if (!activeObj) return;
    const isBuy = actionType.startsWith('BUY');
    const intent = isBuy ? 'OPEN_LONG' : 'OPEN_SHORT';
    const qty = lots * activeObj.lot_size;
    const params = new URLSearchParams({
      trading_symbol: activeObj.trading_symbol,
      transaction_type: isBuy ? 'BUY' : 'SELL',
      intent,
      quantity: String(qty),
      order_type: orderType,
      price: String(limitPrice || 0),
    });
    apiRequest(`/api/trading/order-preview?${params.toString()}`)
      .then(setPreview)
      .catch(() => {});
  }, [activeObj?.trading_symbol, actionType, lots, orderType, limitPrice]);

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
    try {
      await apiRequest('/api/trading/paper-account/reset', {
        method: 'POST',
        body: JSON.stringify({ starting_balance: resetBalance, slippage_bps: slippageBps, brokerage_per_order: 20 }),
      });
      setConfirmReset(false);
      setFeedback(`Virtual paper account reset to ₹${resetBalance.toLocaleString('en-IN')}.`);
      await load();
      await refreshCoreData();
    } catch (err: any) {
      setConfirmReset(false);
      setFeedback(`Reset failed: ${err.message}`);
    }
  };

  const maxLots = activeObj && preview?.max_qty ? Math.max(0, Math.floor(preview.max_qty / activeObj.lot_size)) : 20;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-terminal-fg flex items-center gap-2">
            <Wallet className="w-5 h-5 text-amber-500" /> Paper Trading Virtual Desk (Simulated)
          </h1>
          <p className="text-xs text-terminal-muted">
            Strictly isolated from real brokers. Simulates bid-ask spread, slippage, Indian STT/brokerage/GST, and SL/Target monitoring.
          </p>
        </div>
        <span className="px-3 py-1 rounded-full bg-amber-500/15 border border-amber-500/40 text-xs font-semibold text-amber-500">
          VIRTUAL FUNDS ONLY
        </span>
      </div>

      {user?.trading_mode === 'OBSERVATION' && (
        <div className="p-3 rounded-xl bg-amber-500/15 border border-amber-500/40 text-xs text-amber-400 flex flex-wrap items-center justify-between gap-2">
          <span>You are currently in Observation Mode, so order placement is disabled.</span>
          <button
            onClick={() => changeTradingMode('PAPER', false)}
            className="px-3 py-1 rounded bg-amber-500 text-slate-950 font-semibold"
          >
            Switch to Paper Trading Mode
          </button>
        </div>
      )}

      {acct && (
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3 text-xs">
          <div className="p-3.5 rounded-xl bg-terminal-surface border border-terminal-border">
            <div className="text-terminal-muted">Starting Capital</div>
            <div className="mt-1 text-base font-bold font-mono text-terminal-fg">₹{acct.starting_balance.toLocaleString('en-IN')}</div>
          </div>
          <div className="p-3.5 rounded-xl bg-terminal-surface border border-terminal-border">
            <div className="text-terminal-muted">Available Virtual Cash</div>
            <div className="mt-1 text-base font-bold font-mono text-emerald-500">₹{acct.available_balance.toLocaleString('en-IN')}</div>
          </div>
          <div className="p-3.5 rounded-xl bg-terminal-surface border border-terminal-border">
            <div className="text-terminal-muted">Used Margin</div>
            <div className="mt-1 text-base font-bold font-mono text-amber-500">₹{acct.used_margin.toLocaleString('en-IN')}</div>
          </div>
          <div className="p-3.5 rounded-xl bg-terminal-surface border border-terminal-border">
            <div className="text-terminal-muted">Realized Paper P&L</div>
            <div className={`mt-1 text-base font-bold font-mono ${acct.realized_pnl >= 0 ? 'text-emerald-500' : 'text-red-500'}`}>
              ₹{acct.realized_pnl.toLocaleString('en-IN')}
            </div>
          </div>
          <div className="p-3.5 rounded-xl bg-terminal-surface border border-terminal-border">
            <div className="text-terminal-muted">Simulated Charges</div>
            <div className="mt-1 text-base font-bold font-mono text-terminal-muted">₹{acct.total_charges.toLocaleString('en-IN')}</div>
          </div>
        </div>
      )}

      <div className="grid md:grid-cols-2 gap-4">
        <div className="p-4 rounded-xl bg-terminal-surface border border-terminal-border space-y-3 text-xs">
          <h3 className="text-sm font-semibold text-terminal-fg">Simulated Options Order Ticket</h3>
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
                  actionType === a.id ? `${a.color} text-white` : 'bg-terminal-bg border border-terminal-border text-terminal-muted'
                }`}
              >
                {a.label}
              </button>
            ))}
          </div>

          <div className="space-y-2.5">
            <div>
              <label className="text-terminal-muted block mb-1">Select Option Contract</label>
              <select
                value={activeObj?.trading_symbol || ''}
                onChange={(e) => setSelectedContract(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-terminal-bg border border-terminal-border text-terminal-fg font-mono"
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
                <label className="text-terminal-muted block mb-1">Lots ({activeObj?.lot_size || 75}/lot)</label>
                <input
                  type="number"
                  min={1}
                  value={lots}
                  onChange={(e) => {
                    const v = Math.max(1, Number(e.target.value));
                    setLots(maxLots > 0 ? Math.min(v, maxLots) : v);
                  }}
                  className="w-full px-3 py-2 rounded-lg bg-terminal-bg border border-terminal-border text-terminal-fg font-mono"
                />
              </div>
              <div>
                <label className="text-terminal-muted block mb-1">Order Type</label>
                <select value={orderType} onChange={(e) => setOrderType(e.target.value)} className="w-full px-3 py-2 rounded-lg bg-terminal-bg border border-terminal-border text-terminal-fg">
                  <option value="MARKET">MARKET</option>
                  <option value="LIMIT">LIMIT</option>
                </select>
              </div>
              <div>
                <label className="text-terminal-muted block mb-1">Limit Price</label>
                <input
                  type="number"
                  disabled={orderType === 'MARKET'}
                  value={limitPrice}
                  onChange={(e) => setLimitPrice(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-lg bg-terminal-bg border border-terminal-border text-terminal-fg font-mono disabled:opacity-40"
                />
              </div>
            </div>

            {preview && (
              <div className="flex flex-wrap justify-between gap-1 text-[11px] text-terminal-muted">
                <span>
                  Max allowed now: <strong className="text-terminal-fg">{preview.max_qty} qty</strong> (limit ₹
                  {Number(preview.max_capital_exposure).toLocaleString('en-IN')} exposure)
                </span>
                <span className="font-mono">Margin: ₹{Number(preview.margin_required).toLocaleString('en-IN')}</span>
              </div>
            )}

            {preview && !preview.within_limits && preview.blockers?.length > 0 && (
              <div className="p-2.5 rounded-lg bg-red-500/15 border border-red-500/40 text-[11px] text-red-400 space-y-1">
                {preview.blockers.map((b: string, idx: number) => (
                  <div key={idx}>{b}</div>
                ))}
              </div>
            )}

            <button
              onClick={submitPaperOrder}
              disabled={!preview?.within_limits}
              className="w-full py-2.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-bold disabled:opacity-40 disabled:cursor-not-allowed"
            >
              Execute Simulated {actionType} ({lots * (activeObj?.lot_size || 75)} qty)
            </button>
            {feedback && (
              <div className="p-2.5 rounded bg-terminal-bg border border-terminal-border text-terminal-fg">{feedback}</div>
            )}
          </div>
        </div>

        <div className="p-4 rounded-xl bg-terminal-surface border border-terminal-border space-y-3 text-xs">
          <h3 className="text-sm font-semibold text-terminal-fg">Virtual Account Configuration & Reset</h3>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-terminal-muted block mb-1">Virtual Starting Capital (₹)</label>
              <input
                type="number"
                value={resetBalance}
                onChange={(e) => setResetBalance(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-lg bg-terminal-bg border border-terminal-border text-terminal-fg font-mono"
              />
            </div>
            <div>
              <label className="text-terminal-muted block mb-1">Simulated Slippage (bps)</label>
              <input
                type="number"
                value={slippageBps}
                onChange={(e) => setSlippageBps(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-lg bg-terminal-bg border border-terminal-border text-terminal-fg font-mono"
              />
            </div>
          </div>
          <button
            onClick={() => setConfirmReset(true)}
            className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-semibold"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Reset Virtual Account
          </button>
          <p className="text-terminal-muted leading-relaxed">
            Note: Uncovered short option sales (Sell Call / Sell Put) are blocked by default in Risk Management unless explicitly enabled by you.
            Open paper positions count: <strong className="text-terminal-fg">{portfolioSummary?.open_positions?.length ?? 0}</strong>.
          </p>
        </div>
      </div>

      <ConfirmModal
        open={confirmReset}
        danger
        title="Confirm Paper Account Reset"
        description={`Reset virtual capital to ₹${resetBalance.toLocaleString('en-IN')}? Any open simulated paper positions will be closed.`}
        confirmLabel="Confirm Reset"
        onCancel={() => setConfirmReset(false)}
        onConfirm={resetAccount}
      />
    </div>
  );
};
