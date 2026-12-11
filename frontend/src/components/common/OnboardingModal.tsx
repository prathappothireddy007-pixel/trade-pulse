import React from 'react';
import { CheckCircle2, ShieldAlert, CandlestickChart, Cpu } from 'lucide-react';
import { apiRequest } from '../../services/api';

interface OnboardingModalProps {
  open: boolean;
  onClose: () => void;
}

export const OnboardingModal: React.FC<OnboardingModalProps> = ({ open, onClose }) => {
  if (!open) return null;

  const finish = async () => {
    try {
      await apiRequest('/api/auth/complete-onboarding', { method: 'POST' });
    } catch {
      // ignore
    }
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
      <div className="w-full max-w-2xl rounded-2xl bg-terminal-surface border border-terminal-border p-6 shadow-2xl">
        <h2 className="text-xl font-bold text-terminal-fg">Welcome to TradePulse Pro</h2>
        <p className="mt-1 text-sm text-terminal-muted">
          Your intelligent Indian stock market & automated options trading terminal. Here is how to get started safely:
        </p>

        <div className="mt-5 grid sm:grid-cols-2 gap-3">
          <div className="p-3.5 rounded-xl bg-terminal-card border border-terminal-border">
            <div className="flex items-center gap-2 text-emerald-500 font-semibold text-sm">
              <CheckCircle2 className="w-4 h-4" /> 1. Paper Mode is Active by Default
            </div>
            <p className="mt-1 text-xs text-terminal-muted">
              You start with ₹10,00,000 virtual funds and a clearly labeled Historical Replay feed. Real broker orders are disabled until you configure & authorize them.
            </p>
          </div>
          <div className="p-3.5 rounded-xl bg-terminal-card border border-terminal-border">
            <div className="flex items-center gap-2 text-blue-500 font-semibold text-sm">
              <CandlestickChart className="w-4 h-4" /> 2. 5-Minute Candlestick Analysis
            </div>
            <p className="mt-1 text-xs text-terminal-muted">
              Every strategy evaluates on completed exchange-aligned 5-minute IST candles by default, preventing repainting and duplicate signals.
            </p>
          </div>
          <div className="p-3.5 rounded-xl bg-terminal-card border border-terminal-border">
            <div className="flex items-center gap-2 text-purple-500 font-semibold text-sm">
              <Cpu className="w-4 h-4" /> 3. No-Code Strategy & Backtesting
            </div>
            <p className="mt-1 text-xs text-terminal-muted">
              Explore 15 built-in educational templates (all disabled by default), build custom rules in Strategy Builder, and test with zero look-ahead bias.
            </p>
          </div>
          <div className="p-3.5 rounded-xl bg-terminal-card border border-terminal-border">
            <div className="flex items-center gap-2 text-amber-500 font-semibold text-sm">
              <ShieldAlert className="w-4 h-4" /> 4. Risk-First Execution
            </div>
            <p className="mt-1 text-xs text-terminal-muted">
              No strategy can bypass the Risk Engine. Use the Emergency Bar at the top anytime to pause automation, cancel orders, or exit positions.
            </p>
          </div>
        </div>

        <div className="mt-6 flex justify-end">
          <button
            onClick={finish}
            className="px-5 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold"
          >
            Start in Paper Trading Mode
          </button>
        </div>
      </div>
    </div>
  );
};
