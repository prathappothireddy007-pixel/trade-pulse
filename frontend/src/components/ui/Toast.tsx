import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';
import { cn } from '../../lib/cn';
import { spring } from '../../lib/motion';

export type ToastTone = 'success' | 'error' | 'info' | 'warn';

export interface ToastPayload {
  id: string;
  title?: string;
  message: string;
  tone: ToastTone;
  durationMs: number;
}

type Listener = (item: ToastPayload) => void;
const listeners = new Set<Listener>();

function emitToast(tone: ToastTone, message: string, title?: string, durationMs = 4000) {
  const item: ToastPayload = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    title,
    message,
    tone,
    durationMs,
  };
  listeners.forEach((fn) => fn(item));
}

export const toast = {
  success: (message: string, title?: string) => emitToast('success', message, title),
  error: (message: string, title?: string) => emitToast('error', message, title),
  info: (message: string, title?: string) => emitToast('info', message, title),
  warn: (message: string, title?: string) => emitToast('warn', message, title),
};

interface ToastContextValue {
  pushToast: (tone: ToastTone, message: string, title?: string) => void;
}

const ToastContext = createContext<ToastContextValue>({
  pushToast: (tone, message, title) => emitToast(tone, message, title),
});

export const useToast = () => {
  const ctx = useContext(ToastContext);
  return {
    success: (message: string, title?: string) => ctx.pushToast('success', message, title),
    error: (message: string, title?: string) => ctx.pushToast('error', message, title),
    info: (message: string, title?: string) => ctx.pushToast('info', message, title),
    warn: (message: string, title?: string) => ctx.pushToast('warn', message, title),
  };
};

const ICON_MAP: Record<ToastTone, React.ReactNode> = {
  success: <CheckCircle2 className="w-4 h-4 text-bull shrink-0" />,
  error: <XCircle className="w-4 h-4 text-bear shrink-0" />,
  warn: <AlertTriangle className="w-4 h-4 text-warn shrink-0" />,
  info: <Info className="w-4 h-4 text-accent shrink-0" />,
};

const BAR_CLASS: Record<ToastTone, string> = {
  success: 'bg-bull',
  error: 'bg-bear',
  warn: 'bg-warn',
  info: 'bg-accent',
};

export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [items, setItems] = useState<ToastPayload[]>([]);

  const remove = useCallback((id: string) => {
    setItems((prev) => prev.filter((i) => i.id !== id));
  }, []);

  const add = useCallback(
    (item: ToastPayload) => {
      setItems((prev) => [...prev.slice(-3), item]);
      window.setTimeout(() => remove(item.id), item.durationMs);
    },
    [remove]
  );

  useEffect(() => {
    listeners.add(add);
    return () => {
      listeners.delete(add);
    };
  }, [add]);

  const pushToast = useCallback(
    (tone: ToastTone, message: string, title?: string) => {
      emitToast(tone, message, title);
    },
    []
  );

  return (
    <ToastContext.Provider value={{ pushToast }}>
      {children}
      <div
        aria-live="polite"
        className="fixed bottom-4 right-4 z-[80] flex flex-col gap-2 w-[calc(100vw-2rem)] max-w-sm pointer-events-none"
      >
        <AnimatePresence initial={false}>
          {items.map((item) => (
            <motion.div
              key={item.id}
              role="status"
              initial={{ opacity: 0, y: 16, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.96 }}
              transition={spring}
              className="pointer-events-auto relative overflow-hidden rounded-xl bg-terminal-surface border border-terminal-border-hi shadow-card-hover p-3 text-xs"
            >
              <div className="flex items-start gap-2.5">
                {ICON_MAP[item.tone]}
                <div className="flex-1 min-w-0">
                  {item.title && <div className="font-semibold text-terminal-fg mb-0.5">{item.title}</div>}
                  <div className="text-terminal-fg leading-snug break-words">{item.message}</div>
                </div>
                <button
                  type="button"
                  aria-label="Dismiss notification"
                  onClick={() => remove(item.id)}
                  className="p-0.5 rounded text-terminal-muted hover:text-terminal-fg cursor-pointer shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <motion.div
                initial={{ scaleX: 1 }}
                animate={{ scaleX: 0 }}
                transition={{ duration: item.durationMs / 1000, ease: 'linear' }}
                style={{ transformOrigin: 'left' }}
                className={cn('absolute bottom-0 left-0 right-0 h-0.5', BAR_CLASS[item.tone])}
              />
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </ToastContext.Provider>
  );
};
