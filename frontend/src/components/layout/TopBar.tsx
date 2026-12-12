import React, { useEffect, useRef, useState } from 'react';
import {
  Bell,
  Bot,
  ChevronDown,
  Clock,
  Globe,
  LogOut,
  Menu,
  Moon,
  Plug,
  RefreshCw,
  Search,
  Settings,
  Sun,
} from 'lucide-react';
import { apiRequest } from '../../services/api';
import { useAppStore } from '../../store/useAppStore';
import { TRANSLATIONS } from '../../i18n/translations';
import { TradingMode } from '../../types';
import { cn } from '../../lib/cn';
import { ConnectionPill, ModeBanner, toast } from '../ui';

export interface TopBarProps {
  onOpenPalette: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({ onOpenPalette }) => {
  const {
    user,
    marketStatus,
    connectionMode,
    lastUpdatedAt,
    theme,
    setTheme,
    language,
    setLanguage,
    alerts,
    setActivePage,
    setMobileMenuOpen,
    setAssistantOpen,
    changeTradingMode,
    systemHealth,
    brokerConnections,
    refreshCoreData,
    logout,
  } = useAppStore();

  const [syncingFeed, setSyncingFeed] = useState(false);
  const [istClock, setIstClock] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const updateClock = () => {
      const fmt = new Intl.DateTimeFormat('en-IN', {
        timeZone: 'Asia/Kolkata',
        day: '2-digit',
        month: 'short',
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

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, []);

  const t = TRANSLATIONS[language];
  const mode = user?.trading_mode || 'PAPER';
  const allowLive = Boolean(systemHealth?.allow_live_trading);
  const isLiveMode = mode === 'MANUAL_LIVE' || mode === 'AUTO_LIVE' || mode === 'LIVE';
  const activeLiveBroker = brokerConnections.find(
    (b) => b.broker_name !== 'SIMULATED' && b.is_enabled && b.status === 'CONNECTED'
  );
  const unreadAlerts = alerts.filter((a) => !a.is_read).length;

  const initials = (user?.full_name || user?.username || 'TP')
    .split(/\s+/)
    .slice(0, 2)
    .map((s) => s[0]?.toUpperCase() || '')
    .join('') || 'TP';

  const handleModeSelect = async (newMode: TradingMode) => {
    const targetLive = newMode === 'MANUAL_LIVE' || newMode === 'AUTO_LIVE' || newMode === 'LIVE';
    if (targetLive && !allowLive) {
      toast.info('Live trading is currently paused on this server. Continuing in Paper Trading mode.');
      return;
    }
    try {
      await changeTradingMode(newMode, targetLive);
      toast.info(`Switched to ${newMode.replace('_', ' ')} mode`);
    } catch (err: any) {
      toast.error(err.message || 'Cannot switch trading mode.');
    }
  };

  const triggerLiveSync = async () => {
    setSyncingFeed(true);
    try {
      const res = await apiRequest<{ message?: string }>('/api/market/sync-live', { method: 'POST' });
      await refreshCoreData();
      toast.success(res.message || 'Market quotes and 5m candles refreshed.');
    } catch (err: any) {
      toast.error(err.message || 'Failed to sync latest market data.');
    } finally {
      setSyncingFeed(false);
    }
  };

  return (
    <header className="sticky top-0 z-30 border-b border-terminal-border bg-terminal-surface/90 backdrop-blur-md">
      <ModeBanner mode={mode} dataProvider={marketStatus?.data_provider || 'HISTORICAL_REPLAY'} />

      <div className="h-[52px] px-3 sm:px-4 flex items-center justify-between gap-2 min-w-0">
        {/* Left: Menu + Logo + Search Trigger */}
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            className="lg:hidden p-2 rounded-lg hover:bg-terminal-card text-terminal-muted hover:text-terminal-fg cursor-pointer shrink-0"
            aria-label="Open menu"
          >
            <Menu className="w-5 h-5" />
          </button>

          <button
            type="button"
            onClick={() => setActivePage('overview')}
            className="flex items-center gap-2 cursor-pointer select-none shrink-0"
            aria-label="Go to Overview Dashboard"
          >
            <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-accent to-accent-2 flex items-center justify-center font-display font-bold text-white text-xs shadow-glow">
              TP
            </div>
            <div className="hidden sm:block text-left leading-tight">
              <div className="font-display text-sm font-bold text-terminal-fg tracking-tight">{t.appName}</div>
              <div className="text-2xs text-terminal-muted">NSE &amp; BSE Options</div>
            </div>
          </button>

          {/* Search button opening CommandPalette (⌘K) */}
          <button
            type="button"
            onClick={onOpenPalette}
            aria-label="Search instruments and pages"
            className="ml-1 sm:ml-2 h-8 px-2.5 sm:w-56 md:w-64 rounded-lg bg-terminal-bg border border-terminal-border hover:border-terminal-border-hi flex items-center justify-between gap-2 text-xs text-terminal-muted transition-colors cursor-pointer shrink-0"
          >
            <span className="flex items-center gap-2 truncate">
              <Search className="w-3.5 h-3.5 text-terminal-muted shrink-0" />
              <span className="hidden sm:inline truncate">Search symbols or pages...</span>
            </span>
            <kbd className="hidden sm:inline px-1.5 py-0.5 rounded bg-terminal-card border border-terminal-border text-2xs tp-num shrink-0">
              ⌘K
            </kbd>
          </button>
        </div>

        {/* Right Controls */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <div className="hidden xl:flex items-center gap-1.5 h-7 px-2.5 rounded-full bg-terminal-card border border-terminal-border text-2xs">
            <span
              className={cn(
                'w-1.5 h-1.5 rounded-full shrink-0',
                marketStatus?.is_open_for_trading ? 'bg-bull text-bull tp-pulse-dot' : 'bg-warn'
              )}
              aria-hidden="true"
            />
            <span className="font-semibold text-terminal-fg">{marketStatus?.status || 'CLOSED'}</span>
          </div>

          <div className="hidden lg:flex items-center gap-1.5 h-7 px-2.5 rounded-full bg-terminal-card border border-terminal-border text-2xs tp-num text-terminal-muted">
            <Clock className="w-3 h-3 text-accent shrink-0" />
            <span className="whitespace-nowrap">{istClock}</span>
          </div>

          <ConnectionPill
            wsMode={connectionMode}
            lastUpdatedAt={lastUpdatedAt}
            provider={marketStatus?.data_provider || 'HISTORICAL_REPLAY'}
          />

          <select
            value={mode}
            onChange={(e) => handleModeSelect(e.target.value as TradingMode)}
            aria-label="Trading Mode"
            className={cn(
              'h-8 px-2 rounded-lg text-xs font-semibold border cursor-pointer shrink-0',
              isLiveMode
                ? 'bg-bull/15 border-bull/40 text-bull'
                : mode === 'PAPER'
                ? 'bg-warn/15 border-warn/40 text-warn'
                : 'bg-accent/15 border-accent/40 text-accent'
            )}
          >
            <option value="OBSERVATION" className="bg-terminal-surface text-terminal-fg">Observation</option>
            <option value="PAPER" className="bg-terminal-surface text-terminal-fg">Paper Trading</option>
            {(allowLive || isLiveMode) && (
              <>
                <option value="MANUAL_LIVE" className="bg-terminal-surface text-terminal-fg">Manual Live</option>
                <option value="AUTO_LIVE" className="bg-terminal-surface text-terminal-fg">Auto Live</option>
              </>
            )}
          </select>

          <button
            type="button"
            onClick={() => setActivePage('alerts')}
            aria-label={`Alerts (${unreadAlerts} unread)`}
            className="relative h-8 w-8 rounded-lg bg-terminal-card border border-terminal-border hover:border-terminal-border-hi flex items-center justify-center text-terminal-fg cursor-pointer shrink-0"
          >
            <Bell className="w-4 h-4" />
            {unreadAlerts > 0 && (
              <span className="absolute -top-1 -right-1 px-1 min-w-[16px] h-4 rounded-full bg-bear text-2xs font-bold text-white flex items-center justify-center">
                {unreadAlerts > 9 ? '9+' : unreadAlerts}
              </span>
            )}
          </button>

          {/* User Avatar Menu (holds Live Sync, Broker, Language, Theme, Settings, Logout) */}
          <div ref={menuRef} className="relative">
            <button
              type="button"
              onClick={() => setMenuOpen((v) => !v)}
              aria-label="Account and display menu"
              aria-expanded={menuOpen}
              className="h-8 pl-1.5 pr-2 rounded-lg bg-terminal-card border border-terminal-border hover:border-terminal-border-hi flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              <span className="w-5 h-5 rounded-md bg-gradient-to-br from-accent to-accent-2 text-white text-2xs font-bold flex items-center justify-center">
                {initials}
              </span>
              <ChevronDown className="w-3.5 h-3.5 text-terminal-muted" />
            </button>

            {menuOpen && (
              <div className="absolute right-0 mt-1.5 w-64 rounded-2xl bg-terminal-surface border border-terminal-border-hi shadow-card-hover p-2 space-y-1 z-50 text-xs">
                <div className="px-2.5 py-2 border-b border-terminal-border mb-1">
                  <div className="font-semibold text-terminal-fg truncate">
                    {user?.full_name || user?.username}
                  </div>
                  <div className="text-2xs text-terminal-muted truncate">{user?.email}</div>
                  <div className="mt-1.5 inline-flex items-center gap-1.5 text-2xs text-terminal-fg">
                    <span className={cn('w-1.5 h-1.5 rounded-full', activeLiveBroker ? 'bg-bull' : 'bg-warn')} />
                    Broker: {activeLiveBroker ? activeLiveBroker.display_name : 'Sim Paper'}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    triggerLiveSync();
                    setMenuOpen(false);
                  }}
                  disabled={syncingFeed}
                  className="w-full px-2.5 py-2 rounded-lg hover:bg-terminal-card flex items-center justify-between text-terminal-fg cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    <RefreshCw className={cn('w-3.5 h-3.5 text-bull', syncingFeed && 'animate-spin')} />
                    Collect Live Data
                  </span>
                  <span className="text-2xs text-terminal-muted">Sync</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setActivePage('brokers');
                    setMenuOpen(false);
                  }}
                  className="w-full px-2.5 py-2 rounded-lg hover:bg-terminal-card flex items-center gap-2 text-terminal-fg cursor-pointer"
                >
                  <Plug className="w-3.5 h-3.5 text-accent" />
                  Trading Accounts
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setAssistantOpen(true);
                    setMenuOpen(false);
                  }}
                  className="w-full px-2.5 py-2 rounded-lg hover:bg-terminal-card flex items-center gap-2 text-terminal-fg cursor-pointer"
                >
                  <Bot className="w-3.5 h-3.5 text-accent-2" />
                  Smart Analysis Assistant
                </button>

                <button
                  type="button"
                  onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
                  className="w-full px-2.5 py-2 rounded-lg hover:bg-terminal-card flex items-center justify-between text-terminal-fg cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    {theme === 'dark' ? <Sun className="w-3.5 h-3.5 text-warn" /> : <Moon className="w-3.5 h-3.5 text-accent" />}
                    Appearance Theme
                  </span>
                  <span className="text-2xs uppercase text-terminal-muted font-semibold">{theme}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setLanguage(language === 'en' ? 'te' : 'en')}
                  className="w-full px-2.5 py-2 rounded-lg hover:bg-terminal-card flex items-center justify-between text-terminal-fg cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    <Globe className="w-3.5 h-3.5 text-terminal-muted" />
                    Language
                  </span>
                  <span className="text-2xs uppercase text-terminal-muted font-semibold">{language}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setActivePage('settings');
                    setMenuOpen(false);
                  }}
                  className="w-full px-2.5 py-2 rounded-lg hover:bg-terminal-card flex items-center gap-2 text-terminal-fg cursor-pointer"
                >
                  <Settings className="w-3.5 h-3.5 text-terminal-muted" />
                  Settings &amp; Profile
                </button>

                <div className="pt-1 border-t border-terminal-border mt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      logout();
                    }}
                    className="w-full px-2.5 py-2 rounded-lg hover:bg-bear/10 flex items-center gap-2 text-bear font-semibold cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    Sign Out
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </header>
  );
};
