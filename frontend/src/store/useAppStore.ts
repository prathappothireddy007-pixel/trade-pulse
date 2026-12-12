import { create } from 'zustand';
import { apiRequest, getAuthToken, setAuthToken } from '../services/api';
import { ConnectionMode } from '../services/ws';
import {
  AlertItem,
  BrokerConnectionItem,
  MarketStatus,
  NavPageId,
  OrderItem,
  QuoteItem,
  TradingFundsInfo,
  TradingMode,
  UserInfo,
} from '../types';

function readStoredTheme(): 'dark' | 'light' {
  const saved = localStorage.getItem('tp_theme');
  return saved === 'light' ? 'light' : 'dark';
}

function applyThemeToDocument(theme: 'dark' | 'light'): void {
  document.documentElement.classList.toggle('dark', theme === 'dark');
  document.documentElement.classList.toggle('light', theme === 'light');
}

// Apply stored theme immediately before first paint
applyThemeToDocument(readStoredTheme());

interface AppState {
  user: UserInfo | null;
  isAuthenticated: boolean;
  authLoading: boolean;
  activePage: NavPageId;
  selectedSymbol: string;
  selectedTimeframe: string;
  theme: 'dark' | 'light';
  language: 'en' | 'te';
  fontSize: 'compact' | 'normal' | 'large';
  sidebarCollapsed: boolean;
  mobileMenuOpen: boolean;
  connectionMode: ConnectionMode;
  assistantOpen: boolean;
  notificationsOpen: boolean;
  marketStatus: MarketStatus | null;
  quotes: Record<string, QuoteItem>;
  alerts: AlertItem[];
  portfolioSummary: any | null;
  riskConfig: any | null;
  systemHealth: any | null;
  brokerConnections: BrokerConnectionItem[];
  tradingFunds: TradingFundsInfo | null;
  recentOrders: OrderItem[];
  lastUpdatedAt: number | null;
  lastFilledPositionId: number | null;
  orderTicket: {
    open: boolean;
    symbol?: string;
    side?: 'BUY' | 'SELL';
    intent?: string;
    price?: number;
    optionMeta?: Record<string, any> | null;
  };
  preliveModalTarget: TradingMode | null;

  setActivePage: (page: NavPageId) => void;
  setSelectedSymbol: (symbol: string) => void;
  setSelectedTimeframe: (tf: string) => void;
  setTheme: (theme: 'dark' | 'light') => void;
  setLanguage: (lang: 'en' | 'te') => void;
  setFontSize: (sz: 'compact' | 'normal' | 'large') => void;
  toggleSidebar: () => void;
  setMobileMenuOpen: (open: boolean) => void;
  setConnectionMode: (mode: ConnectionMode) => void;
  setAssistantOpen: (open: boolean) => void;
  setNotificationsOpen: (open: boolean) => void;
  openOrderTicket: (opts?: { symbol?: string; side?: 'BUY' | 'SELL'; intent?: string; price?: number; optionMeta?: Record<string, any> | null }) => void;
  closeOrderTicket: () => void;
  openPreliveModal: (mode: TradingMode) => void;
  closePreliveModal: () => void;

  bootstrapSession: () => Promise<void>;
  demoLogin: () => Promise<void>;
  login: (username: string, password: string) => Promise<void>;
  register: (email: string, full_name: string, password: string, username?: string) => Promise<void>;
  completeBrokerHandoff: (code: string) => Promise<void>;
  updateUserLocal: (partial: Partial<UserInfo>) => void;
  setLastFilledPositionId: (id: number | null) => void;
  logout: () => void;
  refreshCoreData: () => Promise<void>;
  updateQuotesBatch: (batch: QuoteItem[]) => void;
  pushAlert: (alert: AlertItem) => void;
  changeTradingMode: (mode: TradingMode, confirmLive?: boolean) => Promise<void>;
}

