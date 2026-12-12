import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  HelpCircle,
  KeyRound,
  Lock,
  Mail,
  ShieldCheck,
} from 'lucide-react';
import { apiRequest, setAuthToken } from './services/api';
import { useAppStore } from './store/useAppStore';
import { TradePulseWebSocket } from './services/ws';
import { UserInfo } from './types';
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
import { AdminSetup } from './pages/AdminSetup';

interface LoginViewProps {
  initialNotice?: string | null;
  initialError?: string | null;
  initialResetToken?: string | null;
}

const LoginView: React.FC<LoginViewProps> = ({ initialNotice, initialError, initialResetToken }) => {
  const { demoLogin, login, register, bootstrapSession } = useAppStore();
  const [view, setView] = useState<'login' | 'help' | 'register' | 'forgot' | 'reset' | 'admin_bootstrap'>(
    initialResetToken ? 'reset' : 'login'
  );
  const [identifier, setIdentifier] = useState('');
  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [resetToken, setResetToken] = useState(initialResetToken || '');
  const [bootstrapSecret, setBootstrapSecret] = useState('');
  const [hasAdmin, setHasAdmin] = useState<boolean>(true);
  const [googleEnabled, setGoogleEnabled] = useState<boolean>(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [err, setErr] = useState<string | null>(initialError || null);
  const [infoMsg, setInfoMsg] = useState<string | null>(initialNotice || null);

  useEffect(() => {
    apiRequest<{ has_admin: boolean }>('/api/auth/setup-status')
      .then((res) => setHasAdmin(Boolean(res.has_admin)))
      .catch(() => {});
    apiRequest<{ google_enabled: boolean }>('/api/auth/providers')
      .then((res) => setGoogleEnabled(Boolean(res.google_enabled)))
      .catch(() => {});
  }, []);

  const handleGoogleSignIn = async () => {
    setErr(null);
    setInfoMsg(null);
    setGoogleBusy(true);
    try {
      const res = await apiRequest<{ oauth_url: string }>('/api/auth/google/start', {
        method: 'POST',
        body: JSON.stringify({ return_origin: window.location.origin }),
      });
      if (res.oauth_url) {
        window.location.assign(res.oauth_url);
      }
    } catch (error: any) {
      setErr(error.message);
      setGoogleBusy(false);
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    setInfoMsg(null);
    try {
      if (view === 'register') {
        await register(email, fullName, password);
      } else if (view === 'login') {
        await login(identifier, password);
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
      } else if (view === 'admin_bootstrap') {
        const res = await apiRequest<{ access_token: string; user: UserInfo }>('/api/auth/admin-bootstrap', {
          method: 'POST',
          body: JSON.stringify({
            username,
            email,
            full_name: fullName || 'Platform Administrator',
            password,
            bootstrap_secret: bootstrapSecret,
          }),
        });
        setAuthToken(res.access_token);
        await bootstrapSession();
      }
    } catch (error: any) {
      setErr(error.message);
    }
  };

  return (
    <div className="min-h-screen bg-terminal-bg text-terminal-fg flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl bg-terminal-surface border border-terminal-border p-6 shadow-2xl space-y-5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-emerald-500 to-blue-600 flex items-center justify-center font-bold text-white">
              TP
            </div>
            <div>
              <h1 className="text-lg font-bold text-terminal-fg">TradePulse Pro</h1>
              <p className="text-xs text-terminal-muted">Indian Stock Market &amp; Options Trading</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setErr(null);
              setInfoMsg(null);
              setView(view === 'help' ? 'login' : 'help');
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-terminal-card border border-terminal-border text-xs text-terminal-fg hover:border-blue-500"
          >
            <HelpCircle className="w-3.5 h-3.5 text-blue-400" />
            <span>Help &amp; Support</span>
          </button>
        </div>

        {err && <div className="p-2.5 rounded-lg bg-red-500/15 border border-red-500/40 text-xs text-red-400">{err}</div>}
        {infoMsg && <div className="p-2.5 rounded-lg bg-emerald-500/15 border border-emerald-500/40 text-xs text-emerald-400">{infoMsg}</div>}

        {(view === 'login' || view === 'register') && (
          <div className="space-y-2.5">
            <button
              type="button"
              disabled={!googleEnabled || googleBusy}
              onClick={handleGoogleSignIn}
              title={!googleEnabled ? 'Google Sign-In requires GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET configured on the server' : undefined}
              className={`w-full py-2.5 px-3 rounded-xl border text-xs font-semibold flex items-center justify-center gap-2 transition-colors ${
                googleEnabled
                  ? 'bg-white text-slate-900 border-slate-300 hover:bg-slate-100'
                  : 'bg-terminal-card text-terminal-muted border-terminal-border cursor-not-allowed'
              }`}
            >
              <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z" />
                <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24z" />
                <path fill="#FBBC05" d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14z" />
                <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96z" />
              </svg>
              <span>
                {googleBusy
                  ? 'Redirecting to Google...'
                  : googleEnabled
                  ? 'Continue with Google'
                  : 'Continue with Google (Server Setup Pending)'}
              </span>
            </button>

            <div className="relative flex items-center text-xs text-terminal-muted">
              <div className="flex-1 border-t border-terminal-border" />
              <span className="px-2">{view === 'register' ? 'or sign up with email' : 'or sign in with email'}</span>
              <div className="flex-1 border-t border-terminal-border" />
            </div>
          </div>
        )}

        {view === 'help' ? (
          <div className="space-y-3 text-xs">
            <button
              type="button"
              onClick={() => setView('login')}
              className="inline-flex items-center gap-1 text-blue-400 hover:underline font-semibold"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> Back to Sign In
            </button>

            <div className="space-y-2.5">
              <div className="p-3 rounded-xl bg-terminal-bg border border-terminal-border space-y-1">
                <div className="font-semibold text-terminal-fg flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-500" /> Simple Account Login
                </div>
                <p className="text-terminal-muted leading-relaxed">
                  Create your TradePulse Pro account with your email &amp; password (or Continue with Google when configured). You never need API keys or developer credentials to sign in.
                </p>
              </div>
              <div className="p-3 rounded-xl bg-terminal-bg border border-terminal-border space-y-1">
                <div className="font-semibold text-terminal-fg flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-blue-400" /> Safe Broker Connections
                </div>
                <p className="text-terminal-muted leading-relaxed">
                  Your TradePulse Pro login is separate from your brokerage account. Once inside, open <strong>Trading Accounts</strong> to connect your broker through its official sign-in page, or practice first with ₹10,00,000 Paper Trading.
                </p>
              </div>
            </div>
          </div>
        ) : (
          <form onSubmit={submit} className="space-y-3 text-xs">
            {(view === 'register' || view === 'admin_bootstrap') && (
              <div>
                <label className="text-terminal-muted block mb-1">Full Name</label>
                <input
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  required
                  placeholder="Enter your full name"
                  className="w-full px-3 py-2 rounded-lg bg-terminal-bg border border-terminal-border text-terminal-fg"
                />
              </div>
            )}

            {view === 'admin_bootstrap' && (
              <div>
                <label className="text-terminal-muted block mb-1">Admin Username</label>
                <input
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  required
                  className="w-full px-3 py-2 rounded-lg bg-terminal-bg border border-terminal-border text-terminal-fg"
                />
              </div>
            )}

            {view === 'login' && (
              <div>
                <label className="text-terminal-muted block mb-1">Email or Username</label>
                <input
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  required
                  placeholder="you@example.com"
                  className="w-full px-3 py-2 rounded-lg bg-terminal-bg border border-terminal-border text-terminal-fg"
                />
              </div>
            )}

            {(view === 'register' || view === 'forgot' || view === 'admin_bootstrap') && (
              <div>
                <label className="text-terminal-muted block mb-1">Email Address</label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  placeholder="you@example.com"
                  className="w-full px-3 py-2 rounded-lg bg-terminal-bg border border-terminal-border text-terminal-fg"
                />
              </div>
            )}

            {view === 'reset' && (
              <div>
                <label className="text-terminal-muted block mb-1">Reset Code</label>
                <input
                  value={resetToken}
                  onChange={(e) => setResetToken(e.target.value)}
                  required
                  placeholder="Paste reset code from email"
                  className="w-full px-3 py-2 rounded-lg bg-terminal-bg border border-terminal-border text-terminal-fg font-mono"
                />
              </div>
            )}

            {view === 'admin_bootstrap' && (
              <div>
                <label className="text-terminal-muted block mb-1">Server Bootstrap Key</label>
                <input
                  type="password"
                  value={bootstrapSecret}
                  onChange={(e) => setBootstrapSecret(e.target.value)}
                  required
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
                  placeholder={view === 'register' ? 'Minimum 8 chars (letter + number)' : 'Enter password'}
                  className="w-full px-3 py-2 rounded-lg bg-terminal-bg border border-terminal-border text-terminal-fg"
                />
              </div>
            )}

            <button
              type="submit"
              className="w-full py-2.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-semibold flex items-center justify-center gap-1.5"
            >
              {view === 'forgot' || view === 'reset' ? (
                <KeyRound className="w-3.5 h-3.5" />
              ) : view === 'register' ? (
                <Mail className="w-3.5 h-3.5" />
              ) : (
                <Lock className="w-3.5 h-3.5" />
              )}
              {view === 'register'
                ? 'Create TradePulse Account'
                : view === 'forgot'
                ? 'Send Password Reset Email'
                : view === 'reset'
                ? 'Reset Password'
                : view === 'admin_bootstrap'
                ? 'Create Initial Administrator'
                : 'Sign In'}
            </button>

            {view === 'login' && (
              <button
                type="button"
                onClick={() => demoLogin().catch((e) => setErr(e.message))}
                className="w-full py-2.5 rounded-xl bg-emerald-600/15 border border-emerald-500/40 hover:bg-emerald-600/25 text-emerald-500 text-xs font-bold flex items-center justify-center gap-2"
              >
                <ShieldCheck className="w-4 h-4" /> Explore Paper Trading (₹10,00,000 Virtual)
              </button>
            )}
          </form>
        )}

        {view !== 'help' && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-terminal-muted pt-2 border-t border-terminal-border">
            {view === 'login' ? (
              <>
                <button onClick={() => { setErr(null); setInfoMsg(null); setView('register'); }} className="text-blue-400 hover:underline font-medium">
                  Create account
                </button>
                <button onClick={() => { setErr(null); setInfoMsg(null); setView('forgot'); }} className="text-blue-400 hover:underline">
                  Forgot password?
                </button>
                {!hasAdmin && (
                  <button onClick={() => { setErr(null); setInfoMsg(null); setView('admin_bootstrap'); }} className="text-amber-400 hover:underline">
                    First-Time Admin Setup
                  </button>
                )}
              </>
            ) : view === 'forgot' ? (
              <>
                <button onClick={() => { setErr(null); setView('login'); }} className="text-blue-400 hover:underline inline-flex items-center gap-1">
                  <ArrowLeft className="w-3 h-3" /> Back to Sign In
                </button>
                <button onClick={() => { setErr(null); setView('reset'); }} className="text-blue-400 hover:underline">
                  Have a reset code?
                </button>
              </>
            ) : (
              <button onClick={() => { setErr(null); setInfoMsg(null); setView('login'); }} className="text-blue-400 hover:underline inline-flex items-center gap-1">
                <ArrowLeft className="w-3 h-3" /> Back to Sign In
              </button>
            )}
          </div>
        )}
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
    setActivePage,
    fontSize,
    bootstrapSession,
    completeBrokerHandoff,
    updateUserLocal,
    refreshCoreData,
    updateQuotesBatch,
    pushAlert,
    setConnectionMode,
  } = useAppStore();

  const [showOnboarding, setShowOnboarding] = useState(false);
  const [oauthNotice, setOauthNotice] = useState<string | null>(null);
  const [oauthError, setOauthError] = useState<string | null>(null);
  const [initialResetToken, setInitialResetToken] = useState<string | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const handoffCode = params.get('auth_handoff') || params.get('broker_handoff');
    const isBrokerFlow = Boolean(params.get('broker_handoff'));
    const connectedBroker = params.get('broker_connected');
    const verifyToken = params.get('verify_email');
    const resetTok = params.get('reset_token');
    const authErr = params.get('auth_error') || params.get('broker_error');

    if (resetTok) {
      setInitialResetToken(resetTok);
      window.history.replaceState({}, '', window.location.pathname);
    }

    if (verifyToken) {
      window.history.replaceState({}, '', window.location.pathname);
      apiRequest('/api/auth/verify-email', {
        method: 'POST',
        body: JSON.stringify({ token: verifyToken }),
      })
        .then(() => {
          setOauthNotice('Email verified cleanly.');
          updateUserLocal({ email_verified: true });
        })
        .catch((e: any) => setOauthError(e.message));
    }

    if (handoffCode) {
      window.history.replaceState({}, '', window.location.pathname);
      completeBrokerHandoff(handoffCode)
        .then(() => {
          setOauthNotice(
            isBrokerFlow ? 'Trading account verified via official broker sign-in.' : 'Signed in cleanly with Google.'
          );
          if (isBrokerFlow) {
            setActivePage('brokers');
          }
        })
        .catch((e: any) => {
          setOauthError(e.message || 'Could not complete sign-in.');
          bootstrapSession();
        });
      return;
    }

    if (connectedBroker) {
      window.history.replaceState({}, '', window.location.pathname);
      setOauthNotice(`${connectedBroker} trading account connected and synchronized.`);
      setActivePage('brokers');
    } else if (authErr) {
      window.history.replaceState({}, '', window.location.pathname);
      setOauthError(authErr);
    }

    bootstrapSession();
  }, []);

  useEffect(() => {
    if (user && !user.onboarding_completed && !user.is_demo) {
      setShowOnboarding(true);
    } else {
      setShowOnboarding(false);
    }
  }, [user?.id, user?.onboarding_completed, user?.is_demo]);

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
    return <LoginView initialNotice={oauthNotice} initialError={oauthError} initialResetToken={initialResetToken} />;
  }

  const isAdmin = (user?.role || '').toUpperCase() === 'ADMIN';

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
      case 'admin_setup':
        return isAdmin ? <AdminSetup /> : <OverviewDashboard />;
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
        <main className="flex-1 min-w-0 p-3 lg:p-5 overflow-y-auto">
          {(oauthNotice || oauthError) && (
            <div
              className={`mb-3 p-3 rounded-lg border text-xs flex items-center justify-between gap-2 ${
                oauthError ? 'bg-red-500/15 border-red-500/40 text-red-400' : 'bg-emerald-500/15 border-emerald-500/40 text-emerald-500'
              }`}
            >
              <span>{oauthError || oauthNotice}</span>
              <button
                onClick={() => {
                  setOauthNotice(null);
                  setOauthError(null);
                }}
                className="underline text-[11px]"
              >
                Dismiss
              </button>
            </div>
          )}
          {renderPage()}
        </main>
      </div>
      <AssistantDrawer />
      <OrderTicketModal />
      <PreLiveModal />
      <OnboardingModal open={showOnboarding} onClose={() => setShowOnboarding(false)} />
    </div>
  );
};

export default App;
