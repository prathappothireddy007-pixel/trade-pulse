import React from 'react';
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

const NAV_ITEMS: { id: NavPageId; icon: React.FC<{ className?: string }>; adminOnly?: boolean }[] = [
  { id: 'overview', icon: LayoutDashboard },
  { id: 'charts', icon: CandlestickChart },
  { id: 'watchlist', icon: Eye },
  { id: 'options_chain', icon: Layers },
  { id: 'scanner', icon: Radar },
  { id: 'algo', icon: Cpu },
  { id: 'strategy_builder', icon: Wrench },
  { id: 'paper_trading', icon: Wallet },
  { id: 'backtesting', icon: History },
  { id: 'orders', icon: ListOrdered },
  { id: 'positions', icon: Briefcase },
  { id: 'portfolio', icon: PieChart },
  { id: 'risk', icon: ShieldAlert },
  { id: 'journal', icon: BookOpen },
  { id: 'analytics', icon: BarChart3 },
  { id: 'alerts', icon: BellRing },
  { id: 'brokers', icon: Plug },
  { id: 'settings', icon: Settings },
  { id: 'admin_setup', icon: Shield, adminOnly: true },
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
    brokerConnections,
  } = useAppStore();
  const activeLiveBroker = brokerConnections.find((b) => b.broker_name !== 'SIMULATED' && b.is_enabled && b.status === 'CONNECTED');
  const isAdmin = (user?.role || '').toUpperCase() === 'ADMIN';
  const visibleItems = NAV_ITEMS.filter((item) => !item.adminOnly || isAdmin);

  const renderList = (collapsed: boolean) => (
    <nav className="flex-1 overflow-y-auto py-2 px-2 space-y-0.5">
      {visibleItems.map(({ id, icon: Icon }) => {
        const active = activePage === id;
        return (
          <button
            key={id}
            onClick={() => setActivePage(id)}
            title={navLabel(id, language)}
            className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-medium transition-colors ${
              active
                ? 'bg-blue-600/20 text-blue-500 border border-blue-500/30'
                : 'text-terminal-muted hover:bg-terminal-card hover:text-terminal-fg border border-transparent'
            }`}
          >
            <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-blue-500' : 'text-terminal-muted'}`} />
            {!collapsed && <span className="truncate">{navLabel(id, language)}</span>}
          </button>
        );
      })}
    </nav>
  );

  return (
    <>
      <aside
        className={`hidden lg:flex flex-col shrink-0 border-r border-terminal-border bg-terminal-surface transition-all duration-200 ${
          sidebarCollapsed ? 'w-14' : 'w-56'
        }`}
      >
        {renderList(sidebarCollapsed)}
        <div className="p-2 border-t border-terminal-border">
          <button
            onClick={toggleSidebar}
            className="w-full flex items-center justify-center py-1.5 rounded-lg hover:bg-terminal-card text-terminal-muted hover:text-terminal-fg"
            title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {sidebarCollapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
          </button>
        </div>
      </aside>

      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-black/70" onClick={() => setMobileMenuOpen(false)} />
          <div className="relative w-64 max-w-[82vw] bg-terminal-surface border-r border-terminal-border flex flex-col z-10">
            <div className="flex items-center justify-between px-4 py-3 border-b border-terminal-border">
              <div>
                <div className="text-sm font-bold text-terminal-fg">TradePulse Pro</div>
                <div className="text-[10px] text-terminal-muted">
                  Mode: {user?.trading_mode || 'PAPER'} · Broker: {activeLiveBroker ? activeLiveBroker.display_name : 'Sim Paper'}
                </div>
              </div>
              <button onClick={() => setMobileMenuOpen(false)} className="p-1 text-terminal-muted">
                <X className="w-5 h-5" />
              </button>
            </div>
            {renderList(false)}
          </div>
        </div>
      )}
    </>
  );
};
