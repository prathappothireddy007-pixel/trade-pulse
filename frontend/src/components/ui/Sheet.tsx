import React, { useEffect } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { X } from 'lucide-react';
import { cn } from '../../lib/cn';
import { spring } from '../../lib/motion';

export interface SheetProps {
  open: boolean;
  onClose: () => void;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}

export const Sheet: React.FC<SheetProps> = ({
  open,
  onClose,
  title,
  subtitle,
  children,
  className,
}) => {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-[70] flex justify-end" role="dialog" aria-modal="true">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/55 backdrop-blur-sm"
          />
          <motion.aside
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={spring}
            className={cn(
              'relative z-10 h-full w-full sm:max-w-lg bg-terminal-surface border-l border-terminal-border-hi shadow-card-hover flex flex-col',
              className
            )}
          >
            <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-terminal-border">
              <div className="min-w-0">
                <h2 className="font-display text-lg font-bold text-terminal-fg truncate">{title}</h2>
                {subtitle && <p className="text-xs text-terminal-muted mt-0.5">{subtitle}</p>}
              </div>
              <button
                type="button"
                aria-label="Close panel"
                onClick={onClose}
                className="p-1.5 rounded-lg bg-terminal-card border border-terminal-border text-terminal-muted hover:text-terminal-fg cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-5">{children}</div>
          </motion.aside>
        </div>
      )}
    </AnimatePresence>
  );
};
