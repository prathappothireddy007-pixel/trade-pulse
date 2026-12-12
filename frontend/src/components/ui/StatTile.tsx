import React, { useId } from 'react';
import { motion } from 'framer-motion';
import { cn } from '../../lib/cn';
import { useCountUp, useFlashOnChange, useReducedMotion, useSpotlight, useTilt } from '../../hooks/useMotionEffects';

export interface StatTileProps {
  label: string;
  value: string;
  numericValue?: number;
  formatValue?: (n: number) => string;
  delta?: string;
  deltaPositive?: boolean | null;
  sparkline?: number[];
  hint?: string;
  onClick?: () => void;
  accent?: 'default' | 'bull' | 'bear' | 'accent';
  className?: string;
}

export const StatTile: React.FC<StatTileProps> = ({
  label,
  value,
  numericValue,
  formatValue,
  delta,
  deltaPositive,
  sparkline,
  hint,
  onClick,
  accent = 'default',
  className,
}) => {
  const gradId = useId();
  const reduced = useReducedMotion();
  const { onPointerMove: spotMove } = useSpotlight();
  const { style: tiltStyle, onPointerMove: tiltMove, onPointerLeave: tiltLeave } = useTilt(4);
  const animatedNum = useCountUp(numericValue ?? 0, 600);
  const flashClass = useFlashOnChange(numericValue);

  const displayedValue =
    numericValue !== undefined && formatValue ? formatValue(animatedNum) : value;

  const points = (() => {
    const src = sparkline && sparkline.length >= 2 ? sparkline : [1, 1.01, 0.995, 1.015, 1.02];
    const min = Math.min(...src);
    const max = Math.max(...src);
    const span = Math.max(max - min, 1e-6);
    return src.map((v, idx) => {
      const x = (idx / Math.max(src.length - 1, 1)) * 116 + 2;
      const y = 28 - ((v - min) / span) * 22;
      return { x: Number(x.toFixed(1)), y: Number(y.toFixed(1)) };
    });
  })();

  const linePath = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x} ${p.y}`).join(' ');
  const areaPath = `${linePath} L${points[points.length - 1].x} 31 L${points[0].x} 31 Z`;

  const strokeColor =
    deltaPositive === true
      ? 'var(--tp-bull)'
      : deltaPositive === false
      ? 'var(--tp-bear)'
      : accent === 'bull'
      ? 'var(--tp-bull)'
      : accent === 'bear'
      ? 'var(--tp-bear)'
      : 'var(--tp-accent)';

  return (
    <div
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      data-spotlight="true"
      onClick={onClick}
      onKeyDown={(e) => {
        if (onClick && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          onClick();
        }
      }}
      onPointerMove={(e) => {
        spotMove(e);
        tiltMove(e);
      }}
      onPointerLeave={tiltLeave}
      style={tiltStyle}
      className={cn(
        'tp-card tp-card-hover p-4 transition-transform duration-150 ease-out select-none',
        onClick && 'cursor-pointer',
        className
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="tp-label truncate">{label}</span>
        {delta && (
          <span
            className={cn(
              'tp-num inline-flex items-center px-2 py-0.5 rounded-full text-2xs font-semibold shrink-0',
              deltaPositive === true
                ? 'bg-bull/15 text-bull'
                : deltaPositive === false
                ? 'bg-bear/15 text-bear'
                : 'bg-terminal-card text-terminal-muted border border-terminal-border'
            )}
          >
            {delta}
          </span>
        )}
      </div>

      <div className="mt-2 flex items-end justify-between gap-2">
        <div className={cn('tp-hero-num text-terminal-fg rounded px-0.5 -mx-0.5 truncate', flashClass)}>
          {displayedValue}
        </div>
        {sparkline && sparkline.length >= 2 && (
          <svg
            width="120"
            height="32"
            viewBox="0 0 120 32"
            fill="none"
            className="shrink-0 overflow-visible opacity-90"
            aria-hidden="true"
          >
            <defs>
              <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={strokeColor} stopOpacity="0.28" />
                <stop offset="100%" stopColor={strokeColor} stopOpacity="0" />
              </linearGradient>
            </defs>
            <path d={areaPath} fill={`url(#${gradId})`} />
            <motion.path
              d={linePath}
              stroke={strokeColor}
              strokeWidth="1.75"
              strokeLinecap="round"
              strokeLinejoin="round"
              initial={reduced ? false : { pathLength: 0, opacity: 0.4 }}
              animate={{ pathLength: 1, opacity: 1 }}
              transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
            />
          </svg>
        )}
      </div>

      {hint && <div className="mt-1.5 text-2xs text-terminal-muted truncate">{hint}</div>}
    </div>
  );
};
