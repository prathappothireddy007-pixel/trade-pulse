import React, { useEffect } from 'react';
import { motion } from 'framer-motion';
import {
  LayoutDashboard,
  CandlestickChart,
  Eye,
  Layers,
  Radar,
  Cpu,
  Wrench,
  Wallet,
  History,
  ListOrdered,
  Briefcase,
  PieChart,
  ShieldAlert,
  BookOpen,
  BarChart3,
  BellRing,
  Plug,
  Settings,
  Shield,
  ChevronLeft,
  ChevronRight,
  X,
} from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import { navLabel } from '../../i18n/translations';
import { NavPageId } from '../../types';
import { cn } from '../../lib/cn';
import { spring } from '../../lib/motion';

const NAV_GROUPS: {
  label: string;
  items: { id: NavPageId; icon: React.FC<{ className?: string }>; adminOnly?: boolean }[];
}[] = [
  {
    label: 'TRADE',
    items: [
      { id: 'overview', icon: LayoutDashboard },
      { id: 'charts', icon: CandlestickChart },
      { id: 'watchlist', icon: Eye },
      { id: 'options_chain', icon: Layers },
      { id: 'scanner', icon: Radar },
    ],
  },
  {
    label: 'AUTOMATE',
    items: [
      { id: 'algo', icon: Cpu },
      { id: 'strategy_builder', icon: Wrench },
      { id: 'backtesting', icon: History },
    ],
  },
  {
    label: 'PORTFOLIO',
    items: [
      { id: 'paper_trading', icon: Wallet },
      { id: 'orders', icon: ListOrdered },
      { id: 'positions', icon: Briefcase },
      { id: 'portfolio', icon: PieChart },
      { id: 'risk', icon: ShieldAlert },
      { id: 'journal', icon: BookOpen },
      { id: 'analytics', icon: BarChart3 },
    ],
  },
  {
    label: 'SYSTEM',
    items: [
      { id: 'alerts', icon: BellRing },
      { id: 'brokers', icon: Plug },
      { id: 'settings', icon: Settings },
      { id: 'admin_setup', icon: Shield, adminOnly: true },
    ],
  },
];

export const LeftSidebar: React.FC = () => {
  const {
    activePage,
    setActivePage,
    sidebarCollapsed,
    toggleSidebar,
    mobileMenuOpen,
    setMobileMenuOpen,
    language,
    user,
  } = useAppStore();

  const isAdmin = (user?.role || '').toUpperCase() === 'ADMIN';
  const initials = (user?.full_name || user?.username || 'TP')
    .split(/\s+/)
    .slice(0, 2)
    .map((s) => s[0]?.toUpperCase() || '')
    .join('') || 'TP';

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileMenuOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mobileMenuOpen, setMobileMenuOpen]);

  const renderGroups = (collapsed: boolean, railId: string, pillId: string) => (
    <nav className="flex-1 overflow-y-auto py-3 px-2 space-y-4">
      {NAV_GROUPS.map((group) => {
        const visible = group.items.filter((i) => !i.adminOnly || isAdmin);
        if (visible.length === 0) return null;
        return (
          <div key={group.label} className="space-y-0.5">
            {!collapsed && <div className="tp-label px-2.5 pb-1">{group.label}</div>}
            {visible.map(({ id, icon: Icon }) => {
              const active = activePage === id;
              const label = navLabel(id, language);
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setActivePage(id)}
                  title={collapsed ? label : undefined}
                  aria-label={label}
                  className={cn(
                    'group relative w-full h-[34px] flex items-center gap-2.5 px-2.5 rounded-lg text-sm transition-colors cursor-pointer select-none',
                    active ? 'text-terminal-fg font-semibold' : 'text-terminal-muted hover:text-terminal-fg'
                  )}
                >
                  {active && (
                    <motion.span
                      layoutId={pillId}
                      transition={spring}
                      className="absolute inset-0 rounded-lg bg-terminal-card-hi border border-terminal-border-hi"
                    />
                  )}
                  {active && (
                    <motion.span
                      layoutId={railId}
                      transition={spring}
                      className="absolute left-0 top-1.5 bottom-1.5 w-0.5 rounded-full bg-accent z-10"
                    />
                  )}
                  <Icon
                    className={cn(
                      'relative z-10 w-4 h-4 shrink-0 transition-transform duration-150',
                      active
                        ? 'text-accent'
                        : 'text-terminal-muted group-hover:translate-x-px group-hover:text-accent'
                    )}
                  />
                  {!collapsed && <span className="relative z-10 truncate">{label}</span>}
                </button>
              );
            })}
          </div>
        );
      })}
    </nav>
  );

  return (
    <>
      <aside
        className={cn(
          'hidden lg:flex flex-col shrink-0 border-r border-terminal-border bg-terminal-surface/90 backdrop-blur-sm transition-all duration-200',
          sidebarCollapsed ? 'w-14' : 'w-56'
        )}
      >
        {renderGroups(sidebarCollapsed, 'desktop-nav-rail', 'desktop-nav-pill')}

        {/* Bottom User Profile & Collapse Footer */}
        <div className="p-2 border-t border-terminal-border flex items-center justify-between gap-2">
          {!sidebarCollapsed && (
            <div className="flex items-center gap-2 min-w-0 px-1">
              <div className="w-7 h-7 rounded-lg bg-accent/15 border border-accent/30 text-accent text-2xs font-bold flex items-center justify-center shrink-0">
                {initials}
              </div>
              <div className="min-w-0">
                <div className="text-xs font-semibold text-terminal-fg truncate">
                  {user?.full_name || user?.username}
                </div>
                <div className="text-2xs text-terminal-muted truncate">
                  {user?.trading_mode || 'PAPER'} Mode
                </div>
              </div>
            </div>
          )}
          <button
            type="button"
            onClick={toggleSidebar}
            aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={`${sidebarCollapsed ? 'Expand' : 'Collapse'} sidebar (Ctrl+B)`}
            className={cn(
              'h-8 flex items-center justify-center rounded-lg hover:bg-terminal-card text-terminal-muted hover:text-terminal-fg cursor-pointer shrink-0',
              sidebarCollapsed ? 'w-full' : 'w-8'
            )}
          >
            {sidebarCollapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex" role="dialog" aria-modal="true" aria-label="Navigation menu">
          <div className="fixed inset-0 bg-black/60 backdrop-blur-sm" onClick={() => setMobileMenuOpen(false)} />
          <div className="relative w-72 max-w-[85vw] bg-terminal-surface border-r border-terminal-border flex flex-col z-10">
            <div className="flex items-center justify-between px-4 py-3 border-b border-terminal-border">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-lg bg-accent/15 border border-accent/30 text-accent text-xs font-bold flex items-center justify-center shrink-0">
                  {initials}
                </div>
                <div className="min-w-0">
                  <div className="font-display text-sm font-bold text-terminal-fg truncate">TradePulse Pro</div>
                  <div className="text-2xs text-terminal-muted truncate">
                    {user?.full_name || user?.username} · {user?.trading_mode || 'PAPER'}
                  </div>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close navigation menu"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1.5 rounded-lg text-terminal-muted hover:text-terminal-fg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            {renderGroups(false, 'mobile-nav-rail', 'mobile-nav-pill')}
          </div>
        </div>
      )}
    </>
  );
};
