import React from 'react';
import { cn } from '../../lib/cn';

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  mono?: boolean;
  leftIcon?: React.ReactNode;
  rightElement?: React.ReactNode;
  error?: string;
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ label, mono = false, leftIcon, rightElement, error, className, id, ...rest }, ref) => {
    return (
      <div className="w-full">
        {label && (
          <label htmlFor={id} className="tp-label block mb-1.5">
            {label}
          </label>
        )}
        <div className="relative flex items-center">
          {leftIcon && (
            <span className="pointer-events-none absolute left-3 text-terminal-muted flex items-center">
              {leftIcon}
            </span>
          )}
          <input
            ref={ref}
            id={id}
            className={cn(
              'h-9 w-full rounded-lg bg-terminal-bg border border-terminal-border px-3 text-sm text-terminal-fg placeholder:text-terminal-muted',
              'hover:border-terminal-border-hi transition-colors disabled:opacity-40 disabled:cursor-not-allowed',
              mono && 'tp-num uppercase',
              leftIcon && 'pl-9',
              rightElement && 'pr-9',
              error && 'border-bear',
              className
            )}
            {...rest}
          />
          {rightElement && (
            <span className="absolute right-2.5 flex items-center">{rightElement}</span>
          )}
        </div>
        {error && <p className="mt-1 text-2xs text-bear">{error}</p>}
      </div>
    );
  }
);

Input.displayName = 'Input';
