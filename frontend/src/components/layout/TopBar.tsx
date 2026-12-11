import React, { useEffect, useState } from 'react';
import {
  Activity,
  Bell,
  Bot,
  Clock,
  Globe,
  LogOut,
  Menu,
  Moon,
  Search,
  Settings,
  Shield,
  Sun,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import { TRANSLATIONS } from '../../i18n/translations';
import { TradingMode } from '../../types';

export const TopBar: React.FC = () => {
  const {
    user,
    marketStatus,
    quotes,
    wsConnected,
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
    logout,
  } = useAppStore();

  const [search, setSearch] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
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
  const unreadAlerts = alerts.filter((a) => !a.is_read).length;

  const filteredQuotes = Object.values(quotes)
    .filter((q) => {
      const s = search.trim().toLowerCase();
      if (!s) return false;
      return q.trading_symbol.toLowerCase().includes(s) || q.name.toLowerCase().includes(s);
    })
    .slice(0, 8);

  const handleModeSelect = async (newMode: TradingMode) => {
    try {
      await changeTradingMode(newMode, false);
    } catch (err: any) {
      alert(err.message || 'Cannot switch mode.');
    }
  };

  return (
    <header className="sticky top-0 z-30 border-b border-[#23304A] bg-[#111827]/95 backdrop-blur">
      {/* Mode Safety Strip */}
      <div
        className={`px-3 py-1 text-[11px] font-medium flex items-center justify-between ${
          mode === 'LIVE'
            ? 'bg-red-950/80 text-red-200 border-b border-red-800/60'
            : mode === 'PAPER'
            ? 'bg-amber-950/50 text-amber-200 border-b border-amber-800/40'
            : 'bg-blue-950/60 text-blue-200 border-b border-blue-800/40'
        }`}
      >
        <span>
          {mode === 'PAPER'
            ? t.paperModeBanner
            : mode === 'LIVE'
            ? t.liveModeBanner
            : mode === 'SIGNAL'
            ? t.signalBanner
            : t.observationBanner}
        </span>
        <span className="hidden md:inline text-[10px] opacity-80">
          Feed: {marketStatus?.data_provider || 'HISTORICAL_REPLAY'}
        </span>
      </div>

      {/* Main Nav Bar */}
      <div className="h-14 px-3 lg:px-4 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <button
            onClick={() => setMobileMenuOpen(true)}
            className="lg:hidden p-2 rounded-lg hover:bg-slate-800 text-slate-300"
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
              <div className="text-sm font-bold text-white tracking-tight">{t.appName}</div>
              <div className="text-[10px] text-slate-400">Indian Markets & Options</div>
            </div>
          </div>

          {/* Global Instrument Search */}
          <div className="relative ml-2 w-44 sm:w-64 md:w-72">
            <Search className="w-4 h-4 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setSearchOpen(true);
              }}
              onFocus={() => setSearchOpen(true)}
              onBlur={() => setTimeout(() => setSearchOpen(false), 180)}
              placeholder={t.searchPlaceholder}
              className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-[#0B1120] border border-[#23304A] text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
            />
            {searchOpen && filteredQuotes.length > 0 && (
              <div className="absolute left-0 right-0 mt-1 rounded-lg bg-[#161F33] border border-[#23304A] shadow-xl overflow-hidden z-50">
                {filteredQuotes.map((q) => (
                  <button
                    key={q.trading_symbol}
                    onMouseDown={() => {
                      setSelectedSymbol(q.trading_symbol);
                      setActivePage('charts');
                      setSearch('');
                      setSearchOpen(false);
                    }}
                    className="w-full px-3 py-2 text-left hover:bg-slate-800/80 flex items-center justify-between text-xs"
                  >
                    <div>
                      <div className="font-semibold text-white">{q.trading_symbol}</div>
                      <div className="text-[10px] text-slate-400">{q.exchange} · {q.name}</div>
                    </div>
                    <div className="text-right font-mono">
                      <div className="text-white">₹{q.ltp.toLocaleString('en-IN')}</div>
                      <div className={q.change_pct >= 0 ? 'text-emerald-400' : 'text-red-400'}>
                        {q.change_pct >= 0 ? '+' : ''}{q.change_pct}%
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Status Pills & Controls */}
        <div className="flex items-center gap-2">
          {/* Market Status */}
          <div className="hidden xl:flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#0B1120] border border-[#23304A] text-xs">
            <span
              className={`w-2 h-2 rounded-full ${
                marketStatus?.is_open_for_trading ? 'bg-emerald-400' : 'bg-amber-400'
              }`}
            />
            <span className="text-slate-300 font-medium">
              {marketStatus?.status || 'CLOSED'}
            </span>
          </div>

          {/* IST Clock */}
          <div className="hidden lg:flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#0B1120] border border-[#23304A] text-xs font-mono text-slate-300">
            <Clock className="w-3.5 h-3.5 text-blue-400" />
            <span>{istClock}</span>
          </div>

          {/* Live Data & WS */}
          <div
            className={`hidden md:flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs ${
              marketStatus?.feed_interrupted
                ? 'bg-red-950/60 border-red-700 text-red-300'
                : wsConnected
                ? 'bg-emerald-950/40 border-emerald-800/60 text-emerald-300'
                : 'bg-amber-950/40 border-amber-800/60 text-amber-300'
            }`}
            title="Real-time WebSocket & Market Data Feed Status"
          >
            {marketStatus?.feed_interrupted || !wsConnected ? (
              <WifiOff className="w-3.5 h-3.5" />
            ) : (
              <Wifi className="w-3.5 h-3.5" />
            )}
            <span>
              {marketStatus?.feed_interrupted ? 'Feed Interrupted' : wsConnected ? 'Replay Stream' : 'Reconnecting'}
            </span>
          </div>

          {/* Broker Status */}
          <button
            onClick={() => setActivePage('brokers')}
            className="hidden xl:flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#0B1120] border border-[#23304A] hover:border-blue-500 text-xs text-slate-300"
          >
            <Shield className="w-3.5 h-3.5 text-emerald-400" />
            <span>Broker: Sim Paper</span>
          </button>

          {/* Trading Mode Selector */}
          <select
            value={mode}
            onChange={(e) => handleModeSelect(e.target.value as TradingMode)}
            className={`px-2.5 py-1 rounded-lg text-xs font-semibold border focus:outline-none ${
              mode === 'LIVE'
                ? 'bg-red-600/20 border-red-500 text-red-300'
                : mode === 'PAPER'
                ? 'bg-amber-500/15 border-amber-500/60 text-amber-300'
                : 'bg-blue-500/15 border-blue-500/60 text-blue-300'
            }`}
            aria-label="Trading Mode"
          >
            <option value="OBSERVATION" className="bg-slate-900 text-white">Observation</option>
            <option value="SIGNAL" className="bg-slate-900 text-white">Signal</option>
            <option value="PAPER" className="bg-slate-900 text-white">Paper (Default)</option>
            <option value="LIVE" className="bg-slate-900 text-white">Live (Guarded)</option>
          </select>

          {/* Smart Assistant */}
          <button
            onClick={() => setAssistantOpen(true)}
            className="p-2 rounded-lg bg-[#0B1120] border border-[#23304A] hover:border-blue-500 text-blue-400"
            title="Smart Analysis Assistant"
          >
            <Bot className="w-4 h-4" />
          </button>

          {/* Notifications */}
          <button
            onClick={() => setActivePage('alerts')}
            className="relative p-2 rounded-lg bg-[#0B1120] border border-[#23304A] hover:border-blue-500 text-slate-300"
            title="Alerts & Notifications"
          >
            <Bell className="w-4 h-4" />
            {unreadAlerts > 0 && (
              <span className="absolute -top-1 -right-1 px-1.5 py-0.5 rounded-full bg-red-500 text-[10px] font-bold text-white">
                {unreadAlerts > 9 ? '9+' : unreadAlerts}
              </span>
            )}
          </button>

          {/* Language EN / TE */}
          <button
            onClick={() => setLanguage(language === 'en' ? 'te' : 'en')}
            className="hidden sm:flex items-center gap-1 px-2 py-1.5 rounded-lg bg-[#0B1120] border border-[#23304A] hover:border-blue-500 text-xs text-slate-300"
            title="Switch Language (English / Telugu)"
          >
            <Globe className="w-3.5 h-3.5" />
            <span className="uppercase font-semibold">{language}</span>
          </button>

          {/* Theme */}
          <button
            onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
            className="p-2 rounded-lg bg-[#0B1120] border border-[#23304A] hover:border-blue-500 text-slate-300"
            title="Toggle Dark / Light Theme"
          >
            {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>

          {/* Settings & Logout */}
          <button
            onClick={() => setActivePage('settings')}
            className="hidden sm:flex p-2 rounded-lg bg-[#0B1120] border border-[#23304A] hover:border-blue-500 text-slate-300"
            title="Settings"
          >
            <Settings className="w-4 h-4" />
          </button>
          <button
            onClick={logout}
            className="p-2 rounded-lg bg-[#0B1120] border border-[#23304A] hover:border-red-500 text-slate-400 hover:text-red-400"
            title={`Sign out (${user?.username})`}
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>
    </header>
  );
};
