import React, { useEffect, useState } from 'react';
import { Lock, ShieldCheck } from 'lucide-react';
import { useAppStore } from './store/useAppStore';
import { TradePulseWebSocket } from './services/ws';
import { TopBar } from './components/layout/TopBar';
import { LeftSidebar } from './components/layout/LeftSidebar';
import { EmergencyBar } from './components/layout/EmergencyBar';
import { OnboardingModal } from './components/common/OnboardingModal';
import { AssistantDrawer } from './components/common/AssistantDrawer';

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
  const [isReg, setIsReg] = useState(false);
  const [username, setUsername] = useState('trader');
  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [password, setPassword] = useState('TradePulse@2026');
  const [err, setErr] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    try {
      if (isReg) {
        await register(username, email, fullName, password);
      } else {
        await login(username, password);
      }
    } catch (error: any) {
      setErr(error.message);
    }
  };

  return (
    <div className="min-h-screen bg-[#0B1120] flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl bg-[#111827] border border-[#23304A] p-6 shadow-2xl space-y-5">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-emerald-500 to-blue-600 flex items-center justify-center font-bold text-white">
            TP
          </div>
          <div>
            <h1 className="text-lg font-bold text-white">TradePulse Pro</h1>
            <p className="text-xs text-slate-400">Indian Stock Market & Automated Options Terminal</p>
          </div>
        </div>

        <button
          onClick={() => demoLogin().catch((e) => setErr(e.message))}
          className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-bold flex items-center justify-center gap-2"
        >
          <ShieldCheck className="w-4 h-4" /> Enter Paper Trading Mode (Demo Account)
        </button>

        <div className="relative flex items-center text-xs text-slate-500">
          <div className="flex-1 border-t border-[#23304A]" />
          <span className="px-2">or sign in with credentials</span>
          <div className="flex-1 border-t border-[#23304A]" />
        </div>

        <form onSubmit={submit} className="space-y-3 text-xs">
          <div>
            <label className="text-slate-400 block mb-1">Username</label>
            <input
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              required
              className="w-full px-3 py-2 rounded-lg bg-[#0B1120] border border-[#23304A] text-white"
            />
          </div>
          {isReg && (
            <>
              <div>
                <label className="text-slate-400 block mb-1">Full Name</label>
                <input
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  required
                  className="w-full px-3 py-2 rounded-lg bg-[#0B1120] border border-[#23304A] text-white"
                />
              </div>
              <div>
                <label className="text-slate-400 block mb-1">Email</label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  className="w-full px-3 py-2 rounded-lg bg-[#0B1120] border border-[#23304A] text-white"
                />
              </div>
            </>
          )}
          <div>
            <label className="text-slate-400 block mb-1">Password</label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              className="w-full px-3 py-2 rounded-lg bg-[#0B1120] border border-[#23304A] text-white"
            />
          </div>
          {err && <div className="p-2 rounded bg-red-500/15 border border-red-500/40 text-red-300">{err}</div>}
          <button
            type="submit"
            className="w-full py-2.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-semibold flex items-center justify-center gap-1.5"
          >
            <Lock className="w-3.5 h-3.5" /> {isReg ? 'Create Trader Account' : 'Sign In'}
          </button>
        </form>

        <div className="text-center text-xs text-slate-400">
          <button onClick={() => setIsReg(!isReg)} className="text-blue-400 hover:underline">
            {isReg ? 'Already have an account? Sign In' : 'Create a new local account'}
          </button>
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
    setWsConnected,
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
      (connected) => setWsConnected(connected)
    );
    ws.connect();

    const pollId = window.setInterval(() => {
      refreshCoreData();
    }, 6000);

    return () => {
      ws.disconnect();
      clearInterval(pollId);
    };
  }, [isAuthenticated]);

  if (authLoading) {
    return (
      <div className="min-h-screen bg-[#0B1120] flex items-center justify-center text-slate-300 text-sm">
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
    <div className={`min-h-screen flex flex-col bg-[#0B1120] text-slate-100 ${scaleClass}`}>
      <TopBar />
      <EmergencyBar />
      <div className="flex flex-1 min-h-0">
        <LeftSidebar />
        <main className="flex-1 min-w-0 p-3 lg:p-5 overflow-y-auto">{renderPage()}</main>
      </div>
      <AssistantDrawer />
      <OnboardingModal open={showOnboarding} onClose={() => setShowOnboarding(false)} />
    </div>
  );
};

export default App;
