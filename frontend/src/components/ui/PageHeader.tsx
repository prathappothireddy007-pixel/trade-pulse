import React from 'react';
import { cn } from '../../lib/cn';

export interface PageHeaderProps {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  icon?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
}

export const PageHeader: React.FC<PageHeaderProps> = ({
  title,
  subtitle,
  icon,
  actions,
  className,
}) => {
  return (
    <div className={cn('space-y-2', className)}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex items-start gap-2.5">
          {icon && (
            <span className="mt-0.5 p-2 rounded-xl bg-accent/10 border border-accent/25 text-accent shrink-0 flex items-center justify-center">
              {icon}
            </span>
          )}
          <div className="min-w-0">
            <h1 className="font-display text-2xl font-bold text-terminal-fg tracking-tight truncate">
              {title}
            </h1>
            {subtitle && (
              <p className="text-sm text-terminal-muted mt-0.5 leading-snug">{subtitle}</p>
            )}
          </div>
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>}
      </div>
      <div className="h-[2px] w-full rounded-full bg-gradient-to-r from-accent/70 via-accent-2/50 to-transparent" />
    </div>
  );
};
