import React, { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, BellPlus, CandlestickChart, Plus, Star, Trash2 } from 'lucide-react';
import { apiRequest } from '../services/api';
import { useAppStore } from '../store/useAppStore';

export const MarketWatch: React.FC = () => {
  const { quotes, setSelectedSymbol, setActivePage, openOrderTicket } = useAppStore();
  const [watchlists, setWatchlists] = useState<any[]>([]);
  const [instruments, setInstruments] = useState<any[]>([]);
  const [addSymbol, setAddSymbol] = useState('RELIANCE');
  const [sortBy, setSortBy] = useState<'custom' | 'change_desc' | 'change_asc' | 'ltp_desc'>('custom');
  const [msg, setMsg] = useState<string | null>(null);

  const load = async () => {
    const [wls, insts] = await Promise.all([
      apiRequest('/api/market/watchlists'),
      apiRequest('/api/market/instruments'),
    ]);
    setWatchlists(wls);
    setInstruments(insts);
  };

  useEffect(() => {
    load().catch(() => {});
  }, []);

  const wl = watchlists[0];

  const handleAdd = async () => {
    if (!wl) return;
    await apiRequest('/api/market/watchlists/add', {
      method: 'POST',
      body: JSON.stringify({ watchlist_id: wl.id, trading_symbol: addSymbol }),
    });
    await load();
  };

  const handleRemove = async (sym: string) => {
    if (!wl) return;
    await apiRequest(`/api/market/watchlists/${wl.id}/item/${encodeURIComponent(sym)}`, { method: 'DELETE' });
    await load();
  };

  const toggleFav = async (itemId: number) => {
    await apiRequest(`/api/market/watchlists/favorite/${itemId}`, { method: 'POST' });
    await load();
  };

  const moveItem = async (idx: number, dir: -1 | 1) => {
    if (!wl) return;
    const arr = wl.items.map((i: any) => i.trading_symbol);
    const target = idx + dir;
    if (target < 0 || target >= arr.length) return;
    [arr[idx], arr[target]] = [arr[target], arr[idx]];
    await apiRequest('/api/market/watchlists/reorder', {
      method: 'POST',
      body: JSON.stringify({ watchlist_id: wl.id, ordered_symbols: arr }),
    });
    await load();
  };

  const createQuickAlert = async (sym: string, ltp: number) => {
    const target = Number((ltp * 1.005).toFixed(2));
    await apiRequest('/api/alerts/price-rules', {
      method: 'POST',
      body: JSON.stringify({ trading_symbol: sym, condition: 'ABOVE', target_price: target }),
    });
    setMsg(`Price alert set for ${sym} ABOVE ₹${target}`);
    setTimeout(() => setMsg(null), 3000);
  };

  let items = [...(wl?.items || [])].map((it: any) => ({
    ...it,
    live: quotes[it.trading_symbol] || it.quote || {},
  }));

  if (sortBy === 'change_desc') items.sort((a, b) => (b.live.change_pct || 0) - (a.live.change_pct || 0));
  if (sortBy === 'change_asc') items.sort((a, b) => (a.live.change_pct || 0) - (b.live.change_pct || 0));
  if (sortBy === 'ltp_desc') items.sort((a, b) => (b.live.ltp || 0) - (a.live.ltp || 0));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-terminal-fg">Market Watch & Watchlists</h1>
          <p className="text-xs text-terminal-muted">
            Configurable Indian market watchlist with live replay quotes, sorting, favorites, ordering, and price alerts.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={addSymbol}
            onChange={(e) => setAddSymbol(e.target.value)}
            className="px-3 py-1.5 rounded-lg bg-terminal-surface border border-terminal-border text-xs text-terminal-fg"
          >
            {instruments.map((inst) => (
              <option key={inst.trading_symbol} value={inst.trading_symbol}>
                {inst.trading_symbol} ({inst.exchange})
              </option>
            ))}
          </select>
          <button
            onClick={handleAdd}
            className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white"
          >
            <Plus className="w-3.5 h-3.5" /> Add
          </button>
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as any)}
            className="px-3 py-1.5 rounded-lg bg-terminal-surface border border-terminal-border text-xs text-terminal-fg"
          >
            <option value="custom">Sort: Custom Order</option>
            <option value="change_desc">Top Gainers</option>
            <option value="change_asc">Top Losers</option>
            <option value="ltp_desc">Highest Price</option>
          </select>
        </div>
      </div>

      {msg && <div className="p-2.5 rounded-lg bg-emerald-500/15 border border-emerald-500/40 text-xs text-emerald-500">{msg}</div>}

      <div className="rounded-xl bg-terminal-surface border border-terminal-border overflow-x-auto">
        <table className="w-full text-xs text-left">
          <thead className="bg-terminal-card text-terminal-muted border-b border-terminal-border whitespace-nowrap">
            <tr>
              <th className="px-3 py-2.5">Fav</th>
              <th className="px-3 py-2.5">Instrument</th>
              <th className="px-3 py-2.5 text-right">LTP</th>
              <th className="px-3 py-2.5 text-right">Change</th>
              <th className="px-3 py-2.5 text-right">Open</th>
              <th className="px-3 py-2.5 text-right">High / Low</th>
              <th className="px-3 py-2.5 text-right">Volume</th>
              <th className="px-3 py-2.5">Trend</th>
              <th className="px-3 py-2.5">Source / Freshness</th>
              <th className="px-3 py-2.5 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-terminal-border/60">
            {items.map((it: any, idx: number) => {
              const q = it.live;
              const pos = (q.change || 0) >= 0;
              return (
                <tr key={it.id} className="hover:bg-terminal-card/60">
                  <td className="px-3 py-2.5">
                    <button onClick={() => toggleFav(it.id)}>
                      <Star className={`w-4 h-4 ${it.is_favorite ? 'text-amber-400 fill-amber-400' : 'text-terminal-muted'}`} />
                    </button>
                  </td>
                  <td className="px-3 py-2.5">
                    <div className="font-semibold text-terminal-fg">{it.trading_symbol}</div>
                    <div className="text-[10px] text-terminal-muted">{q.exchange || 'NSE'} · {q.name || ''}</div>
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono font-semibold text-terminal-fg">
                    ₹{(q.ltp || 0).toLocaleString('en-IN')}
                  </td>
                  <td className={`px-3 py-2.5 text-right font-mono ${pos ? 'text-emerald-500' : 'text-red-500'}`}>
                    {pos ? '+' : ''}{(q.change || 0).toFixed(2)} ({(q.change_pct || 0).toFixed(2)}%)
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono text-terminal-muted">₹{q.open || '-'}</td>
                  <td className="px-3 py-2.5 text-right font-mono text-terminal-muted">
                    {q.high || '-'} / {q.low || '-'}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono text-terminal-muted">
                    {(q.volume || 0).toLocaleString('en-IN')}
                  </td>
                  <td className="px-3 py-2.5">
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                        q.trend === 'BULLISH'
                          ? 'bg-emerald-500/15 text-emerald-500'
                          : q.trend === 'BEARISH'
                          ? 'bg-red-500/15 text-red-500'
                          : 'bg-terminal-card text-terminal-muted'
                      }`}
                    >
                      {q.trend || 'SIDEWAYS'}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 text-[11px] text-amber-500 whitespace-nowrap">
                    {q.provider || 'HISTORICAL_REPLAY'} ({q.freshness || 'FRESH'})
                  </td>
                  <td className="px-3 py-2.5 text-right whitespace-nowrap">
                    <div className="inline-flex items-center gap-1">
                      {sortBy === 'custom' && (
                        <>
                          <button onClick={() => moveItem(idx, -1)} className="p-1 hover:bg-terminal-card rounded text-terminal-muted">
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button onClick={() => moveItem(idx, 1)} className="p-1 hover:bg-terminal-card rounded text-terminal-muted">
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                      <button
                        onClick={() => openOrderTicket({ symbol: it.trading_symbol, side: 'BUY', intent: 'OPEN_LONG', price: q.ltp })}
                        className="px-2 py-0.5 rounded bg-emerald-600 text-white text-[10px] font-bold"
                        title="Open Order Ticket"
                      >
                        Trade
                      </button>
                      <button
                        onClick={() => createQuickAlert(it.trading_symbol, q.ltp || 100)}
                        className="p-1 hover:bg-terminal-card rounded text-amber-500"
                        title="Set +0.5% Price Alert"
                      >
                        <BellPlus className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => {
                          setSelectedSymbol(it.trading_symbol);
                          setActivePage('charts');
                        }}
                        className="p-1 hover:bg-terminal-card rounded text-blue-500"
                        title="Open 5m Chart"
                      >
                        <CandlestickChart className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => handleRemove(it.trading_symbol)}
                        className="p-1 hover:bg-terminal-card rounded text-red-500"
                        title="Remove"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};
