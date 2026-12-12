import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  BellPlus,
  CandlestickChart,
  Eye,
  FolderPlus,
  Plus,
  RefreshCw,
  Search,
  Star,
  Trash2,
} from 'lucide-react';
import { apiRequest } from '../services/api';
import { useAppStore } from '../store/useAppStore';
import { cn } from '../lib/cn';
import { inr, pct, signClass } from '../lib/format';
import { useDebounce } from '../hooks/useMotionEffects';
import {
  Badge,
  Button,
  Card,
  Combobox,
  DataTable,
  DataTableColumn,
  EmptyState,
  Input,
  PageHeader,
  SegmentedTabs,
  Select,
  toast,
} from '../components/ui';

const PACKS: { label: string; symbols: string[] }[] = [
  { label: '+ Banks', symbols: ['HDFCBANK', 'ICICIBANK', 'SBIN', 'AXISBANK', 'KOTAKBANK', 'INDUSINDBK', 'BAJFINANCE'] },
  { label: '+ IT', symbols: ['TCS', 'INFY', 'HCLTECH', 'WIPRO', 'TECHM', 'NIFTY IT'] },
  { label: '+ Auto & Defence', symbols: ['TATAMOTORS', 'MARUTI', 'M&M', 'BAJAJ-AUTO', 'EICHERMOT', 'BEL', 'HAL'] },
  { label: '+ Energy & Metals', symbols: ['RELIANCE', 'ONGC', 'NTPC', 'POWERGRID', 'BPCL', 'TATASTEEL', 'JSWSTEEL', 'COALINDIA'] },
  { label: '+ All Indices', symbols: ['NIFTY 50', 'BANKNIFTY', 'FINNIFTY', 'MIDCPNIFTY', 'SENSEX', 'BANKEX', 'NIFTY IT', 'INDIA VIX'] },
];

const INDICES_SET = new Set(['NIFTY 50', 'BANKNIFTY', 'FINNIFTY', 'MIDCPNIFTY', 'SENSEX', 'BANKEX', 'NIFTY IT', 'INDIA VIX']);

