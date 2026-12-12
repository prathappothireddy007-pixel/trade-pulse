import React from 'react';
import { cn } from '../../lib/cn';
import { useSpotlight } from '../../hooks/useMotionEffects';

export interface CardProps extends Omit<React.HTMLAttributes<HTMLDivElement>, 'title'> {
  title?: React.ReactNode;
  subtitle?: React.ReactNode;
  icon?: React.ReactNode;
  actions?: React.ReactNode;
  padding?: 'none' | 'sm' | 'md' | 'lg';
  variant?: 'default' | 'raised' | 'flat' | 'accent';
  hoverable?: boolean;
  spotlight?: boolean;
}

const PAD_MAP = {
  none: 'p-0',
  sm: 'p-3',
  md: 'p-4',
  lg: 'p-5',
};

const VARIANT_MAP = {
  default: 'tp-card',
  raised: 'tp-card bg-terminal-card-hi border-terminal-border-hi',
  flat: 'rounded-xl bg-terminal-surface border border-terminal-border',
  accent: 'tp-card border-accent/35 shadow-glow',
};

export const Card: React.FC<CardProps> = ({
  title,
  subtitle,
  icon,
  actions,
  padding = 'md',
  variant = 'default',
  hoverable = false,
  spotlight = true,
  className,
  children,
  onPointerMove,
  ...rest
}) => {
  const { onPointerMove: handleSpot } = useSpotlight();
  const useSpot = spotlight && variant !== 'flat';

  return (
    <div
      data-spotlight={useSpot ? 'true' : undefined}
      onPointerMove={(e) => {
        if (useSpot) handleSpot(e);
        onPointerMove?.(e);
      }}
      className={cn(
        VARIANT_MAP[variant],
        PAD_MAP[padding],
        hoverable && 'tp-card-hover cursor-pointer',
        className
      )}
      {...rest}
    >
      {(title || actions) && (
        <div className={cn('flex flex-wrap items-start justify-between gap-2', children ? 'mb-3' : '')}>
          <div className="min-w-0 flex items-center gap-2">
            {icon && <span className="shrink-0 text-accent">{icon}</span>}
            <div className="min-w-0">
              {title && (
                <h2 className="text-[15px] font-semibold leading-snug text-terminal-fg truncate">
                  {title}
                </h2>
              )}
              {subtitle && (
                <p className="text-xs text-terminal-muted mt-0.5 leading-snug">{subtitle}</p>
              )}
            </div>
          </div>
          {actions && <div className="flex items-center gap-2 shrink-0">{actions}</div>}
        </div>
      )}
      {children}
    </div>
  );
};
