import React, { useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  BellPlus,
  CandlestickChart,
  FolderPlus,
  Plus,
  RefreshCw,
  Search,
  Star,
  Trash2,
} from 'lucide-react';
import { apiRequest } from '../services/api';
import { useAppStore } from '../store/useAppStore';

const PACKS: { label: string; symbols: string[] }[] = [
  {
    label: '+ Banks',
    symbols: ['HDFCBANK', 'ICICIBANK', 'SBIN', 'AXISBANK', 'KOTAKBANK', 'INDUSINDBK', 'BAJFINANCE'],
  },
  {
    label: '+ IT',
    symbols: ['TCS', 'INFY', 'HCLTECH', 'WIPRO', 'TECHM', 'NIFTY IT'],
  },
  {
    label: '+ Auto & Defence',
    symbols: ['TATAMOTORS', 'MARUTI', 'M&M', 'BAJAJ-AUTO', 'EICHERMOT', 'BEL', 'HAL'],
  },
  {
    label: '+ Energy & Metals',
    symbols: ['RELIANCE', 'ONGC', 'NTPC', 'POWERGRID', 'BPCL', 'TATASTEEL', 'JSWSTEEL', 'COALINDIA'],
  },
  {
    label: '+ All Indices',
    symbols: ['NIFTY 50', 'BANKNIFTY', 'FINNIFTY', 'MIDCPNIFTY', 'SENSEX', 'BANKEX', 'NIFTY IT', 'INDIA VIX'],
  },
];

