import React, { useEffect, useState } from 'react';
import { ArrowLeft, KeyRound, Lock, ShieldCheck } from 'lucide-react';
import { apiRequest } from './services/api';
import { useAppStore } from './store/useAppStore';
import { TradePulseWebSocket } from './services/ws';
import { TopBar } from './components/layout/TopBar';
import { LeftSidebar } from './components/layout/LeftSidebar';
import { EmergencyBar } from './components/layout/EmergencyBar';
import { OnboardingModal } from './components/common/OnboardingModal';
import { AssistantDrawer } from './components/common/AssistantDrawer';
import { OrderTicketModal } from './components/trading/OrderTicketModal';
import { PreLiveModal } from './components/trading/PreLiveModal';

import { OverviewDashboard } from './pages/OverviewDashboard';
import { LiveCharts } from './pages/LiveCharts';
import { MarketWatch } from './pages/MarketWatch';
import { OptionsChain } from './pages/OptionsChain';
import { StockScanner } from './pages/StockScanner';
import { AlgoTrading } from './pages/AlgoTrading';
import { StrategyBuilder } from './pages/StrategyBuilder';
import { PaperTrading } from './pages/PaperTrading';
import { Backtesting } from './pages/Backtesting';
import { Orders } from './pages/Orders';
import { OpenPositions } from './pages/OpenPositions';
import { Portfolio } from './pages/Portfolio';
import { RiskManagement } from './pages/RiskManagement';
import { TradingJournal } from './pages/TradingJournal';
import { ReportsAnalytics } from './pages/ReportsAnalytics';
import { Alerts } from './pages/Alerts';
import { BrokerConnections } from './pages/BrokerConnections';
import { Settings } from './pages/Settings';

