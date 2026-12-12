import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Search } from 'lucide-react';
import { cn } from '../../lib/cn';
import { useDebounce } from '../../hooks/useMotionEffects';

export interface ComboboxOption {
  value: string;
  label: string;
  meta?: string;
}

export interface ComboboxProps {
  label?: string;
  value: string;
  onChange: (value: string) => void;
  options: ComboboxOption[];
  placeholder?: string;
  mono?: boolean;
  className?: string;
  ariaLabel?: string;
}

export const Combobox: React.FC<ComboboxProps> = ({
  label,
  value,
  onChange,
  options,
  placeholder = 'Select...',
  mono = false,
  className,
  ariaLabel,
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);
  const debouncedQuery = useDebounce(query, 250);
  const wrapRef = useRef<HTMLDivElement>(null);

  const selected = options.find((o) => o.value === value);

  const filtered = useMemo(() => {
    const q = debouncedQuery.trim().toLowerCase();
    if (!q) return options.slice(0, 60);
    return options
      .filter((o) => o.value.toLowerCase().includes(q) || o.label.toLowerCase().includes(q))
      .slice(0, 60);
  }, [options, debouncedQuery]);

  useEffect(() => {
    setActiveIdx(0);
  }, [filtered.length, open]);

  useEffect(() => {
    const handleClick = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, []);

  const choose = (val: string) => {
    onChange(val);
    setOpen(false);
    setQuery('');
  };

  return (
    <div ref={wrapRef} className={cn('relative w-full', className)}>
      {label && <label className="tp-label block mb-1.5">{label}</label>}
      <button
        type="button"
        aria-label={ariaLabel || label || placeholder}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className={cn(
          'h-9 w-full flex items-center justify-between gap-2 rounded-lg bg-terminal-bg border border-terminal-border px-3 text-sm text-terminal-fg',
          'hover:border-terminal-border-hi transition-colors cursor-pointer',
          mono && 'tp-num'
        )}
      >
        <span className="truncate text-left">{selected ? selected.label : value || placeholder}</span>
        <ChevronDown className="w-3.5 h-3.5 text-terminal-muted shrink-0" />
      </button>

      {open && (
        <div
          role="listbox"
          className="absolute left-0 right-0 mt-1.5 z-50 rounded-xl bg-terminal-surface border border-terminal-border-hi shadow-card-hover p-1.5"
        >
          <div className="flex items-center gap-2 px-2.5 h-8 rounded-md bg-terminal-bg border border-terminal-border mb-1.5">
            <Search className="w-3.5 h-3.5 text-terminal-muted shrink-0" />
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') setOpen(false);
                if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  setActiveIdx((i) => Math.min(filtered.length - 1, i + 1));
                }
                if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  setActiveIdx((i) => Math.max(0, i - 1));
                }
                if (e.key === 'Enter' && filtered[activeIdx]) {
                  e.preventDefault();
                  choose(filtered[activeIdx].value);
                }
              }}
              placeholder="Search symbol..."
              className="w-full bg-transparent text-xs text-terminal-fg placeholder:text-terminal-muted focus:outline-none"
            />
          </div>
          <div className="max-h-56 overflow-y-auto space-y-0.5">
            {filtered.length === 0 ? (
              <div className="px-3 py-2 text-xs text-terminal-muted">No matching instruments</div>
            ) : (
              filtered.map((opt, idx) => (
                <button
                  key={opt.value}
                  type="button"
                  role="option"
                  aria-selected={opt.value === value}
                  onClick={() => choose(opt.value)}
                  className={cn(
                    'w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-md text-left text-xs transition-colors cursor-pointer',
                    idx === activeIdx ? 'bg-terminal-card-hi text-terminal-fg' : 'text-terminal-fg hover:bg-terminal-card'
                  )}
                >
                  <span className={cn('truncate', mono && 'tp-num font-semibold')}>{opt.label}</span>
                  <span className="flex items-center gap-1.5 shrink-0">
                    {opt.meta && <span className="text-2xs text-terminal-muted tp-num">{opt.meta}</span>}
                    {opt.value === value && <Check className="w-3.5 h-3.5 text-accent" />}
                  </span>
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
};
