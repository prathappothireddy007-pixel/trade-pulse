import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, ShieldCheck, X } from 'lucide-react';
import { apiRequest } from '../../services/api';
import { useAppStore } from '../../store/useAppStore';
import { cn } from '../../lib/cn';
import { inr } from '../../lib/format';
import { Badge, Button, Input, SegmentedTabs, Select, toast } from '../ui';

export const OrderTicketModal: React.FC = () => {
  const { orderTicket, closeOrderTicket, quotes, user, tradingFunds, refreshCoreData, setLastFilledPositionId } = useAppStore();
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

  useEffect(() => {
    if (!orderTicket.open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeOrderTicket();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [orderTicket.open, closeOrderTicket]);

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
      const msg = `${res.status}: ${res.trading_symbol} (${res.filled_quantity}/${res.quantity})${res.rejection_reason ? ` — ${res.rejection_reason}` : ''}`;
      setResultMsg(msg);
      if (res.status === 'REJECTED') toast.error(msg);
      else toast.success(msg);
      setReviewStep(false);
      await refreshCoreData();
      const updated = useAppStore.getState().portfolioSummary?.open_positions || [];
      const matched = updated.find((p: any) => p.trading_symbol === res.trading_symbol);
      if (matched?.id) {
        setLastFilledPositionId(matched.id);
        setTimeout(() => setLastFilledPositionId(null), 2600);
      }
    } catch (err: any) {
      setResultMsg(`Error: ${err.message}`);
      toast.error(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 overflow-y-auto" role="dialog" aria-modal="true">
      <div className="w-full max-w-xl rounded-2xl bg-terminal-surface border border-terminal-border-hi shadow-card-hover overflow-hidden text-xs">
        <div
          className={cn(
            'px-5 py-3.5 border-b border-terminal-border flex items-center justify-between',
            side === 'BUY' ? 'bg-bull/15' : 'bg-bear/15'
          )}
        >
          <div>
            <div className="font-display text-sm font-bold text-terminal-fg flex items-center gap-2">
              <span>{side} Order Ticket</span>
              <Badge variant={isLive ? 'bear' : 'warn'}>{mode}</Badge>
            </div>
            <div className="text-2xs text-terminal-muted mt-0.5 tp-num">
              {symbol} · {currentInst?.exchange || orderTicket.optionMeta?.exchange || 'NSE/NFO'} · Lot {lotSize}
            </div>
          </div>
          <button
            type="button"
            aria-label="Close order ticket"
            onClick={closeOrderTicket}
            className="p-1.5 rounded-lg bg-terminal-card border border-terminal-border text-terminal-muted hover:text-terminal-fg cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-3 max-h-[78vh] overflow-y-auto">
          {(orderTicket.optionMeta || liveQuote) && (
            <div className="grid grid-cols-3 sm:grid-cols-5 gap-2 p-2.5 rounded-xl bg-terminal-bg border border-terminal-border tp-num text-2xs">
              <div>
                <div className="text-terminal-muted">LTP</div>
                <div className="font-bold text-terminal-fg">
                  {inr(orderTicket.optionMeta?.ltp ?? liveQuote?.ltp ?? preview?.ltp ?? 0)}
                </div>
              </div>
              <div>
                <div className="text-terminal-muted">Bid / Ask</div>
                <div className="text-terminal-fg">
                  {orderTicket.optionMeta?.bid_price ?? liveQuote?.bid_price ?? '-'} / {orderTicket.optionMeta?.ask_price ?? liveQuote?.ask_price ?? '-'}
                </div>
              </div>
              <div>
                <div className="text-terminal-muted">OI</div>
                <div className="text-terminal-fg">{(orderTicket.optionMeta?.oi ?? liveQuote?.open_interest ?? 0).toLocaleString('en-IN')}</div>
              </div>
              <div>
                <div className="text-terminal-muted">Volume</div>
                <div className="text-terminal-fg">{(orderTicket.optionMeta?.volume ?? liveQuote?.volume ?? 0).toLocaleString('en-IN')}</div>
              </div>
              <div>
                <div className="text-terminal-muted">Lot Size</div>
                <div className="text-terminal-fg">{lotSize}</div>
              </div>
            </div>
          )}

          <SegmentedTabs
            layoutId="modal-order-side"
            fullWidth
            size="md"
            value={side}
            onChange={(v) => {
              const next = v as 'BUY' | 'SELL';
              setSide(next);
              setIntent(next === 'BUY' ? 'OPEN_LONG' : 'CLOSE_LONG');
            }}
            options={[
              { value: 'BUY', label: 'BUY', tone: 'bull' },
              { value: 'SELL', label: 'SELL', tone: 'bear' },
            ]}
          />

          <div className="grid sm:grid-cols-2 gap-3">
            <Select
              label="Symbol"
              mono
              value={symbol}
              onChange={(e) => {
                setSymbol(e.target.value);
                setLots(1);
              }}
            >
              {!currentInst && <option value={symbol}>{symbol}</option>}
              {instruments.slice(0, 140).map((i) => (
                <option key={i.trading_symbol} value={i.trading_symbol}>
                  {i.trading_symbol} ({i.exchange})
                </option>
              ))}
            </Select>

            <Select
              label="Transaction Intent"
              value={intent}
              onChange={(e) => setIntent(e.target.value)}
              options={[
                { value: 'OPEN_LONG', label: 'Open Long (Buy to Open)' },
                { value: 'CLOSE_LONG', label: 'Close Long (Sell Existing)' },
                { value: 'OPEN_SHORT', label: 'Open Short (Sell to Open)' },
                { value: 'CLOSE_SHORT', label: 'Close Short (Buy to Cover)' },
              ]}
            />

            <Input
              label={`Lots (Actual Qty: ${qty})`}
              type="number"
              min={1}
              mono
              value={lots}
              onChange={(e) => setLots(Math.max(1, Number(e.target.value)))}
            />

            <div>
              <label className="tp-label block mb-1.5">Order Type / Product</label>
              <div className="grid grid-cols-2 gap-2">
                <Select
                  value={orderType}
                  onChange={(e) => setOrderType(e.target.value as any)}
                  options={[
                    { value: 'MARKET', label: 'MARKET' },
                    { value: 'LIMIT', label: 'LIMIT' },
                    { value: 'SL', label: 'SL' },
                    { value: 'SL-M', label: 'SL-M' },
                  ]}
                />
                <Select
                  value={product}
                  onChange={(e) => setProduct(e.target.value as any)}
                  options={[
                    { value: 'MIS', label: 'MIS (Intraday)' },
                    { value: 'NRML', label: 'NRML (F&O)' },
                    { value: 'CNC', label: 'CNC (Delivery)' },
                  ]}
                />
              </div>
            </div>

            {(orderType === 'LIMIT' || orderType === 'SL') && (
              <Input label="Limit Price (₹)" type="number" step="0.05" mono value={limitPrice} onChange={(e) => setLimitPrice(e.target.value)} />
            )}
            {(orderType === 'SL' || orderType === 'SL-M') && (
              <Input label="Trigger Price (₹)" type="number" step="0.05" mono value={triggerPrice} onChange={(e) => setTriggerPrice(e.target.value)} />
            )}

            <Input label="Stop-Loss (Optional ₹)" type="number" step="0.05" mono value={stopLoss} onChange={(e) => setStopLoss(e.target.value)} placeholder="Auto from Risk Config" />
            <Input label="Target (Optional ₹)" type="number" step="0.05" mono value={targetPrice} onChange={(e) => setTargetPrice(e.target.value)} placeholder="Auto from Risk Config" />
          </div>

          <Input label="Trade Reason / Journal Note" value={reason} onChange={(e) => setReason(e.target.value)} />

          {preview && (
            <div className="p-3 rounded-xl bg-terminal-bg border border-terminal-border grid grid-cols-2 sm:grid-cols-4 gap-2 tp-num text-2xs">
              <div>
                <div className="text-terminal-muted">Est. Value</div>
                <div className="font-bold text-terminal-fg">{inr(preview.estimated_value)}</div>
              </div>
              <div>
                <div className="text-terminal-muted">Est. Charges</div>
                <div className="text-terminal-fg">{inr(preview.estimated_charges ?? 20)}</div>
              </div>
              <div>
                <div className="text-terminal-muted">Required Margin</div>
                <div className="font-bold text-warn">{inr(preview.margin_required)}</div>
              </div>
              <div>
                <div className="text-terminal-muted">Available Funds</div>
                <div className="text-bull font-semibold">{inr(tradingFunds?.available_margin ?? preview.available_funds ?? 0)}</div>
              </div>
              <div className="col-span-2 sm:col-span-4 text-terminal-muted pt-1.5 border-t border-terminal-border/60">
                Max allowed now: <strong className="text-terminal-fg">{preview.max_qty} qty</strong> (limit {inr(preview.max_capital_exposure)} exposure)
              </div>
            </div>
          )}

          {preview && !preview.within_limits && preview.blockers?.length > 0 && (
            <div className="p-3 rounded-xl bg-bear/15 border border-bear/40 text-bear space-y-1">
              {preview.blockers.map((b: string, i: number) => (
                <div key={i} className="flex items-start gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span>{b}</span>
                </div>
              ))}
            </div>
          )}

          {reviewStep && (
            <div className="p-3 rounded-xl bg-warn/15 border border-warn/40 space-y-1.5 text-warn">
              <div className="font-bold flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4" /> Confirm {isLive ? 'REAL-MONEY LIVE' : 'Simulated'} Order Review
              </div>
              <div>
                {side} <strong>{qty}</strong> qty ({lots} lot) of <strong>{symbol}</strong> · {orderType} · {product} · Margin{' '}
                {inr(preview?.margin_required || 0)}
              </div>
            </div>
          )}

          {resultMsg && (
            <div className="p-3 rounded-xl bg-accent/15 border border-accent/40 text-accent flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{resultMsg}</span>
            </div>
          )}
        </div>

        <div className="px-5 py-3 bg-terminal-card border-t border-terminal-border flex justify-end gap-2">
          <Button variant="secondary" onClick={closeOrderTicket}>Close</Button>
          {!reviewStep ? (
            <Button
              variant={side === 'BUY' ? 'success' : 'danger'}
              loading={submitting}
              disabled={!preview?.within_limits || submitting}
              onClick={() => (isLive ? setReviewStep(true) : submitOrder())}
            >
              {isLive ? `Review LIVE ${side}` : `Submit ${side} (Paper)`}
            </Button>
          ) : (
            <Button variant="danger" loading={submitting} onClick={submitOrder}>
              {submitting ? 'Routing Order...' : `Confirm & Send LIVE ${side}`}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
};
