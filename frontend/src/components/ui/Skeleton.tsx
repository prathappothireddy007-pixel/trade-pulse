import React from 'react';
import { cn } from '../../lib/cn';

export const Skeleton: React.FC<{ className?: string; style?: React.CSSProperties }> = ({ className, style }) => (
  <div className={cn('tp-skeleton', className)} style={style} aria-hidden="true" />
);

export const CardSkeleton: React.FC<{ className?: string }> = ({ className }) => (
  <div className={cn('tp-card p-4 space-y-3', className)} aria-hidden="true">
    <div className="flex items-center justify-between">
      <Skeleton className="h-3 w-24" />
      <Skeleton className="h-5 w-14 rounded-full" />
    </div>
    <div className="flex items-end justify-between gap-3">
      <Skeleton className="h-7 w-32" />
      <Skeleton className="h-8 w-24" />
    </div>
    <Skeleton className="h-3 w-40" />
  </div>
);

export const TableSkeleton: React.FC<{ rows?: number; cols?: number; className?: string }> = ({
  rows = 5,
  cols = 5,
  className,
}) => (
  <div className={cn('space-y-2 p-3', className)} aria-hidden="true">
    <div className="grid gap-3 pb-2 border-b border-terminal-border" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
      {Array.from({ length: cols }).map((_, idx) => (
        <Skeleton key={idx} className="h-3.5 w-full" />
      ))}
    </div>
    {Array.from({ length: rows }).map((_, rIdx) => (
      <div
        key={rIdx}
        className="grid gap-3 py-1.5"
        style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}
      >
        {Array.from({ length: cols }).map((_, cIdx) => (
          <Skeleton key={cIdx} className="h-4 w-full opacity-80" />
        ))}
      </div>
    ))}
  </div>
);

export const ChartSkeleton: React.FC<{ height?: number; className?: string }> = ({
  height = 400,
  className,
}) => (
  <div
    style={{ height }}
    className={cn('tp-card p-4 flex flex-col justify-between', className)}
    aria-hidden="true"
  >
    <div className="flex items-center justify-between gap-2">
      <Skeleton className="h-6 w-36" />
      <Skeleton className="h-6 w-48" />
    </div>
    <div className="flex-1 my-4 flex items-end gap-2">
      {[42, 58, 49, 72, 65, 81, 68, 90, 76, 84, 70, 95].map((h, idx) => (
        <div key={idx} className="flex-1 flex flex-col justify-end h-full">
          <Skeleton className="w-full" style={{ height: `${h}%` } as any} />
        </div>
      ))}
    </div>
    <Skeleton className="h-4 w-full opacity-70" />
  </div>
);
