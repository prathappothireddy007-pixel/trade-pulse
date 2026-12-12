import React from 'react';
import { motion } from 'framer-motion';
import { cn } from '../../lib/cn';
import { useReducedMotion } from '../../hooks/useMotionEffects';

export interface EmptyStateProps {
  icon: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
  className?: string;
}

export const EmptyState: React.FC<EmptyStateProps> = ({
  icon,
  title,
  description,
  action,
  className,
}) => {
  const reduced = useReducedMotion();

  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center text-center py-8 px-4 rounded-xl border border-dashed border-terminal-border bg-terminal-bg/50',
        className
      )}
    >
      <motion.div
        animate={reduced ? undefined : { y: [0, -3, 0] }}
        transition={{ duration: 3, repeat: Infinity, ease: 'easeInOut' }}
        className="w-10 h-10 rounded-xl bg-terminal-card border border-terminal-border flex items-center justify-center text-accent mb-3"
      >
        {icon}
      </motion.div>
      <h3 className="text-sm font-semibold text-terminal-fg">{title}</h3>
      <p className="text-xs text-terminal-muted mt-1 max-w-sm leading-relaxed">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
};
