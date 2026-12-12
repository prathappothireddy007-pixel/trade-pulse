import React, { useEffect, useState } from 'react';
import { Clock, RefreshCw, Wifi } from 'lucide-react';
import { cn } from '../../lib/cn';
import { ConnectionMode } from '../../services/ws';
import { Tooltip } from './Tooltip';

export interface ConnectionPillProps {
  wsMode: ConnectionMode;
  lastUpdatedAt: number | null;
  provider?: string;
}

export const ConnectionPill: React.FC<ConnectionPillProps> = ({
  wsMode,
  lastUpdatedAt,
  provider = 'HISTORICAL_REPLAY',
}) => {
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const agoSec = lastUpdatedAt ? Math.max(0, Math.floor((nowMs - lastUpdatedAt) / 1000)) : null;

  const isLive = wsMode === 'connected';
  const isReconn = wsMode === 'reconnecting';

  return (
    <Tooltip
      content={
        <span>
          Feed source: <strong>{provider}</strong>. Prices in simulation mode come from deterministic exchange replay and are never presented as real-money exchange ticks unless a live broker feed is authorized.
        </span>
      }
    >
      <div
        role="status"
        aria-label={`Feed status ${isLive ? 'Live Stream' : isReconn ? 'Reconnecting' : 'Polling 6s'}`}
        className={cn(
          'inline-flex items-center gap-1.5 h-7 px-2.5 rounded-full text-2xs font-medium border shrink-0 cursor-help',
          isLive
            ? 'bg-bull/10 border-bull/30 text-bull'
            : isReconn
            ? 'bg-warn/10 border-warn/30 text-warn'
            : 'bg-terminal-card border-terminal-border text-terminal-muted'
        )}
      >
        <span
          className={cn(
            'w-1.5 h-1.5 rounded-full shrink-0',
            isLive
              ? 'bg-bull text-bull tp-pulse-dot'
              : isReconn
              ? 'bg-warn text-warn tp-pulse-dot tp-pulse-dot-slow'
              : 'bg-bull text-bull tp-pulse-dot tp-pulse-dot-slow'
          )}
          aria-hidden="true"
        />
        {isLive ? (
          <Wifi className="w-3 h-3 shrink-0" />
        ) : isReconn ? (
          <RefreshCw className="w-3 h-3 animate-spin shrink-0" />
        ) : (
          <Clock className="w-3 h-3 shrink-0" />
        )}
        <span className="whitespace-nowrap">
          {isLive ? 'Live Stream' : isReconn ? 'Reconnecting' : 'Polling 6s'}
        </span>
        {agoSec !== null && (
          <span className="hidden lg:inline tp-num opacity-75">· updated {agoSec}s ago</span>
        )}
      </div>
    </Tooltip>
  );
};