export const MarketWatch: React.FC = () => {
  const { quotes, setSelectedSymbol, setActivePage, openOrderTicket, refreshCoreData } = useAppStore();
  const [watchlists, setWatchlists] = useState<any[]>([]);
  const [activeWlId, setActiveWlId] = useState<number | null>(null);
  const [instruments, setInstruments] = useState<any[]>([]);
  const [instFilter, setInstFilter] = useState('');
  const [addSymbol, setAddSymbol] = useState('RELIANCE');
  const [newWlName, setNewWlName] = useState('');
  const [sortBy, setSortBy] = useState<'custom' | 'change_desc' | 'change_asc' | 'ltp_desc'>('custom');
  const [syncing, setSyncing] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const load = async () => {
    const [wls, insts] = await Promise.all([
      apiRequest('/api/market/watchlists'),
      apiRequest('/api/market/instruments'),
    ]);
    setWatchlists(wls);
    setInstruments(insts);
    if (wls.length > 0 && (!activeWlId || !wls.some((w: any) => w.id === activeWlId))) {
      setActiveWlId(wls[0].id);
    }
  };

  useEffect(() => {
    load().catch((err) => setMsg({ ok: false, text: err.message }));
  }, []);

  const wl = watchlists.find((w) => w.id === activeWlId) || watchlists[0];

  const notify = (text: string, ok = true) => {
    setMsg({ ok, text });
    setTimeout(() => setMsg(null), 3500);
  };

  const filteredInsts = instruments.filter((i) => {
    const q = instFilter.trim().toLowerCase();
    if (!q) return true;
    return (
      i.trading_symbol.toLowerCase().includes(q) ||
      i.name.toLowerCase().includes(q) ||
      (i.sector || '').toLowerCase().includes(q) ||
      i.exchange.toLowerCase().includes(q)
    );
  });

  useEffect(() => {
    if (filteredInsts.length > 0 && !filteredInsts.some((i) => i.trading_symbol === addSymbol)) {
      setAddSymbol(filteredInsts[0].trading_symbol);
    }
  }, [instFilter, instruments]);

  const handleAdd = async () => {
    if (!wl || !addSymbol) return;
    try {
      await apiRequest('/api/market/watchlists/add', {
        method: 'POST',
        body: JSON.stringify({ watchlist_id: wl.id, trading_symbol: addSymbol }),
      });
      notify(`Added ${addSymbol} to ${wl.name}`);
      await load();
    } catch (err: any) {
      notify(err.message, false);
    }
  };

  const handleBulkAdd = async (label: string, symbols: string[]) => {
    if (!wl) return;
    try {
      const res = await apiRequest<{ added: number }>('/api/market/watchlists/bulk-add', {
        method: 'POST',
        body: JSON.stringify({ watchlist_id: wl.id, symbols }),
      });
      notify(`Added ${res.added} instrument(s) from ${label.replace('+ ', '')}`);
      await load();
    } catch (err: any) {
      notify(err.message, false);
    }
  };

  const handleCreateWatchlist = async () => {
    const clean = newWlName.trim();
    if (!clean) return;
    try {
      const res = await apiRequest<{ id: number; name: string }>('/api/market/watchlists/create', {
        method: 'POST',
        body: JSON.stringify({ name: clean }),
      });
      setNewWlName('');
      setActiveWlId(res.id);
      notify(`Created watchlist "${res.name}"`);
      await load();
    } catch (err: any) {
      notify(err.message, false);
    }
  };

  const handleDeleteWatchlist = async (id: number) => {
    try {
      await apiRequest(`/api/market/watchlists/${id}`, { method: 'DELETE' });
      notify('Watchlist deleted.');
      setActiveWlId(null);
      await load();
    } catch (err: any) {
      notify(err.message, false);
    }
  };

  const handleSyncLive = async () => {
    setSyncing(true);
    try {
      const res = await apiRequest<{ synced_count: number; provider: string }>('/api/market/sync-live', { method: 'POST' });
      await load();
      await refreshCoreData();
      notify(`Synced live/latest market data for ${res.synced_count} instruments (${res.provider}).`);
    } catch (err: any) {
      notify(err.message || 'Live market sync failed', false);
    } finally {
      setSyncing(false);
    }
  };

  const handleRemove = async (sym: string) => {
    if (!wl) return;
    try {
      await apiRequest(`/api/market/watchlists/${wl.id}/item/${encodeURIComponent(sym)}`, { method: 'DELETE' });
      await load();
    } catch (err: any) {
      notify(err.message, false);
    }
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
    try {
      const target = Number((ltp * 1.005).toFixed(2));
      await apiRequest('/api/alerts/price-rules', {
        method: 'POST',
        body: JSON.stringify({ trading_symbol: sym, condition: 'ABOVE', target_price: target }),
      });
      notify(`Price alert set for ${sym} ABOVE ₹${target}`);
    } catch (err: any) {
      notify(err.message, false);
    }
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
          <h1 className="text-lg font-bold text-terminal-fg">Market Watch & Watchlists ({instruments.length} NSE/BSE Instruments)</h1>
          <p className="text-xs text-terminal-muted">
            Monitor Indian indices and NIFTY 50 / BSE bluechip stocks, organize custom watchlists, and collect live market data.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={handleSyncLive}
            disabled={syncing}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-xs font-semibold text-white"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
            {syncing ? 'Collecting Live Data...' : 'Collect Live Data'}
          </button>

          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as any)}
            className="px-3 py-1.5 rounded-lg bg-terminal-surface border border-terminal-border text-xs text-terminal-fg"
          >
            <option value="custom">Sort: Custom Order</option>
            <option value="change_desc">Top Gainers (%)</option>
            <option value="change_asc">Top Losers (%)</option>
            <option value="ltp_desc">Highest Price</option>
          </select>
        </div>
      </div>

      {/* Watchlist Tabs + Create Watchlist */}
      <div className="p-3 rounded-xl bg-terminal-surface border border-terminal-border flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          {watchlists.map((w) => (
            <div key={w.id} className="inline-flex items-center">
              <button
                onClick={() => setActiveWlId(w.id)}
                className={`px-3 py-1.5 rounded-lg border font-semibold ${
                  wl?.id === w.id ? 'bg-blue-600 text-white border-blue-600' : 'bg-terminal-bg border-terminal-border text-terminal-muted hover:text-terminal-fg'
                }`}
              >
                {w.name} ({w.items?.length || 0})
              </button>
              {!w.is_default && (
                <button
                  onClick={() => handleDeleteWatchlist(w.id)}
                  className="ml-0.5 p-1 text-red-400 hover:text-red-300"
                  title="Delete Watchlist"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              )}
            </div>
          ))}
        </div>

        <div className="flex items-center gap-1.5">
          <input
            value={newWlName}
            onChange={(e) => setNewWlName(e.target.value)}
            placeholder="New watchlist name..."
            className="w-40 px-2.5 py-1.5 rounded-lg bg-terminal-bg border border-terminal-border text-terminal-fg"
          />
          <button
            onClick={handleCreateWatchlist}
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-terminal-card border border-terminal-border text-terminal-fg font-semibold"
          >
            <FolderPlus className="w-3.5 h-3.5" /> New List
          </button>
        </div>
      </div>

      {/* Searchable Instrument Add + Sector Quick Packs */}
      <div className="p-3 rounded-xl bg-terminal-surface border border-terminal-border space-y-2.5 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-3.5 h-3.5 text-terminal-muted absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              value={instFilter}
              onChange={(e) => setInstFilter(e.target.value)}
              placeholder={`Search across ${instruments.length} companies (e.g. HDFC, Reliance, Pharma, Banking)...`}
              className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-terminal-bg border border-terminal-border text-terminal-fg"
            />
          </div>
          <select
            value={addSymbol}
            onChange={(e) => setAddSymbol(e.target.value)}
            className="min-w-[240px] px-3 py-1.5 rounded-lg bg-terminal-bg border border-terminal-border text-terminal-fg"
          >
            {filteredInsts.map((inst) => (
              <option key={inst.trading_symbol} value={inst.trading_symbol}>
                {inst.trading_symbol} — {inst.name} ({inst.exchange})
              </option>
            ))}
          </select>
          <button
            onClick={handleAdd}
            className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white"
          >
            <Plus className="w-3.5 h-3.5" /> Add
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] text-terminal-muted mr-1">Quick Add Sector Packs:</span>
          {PACKS.map((pk) => (
            <button
              key={pk.label}
              onClick={() => handleBulkAdd(pk.label, pk.symbols)}
              className="px-2.5 py-1 rounded bg-terminal-bg border border-terminal-border hover:border-blue-500 text-terminal-fg text-[11px]"
            >
              {pk.label}
            </button>
          ))}
        </div>
      </div>

      {msg && (
        <div
          className={`p-2.5 rounded-lg border text-xs ${
            msg.ok ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-500' : 'bg-red-500/15 border-red-500/40 text-red-400'
          }`}
        >
          {msg.text}
        </div>
      )}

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
                          <button onClick={() => moveItem(idx, -1)} className="p-1 hover:bg-terminal-card rounded text-terminal-muted" title="Move Up">
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button onClick={() => moveItem(idx, 1)} className="p-1 hover:bg-terminal-card rounded text-terminal-muted" title="Move Down">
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
