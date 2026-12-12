import React, { useState } from 'react';
import { CheckCircle2, Plug, ShieldCheck } from 'lucide-react';
import { apiRequest } from '../../services/api';
import { useAppStore } from '../../store/useAppStore';
import { BrokerLogo } from './BrokerLogo';

interface OnboardingModalProps {
  open: boolean;
  onClose: () => void;
}

const BROKER_CHOICES = [
  { code: 'ZERODHA_KITE', name: 'Zerodha' },
  { code: 'ANGEL_ONE', name: 'Angel One' },
  { code: 'DHAN', name: 'Dhan' },
  { code: 'UPSTOX', name: 'Upstox' },
  { code: 'FYERS', name: 'Fyers' },
  { code: 'GROWW', name: 'Groww' },
];

export const OnboardingModal: React.FC<OnboardingModalProps> = ({ open, onClose }) => {
  const { user, setActivePage, updateUserLocal } = useAppStore();
  const [selectedBroker, setSelectedBroker] = useState<string>(user?.preferred_broker || '');
  const [saving, setSaving] = useState(false);

  if (!open) return null;

  const finish = async (path: 'connect' | 'paper') => {
    setSaving(true);
    try {
      await apiRequest('/api/auth/complete-onboarding', {
        method: 'POST',
        body: JSON.stringify({
          preferred_broker: selectedBroker || undefined,
          chosen_path: path,
        }),
      });
      updateUserLocal({
        onboarding_completed: true,
        preferred_broker: selectedBroker || user?.preferred_broker || null,
      });
    } catch {
      // allow close gracefully
    } finally {
      setSaving(false);
    }
    if (path === 'connect') {
      setActivePage('brokers');
    }
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
      <div className="w-full max-w-2xl rounded-2xl bg-terminal-surface border border-terminal-border p-6 shadow-2xl space-y-5">
        <div>
          <h2 className="text-xl font-bold text-terminal-fg">Welcome to TradePulse Pro</h2>
          <p className="mt-1.5 text-sm text-terminal-muted leading-relaxed">
            Welcome to TradePulse Pro. Connect your existing trading account or explore the platform using Paper Trading.
          </p>
        </div>

        <div className="space-y-2">
          <div className="text-xs font-semibold text-terminal-fg">Which broker do you trade with? (Optional)</div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {BROKER_CHOICES.map((b) => {
              const active = selectedBroker === b.code;
              return (
                <button
                  key={b.code}
                  type="button"
                  onClick={() => setSelectedBroker(active ? '' : b.code)}
                  className={`p-2.5 rounded-xl border text-left flex items-center gap-2.5 transition-colors ${
                    active
                      ? 'bg-blue-600/15 border-blue-500 text-terminal-fg'
                      : 'bg-terminal-card border-terminal-border text-terminal-muted hover:text-terminal-fg'
                  }`}
                >
                  <BrokerLogo brokerName={b.code} size="sm" />
                  <span className="text-xs font-semibold">{b.name}</span>
                  {active && <CheckCircle2 className="w-3.5 h-3.5 text-blue-400 ml-auto" />}
                </button>
              );
            })}
          </div>
        </div>

        <div className="p-3.5 rounded-xl bg-terminal-bg border border-terminal-border text-xs text-terminal-muted flex items-start gap-2.5">
          <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
          <span>
            You start with ₹10,00,000 virtual capital in Paper Trading Mode. Your TradePulse Pro login is completely separate from your brokerage account—broker connections always happen directly on your broker&apos;s official login page.
          </span>
        </div>

        <div className="grid sm:grid-cols-2 gap-3 pt-1">
          <button
            type="button"
            disabled={saving}
            onClick={() => finish('connect')}
            className="py-3 px-4 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold flex items-center justify-center gap-2"
          >
            <Plug className="w-4 h-4" /> Connect My Trading Account
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => finish('paper')}
            className="py-3 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold flex items-center justify-center gap-2"
          >
            <ShieldCheck className="w-4 h-4" /> Explore Paper Trading
          </button>
        </div>
      </div>
    </div>
  );
};
