import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, ShieldCheck, X } from 'lucide-react';
import { apiRequest } from '../../services/api';
import { useAppStore } from '../../store/useAppStore';

export const OrderTicketModal: React.FC = () => {
  const { orderTicket, closeOrderTicket, quotes, user, tradingFunds, refreshCoreData } = useAppStore();
  const [instruments, setInstruments] = useState<any[]>([]);
  const [symbol, setSymbol] = useState('NIFTY 50');
  const [side, setSide] = useState<'BUY' | 'SELL'>('BUY');
  const [intent, setIntent] = useState<string>('OPEN_LONG');
  const [lots, setLots] = useState<number>(1);
  const [orderType, setOrderType] = useState<'MARKET' | 'LIMIT' | 'SL' | 'SL-M'>('MARKET');
  const [product, setProduct] = useState<'MIS' | 'NRML' | 'CNC'>('MIS');
  const [limitPrice, setLimitPrice] = useState<string>('');
  const [triggerPrice, setTriggerPrice] = useState<string>('');
  const [stopLoss, setStopLoss] = useState<string>('');
  const [targetPrice, setTargetPrice] = useState<string>('');
  const [reason, setReason] = useState<string>('Manual terminal order');
  const [preview, setPreview] = useState<any>(null);
  const [reviewStep, setReviewStep] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [resultMsg, setResultMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!orderTicket.open) return;
    setResultMsg(null);
    setReviewStep(false);
    const sym = orderTicket.symbol || 'NIFTY 50';
    const s = orderTicket.side || 'BUY';
    setSymbol(sym);
    setSide(s);
    setIntent(orderTicket.intent || (s === 'BUY' ? 'OPEN_LONG' : 'CLOSE_LONG'));
    setLots(1);
    setOrderType(orderTicket.price ? 'LIMIT' : 'MARKET');
    setLimitPrice(orderTicket.price ? String(orderTicket.price) : '');
    setTriggerPrice('');
    setStopLoss('');
    setTargetPrice('');
    apiRequest('/api/market/instruments?include_options=true').then(setInstruments).catch(() => {});
  }, [orderTicket]);

  const currentInst = instruments.find((i) => i.trading_symbol === symbol);
  const lotSize = currentInst?.lot_size || orderTicket.optionMeta?.lot_size || 1;
  const qty = Math.max(1, lots) * lotSize;
  const liveQuote = quotes[symbol];
  const mode = user?.trading_mode || 'PAPER';
  const isLive = mode === 'MANUAL_LIVE' || mode === 'AUTO_LIVE' || mode === 'LIVE';

  useEffect(() => {
    if (!orderTicket.open || !symbol) return;
    const p = new URLSearchParams({
      trading_symbol: symbol,
      transaction_type: side,
      quantity: String(qty),
      order_type: orderType,
      price: limitPrice || '0',
      product,
      intent,
    });
    apiRequest(`/api/trading/order-preview?${p.toString()}`).then(setPreview).catch(() => {});
  }, [orderTicket.open, symbol, side, qty, orderType, limitPrice, product, intent]);

  if (!orderTicket.open) return null;

  const submitOrder = async () => {
    setSubmitting(true);
    setResultMsg(null);
    try {
      const res = await apiRequest('/api/trading/orders', {
        method: 'POST',
        body: JSON.stringify({
          trading_symbol: symbol,
          transaction_type: side,
          quantity: qty,
          order_type: orderType,
          price: Number(limitPrice || 0),
          trigger_price: triggerPrice ? Number(triggerPrice) : null,
          product,
          intent,
          reason,
          confirm_live: isLive,
          stop_loss: stopLoss ? Number(stopLoss) : null,
          target_price: targetPrice ? Number(targetPrice) : null,
        }),
      });
      setResultMsg(`${res.status}: ${res.trading_symbol} (${res.filled_quantity}/${res.quantity})${res.rejection_reason ? ` — ${res.rejection_reason}` : ''}`);
      setReviewStep(false);
      await refreshCoreData();
    } catch (err: any) {
      setResultMsg(`Error: ${err.message}`);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 overflow-y-auto">
      <div className="w-full max-w-xl rounded-2xl bg-terminal-surface border border-terminal-border shadow-2xl overflow-hidden text-xs">
        <div
          className={`px-5 py-3.5 border-b border-terminal-border flex items-center justify-between ${
            side === 'BUY' ? 'bg-emerald-950/40' : 'bg-red-950/40'
          }`}
        >
          <div>
            <div className="text-sm font-bold text-terminal-fg flex items-center gap-2">
              <span>{side} Order Ticket</span>
              <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${isLive ? 'bg-red-600 text-white' : 'bg-amber-500/20 text-amber-400'}`}>
                {mode}
              </span>
            </div>
            <div className="text-[11px] text-terminal-muted mt-0.5">
              {symbol} · {currentInst?.exchange || orderTicket.optionMeta?.exchange || 'NSE/NFO'} · Lot {lotSize}
            </div>
          </div>
          <button onClick={closeOrderTicket} className="text-terminal-muted hover:text-terminal-fg">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-3 max-h-[78vh] overflow-y-auto">
          {/* Option Meta & Depth Strip */}
          {(orderTicket.optionMeta || liveQuote) && (
            <div className="grid grid-cols-3 sm:grid-cols-5 gap-2 p-2.5 rounded-xl bg-terminal-bg border border-terminal-border font-mono text-[11px]">
              <div>
                <div className="text-terminal-muted text-[10px]">LTP</div>
                <div className="font-bold text-terminal-fg">₹{orderTicket.optionMeta?.ltp ?? liveQuote?.ltp ?? preview?.ltp ?? '-'}</div>
              </div>
              <div>
                <div className="text-terminal-muted text-[10px]">Bid / Ask</div>
                <div className="text-terminal-fg">
                  {orderTicket.optionMeta?.bid_price ?? liveQuote?.bid_price ?? '-'} / {orderTicket.optionMeta?.ask_price ?? liveQuote?.ask_price ?? '-'}
                </div>
              </div>
              <div>
                <div className="text-terminal-muted text-[10px]">OI</div>
                <div className="text-terminal-fg">{(orderTicket.optionMeta?.oi ?? liveQuote?.open_interest ?? 0).toLocaleString('en-IN')}</div>
              </div>
              <div>
                <div className="text-terminal-muted text-[10px]">Volume</div>
                <div className="text-terminal-fg">{(orderTicket.optionMeta?.volume ?? liveQuote?.volume ?? 0).toLocaleString('en-IN')}</div>
              </div>
              <div>
                <div className="text-terminal-muted text-[10px]">Lot Size</div>
                <div className="text-terminal-fg">{lotSize}</div>
              </div>
            </div>
          )}

          {/* Side + Intent */}
          <div className="grid grid-cols-2 gap-2">
            <button
              onClick={() => {
                setSide('BUY');
                setIntent('OPEN_LONG');
              }}
              className={`py-2 rounded-lg font-bold ${side === 'BUY' ? 'bg-emerald-600 text-white' : 'bg-terminal-bg border border-terminal-border text-terminal-muted'}`}
            >
              BUY
            </button>
            <button
              onClick={() => {
                setSide('SELL');
                setIntent('CLOSE_LONG');
              }}
              className={`py-2 rounded-lg font-bold ${side === 'SELL' ? 'bg-red-600 text-white' : 'bg-terminal-bg border border-terminal-border text-terminal-muted'}`}
            >
              SELL
            </button>
          </div>

          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label className="text-terminal-muted block mb-1">Symbol</label>
              <select
                value={symbol}
                onChange={(e) => {
                  setSymbol(e.target.value);
                  setLots(1);
                }}
                className="w-full px-3 py-2 rounded-lg bg-terminal-bg border border-terminal-border text-terminal-fg font-mono"
              >
                {!currentInst && <option value={symbol}>{symbol}</option>}
                {instruments.slice(0, 140).map((i) => (
                  <option key={i.trading_symbol} value={i.trading_symbol}>
                    {i.trading_symbol} ({i.exchange})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-terminal-muted block mb-1">Transaction Intent</label>
              <select value={intent} onChange={(e) => setIntent(e.target.value)} className="w-full px-3 py-2 rounded-lg bg-terminal-bg border border-terminal-border text-terminal-fg">
                <option value="OPEN_LONG">Open Long (Buy to Open)</option>
                <option value="CLOSE_LONG">Close Long (Sell Existing)</option>
                <option value="OPEN_SHORT">Open Short (Sell to Open)</option>
                <option value="CLOSE_SHORT">Close Short (Buy to Cover)</option>
              </select>
            </div>

            <div>
              <label className="text-terminal-muted block mb-1">
                Lots (Actual Qty: <strong className="text-terminal-fg">{qty}</strong>)
              </label>
              <input
                type="number"
                min={1}
                value={lots}
                onChange={(e) => setLots(Math.max(1, Number(e.target.value)))}
                className="w-full px-3 py-2 rounded-lg bg-terminal-bg border border-terminal-border text-terminal-fg font-mono"
              />
            </div>

            <div>
              <label className="text-terminal-muted block mb-1">Order Type / Product</label>
              <div className="grid grid-cols-2 gap-2">
                <select value={orderType} onChange={(e) => setOrderType(e.target.value as any)} className="px-2 py-2 rounded-lg bg-terminal-bg border border-terminal-border text-terminal-fg">
                  <option value="MARKET">MARKET</option>
                  <option value="LIMIT">LIMIT</option>
                  <option value="SL">SL</option>
                  <option value="SL-M">SL-M</option>
                </select>
                <select value={product} onChange={(e) => setProduct(e.target.value as any)} className="px-2 py-2 rounded-lg bg-terminal-bg border border-terminal-border text-terminal-fg">
                  <option value="MIS">MIS (Intraday)</option>
                  <option value="NRML">NRML (F&O)</option>
                  <option value="CNC">CNC (Delivery)</option>
                </select>
              </div>
            </div>

            {(orderType === 'LIMIT' || orderType === 'SL') && (
              <div>
                <label className="text-terminal-muted block mb-1">Limit Price (₹)</label>
                <input type="number" step="0.05" value={limitPrice} onChange={(e) => setLimitPrice(e.target.value)} className="w-full px-3 py-2 rounded-lg bg-terminal-bg border border-terminal-border text-terminal-fg font-mono" />
              </div>
            )}
            {(orderType === 'SL' || orderType === 'SL-M') && (
              <div>
                <label className="text-terminal-muted block mb-1">Trigger Price (₹)</label>
                <input type="number" step="0.05" value={triggerPrice} onChange={(e) => setTriggerPrice(e.target.value)} className="w-full px-3 py-2 rounded-lg bg-terminal-bg border border-terminal-border text-terminal-fg font-mono" />
              </div>
            )}

            <div>
              <label className="text-terminal-muted block mb-1">Stop-Loss (Optional ₹)</label>
              <input type="number" step="0.05" value={stopLoss} onChange={(e) => setStopLoss(e.target.value)} placeholder="Auto from Risk Config" className="w-full px-3 py-2 rounded-lg bg-terminal-bg border border-terminal-border text-terminal-fg font-mono" />
            </div>
            <div>
              <label className="text-terminal-muted block mb-1">Target (Optional ₹)</label>
              <input type="number" step="0.05" value={targetPrice} onChange={(e) => setTargetPrice(e.target.value)} placeholder="Auto from Risk Config" className="w-full px-3 py-2 rounded-lg bg-terminal-bg border border-terminal-border text-terminal-fg font-mono" />
            </div>
          </div>

          <div>
            <label className="text-terminal-muted block mb-1">Trade Reason / Journal Note</label>
            <input value={reason} onChange={(e) => setReason(e.target.value)} className="w-full px-3 py-2 rounded-lg bg-terminal-bg border border-terminal-border text-terminal-fg" />
          </div>

          {/* Estimates & Margins */}
          {preview && (
            <div className="p-3 rounded-xl bg-terminal-bg border border-terminal-border grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono text-[11px]">
              <div>
                <div className="text-terminal-muted text-[10px]">Est. Value</div>
                <div className="font-bold text-terminal-fg">₹{Number(preview.estimated_value).toLocaleString('en-IN')}</div>
              </div>
              <div>
                <div className="text-terminal-muted text-[10px]">Est. Charges</div>
                <div className="text-terminal-fg">₹{Number(preview.estimated_charges ?? 20).toLocaleString('en-IN')}</div>
              </div>
              <div>
                <div className="text-terminal-muted text-[10px]">Required Margin</div>
                <div className="font-bold text-amber-500">₹{Number(preview.margin_required).toLocaleString('en-IN')}</div>
              </div>
              <div>
                <div className="text-terminal-muted text-[10px]">Available Funds</div>
                <div className="text-emerald-500">₹{Number(tradingFunds?.available_margin ?? preview.available_funds ?? 0).toLocaleString('en-IN')}</div>
              </div>
              <div className="col-span-2 sm:col-span-4 text-[10px] text-terminal-muted pt-1 border-t border-terminal-border/60">
                Max allowed now: <strong className="text-terminal-fg">{preview.max_qty} qty</strong> (limit ₹
                {Number(preview.max_capital_exposure).toLocaleString('en-IN')} exposure)
              </div>
            </div>
          )}

          {preview && !preview.within_limits && preview.blockers?.length > 0 && (
            <div className="p-3 rounded-xl bg-red-500/15 border border-red-500/40 text-red-400 space-y-1">
              {preview.blockers.map((b: string, i: number) => (
                <div key={i} className="flex items-start gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span>{b}</span>
                </div>
              ))}
            </div>
          )}

          {reviewStep && (
            <div className="p-3 rounded-xl bg-amber-500/15 border border-amber-500/50 space-y-1.5 text-amber-300">
              <div className="font-bold flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4" /> Confirm {isLive ? 'REAL-MONEY LIVE' : 'Simulated'} Order Review
              </div>
              <div>
                {side} <strong>{qty}</strong> qty ({lots} lot) of <strong>{symbol}</strong> · {orderType} · {product} · Margin ₹
                {Number(preview?.margin_required || 0).toLocaleString('en-IN')}
              </div>
            </div>
          )}

          {resultMsg && (
            <div className="p-3 rounded-xl bg-blue-500/15 border border-blue-500/40 text-blue-300 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{resultMsg}</span>
            </div>
          )}
        </div>

        <div className="px-5 py-3 bg-terminal-card border-t border-terminal-border flex justify-end gap-2">
          <button onClick={closeOrderTicket} className="px-4 py-2 rounded-lg bg-terminal-bg border border-terminal-border text-terminal-fg">
            Close
          </button>
          {!reviewStep ? (
            <button
              onClick={() => (isLive ? setReviewStep(true) : submitOrder())}
              disabled={!preview?.within_limits || submitting}
              className={`px-4 py-2 rounded-lg text-white font-bold disabled:opacity-40 disabled:cursor-not-allowed ${
                side === 'BUY' ? 'bg-emerald-600 hover:bg-emerald-500' : 'bg-red-600 hover:bg-red-500'
              }`}
            >
              {isLive ? `Review LIVE ${side}` : `Submit ${side} (Paper)`}
            </button>
          ) : (
            <button
              onClick={submitOrder}
              disabled={submitting}
              className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-500 text-white font-bold"
            >
              {submitting ? 'Routing Order...' : `Confirm & Send LIVE ${side}`}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