export const useAppStore = create<AppState>((set, get) => ({
  user: null,
  isAuthenticated: false,
  authLoading: true,
  activePage: 'overview',
  selectedSymbol: 'NIFTY 50',
  selectedTimeframe: '5m',
  theme: readStoredTheme(),
  language: (localStorage.getItem('tp_language') === 'te' ? 'te' : 'en'),
  fontSize: ((localStorage.getItem('tp_font_size') as 'compact' | 'normal' | 'large') || 'normal'),
  sidebarCollapsed: false,
  mobileMenuOpen: false,
  connectionMode: 'polling',
  assistantOpen: false,
  notificationsOpen: false,
  marketStatus: null,
  quotes: {},
  alerts: [],
  portfolioSummary: null,
  riskConfig: null,
  systemHealth: null,
  brokerConnections: [],
  tradingFunds: null,
  recentOrders: [],
  lastUpdatedAt: null,
  lastFilledPositionId: null,
  orderTicket: { open: false },
  preliveModalTarget: null,

  setActivePage: (page) => set({ activePage: page, mobileMenuOpen: false }),
  setSelectedSymbol: (symbol) => set({ selectedSymbol: symbol }),
  setSelectedTimeframe: (tf) => set({ selectedTimeframe: tf }),
  openOrderTicket: (opts = {}) =>
    set({
      orderTicket: {
        open: true,
        symbol: opts.symbol || get().selectedSymbol,
        side: opts.side || 'BUY',
        intent: opts.intent,
        price: opts.price,
        optionMeta: opts.optionMeta || null,
      },
    }),
  closeOrderTicket: () => set({ orderTicket: { open: false } }),
  openPreliveModal: (mode) => set({ preliveModalTarget: mode }),
  closePreliveModal: () => set({ preliveModalTarget: null }),
  setTheme: (theme) => {
    localStorage.setItem('tp_theme', theme);
    applyThemeToDocument(theme);
    set({ theme });
    if (get().isAuthenticated) {
      apiRequest('/api/settings/preferences', {
        method: 'PUT',
        body: JSON.stringify({ theme }),
      }).catch(() => {});
    }
  },
  setLanguage: (language) => {
    localStorage.setItem('tp_language', language);
    set({ language });
  },
  setFontSize: (fontSize) => {
    localStorage.setItem('tp_font_size', fontSize);
    set({ fontSize });
  },
  toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
  setMobileMenuOpen: (mobileMenuOpen) => set({ mobileMenuOpen }),
  setConnectionMode: (connectionMode) => set({ connectionMode }),
  setAssistantOpen: (assistantOpen) => set({ assistantOpen }),
  setNotificationsOpen: (notificationsOpen) => set({ notificationsOpen }),

  bootstrapSession: async () => {
    const initialTheme = readStoredTheme();
    applyThemeToDocument(initialTheme);
    const token = getAuthToken();
    if (!token) {
      set({ authLoading: false, isAuthenticated: false, theme: initialTheme });
      return;
    }
    try {
      const user = await apiRequest<UserInfo>('/api/auth/me');
      const effectiveTheme = localStorage.getItem('tp_theme')
        ? readStoredTheme()
        : (user.theme || 'dark');
      applyThemeToDocument(effectiveTheme);
      set({
        user,
        isAuthenticated: true,
        authLoading: false,
        theme: effectiveTheme,
        language: user.language || 'en',
      });
      await get().refreshCoreData();
    } catch {
      setAuthToken(null);
      set({ authLoading: false, isAuthenticated: false, user: null });
    }
  },

  demoLogin: async () => {
    const res = await apiRequest<{ access_token: string; user: UserInfo }>('/api/auth/demo-login', {
      method: 'POST',
    });
    setAuthToken(res.access_token);
    const t = readStoredTheme();
    applyThemeToDocument(t);
    set({
      user: res.user,
      isAuthenticated: true,
      authLoading: false,
      theme: t,
      language: res.user.language || 'en',
    });
    await get().refreshCoreData();
  },

  login: async (username, password) => {
    const res = await apiRequest<{ access_token: string; user: UserInfo }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    });
    setAuthToken(res.access_token);
    const t = localStorage.getItem('tp_theme') ? readStoredTheme() : (res.user.theme || 'dark');
    applyThemeToDocument(t);
    set({
      user: res.user,
      isAuthenticated: true,
      authLoading: false,
      theme: t,
      language: res.user.language || 'en',
    });
    await get().refreshCoreData();
  },

  register: async (email, full_name, password, username) => {
    const res = await apiRequest<{ access_token: string; user: UserInfo }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ username: username || undefined, email, full_name, password }),
    });
    setAuthToken(res.access_token);
    set({ user: res.user, isAuthenticated: true, authLoading: false });
    await get().refreshCoreData();
  },

  updateUserLocal: (partial) =>
    set((s) => ({
      user: s.user ? { ...s.user, ...partial } : s.user,
    })),

  setLastFilledPositionId: (lastFilledPositionId) => set({ lastFilledPositionId }),

  completeBrokerHandoff: async (code) => {
    const res = await apiRequest<{ access_token: string; user: UserInfo }>('/api/auth/broker-handoff', {
      method: 'POST',
      body: JSON.stringify({ code }),
    });
    setAuthToken(res.access_token);
    const t = localStorage.getItem('tp_theme') ? readStoredTheme() : (res.user.theme || 'dark');
    applyThemeToDocument(t);
    set({
      user: res.user,
      isAuthenticated: true,
      authLoading: false,
      theme: t,
      language: res.user.language || 'en',
    });
    await get().refreshCoreData();
  },

  logout: () => {
    setAuthToken(null);
    set({ user: null, isAuthenticated: false, portfolioSummary: null });
  },

  refreshCoreData: async () => {
    try {
      const [statusRes, quotesRes, portRes, riskRes, alertsRes, healthRes, brokersRes, fundsRes, ordersRes] = await Promise.all([
        apiRequest<MarketStatus>('/api/market/status'),
        apiRequest<{ quotes: QuoteItem[] }>('/api/market/quotes'),
        apiRequest('/api/portfolio/summary'),
        apiRequest('/api/risk/config'),
        apiRequest<AlertItem[]>('/api/alerts?limit=40'),
        apiRequest('/api/settings/health'),
        apiRequest<BrokerConnectionItem[]>('/api/brokers/connections').catch(() => []),
        apiRequest<TradingFundsInfo>('/api/trading/funds').catch(() => null),
        apiRequest<OrderItem[]>('/api/trading/orders?limit=25').catch(() => []),
      ]);
      const qMap: Record<string, QuoteItem> = {};
      for (const q of quotesRes.quotes) {
        qMap[q.trading_symbol] = q;
      }
      set({
        marketStatus: statusRes,
        quotes: { ...get().quotes, ...qMap },
        portfolioSummary: portRes,
        riskConfig: riskRes,
        alerts: alertsRes,
        systemHealth: healthRes,
        brokerConnections: brokersRes,
        tradingFunds: fundsRes,
        recentOrders: ordersRes,
        lastUpdatedAt: Date.now(),
      });
    } catch {
      // handled per request
    }
  },

  updateQuotesBatch: (batch) => {
    const next = { ...get().quotes };
    for (const q of batch) {
      next[q.trading_symbol] = q;
    }
    set({ quotes: next, lastUpdatedAt: Date.now() });
  },

  pushAlert: (alert) => {
    set((s) => ({ alerts: [alert, ...s.alerts.slice(0, 49)] }));
  },

  changeTradingMode: async (mode, confirmLive = false) => {
    await apiRequest('/api/trading/mode', {
      method: 'POST',
      body: JSON.stringify({ trading_mode: mode, confirm_live_acknowledgment: confirmLive }),
    });
    const u = get().user;
    if (u) {
      set({ user: { ...u, trading_mode: mode } });
    }
    await get().refreshCoreData();
  },
}));
