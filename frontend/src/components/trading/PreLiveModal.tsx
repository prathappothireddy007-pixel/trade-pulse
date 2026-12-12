import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, ShieldAlert, X, XCircle } from 'lucide-react';
import { apiRequest } from '../../services/api';
import { useAppStore } from '../../store/useAppStore';

export const PreLiveModal: React.FC = () => {
  const { preliveModalTarget, closePreliveModal, changeTradingMode, setActivePage } = useAppStore();
  const [checklist, setChecklist] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [ackChecked, setAckChecked] = useState(false);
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
    try {
      await changeTradingMode(preliveModalTarget, true);
      closePreliveModal();
    } catch (err: any) {
      setError(err.message || 'Activation failed.');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 overflow-y-auto">
      <div className="w-full max-w-2xl rounded-2xl bg-terminal-surface border border-red-500/50 shadow-2xl overflow-hidden text-xs">
        <div className="px-5 py-4 bg-red-950/60 border-b border-red-500/40 flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-bold text-red-200">
            <ShieldAlert className="w-5 h-5 text-red-400" />
            Pre-Live Activation Checklist ({preliveModalTarget})
          </div>
          <button onClick={closePreliveModal} className="text-red-200 hover:text-white">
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
                    className={`p-3 rounded-xl border flex items-start gap-2.5 ${
                      c.passed ? 'bg-emerald-500/10 border-emerald-500/30' : 'bg-red-500/10 border-red-500/30'
                    }`}
                  >
                    {c.passed ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                    ) : (
                      <XCircle className="w-4 h-4 text-red-500 shrink-0 mt-0.5" />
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
            <div className="p-3 rounded-xl bg-amber-500/15 border border-amber-500/40 text-amber-400 flex flex-wrap items-center justify-between gap-2">
              <span className="flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                Complete failing checks in Broker Connections or Risk Management first.
              </span>
              <div className="flex gap-2">
                <button
                  onClick={() => {
                    closePreliveModal();
                    setActivePage('brokers');
                  }}
                  className="px-2.5 py-1 rounded bg-terminal-card border border-terminal-border text-terminal-fg font-semibold"
                >
                  Open Brokers
                </button>
                <button
                  onClick={() => {
                    closePreliveModal();
                    setActivePage('risk');
                  }}
                  className="px-2.5 py-1 rounded bg-terminal-card border border-terminal-border text-terminal-fg font-semibold"
                >
                  Open Risk
                </button>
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
            <span className="text-terminal-fg">
              I understand real capital is at risk, stop-loss fills are not guaranteed during market gaps or illiquidity, and I authorize{' '}
              <strong>{preliveModalTarget}</strong> mode on my verified broker account.
            </span>
          </label>

          {error && <div className="p-2.5 rounded-lg bg-red-500/15 border border-red-500/40 text-red-400">{error}</div>}
        </div>

        <div className="px-5 py-3 bg-terminal-card border-t border-terminal-border flex justify-end gap-2">
          <button onClick={closePreliveModal} className="px-4 py-2 rounded-lg bg-terminal-bg border border-terminal-border text-terminal-fg">
            Stay Safe (Cancel)
          </button>
          <button
            onClick={activate}
            disabled={!eligible || !ackChecked}
            className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-500 disabled:opacity-40 disabled:cursor-not-allowed text-white font-bold"
          >
            Activate {preliveModalTarget}
          </button>
        </div>
      </div>
    </div>
  );
};
