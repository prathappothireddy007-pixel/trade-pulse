import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Activity,
  ArrowLeft,
  CheckCircle2,
  HelpCircle,
  KeyRound,
  Lock,
  Mail,
  ShieldCheck,
  TrendingUp,
  Zap,
} from 'lucide-react';
import { apiRequest, setAuthToken } from './services/api';
import { useAppStore } from './store/useAppStore';
import { TradePulseWebSocket } from './services/ws';
import { QuoteItem, UserInfo } from './types';
import { cn } from './lib/cn';
import { inr, pct, signClass } from './lib/format';
import { pageTransition } from './lib/motion';
import { TopBar } from './components/layout/TopBar';
import { TickerTape } from './components/layout/TickerTape';
import { CommandPalette } from './components/layout/CommandPalette';
import { LeftSidebar } from './components/layout/LeftSidebar';
import { EmergencyBar } from './components/layout/EmergencyBar';
import { OnboardingModal } from './components/common/OnboardingModal';
import { AssistantDrawer } from './components/common/AssistantDrawer';
import { OrderTicketModal } from './components/trading/OrderTicketModal';
import { PreLiveModal } from './components/trading/PreLiveModal';
import { Button, ErrorBoundary, Input, ToastProvider } from './components/ui';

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
  const [demoBusy, setDemoBusy] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [miniTicker, setMiniTicker] = useState<QuoteItem[]>([]);
  const [err, setErr] = useState<string | null>(initialError || null);
  const [infoMsg, setInfoMsg] = useState<string | null>(initialNotice || null);

  useEffect(() => {
    apiRequest<{ has_admin: boolean }>('/api/auth/setup-status')
      .then((res) => setHasAdmin(Boolean(res.has_admin)))
      .catch(() => {});
    apiRequest<{ google_enabled: boolean }>('/api/auth/providers')
      .then((res) => setGoogleEnabled(Boolean(res.google_enabled)))
      .catch(() => {});
    apiRequest<{ quotes: QuoteItem[] }>('/api/market/quotes?symbols=NIFTY%2050,BANKNIFTY')
      .then((res) => setMiniTicker((res.quotes || []).slice(0, 2)))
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

  const handleDemo = async () => {
    setErr(null);
    setDemoBusy(true);
    try {
      await demoLogin();
    } catch (e: any) {
      setErr(e.message);
      setDemoBusy(false);
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    setInfoMsg(null);
    setSubmitting(true);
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
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="relative min-h-screen bg-terminal-bg text-terminal-fg flex items-center justify-center p-4 sm:p-6 overflow-x-hidden">
      <div className="tp-aurora" aria-hidden="true">
        <div className="tp-aurora-inner" />
      </div>
      <div className="pointer-events-none fixed inset-0 tp-grid-bg z-0" aria-hidden="true" />

      <div className="relative z-10 w-full max-w-5xl grid lg:grid-cols-12 gap-8 items-center">
        {/* Left Hero Column */}
        <div className="lg:col-span-6 space-y-6">
          <div className="inline-flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-accent to-accent-2 flex items-center justify-center font-display font-bold text-white shadow-glow">
              TP
            </div>
            <div>
              <div className="font-display text-lg font-bold text-terminal-fg">TradePulse Pro</div>
              <div className="text-2xs text-terminal-muted">NSE &amp; BSE Options Terminal</div>
            </div>
          </div>

          <div className="space-y-3">
            <h1 className="font-display text-3xl sm:text-[36px] font-bold leading-[1.12] tracking-tight text-terminal-fg">
              Trade NSE options with clarity
            </h1>
            <p className="text-sm text-terminal-muted max-w-md leading-relaxed">
              Analyze 5-minute exchange-aligned candlesticks, inspect live option chains, and test strategies safely with virtual ₹10,00,000 Paper Trading before authorizing a live broker.
            </p>
          </div>

          <ul className="space-y-2.5 text-sm text-terminal-fg">
            <li className="flex items-center gap-2.5">
              <span className="w-7 h-7 rounded-lg bg-bull/15 border border-bull/25 text-bull flex items-center justify-center shrink-0">
                <TrendingUp className="w-4 h-4" />
              </span>
              <span>5-minute IST candlestick terminal with 20+ technical indicators &amp; patterns</span>
            </li>
            <li className="flex items-center gap-2.5">
              <span className="w-7 h-7 rounded-lg bg-accent/15 border border-accent/25 text-accent flex items-center justify-center shrink-0">
                <Activity className="w-4 h-4" />
              </span>
              <span>ATM-centered Call/Put Option Chain with Greeks, PCR &amp; payoff curves</span>
            </li>
            <li className="flex items-center gap-2.5">
              <span className="w-7 h-7 rounded-lg bg-warn/15 border border-warn/25 text-warn flex items-center justify-center shrink-0">
                <Zap className="w-4 h-4" />
              </span>
              <span>Non-bypassable Risk Engine + isolated official broker OAuth &amp; API setup</span>
            </li>
          </ul>

          {/* Real Live Mini Ticker (only shown when backend quotes resolve) */}
          {miniTicker.length > 0 && (
            <div className="grid grid-cols-2 gap-3 max-w-md pt-1">
              {miniTicker.map((q) => (
                <div key={q.trading_symbol} className="tp-card p-3 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="tp-label truncate">{q.trading_symbol}</div>
                    <div className="tp-num text-sm font-bold text-terminal-fg mt-0.5">{inr(q.ltp)}</div>
                  </div>
                  <span className={cn('tp-num text-xs font-semibold shrink-0', signClass(q.change_pct))}>
                    {pct(q.change_pct)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Right Glass Auth Panel */}
        <div className="lg:col-span-6 w-full max-w-md mx-auto">
          <div className="tp-card p-6 space-y-5 shadow-card-hover">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-bold text-terminal-fg">
                  {view === 'register'
                    ? 'Create Account'
                    : view === 'forgot'
                    ? 'Reset Password'
                    : view === 'reset'
                    ? 'Set New Password'
                    : view === 'help'
                    ? 'Help & Support'
                    : view === 'admin_bootstrap'
                    ? 'Administrator Setup'
                    : 'Sign in to TradePulse'}
                </h2>
                <p className="text-xs text-terminal-muted mt-0.5">
                  Separate from brokerage login · Encrypted sessions
                </p>
              </div>
              <Button
                variant="secondary"
                size="sm"
                leftIcon={<HelpCircle className="w-3.5 h-3.5 text-accent" />}
                onClick={() => {
                  setErr(null);
                  setInfoMsg(null);
                  setView(view === 'help' ? 'login' : 'help');
                }}
              >
                Help
              </Button>
            </div>

            {err && (
              <div className="p-2.5 rounded-lg bg-bear/15 border border-bear/40 text-xs text-bear">{err}</div>
            )}
            {infoMsg && (
              <div className="p-2.5 rounded-lg bg-bull/15 border border-bull/40 text-xs text-bull">{infoMsg}</div>
            )}

            {(view === 'login' || view === 'register') && (
              <div className="space-y-3">
                <button
                  type="button"
                  disabled={!googleEnabled || googleBusy}
                  onClick={handleGoogleSignIn}
                  title={!googleEnabled ? 'Google Sign-In requires GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET configured on the server' : undefined}
                  className={cn(
                    'w-full h-10 px-3 rounded-xl border text-xs font-semibold flex items-center justify-center gap-2 transition-colors',
                    googleEnabled
                      ? 'bg-terminal-card-hi text-terminal-fg border-terminal-border-hi hover:border-accent cursor-pointer'
                      : 'bg-terminal-card text-terminal-muted border-terminal-border opacity-40 cursor-not-allowed'
                  )}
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

                <div className="relative flex items-center text-2xs text-terminal-muted">
                  <div className="flex-1 border-t border-terminal-border" />
                  <span className="px-2.5">{view === 'register' ? 'or sign up with email' : 'or sign in with email'}</span>
                  <div className="flex-1 border-t border-terminal-border" />
                </div>
              </div>
            )}

            {view === 'help' ? (
              <div className="space-y-3 text-xs">
                <button
                  type="button"
                  onClick={() => setView('login')}
                  className="inline-flex items-center gap-1 text-accent hover:underline font-semibold cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" /> Back to Sign In
                </button>
                <div className="p-3 rounded-xl bg-terminal-bg border border-terminal-border space-y-1">
                  <div className="font-semibold text-terminal-fg flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-bull" /> Simple Account Login
                  </div>
                  <p className="text-terminal-muted leading-relaxed">
                    Create your TradePulse Pro account with your email &amp; password (or Continue with Google when configured). You never need developer keys to sign in.
                  </p>
                </div>
                <div className="p-3 rounded-xl bg-terminal-bg border border-terminal-border space-y-1">
                  <div className="font-semibold text-terminal-fg flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-accent" /> Safe Broker Connections
                  </div>
                  <p className="text-terminal-muted leading-relaxed">
                    Once inside, visit <strong>Trading Accounts</strong> to connect your broker via official OAuth or your broker API integration, or start with virtual ₹10,00,000 Paper Trading.
                  </p>
                </div>
              </div>
            ) : (
              <form onSubmit={submit} className="space-y-3">
                {(view === 'register' || view === 'admin_bootstrap') && (
                  <Input
                    label="Full Name"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    required
                    placeholder="Enter your full name"
                  />
                )}

                {view === 'admin_bootstrap' && (
                  <Input
                    label="Admin Username"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    required
                  />
                )}

                {view === 'login' && (
                  <Input
                    label="Email or Username"
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    required
                    placeholder="you@example.com"
                  />
                )}

                {(view === 'register' || view === 'forgot' || view === 'admin_bootstrap') && (
                  <Input
                    label="Email Address"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                    placeholder="you@example.com"
                  />
                )}

                {view === 'reset' && (
                  <Input
                    label="Reset Code"
                    mono
                    value={resetToken}
                    onChange={(e) => setResetToken(e.target.value)}
                    required
                    placeholder="Paste reset code from email"
                  />
                )}

                {view === 'admin_bootstrap' && (
                  <Input
                    label="Server Bootstrap Key"
                    type="password"
                    mono
                    value={bootstrapSecret}
                    onChange={(e) => setBootstrapSecret(e.target.value)}
                    required
                  />
                )}

                {view !== 'forgot' && (
                  <Input
                    label={view === 'reset' ? 'New Password (8+ chars, letter & number)' : 'Password'}
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                    placeholder={view === 'register' ? 'Minimum 8 chars (letter + number)' : 'Enter password'}
                  />
                )}

                <Button
                  type="submit"
                  variant="primary"
                  size="lg"
                  loading={submitting}
                  className="w-full"
                  leftIcon={
                    view === 'forgot' || view === 'reset' ? (
                      <KeyRound className="w-4 h-4" />
                    ) : view === 'register' ? (
                      <Mail className="w-4 h-4" />
                    ) : (
                      <Lock className="w-4 h-4" />
                    )
                  }
                >
                  {view === 'register'
                    ? 'Create TradePulse Account'
                    : view === 'forgot'
                    ? 'Send Password Reset Email'
                    : view === 'reset'
                    ? 'Reset Password'
                    : view === 'admin_bootstrap'
                    ? 'Create Initial Administrator'
                    : 'Sign In'}
                </Button>

                {view === 'login' && (
                  <Button
                    type="button"
                    variant="secondary"
                    size="lg"
                    loading={demoBusy}
                    onClick={handleDemo}
                    className="w-full border-bull/35 bg-bull/10 hover:bg-bull/20 text-bull"
                    leftIcon={<ShieldCheck className="w-4 h-4" />}
                  >
                    Continue with Paper Trading (₹10,00,000 Virtual)
                  </Button>
                )}
              </form>
            )}

            {view !== 'help' && (
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-terminal-muted pt-3 border-t border-terminal-border">
                {view === 'login' ? (
                  <>
                    <button
                      type="button"
                      onClick={() => { setErr(null); setInfoMsg(null); setView('register'); }}
                      className="text-accent hover:underline font-medium cursor-pointer"
                    >
                      Create account
                    </button>
                    <button
                      type="button"
                      onClick={() => { setErr(null); setInfoMsg(null); setView('forgot'); }}
                      className="text-accent hover:underline cursor-pointer"
                    >
                      Forgot password?
                    </button>
                    {!hasAdmin && (
                      <button
                        type="button"
                        onClick={() => { setErr(null); setInfoMsg(null); setView('admin_bootstrap'); }}
                        className="text-warn hover:underline cursor-pointer"
                      >
                        First-Time Admin Setup
                      </button>
                    )}
                  </>
                ) : view === 'forgot' ? (
                  <>
                    <button
                      type="button"
                      onClick={() => { setErr(null); setView('login'); }}
                      className="text-accent hover:underline inline-flex items-center gap-1 cursor-pointer"
                    >
                      <ArrowLeft className="w-3 h-3" /> Back to Sign In
                    </button>
                    <button
                      type="button"
                      onClick={() => { setErr(null); setView('reset'); }}
                      className="text-accent hover:underline cursor-pointer"
                    >
                      Have a reset code?
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => { setErr(null); setInfoMsg(null); setView('login'); }}
                    className="text-accent hover:underline inline-flex items-center gap-1 cursor-pointer"
                  >
                    <ArrowLeft className="w-3 h-3" /> Back to Sign In
                  </button>
                )}
              </div>
            )}
          </div>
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
    setActivePage,
    toggleSidebar,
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
  const [paletteOpen, setPaletteOpen] = useState(false);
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

  // Global keyboard shortcuts: Ctrl/Cmd+K (CommandPalette) & Ctrl/Cmd+B (Sidebar)
  useEffect(() => {
    if (!isAuthenticated) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        toggleSidebar();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isAuthenticated, toggleSidebar]);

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
      document.documentElement.dataset.tabHidden = document.hidden ? 'true' : 'false';
      if (document.hidden) {
        stopPolling();
      } else {
        refreshCoreData();
        startPolling();
      }
    };

    document.documentElement.dataset.tabHidden = document.hidden ? 'true' : 'false';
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
    <ToastProvider>
      {authLoading ? (
        <div className="min-h-screen bg-terminal-bg flex items-center justify-center text-terminal-muted text-sm">
          Initializing TradePulse Pro...
        </div>
      ) : !isAuthenticated ? (
        <LoginView initialNotice={oauthNotice} initialError={oauthError} initialResetToken={initialResetToken} />
      ) : (
        <div className={cn('relative min-h-screen flex flex-col bg-terminal-bg text-terminal-fg overflow-x-hidden', scaleClass)}>
          <div className="tp-aurora" aria-hidden="true">
            <div className="tp-aurora-inner" />
          </div>

          <div className="relative z-10 flex flex-col min-h-screen">
            <TopBar onOpenPalette={() => setPaletteOpen(true)} />
            <TickerTape />
            <EmergencyBar />
            <div className="flex flex-1 min-h-0 min-w-0">
              <LeftSidebar />
              <main className="flex-1 min-w-0 p-4 lg:p-6 overflow-y-auto">
                <div className="max-w-[1600px] mx-auto w-full space-y-4">
                  {(oauthNotice || oauthError) && (
                    <div
                      className={cn(
                        'p-3 rounded-xl border text-xs flex items-center justify-between gap-2',
                        oauthError
                          ? 'bg-bear/15 border-bear/40 text-bear'
                          : 'bg-bull/15 border-bull/40 text-bull'
                      )}
                    >
                      <span>{oauthError || oauthNotice}</span>
                      <button
                        type="button"
                        onClick={() => {
                          setOauthNotice(null);
                          setOauthError(null);
                        }}
                        className="underline text-2xs cursor-pointer shrink-0"
                      >
                        Dismiss
                      </button>
                    </div>
                  )}

                  <ErrorBoundary resetKey={activePage}>
                    <AnimatePresence mode="wait">
                      <motion.div key={activePage} {...pageTransition}>
                        {renderPage()}
                      </motion.div>
                    </AnimatePresence>
                  </ErrorBoundary>
                </div>
              </main>
            </div>
          </div>

          <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
          <AssistantDrawer />
          <OrderTicketModal />
          <PreLiveModal />
          <OnboardingModal open={showOnboarding} onClose={() => setShowOnboarding(false)} />
        </div>
      )}
    </ToastProvider>
  );
};

export default App;
