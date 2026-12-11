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
  ChevronLeft,
  ChevronRight,
  X,
} from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import { navLabel } from '../../i18n/translations';
import { NavPageId } from '../../types';

const NAV_ITEMS: { id: NavPageId; icon: React.FC<{ className?: string }> }[] = [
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
  } = useAppStore();

  const renderList = (collapsed: boolean) => (
    <nav className="flex-1 overflow-y-auto py-2 px-2 space-y-0.5">
      {NAV_ITEMS.map(({ id, icon: Icon }) => {
        const active = activePage === id;
        return (
          <button
            key={id}
            onClick={() => setActivePage(id)}
            title={navLabel(id, language)}
            className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-medium transition-colors ${
              active
                ? 'bg-blue-600/20 text-blue-400 border border-blue-500/30'
                : 'text-slate-300 hover:bg-slate-800/70 hover:text-white border border-transparent'
            }`}
          >
            <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-blue-400' : 'text-slate-400'}`} />
            {!collapsed && <span className="truncate">{navLabel(id, language)}</span>}
          </button>
        );
      })}
    </nav>
  );

  return (
    <>
      {/* Desktop Sidebar */}
      <aside
        className={`hidden lg:flex flex-col shrink-0 border-r border-[#23304A] bg-[#111827] transition-all duration-200 ${
          sidebarCollapsed ? 'w-14' : 'w-56'
        }`}
      >
        {renderList(sidebarCollapsed)}
        <div className="p-2 border-t border-[#23304A]">
          <button
            onClick={toggleSidebar}
            className="w-full flex items-center justify-center py-1.5 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-white"
            title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {sidebarCollapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-black/70" onClick={() => setMobileMenuOpen(false)} />
          <div className="relative w-64 max-w-[80vw] bg-[#111827] border-r border-[#23304A] flex flex-col z-10">
            <div className="flex items-center justify-between px-4 py-3 border-b border-[#23304A]">
              <span className="text-sm font-bold text-white">Navigation</span>
              <button onClick={() => setMobileMenuOpen(false)} className="p-1 text-slate-400">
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
