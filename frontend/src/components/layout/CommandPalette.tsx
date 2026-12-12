import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowRight, CandlestickChart, Compass, Search, X } from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import { navLabel } from '../../i18n/translations';
import { NavPageId } from '../../types';
import { cn } from '../../lib/cn';
import { inr, pct, signClass } from '../../lib/format';
import { spring } from '../../lib/motion';
import { useDebounce } from '../../hooks/useMotionEffects';

const ALL_PAGES: { id: NavPageId; group: string; adminOnly?: boolean }[] = [
  { id: 'overview', group: 'TRADE' },
  { id: 'charts', group: 'TRADE' },
  { id: 'watchlist', group: 'TRADE' },
  { id: 'options_chain', group: 'TRADE' },
  { id: 'scanner', group: 'TRADE' },
  { id: 'algo', group: 'AUTOMATE' },
  { id: 'strategy_builder', group: 'AUTOMATE' },
  { id: 'backtesting', group: 'AUTOMATE' },
  { id: 'paper_trading', group: 'PORTFOLIO' },
  { id: 'orders', group: 'PORTFOLIO' },
  { id: 'positions', group: 'PORTFOLIO' },
  { id: 'portfolio', group: 'PORTFOLIO' },
  { id: 'risk', group: 'PORTFOLIO' },
  { id: 'journal', group: 'PORTFOLIO' },
  { id: 'analytics', group: 'PORTFOLIO' },
  { id: 'alerts', group: 'SYSTEM' },
  { id: 'brokers', group: 'SYSTEM' },
  { id: 'settings', group: 'SYSTEM' },
  { id: 'admin_setup', group: 'SYSTEM', adminOnly: true },
];

export interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({ open, onClose }) => {
  const { quotes, user, language, setActivePage, setSelectedSymbol } = useAppStore();
  const [query, setQuery] = useState('');
  const debounced = useDebounce(query, 250);
  const [activeIdx, setActiveIdx] = useState(0);
  const isAdmin = (user?.role || '').toUpperCase() === 'ADMIN';

  useEffect(() => {
    if (!open) {
      setQuery('');
      setActiveIdx(0);
    }
  }, [open]);

  const results = useMemo(() => {
    const q = debounced.trim().toLowerCase();
    const pageHits = ALL_PAGES.filter((p) => !p.adminOnly || isAdmin)
      .map((p) => ({
        kind: 'page' as const,
        key: `page-${p.id}`,
        id: p.id,
        title: navLabel(p.id, language),
        subtitle: p.group,
      }))
      .filter((p) => !q || p.title.toLowerCase().includes(q) || p.id.includes(q) || p.subtitle.toLowerCase().includes(q))
      .slice(0, q ? 6 : 5);

    const quoteHits = Object.values(quotes)
      .filter(
        (sym) =>
          !q ||
          sym.trading_symbol.toLowerCase().includes(q) ||
          sym.name.toLowerCase().includes(q) ||
          sym.exchange.toLowerCase().includes(q)
      )
      .slice(0, 8)
      .map((sym) => ({
        kind: 'symbol' as const,
        key: `sym-${sym.trading_symbol}`,
        symbol: sym.trading_symbol,
        title: sym.trading_symbol,
        subtitle: `${sym.exchange} · ${sym.name}`,
        ltp: sym.ltp,
        change_pct: sym.change_pct,
      }));

    return [...pageHits, ...quoteHits];
  }, [debounced, quotes, isAdmin, language]);

  useEffect(() => {
    setActiveIdx(0);
  }, [results.length]);

  const execute = (item: (typeof results)[number]) => {
    if (item.kind === 'page') {
      setActivePage(item.id);
    } else {
      setSelectedSymbol(item.symbol);
      setActivePage('charts');
    }
    onClose();
  };

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIdx((i) => Math.min(results.length - 1, i + 1));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIdx((i) => Math.max(0, i - 1));
      } else if (e.key === 'Enter' && results[activeIdx]) {
        e.preventDefault();
        execute(results[activeIdx]);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, results, activeIdx, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-[75] flex items-start justify-center pt-[12vh] px-4" role="dialog" aria-modal="true" aria-label="Command Palette">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.14 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/55 backdrop-blur-md"
          />
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: -8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: -6 }}
            transition={spring}
            className="relative z-10 w-full max-w-xl rounded-2xl bg-terminal-surface border border-terminal-border-hi shadow-card-hover overflow-hidden"
          >
            <div className="flex items-center gap-2.5 px-4 h-12 border-b border-terminal-border">
              <Search className="w-4 h-4 text-accent shrink-0" />
              <input
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Jump to page or symbol (e.g. NIFTY, Options Chain, RELIANCE)..."
                className="flex-1 bg-transparent text-sm text-terminal-fg placeholder:text-terminal-muted focus:outline-none"
              />
              <kbd className="hidden sm:inline px-1.5 py-0.5 rounded bg-terminal-card border border-terminal-border text-2xs tp-num text-terminal-muted">
                ESC
              </kbd>
              <button
                type="button"
                aria-label="Close search palette"
                onClick={onClose}
                className="p-1 text-terminal-muted hover:text-terminal-fg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="max-h-80 overflow-y-auto p-2 space-y-0.5">
              {results.length === 0 ? (
                <div className="px-4 py-8 text-center text-xs text-terminal-muted">
                  No matching pages or instruments found.
                </div>
              ) : (
                results.map((item, idx) => (
                  <motion.button
                    key={item.key}
                    type="button"
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.12, delay: Math.min(idx * 0.012, 0.08) }}
                    onMouseEnter={() => setActiveIdx(idx)}
                    onClick={() => execute(item)}
                    className={cn(
                      'w-full flex items-center justify-between gap-3 px-3 py-2 rounded-xl text-left text-xs transition-colors cursor-pointer',
                      idx === activeIdx ? 'bg-terminal-card-hi text-terminal-fg' : 'text-terminal-fg hover:bg-terminal-card'
                    )}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="w-7 h-7 rounded-lg bg-terminal-bg border border-terminal-border flex items-center justify-center shrink-0 text-accent">
                        {item.kind === 'page' ? (
                          <Compass className="w-3.5 h-3.5" />
                        ) : (
                          <CandlestickChart className="w-3.5 h-3.5" />
                        )}
                      </span>
                      <div className="min-w-0">
                        <div className="font-semibold text-terminal-fg truncate">{item.title}</div>
                        <div className="text-2xs text-terminal-muted truncate">{item.subtitle}</div>
                      </div>
                    </div>

                    {item.kind === 'symbol' ? (
                      <div className="text-right tp-num shrink-0">
                        <div className="text-terminal-fg font-semibold">{inr(item.ltp)}</div>
                        <div className={cn('text-2xs', signClass(item.change_pct))}>{pct(item.change_pct)}</div>
                      </div>
                    ) : (
                      <ArrowRight className="w-3.5 h-3.5 text-terminal-muted shrink-0" />
                    )}
                  </motion.button>
                ))
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
