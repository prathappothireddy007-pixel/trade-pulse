import React, { useEffect, useState } from 'react';
import {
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

const PERM_LABELS: [string, string][] = [
  ['market_data', 'Live Market Quotes'],
  ['manual_orders', 'Manual Buy / Sell'],
  ['auto_orders', 'Automated Strategies'],
  ['derivatives', 'Futures & Options'],
  ['options_buying', 'Options Buying'],
  ['options_selling', 'Options Selling'],
];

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

  const startOfficialLogin = async (brokerName: string) => {
    setMsg(null);
    setConnectingBroker(brokerName);
    try {
      const res = await apiRequest<{ oauth_url: string; display_name: string }>('/api/brokers/oauth/start', {
        method: 'POST',
        body: JSON.stringify({
          broker_name: brokerName,
          flow_intent: 'connect',
          return_origin: window.location.origin,
        }),
      });
      if (res.oauth_url) {
        window.location.assign(res.oauth_url);
      }
    } catch (err: any) {
      setMsg({ ok: false, text: err.message });
      setConnectingBroker(null);
    }
  };

  const syncFunds = async (id: number) => {
    setMsg(null);
    try {
      const res = await apiRequest(`/api/brokers/${id}/sync-funds`, { method: 'POST' });
      setMsg({ ok: true, text: `Account balance updated: ₹${Number(res.funds.available_balance || 0).toLocaleString('en-IN')} available.` });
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
        text: `Orders synced (${res.updated_orders?.length || 0} updated). Account sync status: ${res.live_reconciliation_ok ? 'Healthy' : 'Attention needed'}.`,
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

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-terminal-fg flex items-center gap-2">
            <Plug className="w-5 h-5 text-blue-500" /> Connected Trading Accounts
          </h1>
          <p className="text-xs text-terminal-muted">
            Sign in through your broker&apos;s official login page with OTP/2FA. Your broker PIN or password is never shared with TradePulse Pro.
          </p>
        </div>
        {isAdmin && (
          <button
            onClick={() => setActivePage('admin_setup')}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-terminal-surface border border-terminal-border hover:border-blue-500 text-xs font-semibold text-terminal-fg"
          >
            <Shield className="w-4 h-4 text-blue-500" /> Open Admin Broker Setup Wizard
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

      {/* Active & Connected Accounts */}
      <div className="space-y-2">
        <h2 className="text-sm font-semibold text-terminal-fg">Your Active Accounts</h2>
        <div className="grid md:grid-cols-2 gap-4">
          {connections.map((c) => {
            const funds = c.account_funds || {};
            const isConnected = c.status === 'CONNECTED';
            return (
              <div key={c.id} className="p-4 rounded-xl bg-terminal-surface border border-terminal-border space-y-3 text-xs">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-bold text-terminal-fg flex items-center gap-2">
                      <span>{c.display_name}</span>
                      {c.sandbox_mode && <span className="px-1.5 py-0.5 rounded bg-blue-500/15 text-blue-400 text-[10px]">Practice</span>}
                    </div>
                    <div className="text-terminal-muted">
                      Account ID: {c.client_id_masked || 'Built-in Virtual'}
                      {c.token_expires_at && ` · Session valid until ${new Date(c.token_expires_at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}`}
                    </div>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded font-semibold shrink-0 ${
                      isConnected ? 'bg-emerald-500/20 text-emerald-500' : 'bg-amber-500/20 text-amber-500'
                    }`}
                  >
                    {isConnected ? 'Connected' : c.status === 'REVOKED' ? 'Disconnected' : 'Action Needed'}
                  </span>
                </div>

                {c.broker_name === 'SIMULATED' ? (
                  <p className="text-terminal-muted">Virtual ₹10,00,000 paper trading account. Ideal for testing strategies risk-free.</p>
                ) : (
                  <>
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

                    {funds.synced_at && (
                      <div className="grid grid-cols-3 gap-2 p-2.5 rounded-lg bg-terminal-bg border border-terminal-border font-mono text-[11px]">
                        <div>
                          <div className="text-terminal-muted text-[10px]">Available Cash</div>
                          <div className="text-emerald-500 font-bold">₹{Number(funds.available_balance || 0).toLocaleString('en-IN')}</div>
                        </div>
                        <div>
                          <div className="text-terminal-muted text-[10px]">Used Margin</div>
                          <div className="text-amber-500">₹{Number(funds.used_margin || 0).toLocaleString('en-IN')}</div>
                        </div>
                        <div>
                          <div className="text-terminal-muted text-[10px]">Collateral</div>
                          <div className="text-terminal-fg">₹{Number(funds.collateral || 0).toLocaleString('en-IN')}</div>
                        </div>
                      </div>
                    )}

                    <div className="flex flex-wrap gap-2">
                      <button
                        onClick={() => startOfficialLogin(c.broker_name)}
                        disabled={connectingBroker === c.broker_name}
                        className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-semibold"
                      >
                        <ExternalLink className="w-3.5 h-3.5" /> Reconnect Official Login
                      </button>
                      <button
                        onClick={() => syncFunds(c.id)}
                        className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-terminal-card border border-terminal-border text-terminal-fg"
                      >
                        <Wallet className="w-3.5 h-3.5" /> Refresh Balance
                      </button>
                      <button
                        onClick={() => reconcile(c.id)}
                        className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-terminal-card border border-terminal-border text-terminal-fg"
                      >
                        <RefreshCw className="w-3.5 h-3.5" /> Sync Orders
                      </button>
                      <button
                        onClick={() => setRevokeTarget(c)}
                        className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-red-600/90 hover:bg-red-600 text-white font-semibold"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> Disconnect
                      </button>
                    </div>
                  </>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Connect a Broker Catalog (No Technical Fields!) */}
      <div className="space-y-2">
        <h2 className="text-sm font-semibold text-terminal-fg">Connect a Brokerage Account</h2>
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {catalog.map((b) => (
            <div key={b.broker_name} className="p-4 rounded-xl bg-terminal-surface border border-terminal-border flex flex-col justify-between gap-3 text-xs">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-bold text-terminal-fg">{b.display_name}</span>
                  <span
                    className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                      b.is_ready_for_traders ? 'bg-emerald-500/15 text-emerald-500' : 'bg-terminal-card text-terminal-muted border border-terminal-border'
                    }`}
                  >
                    {b.is_ready_for_traders ? 'Ready' : 'Pending Setup'}
                  </span>
                </div>
                <div className="text-[11px] font-medium text-blue-400">{b.trader_auth_label}</div>
                <p className="text-terminal-muted leading-relaxed">{b.trader_auth_description}</p>
              </div>

              <div className="pt-2 border-t border-terminal-border space-y-2">
                <div className="text-[11px] text-terminal-muted">{b.status_summary}</div>
                {b.is_ready_for_traders ? (
                  <button
                    onClick={() => startOfficialLogin(b.broker_name)}
                    disabled={connectingBroker === b.broker_name}
                    className="w-full py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold flex items-center justify-center gap-1.5"
                  >
                    <ShieldCheck className="w-4 h-4" />
                    {connectingBroker === b.broker_name ? 'Opening Official Login...' : `Connect ${b.display_name}`}
                  </button>
                ) : isAdmin ? (
                  <button
                    onClick={() => setActivePage('admin_setup')}
                    className="w-full py-2 rounded-lg bg-blue-600/20 border border-blue-500/40 text-blue-400 font-semibold hover:bg-blue-600/30"
                  >
                    Complete Setup in Admin Wizard
                  </button>
                ) : (
                  <div className="w-full py-2 px-3 rounded-lg bg-terminal-bg border border-terminal-border text-terminal-muted text-center text-[11px]">
                    Requires one-time setup by Administrator
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>

      <ConfirmModal
        open={Boolean(revokeTarget)}
        title={`Disconnect ${revokeTarget?.display_name || 'Broker'}?`}
        description="This will end your active trading session for this broker and return TradePulse Pro to Paper Mode. You can sign back in anytime."
        confirmLabel="Disconnect Broker"
        danger
        onConfirm={confirmRevoke}
        onCancel={() => setRevokeTarget(null)}
      />
    </div>
  );
};
