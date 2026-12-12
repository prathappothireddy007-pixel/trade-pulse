import React from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '../../lib/cn';

export interface SelectOption {
  value: string;
  label: string;
}

export interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  mono?: boolean;
  options?: SelectOption[];
}

export const Select = React.forwardRef<HTMLSelectElement, SelectProps>(
  ({ label, mono = false, options, children, className, id, ...rest }, ref) => {
    return (
      <div className="w-full">
        {label && (
          <label htmlFor={id} className="tp-label block mb-1.5">
            {label}
          </label>
        )}
        <div className="relative">
          <select
            ref={ref}
            id={id}
            className={cn(
              'h-9 w-full appearance-none rounded-lg bg-terminal-bg border border-terminal-border px-3 pr-8 text-sm text-terminal-fg',
              'hover:border-terminal-border-hi transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed',
              mono && 'tp-num',
              className
            )}
            {...rest}
          >
            {options
              ? options.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))
              : children}
          </select>
          <ChevronDown className="pointer-events-none w-3.5 h-3.5 text-terminal-muted absolute right-2.5 top-1/2 -translate-y-1/2" />
        </div>
      </div>
    );
  }
);

Select.displayName = 'Select';
