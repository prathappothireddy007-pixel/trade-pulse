import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Plug,
  RefreshCw,
  Shield,
  ShieldCheck,
  Trash2,
  Wallet,
  XCircle,
} from 'lucide-react';
import { apiRequest } from '../services/api';
import { useAppStore } from '../store/useAppStore';
import { BrokerCatalogItem, BrokerConnectionItem } from '../types';
import { ConfirmModal } from '../components/common/ConfirmModal';
import { BrokerLogo } from '../components/common/BrokerLogo';

const PERM_LABELS: [string, string][] = [
  ['market_data', 'Live Market Data'],
  ['manual_orders', 'Manual Buy & Sell'],
  ['auto_orders', 'Automated Strategies'],
  ['derivatives', 'Futures & Options'],
  ['options_buying', 'Options Buying'],
  ['options_selling', 'Options Selling'],
];

const STATUS_BADGE_STYLES: Record<string, string> = {
  CONNECTED: 'bg-emerald-500/20 text-emerald-500',
  READY_TO_CONNECT: 'bg-blue-500/20 text-blue-400',
  RECONNECT_REQUIRED: 'bg-amber-500/20 text-amber-500',
  AWAITING_BROKER_APPROVAL: 'bg-amber-500/15 text-amber-400',
  TEMPORARILY_UNAVAILABLE: 'bg-red-500/15 text-red-400',
  COMING_SOON: 'bg-terminal-card text-terminal-muted border border-terminal-border',
};

export const BrokerConnections: React.FC = () => {
  const { user, setActivePage, refreshCoreData } = useAppStore();
  const [catalog, setCatalog] = useState<BrokerCatalogItem[]>([]);
  const [connections, setConnections] = useState<BrokerConnectionItem[]>([]);
  const [connectingBroker, setConnectingBroker] = useState<string | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<BrokerConnectionItem | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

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
      const res = await apiRequest<{ oauth_url: string }>(endpoint, {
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
      await load();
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
      setMsg({ ok: true, text: `${revokeTarget.display_name} disconnected cleanly.` });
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
            Connect your brokerage account directly through your broker&apos;s official login page with OTP/2FA. Your funds always stay with your broker.
          </p>
        </div>
        {isAdmin && (
          <button
            onClick={() => setActivePage('admin_setup')}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-terminal-surface border border-terminal-border hover:border-blue-500 text-xs font-semibold text-terminal-fg"
          >
            <Shield className="w-4 h-4 text-blue-500" /> Administrator Broker Console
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

      {/* Active & Expired Broker Accounts */}
      <div className="space-y-2">
        <h2 className="text-sm font-semibold text-terminal-fg">Your Connected Accounts</h2>
        <div className="grid lg:grid-cols-2 gap-4">
          {simConn && (
            <div className="p-4 rounded-xl bg-terminal-surface border border-terminal-border space-y-2 text-xs">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <BrokerLogo brokerName="SIMULATED" />
                  <div>
                    <div className="text-sm font-bold text-terminal-fg">Paper Trading Workspace</div>
                    <div className="text-terminal-muted">Virtual ₹10,00,000 practice account · Always ready</div>
                  </div>
                </div>
                <span className="px-2 py-0.5 rounded font-semibold bg-emerald-500/20 text-emerald-500">Connected</span>
              </div>
              <p className="text-terminal-muted">
                Safe virtual trading environment to test strategies and option chains without placing real exchange orders.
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
                      <div className="text-sm font-bold text-terminal-fg">{c.display_name}</div>
                      <div className="text-terminal-muted">
                        {c.account_name ? `${c.account_name} · ` : ''}Account {c.client_id_masked || 'Verified'}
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
                    {isConnected ? 'Connected' : isCompliantPending ? 'Synced (Live Locked)' : 'Please Reconnect'}
                  </span>
                </div>

                {isExpired && (
                  <div className="p-2.5 rounded-lg bg-amber-500/15 border border-amber-500/40 text-amber-400 flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      Your trading session has expired. Please reconnect your trading account.
                    </span>
                    {cat?.can_connect && (
                      <button
                        onClick={() => startOfficialLogin(c.broker_name, c.connection_mode === 'INDIVIDUAL' ? c.id : null)}
                        className="shrink-0 px-2.5 py-1 rounded bg-amber-600 hover:bg-amber-500 text-white font-semibold"
                      >
                        Reconnect Account
                      </button>
                    )}
                  </div>
                )}

                {c.authorized_segments && c.authorized_segments.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    <span className="text-terminal-muted">Authorized Segments:</span>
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

                <div className="flex flex-wrap gap-2">
                  {cat?.can_connect && (
                    <button
                      onClick={() => startOfficialLogin(c.broker_name, c.connection_mode === 'INDIVIDUAL' ? c.id : null)}
                      disabled={connectingBroker === c.broker_name}
                      className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-semibold"
                    >
                      <ExternalLink className="w-3.5 h-3.5" /> Reconnect Account
                    </button>
                  )}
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
                    <RefreshCw className="w-3.5 h-3.5" /> Reconcile Orders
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

      {/* Consumer Broker Cards (Zero Developer Forms / Zero API Keys) */}
      <div className="space-y-2">
        <h2 className="text-sm font-semibold text-terminal-fg">Available Brokers</h2>
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {catalog.map((b) => {
            const badgeStyle = STATUS_BADGE_STYLES[b.status] || STATUS_BADGE_STYLES.TEMPORARILY_UNAVAILABLE;
            return (
              <div key={b.broker_name} className="p-4 rounded-xl bg-terminal-surface border border-terminal-border flex flex-col justify-between gap-3 text-xs">
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <BrokerLogo brokerName={b.broker_name} />
                      <div>
                        <div className="text-sm font-bold text-terminal-fg">{b.display_name}</div>
                        <div className="text-[11px] text-terminal-muted">{b.capabilities.slice(0, 2).join(' · ')}</div>
                      </div>
                    </div>
                    <span className={`px-2 py-0.5 rounded text-[10px] font-semibold shrink-0 ${badgeStyle}`}>
                      {b.status_label}
                    </span>
                  </div>

                  <p className="text-terminal-muted leading-relaxed">{b.status_summary}</p>
                </div>

                <div className="pt-2.5 border-t border-terminal-border">
                  {b.can_connect ? (
                    <button
                      onClick={() => startOfficialLogin(b.broker_name, b.user_connection_id)}
                      disabled={connectingBroker === b.broker_name}
                      className="w-full py-2 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold flex items-center justify-center gap-1.5"
                    >
                      <ShieldCheck className="w-4 h-4" />
                      {b.reconnect_required
                        ? 'Reconnect Account'
                        : b.is_connected
                        ? 'Refresh Account Session'
                        : connectingBroker === b.broker_name
                        ? 'Opening Official Login...'
                        : 'Connect Account'}
                    </button>
                  ) : (
                    <div className="w-full py-2 px-3 rounded-lg bg-terminal-bg border border-terminal-border text-terminal-muted text-center">
                      {b.status_label}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <ConfirmModal
        open={Boolean(revokeTarget)}
        title={`Disconnect ${revokeTarget?.display_name || 'Broker'}?`}
        description="This ends your active brokerage session in TradePulse Pro and returns you to Paper Mode. Your money and holdings remain safely inside your brokerage account."
        confirmLabel="Disconnect Account"
        danger
        onConfirm={confirmRevoke}
        onCancel={() => setRevokeTarget(null)}
      />
    </div>
  );
};
