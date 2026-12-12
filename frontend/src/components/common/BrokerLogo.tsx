import React from 'react';

const BROKER_BRANDS: Record<string, { abbr: string; bg: string; border: string; text: string }> = {
  ZERODHA_KITE: { abbr: 'Z', bg: 'bg-sky-500/15', border: 'border-sky-500/40', text: 'text-sky-400' },
  ANGEL_ONE: { abbr: 'AO', bg: 'bg-orange-500/15', border: 'border-orange-500/40', text: 'text-orange-400' },
  DHAN: { abbr: 'Dh', bg: 'bg-emerald-500/15', border: 'border-emerald-500/40', text: 'text-emerald-400' },
  UPSTOX: { abbr: 'Up', bg: 'bg-violet-500/15', border: 'border-violet-500/40', text: 'text-violet-400' },
  FYERS: { abbr: 'Fy', bg: 'bg-blue-500/15', border: 'border-blue-500/40', text: 'text-blue-400' },
  GROWW: { abbr: 'Gr', bg: 'bg-teal-500/15', border: 'border-teal-500/40', text: 'text-teal-400' },
  SIMULATED: { abbr: 'TP', bg: 'bg-slate-500/15', border: 'border-slate-500/40', text: 'text-slate-300' },
};

export const BrokerLogo: React.FC<{ brokerName: string; size?: 'sm' | 'md' }> = ({ brokerName, size = 'md' }) => {
  const b = BROKER_BRANDS[brokerName.toUpperCase()] || BROKER_BRANDS.SIMULATED;
  const dim = size === 'sm' ? 'w-8 h-8 text-xs' : 'w-10 h-10 text-sm';
  return (
    <div
      className={`${dim} ${b.bg} ${b.border} ${b.text} border rounded-xl font-extrabold flex items-center justify-center shrink-0 select-none`}
      aria-hidden="true"
    >
      {b.abbr}
    </div>
  );
};
