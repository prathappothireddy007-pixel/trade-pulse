import React from 'react';
import { motion } from 'framer-motion';
import { cn } from '../../lib/cn';
import { spring } from '../../lib/motion';

export interface SegmentedOption {
  value: string;
  label: string;
  icon?: React.ReactNode;
  tone?: 'default' | 'bull' | 'bear';
}

export interface SegmentedTabsProps {
  options: SegmentedOption[];
  value: string;
  onChange: (value: string) => void;
  layoutId: string;
  size?: 'sm' | 'md';
  fullWidth?: boolean;
  className?: string;
}

export const SegmentedTabs: React.FC<SegmentedTabsProps> = ({
  options,
  value,
  onChange,
  layoutId,
  size = 'sm',
  fullWidth = false,
  className,
}) => {
  return (
    <div
      role="tablist"
      className={cn(
        'inline-flex items-center p-1 rounded-xl bg-terminal-bg border border-terminal-border gap-0.5',
        fullWidth && 'w-full',
        className
      )}
    >
      {options.map((opt) => {
        const active = opt.value === value;
        const activePillClass =
          opt.tone === 'bull'
            ? 'bg-bull text-white'
            : opt.tone === 'bear'
            ? 'bg-bear text-white'
            : 'bg-terminal-card-hi border border-terminal-border-hi text-terminal-fg';

        return (
          <button
            key={opt.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(opt.value)}
            className={cn(
              'relative inline-flex items-center justify-center gap-1.5 rounded-lg font-semibold transition-colors cursor-pointer select-none whitespace-nowrap',
              fullWidth && 'flex-1',
              size === 'sm' ? 'h-7 px-2.5 text-xs' : 'h-8 px-3 text-sm',
              active
                ? opt.tone === 'bull' || opt.tone === 'bear'
                  ? 'text-white'
                  : 'text-terminal-fg'
                : 'text-terminal-muted hover:text-terminal-fg'
            )}
          >
            {active && (
              <motion.span
                layoutId={layoutId}
                transition={spring}
                className={cn('absolute inset-0 rounded-lg', activePillClass)}
              />
            )}
            <span className="relative z-10 inline-flex items-center gap-1.5">
              {opt.icon}
              {opt.label}
            </span>
          </button>
        );
      })}
    </div>
  );
};
