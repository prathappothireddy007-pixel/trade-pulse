import React, { useEffect, useState } from 'react';
import { RefreshCw, Wallet } from 'lucide-react';
import { apiRequest } from '../services/api';
import { useAppStore } from '../store/useAppStore';
import { ConfirmModal } from '../components/common/ConfirmModal';
import { compactInr, inr } from '../lib/format';
import {
  Badge,
  Button,
  Card,
  CardSkeleton,
  Input,
  PageHeader,
  SegmentedTabs,
  Select,
  StatTile,
  toast,
} from '../components/ui';

export const PaperTrading: React.FC = () => {
  const { refreshCoreData, portfolioSummary, user, changeTradingMode } = useAppStore();
  const [acct, setAcct] = useState<any>(null);
  const [loading, setLoading] = useState(true);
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
  const [submitting, setSubmitting] = useState(false);
  const [switchingMode, setSwitchingMode] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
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
    } finally {
      setLoading(false);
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
    setSubmitting(true);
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
      if (res.status === 'REJECTED') {
        toast.error(`Blocked by Risk Engine: ${res.rejection_reason}`);
      } else {
        toast.success(`Order ${res.status}: ${res.trading_symbol} (${res.filled_quantity} qty @ ${inr(res.average_fill_price || limitPrice)})`);
      }
      await load();
      await refreshCoreData();
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const resetAccount = async () => {
    try {
      await apiRequest('/api/trading/paper-account/reset', {
        method: 'POST',
        body: JSON.stringify({ starting_balance: resetBalance, slippage_bps: slippageBps, brokerage_per_order: 20 }),
      });
      setConfirmReset(false);
      toast.success(`Virtual paper account reset to ${inr(resetBalance)}.`);
      await load();
      await refreshCoreData();
    } catch (err: any) {
      setConfirmReset(false);
      toast.error(`Reset failed: ${err.message}`);
    }
  };

  const maxLots = activeObj && preview?.max_qty ? Math.max(0, Math.floor(preview.max_qty / activeObj.lot_size)) : 20;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Paper Trading Virtual Desk"
        icon={<Wallet className="w-5 h-5" />}
        subtitle="Isolated from real brokers. Simulates bid-ask spread, slippage, Indian STT/brokerage/GST, and SL/Target monitoring."
        actions={<Badge variant="warn">VIRTUAL FUNDS ONLY</Badge>}
      />

      {user?.trading_mode === 'OBSERVATION' && (
        <div className="p-3.5 rounded-xl bg-warn/15 border border-warn/40 text-xs text-warn flex flex-wrap items-center justify-between gap-2">
          <span>You are currently in Observation Mode, so order placement is disabled.</span>
          <Button
            size="sm"
            variant="primary"
            loading={switchingMode}
            onClick={async () => {
              setSwitchingMode(true);
              try {
                await changeTradingMode('PAPER', false);
                toast.success('Switched to Paper Trading Mode');
              } catch (err: any) {
                toast.error(err.message);
              } finally {
                setSwitchingMode(false);
              }
            }}
          >
            Switch to Paper Trading Mode
          </Button>
        </div>
      )}

      {loading && !acct ? (
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
          {Array.from({ length: 5 }).map((_, i) => <CardSkeleton key={i} />)}
        </div>
      ) : acct && (
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
          <StatTile label="Starting Capital" value={compactInr(acct.starting_balance)} />
          <StatTile label="Available Cash" value={compactInr(acct.available_balance)} accent="bull" />
          <StatTile label="Used Margin" value={compactInr(acct.used_margin)} />
          <StatTile
            label="Realized Paper P&L"
            value={inr(acct.realized_pnl)}
            accent={acct.realized_pnl >= 0 ? 'bull' : 'bear'}
          />
          <StatTile label="Simulated Charges" value={inr(acct.total_charges)} className="col-span-2 md:col-span-1" />
        </div>
      )}

      <div className="grid md:grid-cols-2 gap-4">
        <Card title="Simulated Options Order Ticket">
          <div className="space-y-3 text-xs">
            <SegmentedTabs
              layoutId="paper-option-action"
              fullWidth
              value={actionType}
              onChange={(v) => setActionType(v as any)}
              options={[
                { value: 'BUY_CE', label: 'Buy CE', tone: 'bull' },
                { value: 'BUY_PE', label: 'Buy PE', tone: 'bull' },
                { value: 'SELL_CE', label: 'Sell CE', tone: 'bear' },
                { value: 'SELL_PE', label: 'Sell PE', tone: 'bear' },
              ]}
            />

            <Select
              label="Select Option Contract"
              mono
              value={activeObj?.trading_symbol || ''}
              onChange={(e) => setSelectedContract(e.target.value)}
              options={filteredContracts.map((c) => ({
                value: c.trading_symbol,
                label: `${c.trading_symbol} (LTP ${inr(c.ltp)} · Lot ${c.lot_size})`,
              }))}
            />

            <div className="grid grid-cols-3 gap-2">
              <Input
                label={`Lots (${activeObj?.lot_size || 75}/lot)`}
                type="number"
                min={1}
                mono
                value={lots}
                onChange={(e) => {
                  const v = Math.max(1, Number(e.target.value));
                  setLots(maxLots > 0 ? Math.min(v, maxLots) : v);
                }}
              />
              <Select
                label="Order Type"
                value={orderType}
                onChange={(e) => setOrderType(e.target.value)}
                options={[
                  { value: 'MARKET', label: 'MARKET' },
                  { value: 'LIMIT', label: 'LIMIT' },
                ]}
              />
              <Input
                label="Limit Price"
                type="number"
                mono
                disabled={orderType === 'MARKET'}
                value={limitPrice}
                onChange={(e) => setLimitPrice(Number(e.target.value))}
              />
            </div>

            {preview && (
              <div className="p-2.5 rounded-xl bg-terminal-bg border border-terminal-border flex flex-wrap justify-between gap-2 text-2xs text-terminal-muted">
                <span>
                  Max allowed: <strong className="text-terminal-fg tp-num">{preview.max_qty} qty</strong> (cap {inr(preview.max_capital_exposure)})
                </span>
                <span className="tp-num">Margin: <strong className="text-terminal-fg">{inr(preview.margin_required)}</strong></span>
              </div>
            )}

            {preview && !preview.within_limits && preview.blockers?.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {preview.blockers.map((b: string, idx: number) => (
                  <Badge key={idx} variant="bear">{b}</Badge>
                ))}
              </div>
            )}

            <Button
              variant={actionType.startsWith('BUY') ? 'success' : 'danger'}
              size="lg"
              loading={submitting}
              disabled={!preview?.within_limits || submitting}
              onClick={submitPaperOrder}
              className="w-full"
            >
              Execute Simulated {actionType} ({lots * (activeObj?.lot_size || 75)} qty)
            </Button>
          </div>
        </Card>

        <Card title="Virtual Account Configuration & Reset">
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-2 gap-3">
              <Input
                label="Virtual Starting Capital (₹)"
                type="number"
                mono
                value={resetBalance}
                onChange={(e) => setResetBalance(Number(e.target.value))}
              />
              <Input
                label="Simulated Slippage (bps)"
                type="number"
                mono
                value={slippageBps}
                onChange={(e) => setSlippageBps(Number(e.target.value))}
              />
            </div>
            <Button variant="secondary" leftIcon={<RefreshCw className="w-3.5 h-3.5 text-warn" />} onClick={() => setConfirmReset(true)}>
              Reset Virtual Account
            </Button>
            <p className="text-terminal-muted leading-relaxed">
              Note: Uncovered short option sales (Sell Call / Sell Put) are blocked by default in Risk Management unless explicitly enabled. Open paper positions:{' '}
              <strong className="text-terminal-fg tp-num">{portfolioSummary?.open_positions?.length ?? 0}</strong>.
            </p>
          </div>
        </Card>
      </div>

      <ConfirmModal
        open={confirmReset}
        danger
        title="Confirm Paper Account Reset"
        description={`Reset virtual capital to ${inr(resetBalance)}? Any open simulated paper positions will be closed.`}
        confirmLabel="Confirm Reset"
        onCancel={() => setConfirmReset(false)}
        onConfirm={resetAccount}
      />
    </div>
  );
};