const LoginView: React.FC = () => {
  const { demoLogin, login, register } = useAppStore();
  const [view, setView] = useState<'login' | 'register' | 'forgot' | 'reset'>('login');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [password, setPassword] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    setInfoMsg(null);
    try {
      if (view === 'register') {
        await register(username, email, fullName, password);
      } else if (view === 'login') {
        await login(username, password);
      } else if (view === 'forgot') {
        const res = await apiRequest<{ message: string }>('/api/auth/forgot-password', {
          method: 'POST',
          body: JSON.stringify({ email }),
        });
        setInfoMsg(res.message);
      } else if (view === 'reset') {
        const res = await apiRequest<{ message: string }>('/api/auth/reset-password', {
          method: 'POST',
          body: JSON.stringify({ token: resetToken, new_password: password }),
        });
        setInfoMsg(res.message);
        setView('login');
        setPassword('');
      }
    } catch (error: any) {
      setErr(error.message);
    }
  };

  return (
    <div className="min-h-screen bg-terminal-bg text-terminal-fg flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl bg-terminal-surface border border-terminal-border p-6 shadow-2xl space-y-5">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-emerald-500 to-blue-600 flex items-center justify-center font-bold text-white">
            TP
          </div>
          <div>
            <h1 className="text-lg font-bold text-terminal-fg">TradePulse Pro</h1>
            <p className="text-xs text-terminal-muted">Indian Stock Market & Automated Options Terminal</p>
          </div>
        </div>

        {(view === 'login' || view === 'register') && (
          <>
            <button
              onClick={() => demoLogin().catch((e) => setErr(e.message))}
              className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-bold flex items-center justify-center gap-2"
            >
              <ShieldCheck className="w-4 h-4" /> Enter Paper Trading Mode (Isolated Demo)
            </button>

            <div className="relative flex items-center text-xs text-terminal-muted">
              <div className="flex-1 border-t border-terminal-border" />
              <span className="px-2">or sign in with credentials</span>
              <div className="flex-1 border-t border-terminal-border" />
            </div>
          </>
        )}

        <form onSubmit={submit} className="space-y-3 text-xs">
          {(view === 'login' || view === 'register') && (
            <div>
              <label className="text-terminal-muted block mb-1">Username</label>
              <input
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                required
                className="w-full px-3 py-2 rounded-lg bg-terminal-bg border border-terminal-border text-terminal-fg"
              />
            </div>
          )}

          {view === 'register' && (
            <div>
              <label className="text-terminal-muted block mb-1">Full Name</label>
              <input
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                required
                className="w-full px-3 py-2 rounded-lg bg-terminal-bg border border-terminal-border text-terminal-fg"
              />
            </div>
          )}

          {(view === 'register' || view === 'forgot') && (
            <div>
              <label className="text-terminal-muted block mb-1">Email</label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                className="w-full px-3 py-2 rounded-lg bg-terminal-bg border border-terminal-border text-terminal-fg"
              />
            </div>
          )}

          {view === 'reset' && (
            <div>
              <label className="text-terminal-muted block mb-1">Reset Token</label>
              <input
                value={resetToken}
                onChange={(e) => setResetToken(e.target.value)}
                required
                placeholder="Paste reset token"
                className="w-full px-3 py-2 rounded-lg bg-terminal-bg border border-terminal-border text-terminal-fg font-mono"
              />
            </div>
          )}

          {view !== 'forgot' && (
            <div>
              <label className="text-terminal-muted block mb-1">
                {view === 'reset' ? 'New Password (8+ chars, letter & number)' : 'Password'}
              </label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                className="w-full px-3 py-2 rounded-lg bg-terminal-bg border border-terminal-border text-terminal-fg"
              />
            </div>
          )}

          {err && <div className="p-2 rounded bg-red-500/15 border border-red-500/40 text-red-400">{err}</div>}
          {infoMsg && <div className="p-2 rounded bg-emerald-500/15 border border-emerald-500/40 text-emerald-400">{infoMsg}</div>}

          <button
            type="submit"
            className="w-full py-2.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-semibold flex items-center justify-center gap-1.5"
          >
            {view === 'forgot' || view === 'reset' ? <KeyRound className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
            {view === 'register'
              ? 'Create Trader Account'
              : view === 'forgot'
              ? 'Request Password Reset Link'
              : view === 'reset'
              ? 'Reset Password'
              : 'Sign In'}
          </button>
        </form>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-terminal-muted">
          {view === 'login' ? (
            <>
              <button onClick={() => { setErr(null); setInfoMsg(null); setView('register'); }} className="text-blue-400 hover:underline">
                Create account
              </button>
              <button onClick={() => { setErr(null); setInfoMsg(null); setView('forgot'); }} className="text-blue-400 hover:underline">
                Forgot password?
              </button>
            </>
          ) : view === 'forgot' ? (
            <>
              <button onClick={() => { setErr(null); setView('login'); }} className="text-blue-400 hover:underline inline-flex items-center gap-1">
                <ArrowLeft className="w-3 h-3" /> Back to Sign In
              </button>
              <button onClick={() => { setErr(null); setView('reset'); }} className="text-blue-400 hover:underline">
                Have a reset token?
              </button>
            </>
          ) : (
            <button onClick={() => { setErr(null); setInfoMsg(null); setView('login'); }} className="text-blue-400 hover:underline inline-flex items-center gap-1">
              <ArrowLeft className="w-3 h-3" /> Back to Sign In
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export const App: React.FC = () => {
  const {
    isAuthenticated,
    authLoading,
    user,
    activePage,
    fontSize,
    bootstrapSession,
    refreshCoreData,
    updateQuotesBatch,
    pushAlert,
    setConnectionMode,
  } = useAppStore();

  const [showOnboarding, setShowOnboarding] = useState(false);

  useEffect(() => {
    bootstrapSession();
  }, []);

  useEffect(() => {
    if (user && !user.onboarding_completed) {
      setShowOnboarding(true);
    }
  }, [user?.id]);

  useEffect(() => {
    if (!isAuthenticated) return;

    const ws = new TradePulseWebSocket(
      (msg) => {
        if (msg.type === 'QUOTES_BATCH' && Array.isArray(msg.data)) {
          updateQuotesBatch(msg.data);
        } else if (msg.type === 'ALERT' && msg.data) {
          pushAlert(msg.data);
        } else if (msg.type === 'POSITIONS_UPDATED') {
          refreshCoreData();
        }
      },
      (mode) => setConnectionMode(mode)
    );
    ws.connect();

    let pollId: number | null = null;

    const startPolling = () => {
      if (pollId !== null) return;
      pollId = window.setInterval(() => {
        if (!document.hidden) {
          refreshCoreData();
        }
      }, 6000);
    };

    const stopPolling = () => {
      if (pollId !== null) {
        clearInterval(pollId);
        pollId = null;
      }
    };

    const handleVisibilityChange = () => {
      if (document.hidden) {
        stopPolling();
      } else {
        refreshCoreData();
        startPolling();
      }
    };

    if (!document.hidden) {
      startPolling();
    }
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      ws.disconnect();
      stopPolling();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [isAuthenticated]);

  if (authLoading) {
    return (
      <div className="min-h-screen bg-terminal-bg flex items-center justify-center text-terminal-muted text-sm">
        Initializing TradePulse Pro...
      </div>
    );
  }

  if (!isAuthenticated) {
    return <LoginView />;
  }

  const renderPage = () => {
    switch (activePage) {
      case 'overview':
        return <OverviewDashboard />;
      case 'charts':
        return <LiveCharts />;
      case 'watchlist':
        return <MarketWatch />;
      case 'options_chain':
        return <OptionsChain />;
      case 'scanner':
        return <StockScanner />;
      case 'algo':
        return <AlgoTrading />;
      case 'strategy_builder':
        return <StrategyBuilder />;
      case 'paper_trading':
        return <PaperTrading />;
      case 'backtesting':
        return <Backtesting />;
      case 'orders':
        return <Orders />;
      case 'positions':
        return <OpenPositions />;
      case 'portfolio':
        return <Portfolio />;
      case 'risk':
        return <RiskManagement />;
      case 'journal':
        return <TradingJournal />;
      case 'analytics':
        return <ReportsAnalytics />;
      case 'alerts':
        return <Alerts />;
      case 'brokers':
        return <BrokerConnections />;
      case 'settings':
        return <Settings />;
      default:
        return <OverviewDashboard />;
    }
  };

  const scaleClass =
    fontSize === 'compact' ? 'font-scale-compact' : fontSize === 'large' ? 'font-scale-large' : 'font-scale-normal';

  return (
    <div className={`min-h-screen flex flex-col bg-terminal-bg text-terminal-fg overflow-x-hidden ${scaleClass}`}>
      <TopBar />
      <EmergencyBar />
      <div className="flex flex-1 min-h-0 min-w-0">
        <LeftSidebar />
        <main className="flex-1 min-w-0 p-3 lg:p-5 overflow-y-auto">{renderPage()}</main>
      </div>
      <AssistantDrawer />
      <OrderTicketModal />
      <PreLiveModal />
      <OnboardingModal open={showOnboarding} onClose={() => setShowOnboarding(false)} />
    </div>
  );
};

export default App;
