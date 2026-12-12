import React, { useEffect, useRef, useState } from 'react';
import { HelpCircle } from 'lucide-react';
import { cn } from '../../lib/cn';

export interface TooltipProps {
  content: React.ReactNode;
  children: React.ReactNode;
  side?: 'top' | 'bottom';
  className?: string;
}

export const Tooltip: React.FC<TooltipProps> = ({
  content,
  children,
  side = 'bottom',
  className,
}) => {
  const [open, setOpen] = useState(false);
  const timerRef = useRef<number | null>(null);

  const show = () => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => setOpen(true), 200);
  };

  const hide = () => {
    if (timerRef.current) clearTimeout(timerRef.current);
    setOpen(false);
  };

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  return (
    <span
      className={cn('relative inline-flex items-center', className)}
      onMouseEnter={show}
      onMouseLeave={hide}
      onFocus={show}
      onBlur={hide}
    >
      {children}
      {open && (
        <span
          role="tooltip"
          className={cn(
            'pointer-events-none absolute left-1/2 -translate-x-1/2 z-[75] w-64 rounded-xl bg-terminal-card-hi border border-terminal-border-hi px-3 py-2 text-2xs text-terminal-fg shadow-card-hover leading-relaxed',
            side === 'bottom' ? 'top-full mt-2' : 'bottom-full mb-2'
          )}
        >
          {content}
        </span>
      )}
    </span>
  );
};

export const InfoTooltip: React.FC<{ text: string }> = ({ text }) => (
  <Tooltip content={text}>
    <button
      type="button"
      aria-label={text}
      className="inline-flex items-center text-terminal-muted hover:text-accent cursor-help"
    >
      <HelpCircle className="w-3.5 h-3.5" />
    </button>
  </Tooltip>
);
