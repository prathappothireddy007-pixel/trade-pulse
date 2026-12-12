import React, { useEffect, useRef, useState } from 'react';
import { cn } from '../../lib/cn';

export interface ModeBannerProps {
  mode: string;
  dataProvider?: string;
}

export const ModeBanner: React.FC<ModeBannerProps> = ({
  mode,
  dataProvider = 'HISTORICAL_REPLAY',
}) => {
  const prevRef = useRef(mode);
  const [flash, setFlash] = useState(false);

  useEffect(() => {
    if (prevRef.current !== mode) {
      prevRef.current = mode;
      setFlash(true);
      const t = window.setTimeout(() => setFlash(false), 200);
      return () => clearTimeout(t);
    }
  }, [mode]);

  const bannerConfig =
    mode === 'PAPER'
      ? {
          cls: 'bg-warn/15 border-warn/30 text-warn',
          label: 'PAPER TRADING MODE — Virtual ₹10,00,000 Funds · Real Broker Never Reached',
        }
      : mode === 'MANUAL_LIVE' || mode === 'AUTO_LIVE'
      ? {
          cls: 'bg-bull/15 border-bull/30 text-bull',
          label: `${mode.replace('_', ' ')} — Real Authorized Broker Connection Active`,
        }
      : {
          cls: 'bg-accent/15 border-accent/30 text-accent',
          label: `${mode} MODE — Analysis Only (No Automated Orders)`,
        };

  return (
    <div
      className={cn(
        'h-6 px-3 sm:px-4 border-b text-2xs font-semibold flex items-center justify-between gap-2 transition-opacity duration-200',
        bannerConfig.cls,
        flash && 'brightness-125'
      )}
    >
      <span className="truncate">{bannerConfig.label}</span>
      <span className="hidden sm:inline tp-num opacity-85 shrink-0">Feed: {dataProvider}</span>
    </div>
  );
};
