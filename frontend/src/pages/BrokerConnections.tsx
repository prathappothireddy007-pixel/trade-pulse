import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ClipboardCopy,
  ExternalLink,
  HelpCircle,
  Plug,
  RefreshCw,
  Shield,
  ShieldCheck,
  Trash2,
  Wallet,
  X,
  XCircle,
} from 'lucide-react';
import { apiRequest } from '../services/api';
import { useAppStore } from '../store/useAppStore';
import { BrokerCatalogItem, BrokerConnectionItem } from '../types';
import { ConfirmModal } from '../components/common/ConfirmModal';
import { BrokerLogo } from '../components/common/BrokerLogo';

const PERM_LABELS: [string, string][] = [
  ['market_data', 'Market Quotes'],
  ['manual_orders', 'Manual Buy / Sell'],
  ['auto_orders', 'Automated Strategies'],
  ['derivatives', 'Futures & Options'],
  ['options_buying', 'Options Buying'],
  ['options_selling', 'Options Selling'],
];

const STATUS_BADGE_STYLES: Record<string, string> = {
  CONNECTED: 'bg-emerald-500/20 text-emerald-500',
  READY_TO_CONNECT: 'bg-blue-500/20 text-blue-400',
  RECONNECT_REQUIRED: 'bg-amber-500/20 text-amber-500',
  INDIVIDUAL_SETUP_REQUIRED: 'bg-violet-500/15 text-violet-400 border border-violet-500/30',
  AWAITING_BROKER_APPROVAL: 'bg-amber-500/15 text-amber-400',
  CURRENTLY_UNAVAILABLE: 'bg-terminal-card text-terminal-muted',
};

