import React, { useEffect, useState } from 'react';
import { AlertTriangle, Layers, RefreshCw, Sparkles } from 'lucide-react';
import { apiRequest } from '../services/api';
import { useAppStore } from '../store/useAppStore';
import { InfoTooltip } from '../components/common/InfoTooltip';

export const OptionsChain: React.FC = () => {
  const { refreshCoreData, openOrderTicket } = useAppStore();
  const [underlying, setUnderlying] = useState('NIFTY 50');
  const [expiry, setExpiry] = useState<string>('');
  const [filterType, setFilterType] = useState('ALL');
  const [strikes, setStrikes] = useState(8);
  const [chain, setChain] = useState<any>(null);
  const [payoff, setPayoff] = useState<any>(null);
  const [selectorRes, setSelectorRes] = useState<any>(null);
  const [orderMsg, setOrderMsg] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const loadChain = async () => {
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
  };

  useEffect(() => {
    loadChain().catch(() => {});
  }, [underlying, expiry, filterType, strikes]);

  const handleRefreshStrikes = async () => {
    setRefreshing(true);
    try {
      await apiRequest('/api/options/refresh-strikes', {
        method: 'POST',
        body: JSON.stringify({ underlying_symbol: underlying }),
      });
      await loadChain();
      setOrderMsg(`Option strikes centered on live ${underlying} spot.`);
    } catch (err: any) {
      setOrderMsg(err.message);
    } finally {
      setRefreshing(false);
    }
  };

  const testSmartSelector = async (optType: 'CE' | 'PE') => {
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
      setOrderMsg(`${res.status}: ${res.trading_symbol} (${res.filled_quantity} qty)`);
      await refreshCoreData();
    } catch (err: any) {
      setOrderMsg(err.message);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-terminal-fg flex items-center gap-2">
            <Layers className="w-5 h-5 text-blue-500" /> Live Options Chain & Greeks Analysis
          </h1>
          <p className="text-xs text-terminal-muted">
            Theoretical Greeks computed via documented Black-Scholes-Merton model (r=6.5%) when provider Greeks are absent.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <select
            value={underlying}
            onChange={(e) => {
              setUnderlying(e.target.value);
              setExpiry('');
            }}
            className="px-3 py-1.5 rounded-lg bg-terminal-surface border border-terminal-border text-terminal-fg font-semibold"
          >
            <option value="NIFTY 50">NIFTY 50 (NSE)</option>
            <option value="BANKNIFTY">BANKNIFTY (NSE)</option>
            <option value="FINNIFTY">FINNIFTY (NSE)</option>
            <option value="SENSEX">SENSEX (BSE)</option>
          </select>

          <select
            value={expiry}
            onChange={(e) => setExpiry(e.target.value)}
            className="px-3 py-1.5 rounded-lg bg-terminal-surface border border-terminal-border text-terminal-fg"
          >
            {(chain?.available_expiries || []).map((e: string) => (
              <option key={e} value={e}>
                Expiry: {e}
              </option>
            ))}
          </select>

          <select
            value={filterType}
            onChange={(e) => setFilterType(e.target.value)}
            className="px-3 py-1.5 rounded-lg bg-terminal-surface border border-terminal-border text-terminal-fg"
          >
            <option value="ALL">All Strikes</option>
            <option value="ATM">ATM Only</option>
            <option value="ITM">ITM</option>
            <option value="OTM">OTM</option>
          </select>

          <select
            value={strikes}
            onChange={(e) => setStrikes(Number(e.target.value))}
            className="px-3 py-1.5 rounded-lg bg-terminal-surface border border-terminal-border text-terminal-fg"
          >
            <option value={5}>±5 Strikes</option>
            <option value={8}>±8 Strikes</option>
            <option value={12}>±12 Strikes</option>
          </select>

          <button
            onClick={handleRefreshStrikes}
            disabled={refreshing}
            className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-semibold disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} /> Refresh strikes
          </button>
        </div>
      </div>

      {chain && (
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3 text-xs">
          <div className="p-3 rounded-xl bg-terminal-surface border border-terminal-border">
            <div className="text-terminal-muted">Spot Price</div>
            <div className="text-base font-bold font-mono text-terminal-fg">₹{chain.spot_price?.toLocaleString('en-IN')}</div>
          </div>
          <div className="p-3 rounded-xl bg-terminal-surface border border-terminal-border">
            <div className="text-terminal-muted">ATM Strike</div>
            <div className="text-base font-bold font-mono text-amber-500">{chain.atm_strike}</div>
          </div>
          <div className="p-3 rounded-xl bg-terminal-surface border border-terminal-border">
            <div className="text-terminal-muted flex items-center">
              PCR (OI) <InfoTooltip text={chain.pcr_methodology} />
            </div>
            <div className="text-base font-bold font-mono text-blue-500">{chain.pcr_oi ?? '-'}</div>
          </div>
          <div className="p-3 rounded-xl bg-terminal-surface border border-terminal-border">
            <div className="text-terminal-muted">Total Call OI</div>
            <div className="text-base font-bold font-mono text-red-500">{chain.total_ce_oi?.toLocaleString('en-IN')}</div>
          </div>
          <div className="p-3 rounded-xl bg-terminal-surface border border-terminal-border">
            <div className="text-terminal-muted">Total Put OI</div>
            <div className="text-base font-bold font-mono text-emerald-500">{chain.total_pe_oi?.toLocaleString('en-IN')}</div>
          </div>
        </div>
      )}

      {chain?.strikes_are_stale && chain?.note && (
        <div className="p-3 rounded-xl bg-amber-500/15 border border-amber-500/40 text-xs text-amber-500 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{chain.note}</span>
          </div>
          <button
            onClick={handleRefreshStrikes}
            className="px-3 py-1 rounded bg-amber-500 text-slate-950 font-semibold"
          >
            Refresh strikes
          </button>
        </div>
      )}

      {orderMsg && <div className="p-2.5 rounded-lg bg-blue-500/15 border border-blue-500/40 text-xs text-blue-500">{orderMsg}</div>}

      <div className="rounded-xl bg-terminal-surface border border-terminal-border overflow-x-auto">
        <table className="w-full text-[11px] text-center font-mono">
          <thead className="bg-terminal-card text-terminal-muted border-b border-terminal-border whitespace-nowrap">
            <tr>
              <th colSpan={7} className="hidden md:table-cell py-2 text-emerald-500 border-r border-terminal-border">
                CALLS (CE)
              </th>
              <th colSpan={4} className="md:hidden py-2 text-emerald-500 border-r border-terminal-border">
                CALLS
              </th>
              <th className="py-2 text-amber-500 border-r border-terminal-border">STRIKE</th>
              <th colSpan={7} className="hidden md:table-cell py-2 text-red-500">
                PUTS (PE)
              </th>
              <th colSpan={4} className="md:hidden py-2 text-red-500">
                PUTS
              </th>
            </tr>
            <tr className="border-b border-terminal-border">
              <th className="px-2 py-2">Buy</th>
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
              <th className="px-2 py-2">Buy</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-terminal-border/50">
            {(chain?.rows || []).map((row: any) => (
              <tr key={row.strike_price} className={row.is_atm ? 'bg-amber-500/15' : 'hover:bg-terminal-card/50'}>
                <td className="px-2 py-2 whitespace-nowrap">
                  {row.ce && (
                    <div className="inline-flex gap-1">
                      <button
                        onClick={() => openOrderTicket({ symbol: row.ce.trading_symbol, side: 'BUY', intent: 'OPEN_LONG', optionMeta: row.ce })}
                        className="px-1.5 py-0.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[10px]"
                      >
                        Buy CE
                      </button>
                      <button
                        onClick={() => openOrderTicket({ symbol: row.ce.trading_symbol, side: 'SELL', intent: 'OPEN_SHORT', optionMeta: row.ce })}
                        className="hidden sm:inline-block px-1.5 py-0.5 rounded bg-red-600/80 hover:bg-red-500 text-white text-[10px]"
                        title="Open Short CE (uncovered selling disabled by default)"
                      >
                        Sell CE
                      </button>
                    </div>
                  )}
                </td>
                <td className="px-2 py-2 text-terminal-muted">{row.ce ? (row.ce.oi / 1000).toFixed(0) + 'k' : '-'}</td>
                <td className="px-2 py-2 text-terminal-muted">{row.ce ? (row.ce.volume / 1000).toFixed(0) + 'k' : '-'}</td>
                <td className="hidden md:table-cell px-2 py-2 text-terminal-muted">{row.ce?.iv_pct ?? '-'}</td>
                <td className="hidden md:table-cell px-2 py-2 text-blue-500">{row.ce?.delta ?? '-'}</td>
                <td className="hidden md:table-cell px-2 py-2 text-terminal-muted">{row.ce?.theta ?? '-'}</td>
                <td className="px-2 py-2 font-bold text-emerald-500 border-r border-terminal-border">
                  {row.ce ? `₹${row.ce.ltp}` : '-'}
                </td>

                <td className="px-3 py-2 font-bold text-terminal-fg border-r border-terminal-border">
                  {row.strike_price}
                  {row.is_atm && <span className="ml-1 text-[9px] text-amber-500">ATM</span>}
                </td>

                <td className="px-2 py-2 font-bold text-red-500">{row.pe ? `₹${row.pe.ltp}` : '-'}</td>
                <td className="hidden md:table-cell px-2 py-2 text-terminal-muted">{row.pe?.theta ?? '-'}</td>
                <td className="hidden md:table-cell px-2 py-2 text-blue-500">{row.pe?.delta ?? '-'}</td>
                <td className="hidden md:table-cell px-2 py-2 text-terminal-muted">{row.pe?.iv_pct ?? '-'}</td>
                <td className="px-2 py-2 text-terminal-muted">{row.pe ? (row.pe.volume / 1000).toFixed(0) + 'k' : '-'}</td>
                <td className="px-2 py-2 text-terminal-muted">{row.pe ? (row.pe.oi / 1000).toFixed(0) + 'k' : '-'}</td>
                <td className="px-2 py-2 whitespace-nowrap">
                  {row.pe && (
                    <div className="inline-flex gap-1">
                      <button
                        onClick={() => openOrderTicket({ symbol: row.pe.trading_symbol, side: 'BUY', intent: 'OPEN_LONG', optionMeta: row.pe })}
                        className="px-1.5 py-0.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[10px]"
                      >
                        Buy PE
                      </button>
                      <button
                        onClick={() => openOrderTicket({ symbol: row.pe.trading_symbol, side: 'SELL', intent: 'OPEN_SHORT', optionMeta: row.pe })}
                        className="hidden sm:inline-block px-1.5 py-0.5 rounded bg-red-600/80 hover:bg-red-500 text-white text-[10px]"
                        title="Open Short PE (uncovered selling disabled by default)"
                      >
                        Sell PE
                      </button>
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="grid md:grid-cols-2 gap-4">
        <div className="p-4 rounded-xl bg-terminal-surface border border-terminal-border space-y-2.5 text-xs">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-terminal-fg flex items-center gap-1.5">
              <Sparkles className="w-4 h-4 text-amber-500" /> Smart Contract Selector
            </h3>
            <div className="flex gap-2">
              <button onClick={() => testSmartSelector('CE')} className="px-2.5 py-1 rounded bg-emerald-600 text-white font-semibold">
                Select Best CE
              </button>
              <button onClick={() => testSmartSelector('PE')} className="px-2.5 py-1 rounded bg-red-600 text-white font-semibold">
                Select Best PE
              </button>
            </div>
          </div>
          {selectorRes ? (
            <div className="p-3 rounded-lg bg-terminal-bg border border-terminal-border space-y-1">
              <div className="font-semibold text-emerald-500">{selectorRes.reason}</div>
              {selectorRes.rejected?.length > 0 && (
                <div className="text-terminal-muted mt-1">
                  Rejected {selectorRes.rejected.length} contracts (e.g. {selectorRes.rejected[0].trading_symbol}:{' '}
                  {selectorRes.rejected[0].reasons.join(', ')})
                </div>
              )}
            </div>
          ) : (
            <p className="text-terminal-muted">Click above to validate option liquidity, spread, OI, and expiry rules against the instrument master.</p>
          )}
        </div>

        <div className="p-4 rounded-xl bg-terminal-surface border border-terminal-border space-y-2 text-xs">
          <h3 className="text-sm font-semibold text-terminal-fg">Payoff Analysis ({payoff?.leg || 'ATM Call'})</h3>
          {payoff && (
            <>
              <div className="flex flex-wrap gap-4 font-mono">
                <span>Max Loss: <strong className="text-red-500">₹{payoff.max_loss}</strong></span>
                <span>Sim Max Profit (+8%): <strong className="text-emerald-500">₹{payoff.max_profit}</strong></span>
                <span>Breakeven: <strong className="text-amber-500">{payoff.breakevens.join(', ') || '-'}</strong></span>
              </div>
              <div className="h-24 flex items-end gap-0.5 pt-2">
                {payoff.points.map((pt: any, i: number) => {
                  const maxAbs = Math.max(1, ...payoff.points.map((p: any) => Math.abs(p.pnl)));
                  const hPct = Math.max(6, Math.round((Math.abs(pt.pnl) / maxAbs) * 100));
                  return (
                    <div
                      key={i}
                      title={`Spot ${pt.spot}: ₹${pt.pnl}`}
                      className={`flex-1 rounded-t ${pt.pnl >= 0 ? 'bg-emerald-500/70' : 'bg-red-500/70'}`}
                      style={{ height: `${hPct}%` }}
                    />
                  );
                })}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
