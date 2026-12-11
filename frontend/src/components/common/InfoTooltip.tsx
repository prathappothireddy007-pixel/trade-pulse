import React, { useState } from 'react';
import { HelpCircle } from 'lucide-react';

interface InfoTooltipProps {
  text: string;
}

export const InfoTooltip: React.FC<InfoTooltipProps> = ({ text }) => {
  const [open, setOpen] = useState(false);
  return (
    <span
      className="relative inline-flex items-center ml-1 cursor-help"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onClick={() => setOpen((o) => !o)}
    >
      <HelpCircle className="w-3.5 h-3.5 text-slate-400 hover:text-blue-400" />
      {open && (
        <span className="absolute z-50 bottom-full left-1/2 -translate-x-1/2 mb-1.5 w-60 p-2 rounded-lg bg-slate-900 border border-slate-700 text-xs text-slate-200 shadow-xl pointer-events-none">
          {text}
        </span>
      )}
    </span>
  );
};
