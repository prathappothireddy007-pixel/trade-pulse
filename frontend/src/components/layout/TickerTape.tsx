import React, { useMemo } from 'react';
import { useAppStore } from '../../store/useAppStore';
import { cn } from '../../lib/cn';
import { inr, pct, signClass } from '../../lib/format';
import { useReducedMotion } from '../../hooks/useMotionEffects';

const PRIORITY_INDICES = ['NIFTY 50', 'BANKNIFTY', 'FINNIFTY', 'MIDCPNIFTY', 'SENSEX', 'BANKEX'];

export const TickerTape: React.FC = () => {
  const { quotes, setSelectedSymbol, setActivePage } = useAppStore();
  const reduced = useReducedMotion();

  const tickerItems = useMemo(() => {
    const all = Object.values(quotes);
    if (all.length === 0) return [];
    const prioritized = PRIORITY_INDICES.map((s) => quotes[s]).filter(Boolean);
    const extras = all.filter((q) => !PRIORITY_INDICES.includes(q.trading_symbol)).slice(0, 8);
    return [...prioritized, ...extras];
  }, [quotes]);

  if (tickerItems.length === 0) return null;

  const doubled = reduced ? tickerItems : [...tickerItems, ...tickerItems];

  return (
    <div
      aria-label="Market Indices Ticker"
      className="hidden md:flex items-center h-8 bg-terminal-surface/80 border-b border-terminal-border overflow-hidden select-none"
    >
      <div
        className={cn(
          'flex items-center whitespace-nowrap will-change-transform hover:[animation-play-state:paused]',
          !reduced && 'animate-ticker'
        )}
      >
        {doubled.map((q, idx) => (
          <button
            key={`${q.trading_symbol}-${idx}`}
            type="button"
            onClick={() => {
              setSelectedSymbol(q.trading_symbol);
              setActivePage('charts');
            }}
            className="inline-flex items-center gap-2 px-4 h-8 text-xs border-r border-terminal-border/60 hover:bg-terminal-card/70 transition-colors cursor-pointer shrink-0"
          >
            <span className="font-semibold text-terminal-fg tracking-tight">{q.trading_symbol}</span>
            <span className="tp-num text-terminal-fg">{inr(q.ltp)}</span>
            <span className={cn('tp-num font-semibold text-2xs', signClass(q.change_pct))}>
              {pct(q.change_pct)}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
};