export const BrokerConnections: React.FC = () => {
  const { user, setActivePage, refreshCoreData } = useAppStore();
  const [catalog, setCatalog] = useState<BrokerCatalogItem[]>([]);
  const [connections, setConnections] = useState<BrokerConnectionItem[]>([]);
  const [connectingBroker, setConnectingBroker] = useState<string | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<BrokerConnectionItem | null>(null);
  const [individualModalBroker, setIndividualModalBroker] = useState<BrokerCatalogItem | null>(null);
  const [helpBroker, setHelpBroker] = useState<BrokerCatalogItem | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  // Per-user Individual Setup state (strictly isolated to this logged-in trader)
  const [indClientId, setIndClientId] = useState('');
  const [indApiKey, setIndApiKey] = useState('');
  const [indApiSecret, setIndApiSecret] = useState('');
  const [indAccessToken, setIndAccessToken] = useState('');
  const [indSandbox, setIndSandbox] = useState(false);
  const [indSaving, setIndSaving] = useState(false);

  const isAdmin = (user?.role || '').toUpperCase() === 'ADMIN';

  const load = async () => {
    const [catRes, conns] = await Promise.all([
      apiRequest<{ brokers: BrokerCatalogItem[] }>('/api/brokers/catalog'),
      apiRequest<BrokerConnectionItem[]>('/api/brokers/connections'),
    ]);
    setCatalog(catRes.brokers || []);
    setConnections(conns);
  };

  useEffect(() => {
    load().catch(() => {});
  }, []);

  const startOfficialLogin = async (brokerName: string, connectionId?: number | null) => {
    setMsg(null);
    setConnectingBroker(brokerName);
    try {
      const endpoint = connectionId ? `/api/brokers/connections/${connectionId}/oauth/start` : '/api/brokers/oauth/start';
      const body = connectionId
        ? undefined
        : JSON.stringify({
            broker_name: brokerName,
            flow_intent: 'connect',
            return_origin: window.location.origin,
          });
      const res = await apiRequest<{ oauth_url: string; display_name: string }>(endpoint, {
        method: 'POST',
        body,
      });
      if (res.oauth_url) {
        window.location.assign(res.oauth_url);
      }
    } catch (err: any) {
      setMsg({ ok: false, text: err.message });
      setConnectingBroker(null);
    }
  };

  const openIndividualModal = (broker: BrokerCatalogItem) => {
    setIndClientId('');
    setIndApiKey('');
    setIndApiSecret('');
    setIndAccessToken('');
    setIndSandbox(false);
    setIndividualModalBroker(broker);
  };

  const submitIndividualSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!individualModalBroker) return;
    setMsg(null);
    setIndSaving(true);
    try {
      const res = await apiRequest<{ next_step: string; connection: BrokerConnectionItem }>('/api/brokers/individual/connect', {
        method: 'POST',
        body: JSON.stringify({
          broker_name: individualModalBroker.broker_name,
          client_id: indClientId,
          api_key: indApiKey,
          api_secret: indApiSecret,
          access_token: indAccessToken,
          sandbox_mode: indSandbox,
        }),
      });
      const b = individualModalBroker;
      setIndividualModalBroker(null);
      await load();
      await refreshCoreData();

      if (res.next_step === 'OFFICIAL_OAUTH_REDIRECT') {
        await startOfficialLogin(b.broker_name, res.connection.id);
        return;
      }
      setMsg({
        ok: res.connection.status === 'CONNECTED' || res.connection.status === 'PENDING_COMPLIANCE',
        text: res.connection.notes || `${b.display_name} account connected privately for your workspace.`,
      });
    } catch (err: any) {
      setMsg({ ok: false, text: err.message });
    } finally {
      setIndSaving(false);
    }
  };

  const syncAccount = async (id: number) => {
    setMsg(null);
    try {
      const res = await apiRequest<{ connection: BrokerConnectionItem; snapshot: any }>(`/api/brokers/${id}/sync-account`, {
        method: 'POST',
      });
      const avail = Number(res.connection.account_funds?.available_balance || 0).toLocaleString('en-IN');
      setMsg({
        ok: true,
        text: `Synced ${res.connection.display_name}: ₹${avail} available · ${res.snapshot?.holdings_count || 0} holdings · ${res.snapshot?.open_positions_count || 0} positions.`,
      });
      await load();
      await refreshCoreData();
    } catch (err: any) {
      setMsg({ ok: false, text: err.message });
    }
  };

  const reconcile = async (id: number) => {
    setMsg(null);
    try {
      const res = await apiRequest(`/api/brokers/${id}/reconcile`, { method: 'POST' });
      setMsg({
        ok: Boolean(res.live_reconciliation_ok),
        text: `Orders synchronized (${res.updated_orders?.length || 0} updated). Reconciliation: ${res.live_reconciliation_ok ? 'Healthy' : 'Needs Review'}.`,
      });
      await load();
      await refreshCoreData();
    } catch (err: any) {
      setMsg({ ok: false, text: err.message });
    }
  };

  const confirmRevoke = async () => {
    if (!revokeTarget) return;
    try {
      await apiRequest(`/api/brokers/${revokeTarget.id}/revoke`, { method: 'POST' });
      setMsg({ ok: true, text: `${revokeTarget.display_name} disconnected and session wiped cleanly.` });
      setRevokeTarget(null);
      await load();
      await refreshCoreData();
    } catch (err: any) {
      setMsg({ ok: false, text: err.message });
      setRevokeTarget(null);
    }
  };

  const liveConnections = connections.filter((c) => c.broker_name !== 'SIMULATED' && c.status !== 'REVOKED');
  const simConn = connections.find((c) => c.broker_name === 'SIMULATED');

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-terminal-fg flex items-center gap-2">
            <Plug className="w-5 h-5 text-blue-500" /> Trading Accounts
          </h1>
          <p className="text-xs text-terminal-muted">
            Connect your own existing Indian brokerage account securely. Each trader&apos;s session, funds, orders, and holdings remain strictly isolated.
          </p>
        </div>
        {isAdmin && (
          <button
            onClick={() => setActivePage('admin_setup')}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-terminal-surface border border-terminal-border hover:border-blue-500 text-xs font-semibold text-terminal-fg"
          >
            <Shield className="w-4 h-4 text-blue-500" /> Platform Partner Setup (Admin)
          </button>
        )}
      </div>

      {msg && (
        <div
          className={`p-3 rounded-lg border text-xs ${
            msg.ok ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-500' : 'bg-amber-500/15 border-amber-500/40 text-amber-500'
          }`}
        >
          {msg.text}
        </div>
      )}

      {/* Active Connected Accounts (including Virtual Paper Workspace + Synced Live Brokers) */}
      <div className="space-y-2">
        <h2 className="text-sm font-semibold text-terminal-fg">Your Connected Accounts</h2>
        <div className="grid lg:grid-cols-2 gap-4">
          {simConn && (
            <div className="p-4 rounded-xl bg-terminal-surface border border-terminal-border space-y-2 text-xs">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <BrokerLogo brokerName="SIMULATED" />
                  <div>
                    <div className="text-sm font-bold text-terminal-fg">Virtual Paper Account</div>
                    <div className="text-terminal-muted">ID: {simConn.client_id_masked || 'PAPER'} · Default Safe Workspace</div>
                  </div>
                </div>
                <span className="px-2 py-0.5 rounded font-semibold bg-emerald-500/20 text-emerald-500">Connected</span>
              </div>
              <p className="text-terminal-muted">
                Built-in ₹10,00,000 simulated account for practicing strategies and options without risking real money. Real funds remain with your broker.
              </p>
            </div>
          )}

          {liveConnections.map((c) => {
            const funds = c.account_funds || {};
            const snap = c.synced_snapshot || {};
            const cat = catalog.find((b) => b.broker_name === c.broker_name);
            const isExpired = c.status === 'RECONNECT_REQUIRED' || c.reconnect_required;
            const isConnected = c.status === 'CONNECTED' && !isExpired;
            const isCompliantPending = c.status === 'PENDING_COMPLIANCE' && !isExpired;

            return (
              <div key={c.id} className="p-4 rounded-xl bg-terminal-surface border border-terminal-border space-y-3 text-xs">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <BrokerLogo brokerName={c.broker_name} />
                    <div>
                      <div className="text-sm font-bold text-terminal-fg flex items-center gap-2">
                        <span>{c.display_name}</span>
                        <span className="px-1.5 py-0.5 rounded bg-terminal-card border border-terminal-border text-[10px] font-medium text-terminal-muted">
                          {c.connection_mode === 'PLATFORM_OAUTH' ? 'Official Login' : 'Individual Account'}
                        </span>
                      </div>
                      <div className="text-terminal-muted">
                        {c.account_name ? `${c.account_name} · ` : ''}
                        Account: {c.client_id_masked || 'Verified'}
                        {c.token_expires_at && ` · Session expires ${new Date(c.token_expires_at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}`}
                      </div>
                    </div>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded font-semibold shrink-0 ${
                      isConnected
                        ? 'bg-emerald-500/20 text-emerald-500'
                        : isCompliantPending
                        ? 'bg-blue-500/20 text-blue-400'
                        : 'bg-amber-500/20 text-amber-500'
                    }`}
                  >
                    {isConnected ? 'Connected' : isCompliantPending ? 'Synced (Live Locked)' : 'Reconnect Required'}
                  </span>
                </div>

                {c.authorized_segments && c.authorized_segments.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    <span className="text-terminal-muted">Segments:</span>
                    {c.authorized_segments.map((seg) => (
                      <span key={seg} className="px-1.5 py-0.5 rounded bg-terminal-bg border border-terminal-border text-terminal-fg font-mono text-[10px]">
                        {seg}
                      </span>
                    ))}
                  </div>
                )}

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 p-2.5 rounded-lg bg-terminal-bg border border-terminal-border">
                  {PERM_LABELS.map(([k, label]) => {
                    const ok = Boolean(c.permissions?.[k]);
                    return (
                      <div key={k} className="flex items-center gap-1 text-[11px]">
                        {ok ? <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" /> : <XCircle className="w-3.5 h-3.5 text-terminal-muted shrink-0" />}
                        <span className={ok ? 'text-terminal-fg' : 'text-terminal-muted'}>{label}</span>
                      </div>
                    );
                  })}
                </div>

                {/* Confirmed Funds & Account Snapshot */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 p-2.5 rounded-lg bg-terminal-bg border border-terminal-border font-mono text-[11px]">
                  <div>
                    <div className="text-terminal-muted text-[10px] font-sans">Available Funds</div>
                    <div className="text-emerald-500 font-bold">₹{Number(funds.available_balance || 0).toLocaleString('en-IN')}</div>
                  </div>
                  <div>
                    <div className="text-terminal-muted text-[10px] font-sans">Available Margin</div>
                    <div className="text-terminal-fg font-semibold">₹{Number(funds.available_margin || funds.available_balance || 0).toLocaleString('en-IN')}</div>
                  </div>
                  <div>
                    <div className="text-terminal-muted text-[10px] font-sans">Holdings / Pos</div>
                    <div className="text-terminal-fg">{snap.holdings_count ?? 0} H / {snap.open_positions_count ?? 0} P</div>
                  </div>
                  <div>
                    <div className="text-terminal-muted text-[10px] font-sans">Orders / Trades</div>
                    <div className="text-terminal-fg">{snap.pending_orders_count ?? 0} Open / {snap.trades_count ?? 0} Trades</div>
                  </div>
                </div>

                <p className="text-[11px] text-terminal-muted">{c.notes}</p>

                <div className="flex flex-wrap gap-2">
                  {cat?.oauth_supported && (c.connection_mode === 'PLATFORM_OAUTH' || cat.user_has_individual_app) ? (
                    <button
                      onClick={() => startOfficialLogin(c.broker_name, c.connection_mode === 'INDIVIDUAL' ? c.id : null)}
                      disabled={connectingBroker === c.broker_name}
                      className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-semibold"
                    >
                      <ExternalLink className="w-3.5 h-3.5" /> Reconnect Account
                    </button>
                  ) : cat?.individual_setup_supported ? (
                    <button
                      onClick={() => openIndividualModal(cat)}
                      className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-semibold"
                    >
                      <ExternalLink className="w-3.5 h-3.5" /> Refresh Daily Session
                    </button>
                  ) : null}
                  <button
                    onClick={() => syncAccount(c.id)}
                    className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-terminal-card border border-terminal-border text-terminal-fg"
                  >
                    <Wallet className="w-3.5 h-3.5" /> Sync Account
                  </button>
                  <button
                    onClick={() => reconcile(c.id)}
                    className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-terminal-card border border-terminal-border text-terminal-fg"
                  >
                    <RefreshCw className="w-3.5 h-3.5" /> Reconcile
                  </button>
                  <button
                    onClick={() => setRevokeTarget(c)}
                    className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-red-600/90 hover:bg-red-600 text-white font-semibold"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Disconnect
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Supported Indian Brokers Directory */}
      <div className="space-y-2">
        <h2 className="text-sm font-semibold text-terminal-fg">Supported Indian Brokers</h2>
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {catalog.map((b) => {
            const badgeStyle = STATUS_BADGE_STYLES[b.status] || STATUS_BADGE_STYLES.CURRENTLY_UNAVAILABLE;
            return (
              <div key={b.broker_name} className="p-4 rounded-xl bg-terminal-surface border border-terminal-border flex flex-col justify-between gap-3 text-xs">
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <BrokerLogo brokerName={b.broker_name} />
                      <div>
                        <div className="text-sm font-bold text-terminal-fg">{b.display_name}</div>
                        <div className="text-[11px] text-terminal-muted">{b.trader_auth_label}</div>
                      </div>
                    </div>
                    <span className={`px-2 py-0.5 rounded text-[10px] font-semibold shrink-0 ${badgeStyle}`}>
                      {b.status_label}
                    </span>
                  </div>

                  <p className="text-terminal-muted leading-relaxed">{b.status_summary}</p>

                  {/* Supported Connection Methods */}
                  <div className="space-y-1">
                    {b.connection_methods.map((cm) => (
                      <div key={cm.mode} className="flex items-center justify-between gap-2 px-2 py-1 rounded bg-terminal-bg border border-terminal-border text-[11px]">
                        <span className="text-terminal-fg">{cm.mode === 'PLATFORM_OAUTH' ? 'Multi-User Official Login' : 'Individual Account Setup'}</span>
                        <span className={cm.available_now ? 'text-emerald-500 font-semibold' : 'text-amber-400'}>
                          {cm.available_now ? 'Available' : 'Approval Needed'}
                        </span>
                      </div>
                    ))}
                  </div>

                  {/* Capabilities */}
                  <div className="flex flex-wrap gap-1">
                    {b.capabilities.map((cap) => (
                      <span key={cap} className="px-1.5 py-0.5 rounded bg-terminal-card text-terminal-muted text-[10px]">
                        {cap}
                      </span>
                    ))}
                  </div>
                </div>

                <div className="pt-2.5 border-t border-terminal-border space-y-2">
                  <div className="flex gap-2">
                    {b.can_platform_oauth || (b.user_has_individual_app && b.oauth_supported) ? (
                      <button
                        onClick={() => startOfficialLogin(b.broker_name, b.can_platform_oauth ? null : b.user_connection_id)}
                        disabled={connectingBroker === b.broker_name}
                        className="flex-1 py-2 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold flex items-center justify-center gap-1.5"
                      >
                        <ShieldCheck className="w-4 h-4" />
                        {b.status === 'RECONNECT_REQUIRED' ? 'Reconnect Account' : b.status === 'CONNECTED' ? 'Refresh Login' : 'Connect Account'}
                      </button>
                    ) : b.individual_setup_supported ? (
                      <button
                        onClick={() => openIndividualModal(b)}
                        className="flex-1 py-2 px-3 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-semibold flex items-center justify-center gap-1.5"
                      >
                        <Plug className="w-4 h-4" />
                        Setup My {b.display_name} Account
                      </button>
                    ) : (
                      <div className="flex-1 py-2 px-3 rounded-lg bg-terminal-bg border border-terminal-border text-terminal-muted text-center">
                        Awaiting Broker Approval
                      </div>
                    )}

                    <button
                      onClick={() => setHelpBroker(b)}
                      title="Connection details & help"
                      className="px-2.5 py-2 rounded-lg bg-terminal-card border border-terminal-border text-terminal-muted hover:text-terminal-fg"
                    >
                      <HelpCircle className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Individual Isolated Setup Modal (when platform multi-user OAuth is not available/approved) */}
      {individualModalBroker && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <form
            onSubmit={submitIndividualSetup}
            className="w-full max-w-lg rounded-2xl bg-terminal-surface border border-terminal-border p-5 shadow-2xl space-y-4 text-xs max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <BrokerLogo brokerName={individualModalBroker.broker_name} />
                <div>
                  <h3 className="text-base font-bold text-terminal-fg">Connect Your {individualModalBroker.display_name} Account</h3>
                  <p className="text-terminal-muted">Strictly private to your user account ({user?.username}). Never shared with others.</p>
                </div>
              </div>
              <button type="button" onClick={() => setIndividualModalBroker(null)} className="text-terminal-muted hover:text-terminal-fg">
                <X className="w-5 h-5" />
              </button>
            </div>

            {!individualModalBroker.can_platform_oauth && individualModalBroker.partner_approval_notes && (
              <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-400 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{individualModalBroker.partner_approval_notes}</span>
              </div>
            )}

            <div className="p-3 rounded-xl bg-terminal-bg border border-terminal-border space-y-1.5">
              <div className="font-semibold text-terminal-fg">Simple Step-by-Step Guide</div>
              <ol className="list-decimal pl-4 space-y-1 text-terminal-muted">
                {individualModalBroker.individual_setup_steps.map((s, idx) => (
                  <li key={idx}>{s}</li>
                ))}
              </ol>
              {individualModalBroker.oauth_supported && (
                <div className="pt-2 space-y-1">
                  <div className="text-[11px] text-terminal-muted">Callback / Redirect URL for your broker app:</div>
                  <div className="flex items-center gap-2">
                    <code className="flex-1 px-2 py-1 rounded bg-terminal-surface border border-terminal-border font-mono text-[10px] text-blue-400 break-all">
                      {individualModalBroker.callback_url}
                    </code>
                    <button
                      type="button"
                      onClick={() => navigator.clipboard.writeText(individualModalBroker.callback_url)}
                      className="px-2 py-1 rounded bg-terminal-card border border-terminal-border text-terminal-fg flex items-center gap-1"
                    >
                      <ClipboardCopy className="w-3 h-3" /> Copy
                    </button>
                  </div>
                </div>
              )}
            </div>

            <div className="space-y-3">
              {individualModalBroker.individual_fields.includes('client_id') && (
                <div>
                  <label className="text-terminal-muted block mb-1">Your {individualModalBroker.display_name} Client ID *</label>
                  <input
                    required
                    value={indClientId}
                    onChange={(e) => setIndClientId(e.target.value)}
                    placeholder="e.g. 1100001234"
                    className="w-full px-3 py-2 rounded-lg bg-terminal-bg border border-terminal-border text-terminal-fg font-mono"
                  />
                </div>
              )}
              {individualModalBroker.individual_fields.includes('api_key') && (
                <div>
                  <label className="text-terminal-muted block mb-1">Your Personal API Key / App ID *</label>
                  <input
                    type="password"
                    required
                    value={indApiKey}
                    onChange={(e) => setIndApiKey(e.target.value)}
                    placeholder="Encrypted immediately on save"
                    className="w-full px-3 py-2 rounded-lg bg-terminal-bg border border-terminal-border text-terminal-fg font-mono"
                  />
                </div>
              )}
              {individualModalBroker.individual_fields.includes('api_secret') && (
                <div>
                  <label className="text-terminal-muted block mb-1">Your Personal API Secret *</label>
                  <input
                    type="password"
                    required
                    value={indApiSecret}
                    onChange={(e) => setIndApiSecret(e.target.value)}
                    placeholder="Encrypted immediately on save"
                    className="w-full px-3 py-2 rounded-lg bg-terminal-bg border border-terminal-border text-terminal-fg font-mono"
                  />
                </div>
              )}
              {individualModalBroker.individual_fields.includes('access_token') && (
                <div>
                  <label className="text-terminal-muted block mb-1">Your Daily Trading Access Token *</label>
                  <input
                    type="password"
                    required
                    value={indAccessToken}
                    onChange={(e) => setIndAccessToken(e.target.value)}
                    placeholder="Generated from your broker portal"
                    className="w-full px-3 py-2 rounded-lg bg-terminal-bg border border-terminal-border text-terminal-fg font-mono"
                  />
                </div>
              )}
              {individualModalBroker.supports_sandbox && (
                <label className="flex items-center gap-2 text-terminal-fg">
                  <input type="checkbox" checked={indSandbox} onChange={(e) => setIndSandbox(e.target.checked)} />
                  Use Official Broker Sandbox Environment
                </label>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-terminal-border">
              {individualModalBroker.developer_portal_url && (
                <a
                  href={individualModalBroker.developer_portal_url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-blue-400 hover:underline"
                >
                  <ExternalLink className="w-3.5 h-3.5" /> Open {individualModalBroker.display_name} Portal
                </a>
              )}
              <div className="flex gap-2 ml-auto">
                <button type="button" onClick={() => setIndividualModalBroker(null)} className="px-3 py-2 rounded-lg bg-terminal-card border border-terminal-border text-terminal-fg">
                  Cancel
                </button>
                <button type="submit" disabled={indSaving} className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold">
                  {indSaving ? 'Connecting...' : individualModalBroker.oauth_supported ? 'Save & Sign In on Broker' : 'Verify & Connect Account'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Broker Help & Fee Info Modal */}
      {helpBroker && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-md rounded-2xl bg-terminal-surface border border-terminal-border p-5 shadow-2xl space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <BrokerLogo brokerName={helpBroker.broker_name} size="sm" />
                <h3 className="text-sm font-bold text-terminal-fg">{helpBroker.display_name} Integration Details</h3>
              </div>
              <button onClick={() => setHelpBroker(null)} className="text-terminal-muted hover:text-terminal-fg">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-2 text-terminal-muted leading-relaxed">
              <div><strong className="text-terminal-fg">Status:</strong> {helpBroker.status_label} — {helpBroker.status_summary}</div>
              <div><strong className="text-terminal-fg">Broker Subscription / Fees:</strong> {helpBroker.api_cost_summary}</div>
              <div><strong className="text-terminal-fg">Compliance Rules:</strong> {helpBroker.sebi_notes}</div>
            </div>
            <div className="flex justify-between pt-2 border-t border-terminal-border">
              {helpBroker.docs_url && (
                <a href={helpBroker.docs_url} target="_blank" rel="noreferrer" className="text-blue-400 hover:underline inline-flex items-center gap-1">
                  <ExternalLink className="w-3.5 h-3.5" /> Official Documentation
                </a>
              )}
              <button onClick={() => setHelpBroker(null)} className="px-3 py-1.5 rounded-lg bg-terminal-card border border-terminal-border text-terminal-fg ml-auto">
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(revokeTarget)}
        title={`Disconnect ${revokeTarget?.display_name || 'Broker'}?`}
        description="This will end your active trading session for this broker and return your TradePulse workspace to Paper Mode. Your money and holdings remain safely in your brokerage account."
        confirmLabel="Disconnect Broker"
        danger
        onConfirm={confirmRevoke}
        onCancel={() => setRevokeTarget(null)}
      />
    </div>
  );
};
