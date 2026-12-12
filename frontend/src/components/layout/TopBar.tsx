import React, { useEffect, useState } from 'react';
import {
  Bell,
  Bot,
  Clock,
  Globe,
  LogOut,
  Menu,
  Moon,
  RefreshCw,
  Search,
  Settings,
  Shield,
  Sun,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { apiRequest } from '../../services/api';
import { useAppStore } from '../../store/useAppStore';
import { TRANSLATIONS } from '../../i18n/translations';
import { TradingMode } from '../../types';

export const TopBar: React.FC = () => {
  const {
    user,
    marketStatus,
    quotes,
    connectionMode,
    theme,
    setTheme,
    language,
    setLanguage,
    alerts,
    setActivePage,
    setSelectedSymbol,
    setMobileMenuOpen,
    setAssistantOpen,
    changeTradingMode,
    openPreliveModal,
    brokerConnections,
    refreshCoreData,
    logout,
  } = useAppStore();

  const [search, setSearch] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [syncingFeed, setSyncingFeed] = useState(false);
  const [istClock, setIstClock] = useState('');

  useEffect(() => {
    const updateClock = () => {
      const fmt = new Intl.DateTimeFormat('en-IN', {
        timeZone: 'Asia/Kolkata',
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false,
      }).format(new Date());
      setIstClock(`${fmt} IST`);
    };
    updateClock();
    const id = window.setInterval(updateClock, 1000);
    return () => clearInterval(id);
  }, []);

  const t = TRANSLATIONS[language];
  const mode = user?.trading_mode || 'PAPER';
  const isLiveMode = mode === 'MANUAL_LIVE' || mode === 'AUTO_LIVE' || mode === 'LIVE';
  const activeLiveBroker = brokerConnections.find((b) => b.broker_name !== 'SIMULATED' && b.is_enabled && b.status === 'CONNECTED');
  const unreadAlerts = alerts.filter((a) => !a.is_read).length;

  const filteredQuotes = Object.values(quotes)
    .filter((q) => {
      const s = search.trim().toLowerCase();
      if (!s) return false;
      return q.trading_symbol.toLowerCase().includes(s) || q.name.toLowerCase().includes(s);
    })
    .slice(0, 8);

  const handleModeSelect = async (newMode: TradingMode) => {
    if (newMode === 'MANUAL_LIVE' || newMode === 'AUTO_LIVE' || newMode === 'LIVE') {
      openPreliveModal(newMode);
      return;
    }
    try {
      await changeTradingMode(newMode, false);
    } catch (err: any) {
      alert(err.message || 'Cannot switch mode.');
    }
  };

  const renderConnectionPill = () => {
    if (marketStatus?.feed_interrupted) {
      return (
        <div className="shrink-0 flex items-center gap-1.5 px-2.5 py-1 rounded-lg border bg-red-500/15 border-red-500/50 text-red-400 text-xs">
          <WifiOff className="w-3.5 h-3.5" />
          <span className="whitespace-nowrap">Feed Interrupted</span>
        </div>
      );
    }
    if (connectionMode === 'connected') {
      return (
        <div className="shrink-0 flex items-center gap-1.5 px-2.5 py-1 rounded-lg border bg-emerald-500/15 border-emerald-500/40 text-emerald-400 text-xs">
          <Wifi className="w-3.5 h-3.5" />
          <span className="whitespace-nowrap">Live Stream</span>
        </div>
      );
    }
    if (connectionMode === 'reconnecting') {
      return (
        <div className="shrink-0 flex items-center gap-1.5 px-2.5 py-1 rounded-lg border bg-amber-500/15 border-amber-500/40 text-amber-400 text-xs">
          <WifiOff className="w-3.5 h-3.5" />
          <span className="whitespace-nowrap">Reconnecting</span>
        </div>
      );
    }
    return (
      <div
        className="shrink-0 flex items-center gap-1.5 px-2.5 py-1 rounded-lg border bg-terminal-card border-terminal-border text-terminal-muted text-xs"
        title="Serverless HTTP polling every 6 seconds"
      >
        <Clock className="w-3.5 h-3.5" />
        <span className="whitespace-nowrap">Polling 6s</span>
      </div>
    );
  };

  const renderSearchDropdown = () =>
    searchOpen &&
    filteredQuotes.length > 0 && (
      <div className="absolute left-0 right-0 mt-1 rounded-lg bg-terminal-card border border-terminal-border shadow-xl overflow-hidden z-50">
        {filteredQuotes.map((q) => (
          <button
            key={q.trading_symbol}
            onMouseDown={() => {
              setSelectedSymbol(q.trading_symbol);
              setActivePage('charts');
              setSearch('');
              setSearchOpen(false);
              setMobileSearchOpen(false);
            }}
            className="w-full px-3 py-2 text-left hover:bg-terminal-surface flex items-center justify-between text-xs"
          >
            <div className="min-w-0 pr-2">
              <div className="font-semibold text-terminal-fg truncate">{q.trading_symbol}</div>
              <div className="text-[10px] text-terminal-muted truncate">
                {q.exchange} · {q.name}
              </div>
            </div>
            <div className="text-right font-mono shrink-0">
              <div className="text-terminal-fg">₹{q.ltp.toLocaleString('en-IN')}</div>
              <div className={q.change_pct >= 0 ? 'text-emerald-500' : 'text-red-500'}>
                {q.change_pct >= 0 ? '+' : ''}
                {q.change_pct}%
              </div>
            </div>
          </button>
        ))}
      </div>
    );

  return (
    <header className="sticky top-0 z-30 border-b border-terminal-border bg-terminal-surface/95 backdrop-blur">
      {/* Mode Safety Strip */}
      <div
        className={`px-3 py-1 text-[11px] font-medium flex items-center justify-between gap-2 ${
          isLiveMode
            ? 'bg-red-950/90 text-red-200 border-b border-red-800/60'
            : mode === 'PAPER'
            ? 'bg-amber-500/15 text-amber-400 border-b border-amber-500/30'
            : 'bg-blue-500/15 text-blue-400 border-b border-blue-500/30'
        }`}
      >
        <span className="truncate">
          {mode === 'PAPER'
            ? t.paperModeBanner
            : mode === 'MANUAL_LIVE'
            ? 'MANUAL LIVE TRADING — Real brokerage execution active for manual orders only. Automated entries disabled.'
            : mode === 'AUTO_LIVE'
            ? 'AUTOMATED LIVE TRADING — Real brokerage orders active for verified enabled strategies.'
            : isLiveMode
            ? t.liveModeBanner
            : mode === 'SIGNAL'
            ? t.signalBanner
            : t.observationBanner}
        </span>
        <span className="hidden md:inline shrink-0 text-[10px] opacity-80">
          Feed: {marketStatus?.data_provider || 'HISTORICAL_REPLAY'}
        </span>
      </div>

      {/* Main Nav Bar */}
      <div className="h-14 px-2 sm:px-3 lg:px-4 flex items-center justify-between gap-2 min-w-0">
        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={() => setMobileMenuOpen(true)}
            className="lg:hidden p-2 rounded-lg hover:bg-terminal-card text-terminal-muted hover:text-terminal-fg"
            aria-label="Open menu"
          >
            <Menu className="w-5 h-5" />
          </button>

          <div
            onClick={() => setActivePage('overview')}
            className="flex items-center gap-2 cursor-pointer select-none"
          >
            <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-emerald-500 to-blue-600 flex items-center justify-center font-bold text-white text-sm shadow">
              TP
            </div>
            <div className="hidden sm:block leading-tight">
              <div className="text-sm font-bold text-terminal-fg tracking-tight">{t.appName}</div>
              <div className="text-[10px] text-terminal-muted">Indian Markets & Options</div>
            </div>
          </div>

          {/* Desktop Global Search */}
          <div className="hidden sm:block relative ml-2 w-48 md:w-64">
            <Search className="w-4 h-4 text-terminal-muted absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setSearchOpen(true);
              }}
              onFocus={() => setSearchOpen(true)}
              onBlur={() => setTimeout(() => setSearchOpen(false), 180)}
              placeholder={t.searchPlaceholder}
              className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-terminal-bg border border-terminal-border text-xs text-terminal-fg placeholder:text-terminal-muted focus:outline-none focus:border-blue-500"
            />
            {renderSearchDropdown()}
          </div>
        </div>

        {/* Scrollable Right Strip so mobile 360/390px never overflows */}
        <div className="flex items-center gap-1.5 sm:gap-2 overflow-x-auto min-w-0 py-1">
          {/* Mobile Search Trigger */}
          <button
            onClick={() => setMobileSearchOpen((v) => !v)}
            className="sm:hidden shrink-0 p-2 rounded-lg bg-terminal-bg border border-terminal-border text-terminal-muted"
            aria-label="Search instruments"
          >
            <Search className="w-4 h-4" />
          </button>

          {/* Market Status */}
          <div className="hidden xl:flex shrink-0 items-center gap-1.5 px-2.5 py-1 rounded-lg bg-terminal-bg border border-terminal-border text-xs">
            <span
              className={`w-2 h-2 rounded-full ${
                marketStatus?.is_open_for_trading ? 'bg-emerald-400' : 'bg-amber-400'
              }`}
            />
            <span className="text-terminal-fg font-medium">{marketStatus?.status || 'CLOSED'}</span>
          </div>

          {/* IST Clock */}
          <div className="hidden lg:flex shrink-0 items-center gap-1.5 px-2.5 py-1 rounded-lg bg-terminal-bg border border-terminal-border text-xs font-mono text-terminal-muted">
            <Clock className="w-3.5 h-3.5 text-blue-400" />
            <span className="whitespace-nowrap">{istClock}</span>
          </div>

          {renderConnectionPill()}

          {/* Collect Live NSE/BSE Data */}
          <button
            onClick={async () => {
              setSyncingFeed(true);
              try {
                await apiRequest('/api/market/sync-live', { method: 'POST' });
                await refreshCoreData();
              } catch {
                // handled safely
              } finally {
                setSyncingFeed(false);
              }
            }}
            disabled={syncingFeed}
            className="shrink-0 flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-600/15 border border-emerald-500/40 hover:bg-emerald-600/25 text-emerald-400 text-xs disabled:opacity-50"
            title="Collect live/latest NSE & BSE prices and 5m candles"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncingFeed ? 'animate-spin' : ''}`} />
            <span className="hidden md:inline whitespace-nowrap">{syncingFeed ? 'Syncing...' : 'Live Sync'}</span>
          </button>

          {/* Broker Status */}
          <button
            onClick={() => setActivePage('brokers')}
            className="hidden xl:flex shrink-0 items-center gap-1.5 px-2.5 py-1 rounded-lg bg-terminal-bg border border-terminal-border hover:border-blue-500 text-xs text-terminal-fg"
          >
            <Shield className={`w-3.5 h-3.5 ${activeLiveBroker ? 'text-emerald-400' : 'text-amber-400'}`} />
            <span className="whitespace-nowrap">
              {activeLiveBroker ? `Broker: ${activeLiveBroker.display_name}` : 'Broker: Sim Paper'}
            </span>
          </button>

          {/* Trading Mode Selector */}
          <select
            value={mode}
            onChange={(e) => handleModeSelect(e.target.value as TradingMode)}
            className={`shrink-0 px-2 py-1 rounded-lg text-xs font-semibold border focus:outline-none ${
              isLiveMode
                ? 'bg-red-500/15 border-red-500 text-red-400'
                : mode === 'PAPER'
                ? 'bg-amber-500/15 border-amber-500/60 text-amber-400'
                : 'bg-blue-500/15 border-blue-500/60 text-blue-400'
            }`}
            aria-label="Trading Mode"
          >
            <option value="OBSERVATION" className="bg-terminal-surface text-terminal-fg">Observation</option>
            <option value="PAPER" className="bg-terminal-surface text-terminal-fg">Paper Trading</option>
            <option value="MANUAL_LIVE" className="bg-terminal-surface text-terminal-fg">Manual Live</option>
            <option value="AUTO_LIVE" className="bg-terminal-surface text-terminal-fg">Auto Live</option>
          </select>

          <button
            onClick={() => setAssistantOpen(true)}
            className="shrink-0 p-2 rounded-lg bg-terminal-bg border border-terminal-border hover:border-blue-500 text-blue-400"
            title="Smart Analysis Assistant"
          >
            <Bot className="w-4 h-4" />
          </button>

          <button
            onClick={() => setActivePage('alerts')}
            className="relative shrink-0 p-2 rounded-lg bg-terminal-bg border border-terminal-border hover:border-blue-500 text-terminal-fg"
            title="Alerts & Notifications"
          >
            <Bell className="w-4 h-4" />
            {unreadAlerts > 0 && (
              <span className="absolute -top-1 -right-1 px-1.5 py-0.5 rounded-full bg-red-500 text-[10px] font-bold text-white">
                {unreadAlerts > 9 ? '9+' : unreadAlerts}
              </span>
            )}
          </button>

          <button
            onClick={() => setLanguage(language === 'en' ? 'te' : 'en')}
            className="hidden sm:flex shrink-0 items-center gap-1 px-2 py-1.5 rounded-lg bg-terminal-bg border border-terminal-border hover:border-blue-500 text-xs text-terminal-fg"
            title="Switch Language (English / Telugu)"
          >
            <Globe className="w-3.5 h-3.5" />
            <span className="uppercase font-semibold">{language}</span>
          </button>

          <button
            onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
            className="shrink-0 p-2 rounded-lg bg-terminal-bg border border-terminal-border hover:border-blue-500 text-terminal-fg"
            title="Toggle Dark / Light Theme"
          >
            {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>

          <button
            onClick={() => setActivePage('settings')}
            className="hidden sm:flex shrink-0 p-2 rounded-lg bg-terminal-bg border border-terminal-border hover:border-blue-500 text-terminal-fg"
            title="Settings"
          >
            <Settings className="w-4 h-4" />
          </button>

          <button
            onClick={logout}
            className="shrink-0 p-2 rounded-lg bg-terminal-bg border border-terminal-border hover:border-red-500 text-terminal-muted hover:text-red-400"
            title={`Sign out (${user?.username})`}
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Mobile Full-Width Search Dropdown */}
      {mobileSearchOpen && (
        <div className="sm:hidden px-3 pb-2.5 relative">
          <div className="relative flex items-center">
            <Search className="w-4 h-4 text-terminal-muted absolute left-2.5" />
            <input
              autoFocus
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setSearchOpen(true);
              }}
              placeholder={t.searchPlaceholder}
              className="w-full pl-8 pr-8 py-2 rounded-lg bg-terminal-bg border border-terminal-border text-xs text-terminal-fg focus:outline-none focus:border-blue-500"
            />
            <button
              onClick={() => {
                setMobileSearchOpen(false);
                setSearchOpen(false);
              }}
              className="absolute right-2 text-terminal-muted"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          {renderSearchDropdown()}
        </div>
      )}
    </header>
  );
};
