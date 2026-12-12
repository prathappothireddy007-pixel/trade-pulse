import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Layers, RefreshCw, Sparkles } from 'lucide-react';
import { apiRequest } from '../services/api';
import { useAppStore } from '../store/useAppStore';
import { InfoTooltip } from '../components/ui/Tooltip';
import { cn } from '../lib/cn';
import { compactInr, inr } from '../lib/format';
import { Badge, Button, Card, CardSkeleton, EmptyState, PageHeader, SegmentedTabs, Select, TableSkeleton, toast } from '../components/ui';

export const OptionsChain: React.FC = () => {
  const { refreshCoreData, openOrderTicket } = useAppStore();
  const [underlying, setUnderlying] = useState('NIFTY 50');
  const [expiry, setExpiry] = useState<string>('');
  const [filterType, setFilterType] = useState('ALL');
  const [strikes, setStrikes] = useState(8);
  const [chain, setChain] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [payoff, setPayoff] = useState<any>(null);
  const [selectorRes, setSelectorRes] = useState<any>(null);
  const [refreshing, setRefreshing] = useState(false);
  const atmRowRef = useRef<HTMLTableRowElement | null>(null);

  const loadChain = async () => {
    setLoading(true);
    try {
      const url = `/api/options/chain?underlying=${encodeURIComponent(underlying)}&strikes=${strikes}&filter_type=${filterType}${
        expiry ? `&expiry=${expiry}` : ''
      }`;
      const res = await apiRequest(url);
      setChain(res);
      if (!expiry && res.selected_expiry) setExpiry(res.selected_expiry);

      const atmRow = (res.rows || []).find((r: any) => r.is_atm);
      if (atmRow?.ce) {
        const po = await apiRequest('/api/options/payoff', {
          method: 'POST',
          body: JSON.stringify({
            spot_price: res.spot_price,
            legs: [
              {
                option_type: 'CE',
                side: 'BUY',
                strike: atmRow.strike_price,
                premium: atmRow.ce.ltp,
                quantity: atmRow.ce.lot_size,
              },
            ],
          }),
        });
        setPayoff({ leg: `${atmRow.ce.trading_symbol} (1 Lot Buy)`, ...po });
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadChain().catch(() => {});
  }, [underlying, expiry, filterType, strikes]);

  useEffect(() => {
    if (atmRowRef.current) {
      atmRowRef.current.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }, [chain?.atm_strike, underlying]);

  const handleRefreshStrikes = async () => {
    setRefreshing(true);
    try {
      await apiRequest('/api/options/refresh-strikes', {
        method: 'POST',
        body: JSON.stringify({ underlying_symbol: underlying }),
      });
      await loadChain();
      toast.success(`Option strikes centered on live ${underlying} spot.`);
    } catch (err: any) {
      toast.error(err.message || 'Unable to refresh strikes.');
    } finally {
      setRefreshing(false);
    }
  };

  const testSmartSelector = async (optType: 'CE' | 'PE') => {
    try {
      const res = await apiRequest('/api/options/select-contract', {
        method: 'POST',
        body: JSON.stringify({
          underlying_symbol: underlying,
          option_type: optType,
          moneyness_pref: 'ATM',
          min_volume: 100,
          min_oi: 500,
        }),
      });
      setSelectorRes(res);
      toast.info(`Evaluated ${optType} contract eligibility.`);
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const quickBuyOption = async (leg: any) => {
    try {
      const res = await apiRequest('/api/trading/orders', {
        method: 'POST',
        body: JSON.stringify({
          trading_symbol: leg.trading_symbol,
          transaction_type: 'BUY',
          quantity: leg.lot_size,
          order_type: 'MARKET',
          intent: 'OPEN_LONG',
          reason: `Manual ${leg.option_type} option buy from Option Chain`,
        }),
      });
      toast.success(`${res.status}: ${res.trading_symbol} (${res.filled_quantity} qty)`);
      await refreshCoreData();
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const spot = Number(chain?.spot_price || 0);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Live Options Chain & Greeks"
        icon={<Layers className="w-5 h-5" />}
        subtitle="Theoretical Greeks computed via documented Black-Scholes-Merton model (r = 6.5%) when provider Greeks are absent."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <div className="w-40">
              <Select
                aria-label="Underlying"
                value={underlying}
                onChange={(e) => {
                  setUnderlying(e.target.value);
                  setExpiry('');
                }}
                options={[
                  { value: 'NIFTY 50', label: 'NIFTY 50 (NSE)' },
                  { value: 'BANKNIFTY', label: 'BANKNIFTY (NSE)' },
                  { value: 'FINNIFTY', label: 'FINNIFTY (NSE)' },
                  { value: 'SENSEX', label: 'SENSEX (BSE)' },
                ]}
              />
            </div>

            <div className="w-36">
              <Select
                aria-label="Expiry Date"
                value={expiry}
                onChange={(e) => setExpiry(e.target.value)}
                options={(chain?.available_expiries || []).map((e: string) => ({
                  value: e,
                  label: e,
                }))}
              />
            </div>

            <SegmentedTabs
              layoutId="options-moneyness-tabs"
              value={filterType}
              onChange={setFilterType}
              options={[
                { value: 'ALL', label: 'All' },
                { value: 'ATM', label: 'ATM' },
                { value: 'ITM', label: 'ITM' },
                { value: 'OTM', label: 'OTM' },
              ]}
            />

            <div className="w-28">
              <Select
                aria-label="Strike count"
                value={String(strikes)}
                onChange={(e) => setStrikes(Number(e.target.value))}
                options={[
                  { value: '5', label: '±5 Strikes' },
                  { value: '8', label: '±8 Strikes' },
                  { value: '12', label: '±12 Strikes' },
                ]}
              />
            </div>

            <Button
              variant="primary"
              size="md"
              loading={refreshing}
              leftIcon={<RefreshCw className="w-3.5 h-3.5" />}
              onClick={handleRefreshStrikes}
            >
              Refresh strikes
            </Button>
          </div>
        }
      />

      {loading && !chain ? (
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
          {Array.from({ length: 5 }).map((_, i) => <CardSkeleton key={i} />)}
        </div>
      ) : chain && (
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3 text-xs">
          <Card padding="sm">
            <div className="tp-label">Spot Price</div>
            <div className="tp-num text-lg font-bold text-terminal-fg mt-1">{inr(chain.spot_price)}</div>
          </Card>
          <Card padding="sm">
            <div className="tp-label">ATM Strike</div>
            <div className="tp-num text-lg font-bold text-warn mt-1">{chain.atm_strike}</div>
          </Card>
          <Card padding="sm">
            <div className="tp-label inline-flex items-center gap-1">
              PCR (OI) <InfoTooltip text={chain.pcr_methodology} />
            </div>
            <div className="tp-num text-lg font-bold text-accent mt-1">{chain.pcr_oi ?? '-'}</div>
          </Card>
          <Card padding="sm">
            <div className="tp-label">Total Call OI</div>
            <div className="tp-num text-lg font-bold text-bear mt-1">
              {Number(chain.total_ce_oi || 0).toLocaleString('en-IN')}
            </div>
          </Card>
          <Card padding="sm" className="col-span-2 md:col-span-1">
            <div className="tp-label">Total Put OI</div>
            <div className="tp-num text-lg font-bold text-bull mt-1">
              {Number(chain.total_pe_oi || 0).toLocaleString('en-IN')}
            </div>
          </Card>
        </div>
      )}

      {chain?.strikes_are_stale && chain?.note && (
        <div className="p-3.5 rounded-xl bg-warn/15 border border-warn/40 text-xs text-warn flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{chain.note}</span>
          </div>
          <Button variant="primary" size="sm" onClick={handleRefreshStrikes}>
            Refresh strikes
          </Button>
        </div>
      )}

      {/* Calls | Strike | Puts Split Chain */}
      <Card padding="none" className="overflow-hidden">
        {loading && !chain ? (
          <TableSkeleton rows={8} cols={7} />
        ) : (chain?.rows || []).length === 0 ? (
          <EmptyState
            icon={<Layers className="w-5 h-5" />}
            title="No option strikes returned"
            description="Try expanding the strike range or refreshing strikes around live spot."
            action={
              <Button size="sm" variant="primary" onClick={handleRefreshStrikes}>
                Refresh strikes
              </Button>
            }
          />
        ) : (
          <div className="max-h-[540px] overflow-auto">
            <table className="w-full text-2xs text-center tp-num border-collapse">
              <thead className="sticky top-0 z-10 bg-terminal-card/95 backdrop-blur-sm text-terminal-muted border-b border-terminal-border whitespace-nowrap">
                <tr>
                  <th colSpan={7} className="hidden md:table-cell py-2 text-bull border-r border-terminal-border">
                    CALLS (CE)
                  </th>
                  <th colSpan={4} className="md:hidden py-2 text-bull border-r border-terminal-border">
                    CALLS
                  </th>
                  <th className="py-2 text-warn border-r border-terminal-border">STRIKE</th>
                  <th colSpan={7} className="hidden md:table-cell py-2 text-bear">
                    PUTS (PE)
                  </th>
                  <th colSpan={4} className="md:hidden py-2 text-bear">
                    PUTS
                  </th>
                </tr>
                <tr className="border-b border-terminal-border">
                  <th className="px-2 py-2">Ticket</th>
                  <th className="px-2 py-2">OI</th>
                  <th className="px-2 py-2">Vol</th>
                  <th className="hidden md:table-cell px-2 py-2">IV%</th>
                  <th className="hidden md:table-cell px-2 py-2">Delta</th>
                  <th className="hidden md:table-cell px-2 py-2">Theta</th>
                  <th className="px-2 py-2 border-r border-terminal-border">LTP</th>
                  <th className="px-3 py-2 border-r border-terminal-border text-terminal-fg">Strike</th>
                  <th className="px-2 py-2">LTP</th>
                  <th className="hidden md:table-cell px-2 py-2">Theta</th>
                  <th className="hidden md:table-cell px-2 py-2">Delta</th>
                  <th className="hidden md:table-cell px-2 py-2">IV%</th>
                  <th className="px-2 py-2">Vol</th>
                  <th className="px-2 py-2">OI</th>
                  <th className="px-2 py-2">Ticket</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-terminal-border/60">
                {(chain?.rows || []).map((row: any) => {
                  const ceItm = spot > 0 && row.strike_price < spot;
                  const peItm = spot > 0 && row.strike_price > spot;
                  return (
                    <tr
                      key={row.strike_price}
                      ref={row.is_atm ? atmRowRef : undefined}
                      className={cn(
                        'transition-colors hover:bg-terminal-card/70',
                        row.is_atm && 'bg-warn/15 ring-1 ring-inset ring-warn/40'
                      )}
                    >
                      <td className={cn('px-2 py-2 whitespace-nowrap', ceItm && 'bg-bull/5')}>
                        {row.ce && (
                          <div className="inline-flex gap-1">
                            <button
                              type="button"
                              onClick={() => openOrderTicket({ symbol: row.ce.trading_symbol, side: 'BUY', intent: 'OPEN_LONG', optionMeta: row.ce })}
                              className="px-2 py-0.5 rounded bg-bull hover:brightness-110 text-white font-sans font-semibold cursor-pointer"
                            >
                              Buy CE
                            </button>
                            <button
                              type="button"
                              onClick={() => openOrderTicket({ symbol: row.ce.trading_symbol, side: 'SELL', intent: 'OPEN_SHORT', optionMeta: row.ce })}
                              className="hidden sm:inline-block px-2 py-0.5 rounded bg-bear/85 hover:bg-bear text-white font-sans font-semibold cursor-pointer"
                              title="Open Short CE (uncovered selling disabled by default)"
                            >
                              Sell CE
                            </button>
                          </div>
                        )}
                      </td>
                      <td className={cn('px-2 py-2 text-terminal-muted', ceItm && 'bg-bull/5')}>{row.ce ? `${(row.ce.oi / 1000).toFixed(0)}k` : '-'}</td>
                      <td className={cn('px-2 py-2 text-terminal-muted', ceItm && 'bg-bull/5')}>{row.ce ? `${(row.ce.volume / 1000).toFixed(0)}k` : '-'}</td>
                      <td className={cn('hidden md:table-cell px-2 py-2 text-terminal-muted', ceItm && 'bg-bull/5')}>{row.ce?.iv_pct ?? '-'}</td>
                      <td className={cn('hidden md:table-cell px-2 py-2 text-accent font-semibold', ceItm && 'bg-bull/5')}>{row.ce?.delta ?? '-'}</td>
                      <td className={cn('hidden md:table-cell px-2 py-2 text-bear/90', ceItm && 'bg-bull/5')}>{row.ce?.theta ?? '-'}</td>
                      <td className={cn('px-2 py-2 font-bold text-bull border-r border-terminal-border', ceItm && 'bg-bull/5')}>
                        {row.ce ? (
                          <button
                            type="button"
                            onClick={() => quickBuyOption(row.ce)}
                            title="Quick buy 1 lot CE"
                            className="hover:underline cursor-pointer"
                          >
                            {inr(row.ce.ltp)}
                          </button>
                        ) : '-'}
                      </td>

                      <td className="px-3 py-2 font-bold text-terminal-fg border-r border-terminal-border whitespace-nowrap">
                        {row.strike_price}
                        {row.is_atm && <Badge variant="warn" className="ml-1.5">ATM</Badge>}
                      </td>

                      <td className={cn('px-2 py-2 font-bold text-bear', peItm && 'bg-bear/5')}>
                        {row.pe ? (
                          <button
                            type="button"
                            onClick={() => quickBuyOption(row.pe)}
                            title="Quick buy 1 lot PE"
                            className="hover:underline cursor-pointer"
                          >
                            {inr(row.pe.ltp)}
                          </button>
                        ) : '-'}
                      </td>
                      <td className={cn('hidden md:table-cell px-2 py-2 text-bear/90', peItm && 'bg-bear/5')}>{row.pe?.theta ?? '-'}</td>
                      <td className={cn('hidden md:table-cell px-2 py-2 text-accent font-semibold', peItm && 'bg-bear/5')}>{row.pe?.delta ?? '-'}</td>
                      <td className={cn('hidden md:table-cell px-2 py-2 text-terminal-muted', peItm && 'bg-bear/5')}>{row.pe?.iv_pct ?? '-'}</td>
                      <td className={cn('px-2 py-2 text-terminal-muted', peItm && 'bg-bear/5')}>{row.pe ? `${(row.pe.volume / 1000).toFixed(0)}k` : '-'}</td>
                      <td className={cn('px-2 py-2 text-terminal-muted', peItm && 'bg-bear/5')}>{row.pe ? `${(row.pe.oi / 1000).toFixed(0)}k` : '-'}</td>
                      <td className={cn('px-2 py-2 whitespace-nowrap', peItm && 'bg-bear/5')}>
                        {row.pe && (
                          <div className="inline-flex gap-1">
                            <button
                              type="button"
                              onClick={() => openOrderTicket({ symbol: row.pe.trading_symbol, side: 'BUY', intent: 'OPEN_LONG', optionMeta: row.pe })}
                              className="px-2 py-0.5 rounded bg-bull hover:brightness-110 text-white font-sans font-semibold cursor-pointer"
                            >
                              Buy PE
                            </button>
                            <button
                              type="button"
                              onClick={() => openOrderTicket({ symbol: row.pe.trading_symbol, side: 'SELL', intent: 'OPEN_SHORT', optionMeta: row.pe })}
                              className="hidden sm:inline-block px-2 py-0.5 rounded bg-bear/85 hover:bg-bear text-white font-sans font-semibold cursor-pointer"
                              title="Open Short PE (uncovered selling disabled by default)"
                            >
                              Sell PE
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <div className="grid md:grid-cols-2 gap-4">
        <Card
          title="Smart Contract Selector"
          icon={<Sparkles className="w-4 h-4 text-warn" />}
          actions={
            <div className="flex gap-2">
              <Button size="sm" variant="success" onClick={() => testSmartSelector('CE')}>
                Select Best CE
              </Button>
              <Button size="sm" variant="danger" onClick={() => testSmartSelector('PE')}>
                Select Best PE
              </Button>
            </div>
          }
        >
          {selectorRes ? (
            <div className="p-3 rounded-xl bg-terminal-bg border border-terminal-border space-y-1 text-xs">
              <div className="font-semibold text-bull">{selectorRes.reason}</div>
              {selectorRes.rejected?.length > 0 && (
                <div className="text-terminal-muted mt-1">
                  Rejected {selectorRes.rejected.length} contracts (e.g. {selectorRes.rejected[0].trading_symbol}:{' '}
                  {selectorRes.rejected[0].reasons.join(', ')})
                </div>
              )}
            </div>
          ) : (
            <p className="text-xs text-terminal-muted">
              Click above to validate option liquidity, bid-ask spread, open interest, and expiry rules against the instrument master.
            </p>
          )}
        </Card>

        <Card title={`Payoff Analysis (${payoff?.leg || 'ATM Call'})`}>
          {payoff ? (
            <div className="space-y-3 text-xs">
              <div className="flex flex-wrap gap-4 tp-num">
                <span>Max Loss: <strong className="text-bear">{compactInr(payoff.max_loss)}</strong></span>
                <span>Sim Max Profit (+8%): <strong className="text-bull">{compactInr(payoff.max_profit)}</strong></span>
                <span>Breakeven: <strong className="text-warn">{payoff.breakevens.join(', ') || '-'}</strong></span>
              </div>
              <div className="h-24 flex items-end gap-0.5 pt-2">
                {payoff.points.map((pt: any, i: number) => {
                  const maxAbs = Math.max(1, ...payoff.points.map((p: any) => Math.abs(p.pnl)));
                  const hPct = Math.max(6, Math.round((Math.abs(pt.pnl) / maxAbs) * 100));
                  return (
                    <div
                      key={i}
                      title={`Spot ${pt.spot}: ${inr(pt.pnl)}`}
                      className={cn('flex-1 rounded-t', pt.pnl >= 0 ? 'bg-bull/75' : 'bg-bear/75')}
                      style={{ height: `${hPct}%` }}
                    />
                  );
                })}
              </div>
            </div>
          ) : (
            <EmptyState
              icon={<Layers className="w-5 h-5" />}
              title="Payoff preview ready"
              description="Select an underlying with active ATM contracts to render payoff bars."
            />
          )}
        </Card>
      </div>
    </div>
  );
};
