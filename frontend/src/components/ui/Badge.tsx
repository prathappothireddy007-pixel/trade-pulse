import React from 'react';
import { cn } from '../../lib/cn';

export interface BadgeProps {
  variant?: 'neutral' | 'bull' | 'bear' | 'warn' | 'info';
  dot?: boolean;
  pulse?: boolean;
  className?: string;
  children: React.ReactNode;
}

const VARIANT_MAP = {
  neutral: 'bg-terminal-card text-terminal-muted border border-terminal-border',
  bull: 'bg-bull/15 text-bull border border-bull/25',
  bear: 'bg-bear/15 text-bear border border-bear/25',
  warn: 'bg-warn/15 text-warn border border-warn/25',
  info: 'bg-accent/15 text-accent border border-accent/25',
};

export const Badge: React.FC<BadgeProps> = ({
  variant = 'neutral',
  dot = false,
  pulse = false,
  className,
  children,
}) => {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-2xs font-semibold whitespace-nowrap',
        VARIANT_MAP[variant],
        className
      )}
    >
      {dot && (
        <span
          className={cn('w-1.5 h-1.5 rounded-full bg-current shrink-0', pulse && 'tp-pulse-dot')}
          aria-hidden="true"
        />
      )}
      {children}
    </span>
  );
};
