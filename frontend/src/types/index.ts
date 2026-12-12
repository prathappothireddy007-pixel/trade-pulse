export type NavPageId =
  | 'overview'
  | 'charts'
  | 'watchlist'
  | 'options_chain'
  | 'scanner'
  | 'algo'
  | 'strategy_builder'
  | 'paper_trading'
  | 'backtesting'
  | 'orders'
  | 'positions'
  | 'portfolio'
  | 'risk'
  | 'journal'
  | 'analytics'
  | 'alerts'
  | 'brokers'
  | 'settings'
  | 'admin_setup';

export interface BrokerConnectionMethod {
  mode: 'PLATFORM_OAUTH' | 'INDIVIDUAL' | string;
  label: string;
  available_now: boolean;
  reason: string;
}

export interface BrokerCatalogItem {
  broker_name: string;
  display_name: string;
  technical_name?: string;
  status: string;
  status_label: string;
  status_summary: string;
  trader_auth_label: string;
  trader_auth_description: string;
  oauth_supported: boolean;
  supports_sandbox: boolean;
  multi_user_supported: boolean;
  multi_user_mode: string;
  developer_demat_required: boolean;
  individual_setup_supported: boolean;
  can_platform_oauth: boolean;
  is_ready_for_traders: boolean;
  user_connection_id?: number | null;
  user_has_individual_app?: boolean;
  capabilities: string[];
  connection_methods: BrokerConnectionMethod[];
  individual_fields: string[];
  individual_setup_steps: string[];
  callback_url: string;
  developer_portal_url: string;
  docs_url: string;
  partner_approval_notes: string;
  api_cost_summary: string;
  sebi_notes: string;
}

export type TradingMode = 'OBSERVATION' | 'SIGNAL' | 'PAPER' | 'MANUAL_LIVE' | 'AUTO_LIVE' | 'LIVE';

export interface UserInfo {
  id: number;
  username: string;
  email: string;
  full_name: string;
  role: string;
  is_demo?: boolean;
  onboarding_completed: boolean;
  trading_mode: TradingMode;
  theme: 'dark' | 'light';
  language: 'en' | 'te';
}

export interface MarketStatus {
  ist_now: string;
  ist_date: string;
  ist_time: string;
  status: string;
  session_name: string;
  is_open_for_trading: boolean;
  is_holiday: boolean;
  holiday_name?: string | null;
  next_open_ist: string;
  feed_interrupted: boolean;
  replay_active?: boolean;
  last_tick_ist?: string | null;
  data_provider: string;
  is_simulated_feed: boolean;
}

export interface QuoteItem {
  trading_symbol: string;
  symbol: string;
  name: string;
  exchange: string;
  segment: string;
  instrument_type: string;
  ltp: number;
  change: number;
  change_pct: number;
  open: number;
  high: number;
  low: number;
  prev_close: number;
  volume: number;
  open_interest: number;
  oi_change: number;
  bid_price: number;
  ask_price: number;
  trend: 'BULLISH' | 'BEARISH' | 'SIDEWAYS';
  timestamp: string;
  provider: string;
  is_simulated: boolean;
  freshness: string;
}

export interface CandleItem {
  trading_symbol: string;
  interval: string;
  start_time: string;
  end_time: string;
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  is_completed: boolean;
  source: string;
}

export interface StrategyCondition {
  id?: number;
  group_type: 'ENTRY' | 'EXIT';
  logic_operator: 'AND' | 'OR';
  left_operand_json: Record<string, any>;
  operator: string;
  right_operand_json: Record<string, any>;
}

export interface StrategyItem {
  id: number;
  name: string;
  description: string;
  template_key?: string | null;
  is_template: boolean;
  is_enabled: boolean;
  exchange: string;
  underlying_symbol: string;
  timeframe: string;
  trade_direction: string;
  evaluate_intrabar: boolean;
  active_version: number;
  updated_at?: string;
  conditions: StrategyCondition[];
  versions: { version_number: number; change_note: string; created_at?: string }[];
}

export interface PositionItem {
  id: number;
  trading_symbol: string;
  underlying_symbol: string;
  exchange: string;
  contract_type: string;
  side: 'LONG' | 'SHORT';
  quantity: number;
  entry_price: number;
  current_price: number;
  exit_price?: number | null;
  stop_loss?: number | null;
  target_price?: number | null;
  trailing_sl_enabled: boolean;
  realized_pnl: number;
  unrealized_pnl: number;
  charges: number;
  status: string;
  protection_mode?: string;
  strategy_name: string;
  execution_mode: string;
  is_simulated: boolean;
  entry_reason: string;
  exit_reason?: string | null;
  opened_at?: string;
  closed_at?: string;
}

export interface OrderItem {
  id: number;
  client_order_id: string;
  broker_order_id?: string | null;
  exchange_order_id?: string | null;
  algo_id?: string | null;
  trading_symbol: string;
  exchange: string;
  transaction_type: 'BUY' | 'SELL';
  intent: string;
  order_type: string;
  product?: string;
  quantity: number;
  filled_quantity: number;
  price: number;
  trigger_price?: number | null;
  average_fill_price?: number | null;
  status: string;
  rejection_reason?: string | null;
  reason: string;
  execution_mode: string;
  is_simulated: boolean;
  created_at?: string;
}

export interface BrokerConnectionItem {
  id: number;
  broker_name: string;
  display_name: string;
  technical_name?: string;
  connection_mode?: string;
  account_name?: string;
  client_id_masked: string;
  status: string;
  reconnect_required?: boolean;
  is_enabled: boolean;
  sebi_compliance_verified: boolean;
  static_ip_verified: boolean;
  static_ip_address: string;
  algo_id: string;
  sandbox_mode: boolean;
  token_expires_at?: string | null;
  permissions: Record<string, boolean>;
  authorized_segments?: string[];
  account_funds: Record<string, any>;
  synced_snapshot?: Record<string, any>;
  last_reconciled_at?: string | null;
  api_rate_limit_per_sec: number;
  notes: string;
  last_verified_at?: string | null;
}

export interface TradingFundsInfo {
  execution_mode: string;
  is_simulated: boolean;
  connected: boolean;
  broker_name?: string;
  available_balance: number;
  used_margin: number;
  available_margin: number;
  collateral: number;
  equity: number;
  synced_at?: string | null;
  message?: string;
}

export interface AlertItem {
  id: number;
  category: string;
  severity: string;
  title: string;
  message: string;
  trading_symbol?: string | null;
  execution_mode: string;
  is_read: boolean;
  created_at?: string;
}
