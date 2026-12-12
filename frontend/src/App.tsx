import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  ExternalLink,
  HelpCircle,
  KeyRound,
  Lock,
  Plug,
  Shield,
  ShieldCheck,
} from 'lucide-react';
import { apiRequest, setAuthToken } from './services/api';
import { useAppStore } from './store/useAppStore';
import { TradePulseWebSocket } from './services/ws';
import { BrokerCatalogItem, UserInfo } from './types';
import { TopBar } from './components/layout/TopBar';
import { LeftSidebar } from './components/layout/LeftSidebar';
import { EmergencyBar } from './components/layout/EmergencyBar';
import { OnboardingModal } from './components/common/OnboardingModal';
import { AssistantDrawer } from './components/common/AssistantDrawer';
import { BrokerLogo } from './components/common/BrokerLogo';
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
}

const LoginView: React.FC<LoginViewProps> = ({ initialNotice, initialError }) => {
  const { demoLogin, login, register, bootstrapSession } = useAppStore();
  const [view, setView] = useState<'login' | 'brokers' | 'help' | 'register' | 'forgot' | 'reset' | 'admin_bootstrap'>('login');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [password, setPassword] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [bootstrapSecret, setBootstrapSecret] = useState('');
  const [hasAdmin, setHasAdmin] = useState<boolean>(true);
  const [catalog, setCatalog] = useState<BrokerCatalogItem[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [connectingBroker, setConnectingBroker] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(initialError || null);
  const [infoMsg, setInfoMsg] = useState<string | null>(initialNotice || null);

  useEffect(() => {
    apiRequest<{ has_admin: boolean }>('/api/auth/setup-status')
      .then((res) => setHasAdmin(Boolean(res.has_admin)))
      .catch(() => {});
  }, []);

  const openBrokerSelection = async () => {
    setErr(null);
    setInfoMsg(null);
    setView('brokers');
    setCatalogLoading(true);
    try {
      const res = await apiRequest<{ brokers: BrokerCatalogItem[] }>('/api/brokers/catalog');
      setCatalog(res.brokers || []);
    } catch (error: any) {
      setErr(error.message);
    } finally {
      setCatalogLoading(false);
    }
  };

  const connectWithBroker = async (brokerName: string) => {
    setErr(null);
    setConnectingBroker(brokerName);
    try {
      const res = await apiRequest<{ oauth_url: string }>('/api/brokers/oauth/start', {
        method: 'POST',
        body: JSON.stringify({
          broker_name: brokerName,
          flow_intent: 'login',
          return_origin: window.location.origin,
        }),
      });
      if (res.oauth_url) {
        window.location.assign(res.oauth_url);
      }
    } catch (error: any) {
      setErr(error.message);
      setConnectingBroker(null);
    }
  };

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
      <div className="w-full max-w-lg rounded-2xl bg-terminal-surface border border-terminal-border p-6 shadow-2xl space-y-5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-emerald-500 to-blue-600 flex items-center justify-center font-bold text-white">
              TP
            </div>
            <div>
              <h1 className="text-lg font-bold text-terminal-fg">TradePulse Pro</h1>
              <p className="text-xs text-terminal-muted">Indian Stock Market &amp; Automated Options Trading</p>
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

        {view === 'login' && (
          <>
            {/* Quick Simple Entry Actions */}
            <div className="grid sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={openBrokerSelection}
                className="py-2.5 px-3 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold flex items-center justify-center gap-2"
              >
                <Plug className="w-4 h-4" /> Connect Trading Account
              </button>
              <button
                type="button"
                onClick={() => demoLogin().catch((e) => setErr(e.message))}
                className="py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center justify-center gap-2"
              >
                <ShieldCheck className="w-4 h-4" /> Continue with Paper Trading
              </button>
            </div>

            <div className="relative flex items-center text-xs text-terminal-muted">
              <div className="flex-1 border-t border-terminal-border" />
              <span className="px-2">Sign in to TradePulse Pro</span>
              <div className="flex-1 border-t border-terminal-border" />
            </div>
          </>
        )}

        {view === 'brokers' ? (
          <div className="space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={() => {
                  setErr(null);
                  setView('login');
                }}
                className="inline-flex items-center gap-1 text-blue-400 hover:underline font-semibold"
              >
                <ArrowLeft className="w-3.5 h-3.5" /> Back to Sign In
              </button>
              <span className="text-terminal-muted">Choose your stock broker</span>
            </div>

            <p className="text-terminal-muted leading-relaxed">
              Select your existing broker below. Where partner login is active, you sign in directly on your broker&apos;s official page with OTP/2FA. For individual-setup brokers, sign into TradePulse first to connect your own private brokerage account in <strong>Trading Accounts</strong>.
            </p>

            {catalogLoading ? (
              <div className="py-6 text-center text-terminal-muted">Loading supported brokers...</div>
            ) : (
              <div className="space-y-2 max-h-[340px] overflow-y-auto pr-1">
                {catalog.map((b) => (
                  <div key={b.broker_name} className="p-3 rounded-xl bg-terminal-bg border border-terminal-border flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <BrokerLogo brokerName={b.broker_name} size="sm" />
                      <div className="min-w-0">
                        <div className="font-bold text-sm text-terminal-fg flex flex-wrap items-center gap-2">
                          <span>{b.display_name}</span>
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                              b.can_platform_oauth
                                ? 'bg-emerald-500/15 text-emerald-500'
                                : b.individual_setup_supported
                                ? 'bg-violet-500/15 text-violet-400'
                                : 'bg-amber-500/15 text-amber-400'
                            }`}
                          >
                            {b.status_label}
                          </span>
                        </div>
                        <div className="text-[11px] text-blue-400">{b.trader_auth_label}</div>
                        <div className="text-[11px] text-terminal-muted mt-0.5 line-clamp-2">{b.status_summary}</div>
                      </div>
                    </div>
                    {b.can_platform_oauth ? (
                      <button
                        type="button"
                        disabled={connectingBroker === b.broker_name}
                        onClick={() => connectWithBroker(b.broker_name)}
                        className="shrink-0 px-3 py-2 rounded-lg font-semibold flex items-center gap-1 bg-emerald-600 hover:bg-emerald-500 text-white"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        {connectingBroker === b.broker_name ? 'Redirecting...' : 'Connect Account'}
                      </button>
                    ) : b.individual_setup_supported ? (
                      <button
                        type="button"
                        onClick={() => {
                          setInfoMsg(`Sign in or create a free TradePulse account below, then open Trading Accounts to connect your personal ${b.display_name} account privately.`);
                          setView('login');
                        }}
                        className="shrink-0 px-3 py-2 rounded-lg font-semibold bg-blue-600 hover:bg-blue-500 text-white text-[11px]"
                      >
                        Individual Setup
                      </button>
                    ) : (
                      <span className="shrink-0 px-2.5 py-1.5 rounded-lg bg-terminal-card text-terminal-muted border border-terminal-border text-[11px]">
                        Awaiting Approval
                      </span>
                    )}
                  </div>
                ))}
              </div>
            )}

            <button
              type="button"
              onClick={() => demoLogin().catch((e) => setErr(e.message))}
              className="w-full py-2.5 rounded-xl bg-terminal-card border border-terminal-border hover:border-emerald-500 text-terminal-fg font-semibold flex items-center justify-center gap-2"
            >
              <ShieldCheck className="w-4 h-4 text-emerald-500" /> Practice First with Paper Trading (₹10,00,000 Virtual)
            </button>
          </div>
        ) : view === 'help' ? (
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
                  <CheckCircle2 className="w-4 h-4 text-emerald-500" /> Safe Broker Sign-In (No Passwords Shared)
                </div>
                <p className="text-terminal-muted leading-relaxed">
                  When you choose &ldquo;Connect Trading Account&rdquo;, TradePulse Pro sends you directly to your broker&apos;s official login page (Zerodha, Dhan, Upstox, Fyers, or Angel One). You complete your password and OTP there, and return straight to your dashboard.
                </p>
              </div>
              <div className="p-3 rounded-xl bg-terminal-bg border border-terminal-border space-y-1">
                <div className="font-semibold text-terminal-fg flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-blue-400" /> Paper Trading vs Live Trading
                </div>
                <p className="text-terminal-muted leading-relaxed">
                  Every user starts safely in Paper Trading mode with ₹10,00,000 virtual capital so you can watch live 5-minute charts, test strategies, and practice option trades with zero real-money risk.
                </p>
              </div>
              <div className="p-3 rounded-xl bg-terminal-bg border border-terminal-border space-y-1">
                <div className="font-semibold text-terminal-fg flex items-center gap-1.5">
                  <Shield className="w-4 h-4 text-amber-500" /> Why is my broker marked &ldquo;Admin Setup Needed&rdquo;?
                </div>
                <p className="text-terminal-muted leading-relaxed">
                  Indian brokers require a one-time app registration and compliance check performed once by your TradePulse Pro Administrator. Once they complete the Admin Wizard, traders see a simple one-click Sign In button.
                </p>
              </div>
            </div>
          </div>
        ) : (
          <form onSubmit={submit} className="space-y-3 text-xs">
            {(view === 'login' || view === 'register' || view === 'admin_bootstrap') && (
              <div>
                <label className="text-terminal-muted block mb-1">Username</label>
                <input
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  required
                  placeholder="Enter your username"
                  className="w-full px-3 py-2 rounded-lg bg-terminal-bg border border-terminal-border text-terminal-fg"
                />
              </div>
            )}

            {(view === 'register' || view === 'admin_bootstrap') && (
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

            {(view === 'register' || view === 'forgot' || view === 'admin_bootstrap') && (
              <div>
                <label className="text-terminal-muted block mb-1">Email Address</label>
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
                <label className="text-terminal-muted block mb-1">Reset Code</label>
                <input
                  value={resetToken}
                  onChange={(e) => setResetToken(e.target.value)}
                  required
                  placeholder="Paste reset code"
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
                  placeholder="Configured server bootstrap key"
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

            <button
              type="submit"
              className="w-full py-2.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-semibold flex items-center justify-center gap-1.5"
            >
              {view === 'forgot' || view === 'reset' ? <KeyRound className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
              {view === 'register'
                ? 'Create Account'
                : view === 'forgot'
                ? 'Send Password Reset'
                : view === 'reset'
                ? 'Reset Password'
                : view === 'admin_bootstrap'
                ? 'Create Initial Administrator'
                : 'Sign In to TradePulse Pro'}
            </button>
          </form>
        )}

        {view !== 'brokers' && view !== 'help' && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-terminal-muted pt-1 border-t border-terminal-border">
            {view === 'login' ? (
              <>
                <button onClick={() => { setErr(null); setInfoMsg(null); setView('register'); }} className="text-blue-400 hover:underline">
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
    refreshCoreData,
    updateQuotesBatch,
    pushAlert,
    setConnectionMode,
  } = useAppStore();

  const [showOnboarding, setShowOnboarding] = useState(false);
  const [oauthNotice, setOauthNotice] = useState<string | null>(null);
  const [oauthError, setOauthError] = useState<string | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const handoffCode = params.get('broker_handoff');
    const connectedBroker = params.get('broker_connected');
    const brokerErr = params.get('broker_error');

    if (handoffCode) {
      window.history.replaceState({}, '', window.location.pathname);
      completeBrokerHandoff(handoffCode)
        .then(() => setOauthNotice('Trading account verified via official broker sign-in.'))
        .catch((e: any) => {
          setOauthError(e.message || 'Could not complete broker sign-in.');
          bootstrapSession();
        });
      return;
    }

    if (connectedBroker) {
      window.history.replaceState({}, '', window.location.pathname);
      setOauthNotice(`${connectedBroker} trading account connected cleanly.`);
      setActivePage('brokers');
    } else if (brokerErr) {
      window.history.replaceState({}, '', window.location.pathname);
      setOauthError(brokerErr);
    }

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
    return <LoginView initialNotice={oauthNotice} initialError={oauthError} />;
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