const MiniRangeSpark: React.FC<{ prev: number; low: number; high: number; ltp: number }> = ({ prev, low, high, ltp }) => {
  const pts = [prev || ltp, low || ltp, high || ltp, ltp].filter((n) => Number.isFinite(n) && n > 0);
  if (pts.length < 2) return <span className="text-terminal-muted">—</span>;
  const min = Math.min(...pts);
  const max = Math.max(...pts);
  const span = Math.max(max - min, 1e-6);
  const d = pts
    .map((v, i) => {
      const x = (i / (pts.length - 1)) * 56 + 2;
      const y = 18 - ((v - min) / span) * 14;
      return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`;
    })
    .join(' ');
  const up = ltp >= (prev || ltp);
  return (
    <svg width="60" height="20" viewBox="0 0 60 20" fill="none" className="inline-block" aria-hidden="true">
      <path d={d} stroke={up ? 'var(--tp-bull)' : 'var(--tp-bear)'} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
};

export const MarketWatch: React.FC = () => {
  const { quotes, setSelectedSymbol, setActivePage, openOrderTicket, refreshCoreData } = useAppStore();
  const [watchlists, setWatchlists] = useState<any[]>([]);
  const [activeWlId, setActiveWlId] = useState<number | null>(null);
  const [instruments, setInstruments] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [tableFilter, setTableFilter] = useState('');
  const debouncedTableFilter = useDebounce(tableFilter, 250);
  const [segmentTab, setSegmentTab] = useState('ALL');
  const [addSymbol, setAddSymbol] = useState('RELIANCE');
  const [newWlName, setNewWlName] = useState('');
  const [sortBy, setSortBy] = useState<'custom' | 'change_desc' | 'change_asc' | 'ltp_desc'>('custom');
  const [syncing, setSyncing] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const [wls, insts] = await Promise.all([
        apiRequest('/api/market/watchlists'),
        apiRequest('/api/market/instruments'),
      ]);
      setWatchlists(wls);
      setInstruments(insts);
      if (wls.length > 0 && (!activeWlId || !wls.some((w: any) => w.id === activeWlId))) {
        setActiveWlId(wls[0].id);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load().catch((err) => toast.error(err.message));
  }, []);

  const wl = watchlists.find((w) => w.id === activeWlId) || watchlists[0];

  const handleAdd = async () => {
    if (!wl || !addSymbol) return;
    try {
      await apiRequest('/api/market/watchlists/add', {
        method: 'POST',
        body: JSON.stringify({ watchlist_id: wl.id, trading_symbol: addSymbol }),
      });
      toast.success(`Added ${addSymbol} to ${wl.name}`);
      await load();
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const handleBulkAdd = async (label: string, symbols: string[]) => {
    if (!wl) return;
    try {
      const res = await apiRequest<{ added: number }>('/api/market/watchlists/bulk-add', {
        method: 'POST',
        body: JSON.stringify({ watchlist_id: wl.id, symbols }),
      });
      toast.success(`Added ${res.added} instrument(s) from ${label.replace('+ ', '')}`);
      await load();
    } catch (err: any) {
      toast.error(err.message);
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
      toast.success(`Created watchlist "${res.name}"`);
      await load();
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const handleDeleteWatchlist = async (id: number) => {
    try {
      await apiRequest(`/api/market/watchlists/${id}`, { method: 'DELETE' });
      toast.info('Watchlist deleted.');
      setActiveWlId(null);
      await load();
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const handleSyncLive = async () => {
    setSyncing(true);
    try {
      const res = await apiRequest<{ synced_count: number; provider: string }>('/api/market/sync-live', { method: 'POST' });
      await load();
      await refreshCoreData();
      toast.success(`Synced live/latest market data for ${res.synced_count} instruments (${res.provider}).`);
    } catch (err: any) {
      toast.error(err.message || 'Live market sync failed');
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
      toast.error(err.message);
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
      toast.success(`Price alert set for ${sym} ABOVE ₹${target}`);
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const comboboxOptions = useMemo(
    () =>
      instruments.map((inst) => ({
        value: inst.trading_symbol,
        label: `${inst.trading_symbol} — ${inst.name}`,
        meta: inst.exchange,
      })),
    [instruments]
  );

  const items = useMemo(() => {
    const qLower = debouncedTableFilter.trim().toLowerCase();
    const mapped = [...(wl?.items || [])]
      .map((it: any, origIdx: number) => ({
        ...it,
        origIdx,
        live: quotes[it.trading_symbol] || it.quote || {},
      }))
      .filter((it: any) => {
        const isIndex = INDICES_SET.has(it.trading_symbol) || it.live.instrument_type === 'INDEX';
        if (segmentTab === 'INDICES' && !isIndex) return false;
        if (segmentTab === 'STOCKS' && isIndex) return false;
        if (!qLower) return true;
        return (
          it.trading_symbol.toLowerCase().includes(qLower) ||
          (it.live.name || '').toLowerCase().includes(qLower) ||
          (it.live.exchange || '').toLowerCase().includes(qLower)
        );
      });

    if (sortBy === 'change_desc') mapped.sort((a, b) => (b.live.change_pct || 0) - (a.live.change_pct || 0));
    if (sortBy === 'change_asc') mapped.sort((a, b) => (a.live.change_pct || 0) - (b.live.change_pct || 0));
    if (sortBy === 'ltp_desc') mapped.sort((a, b) => (b.live.ltp || 0) - (a.live.ltp || 0));
    return mapped;
  }, [wl, quotes, segmentTab, debouncedTableFilter, sortBy]);

  const columns: DataTableColumn<any>[] = [
    {
      key: 'fav',
      header: 'Fav',
      align: 'center',
      render: (it) => (
        <button type="button" aria-label={`Favorite ${it.trading_symbol}`} onClick={() => toggleFav(it.id)} className="cursor-pointer">
          <Star className={cn('w-4 h-4', it.is_favorite ? 'text-warn fill-warn' : 'text-terminal-muted')} />
        </button>
      ),
    },
    {
      key: 'symbol',
      header: 'Instrument',
      sortValue: (it) => it.trading_symbol,
      csvValue: (it) => it.trading_symbol,
      render: (it) => (
        <div>
          <div className="font-semibold text-terminal-fg">{it.trading_symbol}</div>
          <div className="text-2xs text-terminal-muted">{it.live.exchange || 'NSE'} · {it.live.name || ''}</div>
        </div>
      ),
    },
    {
      key: 'spark',
      header: 'Range',
      align: 'center',
      hideMobile: true,
      render: (it) => (
        <MiniRangeSpark prev={it.live.prev_close} low={it.live.low} high={it.live.high} ltp={it.live.ltp} />
      ),
    },
    {
      key: 'ltp',
      header: 'LTP',
      numeric: true,
      sortValue: (it) => it.live.ltp || 0,
      csvValue: (it) => it.live.ltp || 0,
      render: (it) => <span className="font-semibold text-terminal-fg">{inr(it.live.ltp || 0)}</span>,
    },
    {
      key: 'change',
      header: 'Change',
      numeric: true,
      sortValue: (it) => it.live.change_pct || 0,
      csvValue: (it) => it.live.change_pct || 0,
      render: (it) => (
        <span className={cn('font-semibold', signClass(it.live.change_pct))}>
          {inr(it.live.change || 0)} ({pct(it.live.change_pct || 0)})
        </span>
      ),
    },
    {
      key: 'open',
      header: 'Open',
      numeric: true,
      hideMobile: true,
      sortValue: (it) => it.live.open || 0,
      render: (it) => <span className="text-terminal-muted">{it.live.open ? inr(it.live.open) : '-'}</span>,
    },
    {
      key: 'volume',
      header: 'Volume',
      numeric: true,
      sortValue: (it) => it.live.volume || 0,
      csvValue: (it) => it.live.volume || 0,
      render: (it) => <span className="text-terminal-muted">{(it.live.volume || 0).toLocaleString('en-IN')}</span>,
    },
    {
      key: 'trend',
      header: 'Trend',
      render: (it) => (
        <Badge variant={it.live.trend === 'BULLISH' ? 'bull' : it.live.trend === 'BEARISH' ? 'bear' : 'neutral'}>
          {it.live.trend || 'SIDEWAYS'}
        </Badge>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (it) => (
        <div className="inline-flex items-center gap-1 whitespace-nowrap">
          {sortBy === 'custom' && (
            <>
              <button type="button" onClick={() => moveItem(it.origIdx, -1)} aria-label="Move up" className="p-1 hover:bg-terminal-card rounded text-terminal-muted cursor-pointer">
                <ArrowUp className="w-3.5 h-3.5" />
              </button>
              <button type="button" onClick={() => moveItem(it.origIdx, 1)} aria-label="Move down" className="p-1 hover:bg-terminal-card rounded text-terminal-muted cursor-pointer">
                <ArrowDown className="w-3.5 h-3.5" />
              </button>
            </>
          )}
          <Button size="sm" variant="success" onClick={() => openOrderTicket({ symbol: it.trading_symbol, side: 'BUY', intent: 'OPEN_LONG', price: it.live.ltp })}>
            Trade
          </Button>
          <button type="button" onClick={() => createQuickAlert(it.trading_symbol, it.live.ltp || 100)} aria-label="Set price alert" className="p-1.5 hover:bg-terminal-card rounded text-warn cursor-pointer">
            <BellPlus className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              setSelectedSymbol(it.trading_symbol);
              setActivePage('charts');
            }}
            aria-label="Open 5m chart"
            className="p-1.5 hover:bg-terminal-card rounded text-accent cursor-pointer"
          >
            <CandlestickChart className="w-3.5 h-3.5" />
          </button>
          <button type="button" onClick={() => handleRemove(it.trading_symbol)} aria-label="Remove" className="p-1.5 hover:bg-terminal-card rounded text-bear cursor-pointer">
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Market Watch (${instruments.length} Instruments)`}
        icon={<Eye className="w-5 h-5" />}
        subtitle="Monitor Indian indices and NIFTY/BSE stocks, organize watchlists, set alerts, and sync quotes."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="success"
              size="md"
              loading={syncing}
              leftIcon={<RefreshCw className="w-3.5 h-3.5" />}
              onClick={handleSyncLive}
            >
              {syncing ? 'Collecting Live Data...' : 'Collect Live Data'}
            </Button>
            <div className="w-44">
              <Select
                aria-label="Sort watchlist"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as any)}
                options={[
                  { value: 'custom', label: 'Sort: Custom Order' },
                  { value: 'change_desc', label: 'Top Gainers (%)' },
                  { value: 'change_asc', label: 'Top Losers (%)' },
                  { value: 'ltp_desc', label: 'Highest Price' },
                ]}
              />
            </div>
          </div>
        }
      />

      {/* Watchlists + Filter Tabs + Create */}
      <Card padding="sm" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {watchlists.map((w) => (
              <div key={w.id} className="inline-flex items-center">
                <button
                  type="button"
                  onClick={() => setActiveWlId(w.id)}
                  className={cn(
                    'h-8 px-3 rounded-lg border text-xs font-semibold cursor-pointer transition-colors',
                    wl?.id === w.id ? 'bg-accent text-white border-accent' : 'bg-terminal-bg border-terminal-border text-terminal-muted hover:text-terminal-fg'
                  )}
                >
                  {w.name} ({w.items?.length || 0})
                </button>
                {!w.is_default && (
                  <button
                    type="button"
                    aria-label={`Delete watchlist ${w.name}`}
                    onClick={() => handleDeleteWatchlist(w.id)}
                    className="ml-0.5 p-1 text-bear hover:opacity-80 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <div className="w-44">
              <Input
                value={newWlName}
                onChange={(e) => setNewWlName(e.target.value)}
                placeholder="New watchlist..."
              />
            </div>
            <Button variant="secondary" size="md" leftIcon={<FolderPlus className="w-3.5 h-3.5" />} onClick={handleCreateWatchlist}>
              New List
            </Button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-terminal-border">
          <div className="flex-1 min-w-[200px]">
            <Input
              leftIcon={<Search className="w-3.5 h-3.5" />}
              value={tableFilter}
              onChange={(e) => setTableFilter(e.target.value)}
              placeholder="Filter watchlist symbols (debounced)..."
            />
          </div>
          <SegmentedTabs
            layoutId="watchlist-segment-tabs"
            value={segmentTab}
            onChange={setSegmentTab}
            options={[
              { value: 'ALL', label: 'All' },
              { value: 'INDICES', label: 'Indices' },
              { value: 'STOCKS', label: 'Stocks' },
            ]}
          />
          <div className="w-60">
            <Combobox
              ariaLabel="Add symbol to watchlist"
              mono
              value={addSymbol}
              onChange={setAddSymbol}
              options={comboboxOptions}
            />
          </div>
          <Button variant="primary" size="md" leftIcon={<Plus className="w-3.5 h-3.5" />} onClick={handleAdd}>
            Add
          </Button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="tp-label mr-1">Sector Packs:</span>
          {PACKS.map((pk) => (
            <Button key={pk.label} variant="ghost" size="sm" onClick={() => handleBulkAdd(pk.label, pk.symbols)}>
              {pk.label}
            </Button>
          ))}
        </div>
      </Card>

      <DataTable
        columns={columns}
        data={items}
        rowKey={(it) => it.id}
        loading={loading && watchlists.length === 0}
        exportFileName="tradepulse-watchlist.csv"
        emptyState={
          <EmptyState
            icon={<Eye className="w-5 h-5" />}
            title="No symbols match this view"
            description="Add an instrument above or switch segment filters."
          />
        }
      />
    </div>
  );
};
