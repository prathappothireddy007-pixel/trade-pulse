import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, ShieldAlert, X, XCircle } from 'lucide-react';
import { apiRequest } from '../../services/api';
import { useAppStore } from '../../store/useAppStore';
import { cn } from '../../lib/cn';
import { Button, toast } from '../ui';

export const PreLiveModal: React.FC = () => {
  const { preliveModalTarget, closePreliveModal, changeTradingMode, setActivePage } = useAppStore();
  const [checklist, setChecklist] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [ackChecked, setAckChecked] = useState(false);
  const [activating, setActivating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!preliveModalTarget) return;
    setAckChecked(false);
    setError(null);
    setLoading(true);
    apiRequest('/api/trading/prelive-checklist')
      .then(setChecklist)
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [preliveModalTarget]);

  if (!preliveModalTarget) return null;

  const isAuto = preliveModalTarget === 'AUTO_LIVE';
  const eligible = isAuto ? Boolean(checklist?.eligible_auto_live) : Boolean(checklist?.eligible_manual_live);
  const checks: any[] = checklist?.checks || [];

  const activate = async () => {
    setError(null);
    setActivating(true);
    try {
      await changeTradingMode(preliveModalTarget, true);
      toast.success(`Activated ${preliveModalTarget}`);
      closePreliveModal();
    } catch (err: any) {
      setError(err.message || 'Activation failed.');
      toast.error(err.message || 'Activation failed.');
    } finally {
      setActivating(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 overflow-y-auto" role="dialog" aria-modal="true">
      <div className="w-full max-w-2xl rounded-2xl bg-terminal-surface border border-bear/45 shadow-card-hover overflow-hidden text-xs">
        <div className="px-5 py-4 bg-bear/15 border-b border-bear/35 flex items-center justify-between">
          <div className="flex items-center gap-2 font-display text-sm font-bold text-bear">
            <ShieldAlert className="w-5 h-5" />
            Pre-Live Activation Checklist ({preliveModalTarget})
          </div>
          <button
            type="button"
            aria-label="Close checklist"
            onClick={closePreliveModal}
            className="p-1.5 rounded-lg bg-terminal-card border border-terminal-border text-terminal-muted hover:text-terminal-fg cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 max-h-[75vh] overflow-y-auto">
          <p className="text-terminal-muted leading-relaxed">
            Real-money {isAuto ? 'Automated Live Trading' : 'Manual Live Trading'} routes orders to your connected brokerage account.
            All mandatory compliance, authentication, margin, and risk checks below must pass before activation.
          </p>

          {loading ? (
            <div className="py-6 text-center text-terminal-muted">Verifying server, broker, SEBI, and risk readiness...</div>
          ) : (
            <div className="space-y-2">
              {checks
                .filter((c) => isAuto || c.required_for?.includes('MANUAL_LIVE'))
                .map((c) => (
                  <div
                    key={c.key}
                    className={cn(
                      'p-3 rounded-xl border flex items-start gap-2.5',
                      c.passed ? 'bg-bull/10 border-bull/30' : 'bg-bear/10 border-bear/30'
                    )}
                  >
                    {c.passed ? (
                      <CheckCircle2 className="w-4 h-4 text-bull shrink-0 mt-0.5" />
                    ) : (
                      <XCircle className="w-4 h-4 text-bear shrink-0 mt-0.5" />
                    )}
                    <div className="min-w-0">
                      <div className="font-semibold text-terminal-fg">{c.label}</div>
                      <div className="text-terminal-muted mt-0.5">{c.detail}</div>
                    </div>
                  </div>
                ))}
            </div>
          )}

          {!eligible && !loading && (
            <div className="p-3 rounded-xl bg-warn/15 border border-warn/40 text-warn flex flex-wrap items-center justify-between gap-2">
              <span className="flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                Complete failing checks in Trading Accounts or Risk Management first.
              </span>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    closePreliveModal();
                    setActivePage('brokers');
                  }}
                >
                  Open Brokers
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    closePreliveModal();
                    setActivePage('risk');
                  }}
                >
                  Open Risk
                </Button>
              </div>
            </div>
          )}

          <label className="flex items-start gap-2 p-3 rounded-xl bg-terminal-bg border border-terminal-border cursor-pointer">
            <input
              type="checkbox"
              checked={ackChecked}
              onChange={(e) => setAckChecked(e.target.checked)}
              disabled={!eligible}
              className="mt-0.5"
            />
            <span className="text-terminal-fg leading-snug">
              I understand real capital is at risk, stop-loss fills are not guaranteed during market gaps or illiquidity, and I authorize{' '}
              <strong>{preliveModalTarget}</strong> mode on my verified broker account.
            </span>
          </label>

          {error && <div className="p-2.5 rounded-lg bg-bear/15 border border-bear/40 text-bear">{error}</div>}
        </div>

        <div className="px-5 py-3 bg-terminal-card border-t border-terminal-border flex justify-end gap-2">
          <Button variant="secondary" onClick={closePreliveModal}>
            Stay Safe (Cancel)
          </Button>
          <Button variant="danger" loading={activating} disabled={!eligible || !ackChecked} onClick={activate}>
            Activate {preliveModalTarget}
          </Button>
        </div>
      </div>
    </div>
  );
};
