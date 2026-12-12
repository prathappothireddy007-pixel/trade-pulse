import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCopy,
  Code2,
  ExternalLink,
  KeyRound,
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
import { cn } from '../lib/cn';
import { inr } from '../lib/format';
import { Badge, Button, Card, Input, PageHeader, Sheet, toast } from '../components/ui';

const PERM_LABELS: [string, string][] = [
  ['market_data', 'Live Market Data'],
  ['manual_orders', 'Manual Buy & Sell'],
  ['auto_orders', 'Automated Strategies'],
  ['derivatives', 'Futures & Options'],
  ['options_buying', 'Options Buying'],
  ['options_selling', 'Options Selling'],
];

const STATUS_BADGE_VARIANT: Record<string, 'bull' | 'info' | 'warn' | 'bear' | 'neutral'> = {
  CONNECTED: 'bull',
  READY_TO_CONNECT: 'info',
  RECONNECT_REQUIRED: 'warn',
  AWAITING_BROKER_APPROVAL: 'warn',
  TEMPORARILY_UNAVAILABLE: 'bear',
  COMING_SOON: 'neutral',
};

export const BrokerConnections: React.FC = () => {
  const { user, setActivePage, refreshCoreData } = useAppStore();
  const [catalog, setCatalog] = useState<BrokerCatalogItem[]>([]);
  const [devCatalog, setDevCatalog] = useState<any[]>([]);
  const [connections, setConnections] = useState<BrokerConnectionItem[]>([]);
  const [connectingBroker, setConnectingBroker] = useState<string | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<BrokerConnectionItem | null>(null);
  const [apiModalBroker, setApiModalBroker] = useState<any | null>(null);
  const [apiClientId, setApiClientId] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [apiSecret, setApiSecret] = useState('');
  const [apiToken, setApiToken] = useState('');
  const [apiSandbox, setApiSandbox] = useState(false);
  const [savingApi, setSavingApi] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [complianceTargetId, setComplianceTargetId] = useState<number | null>(null);
  const [compIp, setCompIp] = useState('');
  const [compAlgoId, setCompAlgoId] = useState('99999');
  const [compIpAck, setCompIpAck] = useState(false);
  const [savingComp, setSavingComp] = useState(false);

  const isAdmin = (user?.role || '').toUpperCase() === 'ADMIN';

  const load = async () => {
    const [catRes, devRes, conns] = await Promise.all([
      apiRequest<{ brokers: BrokerCatalogItem[] }>('/api/brokers/catalog'),
      apiRequest<{ brokers: any[] }>('/api/brokers/advanced-developer-catalog').catch(() => ({ brokers: [] })),
      apiRequest<BrokerConnectionItem[]>('/api/brokers/connections'),
    ]);
    setCatalog(catRes.brokers || []);
    setDevCatalog(devRes.brokers || []);
    setConnections(conns);
  };

  useEffect(() => {
    load().catch(() => {});
  }, []);

  const startOfficialLogin = async (brokerName: string, connectionId?: number | null) => {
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
      const res = await apiRequest<{ oauth_url: string }>(endpoint, { method: 'POST', body });
      if (res.oauth_url) {
        window.location.assign(res.oauth_url);
      }
    } catch (err: any) {
      toast.error(err.message);
      setConnectingBroker(null);
    }
  };

  const openApiModal = (devMeta: any) => {
    setApiModalBroker(devMeta);
    setApiClientId('');
    setApiKey('');
    setApiSecret('');
    setApiToken('');
    setApiSandbox(false);
    setCopiedUrl(false);
    setModalError(null);
  };

  const submitApiConnection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!apiModalBroker) return;
    setSavingApi(true);
    setModalError(null);
    try {
      const res = await apiRequest<{ next_step: string; connection: BrokerConnectionItem }>('/api/brokers/individual/connect', {
        method: 'POST',
        body: JSON.stringify({
          broker_name: apiModalBroker.broker_name,
          client_id: apiClientId,
          api_key: apiKey,
          api_secret: apiSecret,
          access_token: apiToken,
          sandbox_mode: apiSandbox,
        }),
      });
      const brokerName = apiModalBroker.broker_name;
      const displayName = apiModalBroker.display_name;
      setApiModalBroker(null);
      if (res.next_step === 'OFFICIAL_OAUTH_REDIRECT') {
        await startOfficialLogin(brokerName, res.connection.id);
        return;
      }
      toast.success(`${displayName} API credentials verified and synced to your account.`);
      await load();
      await refreshCoreData();
    } catch (err: any) {
      setModalError(err.message);
      toast.error(err.message);
    } finally {
      setSavingApi(false);
    }
  };

  const syncAccount = async (id: number) => {
    try {
      const res = await apiRequest<{ connection: BrokerConnectionItem; snapshot: any }>(`/api/brokers/${id}/sync-account`, {
        method: 'POST',
      });
      const avail = Number(res.connection.account_funds?.available_balance || 0);
      toast.success(
        `Synced ${res.connection.display_name}: ${inr(avail)} available · ${res.snapshot?.holdings_count || 0} holdings · ${res.snapshot?.open_positions_count || 0} positions.`
      );
      await load();
      await refreshCoreData();
    } catch (err: any) {
      toast.error(err.message);
      await load();
    }
  };

  const reconcile = async (id: number) => {
    try {
      const res = await apiRequest(`/api/brokers/${id}/reconcile`, { method: 'POST' });
      toast.info(`Orders synchronized (${res.updated_orders?.length || 0} updated). Reconciliation: ${res.live_reconciliation_ok ? 'Healthy' : 'Needs Review'}.`);
      await load();
      await refreshCoreData();
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const openComplianceEditor = (c: BrokerConnectionItem) => {
    setComplianceTargetId(c.id);
    setCompIp(c.static_ip_address || '');
    setCompAlgoId(c.algo_id || '99999');
    setCompIpAck(Boolean(c.sebi_compliance_verified && c.static_ip_verified));
  };

  const submitCompliance = async (e: React.FormEvent, c: BrokerConnectionItem) => {
    e.preventDefault();
    setSavingComp(true);
    try {
      await apiRequest(`/api/brokers/${c.id}/compliance`, {
        method: 'POST',
        body: JSON.stringify({
          static_ip_address: compIp.trim(),
          static_ip_verified: compIpAck,
          algo_id: compAlgoId.trim() || '99999',
          sebi_compliance_verified: compIpAck,
        }),
      });
      toast.success(`${c.display_name} Static IPv4 & SEBI compliance verified.`);
      setComplianceTargetId(null);
      await load();
      await refreshCoreData();
    } catch (err: any) {
      toast.error(err.message || 'Could not save compliance settings.');
    } finally {
      setSavingComp(false);
    }
  };

  const confirmRevoke = async () => {
    if (!revokeTarget) return;
    try {
      await apiRequest(`/api/brokers/${revokeTarget.id}/revoke`, { method: 'POST' });
      toast.info(`${revokeTarget.display_name} disconnected cleanly.`);
      setRevokeTarget(null);
      await load();
      await refreshCoreData();
    } catch (err: any) {
      toast.error(err.message);
      setRevokeTarget(null);
    }
  };

  const liveConnections = connections.filter((c) => c.broker_name !== 'SIMULATED' && c.status !== 'REVOKED');
  const simConn = connections.find((c) => c.broker_name === 'SIMULATED');

  return (
    <div className="space-y-6">
      <PageHeader
        title="Trading Accounts"
        icon={<Plug className="w-5 h-5" />}
        subtitle="Connect your brokerage account via official OAuth sign-in or your own broker API integration. Credentials stay encrypted per user and funds stay with your broker."
        actions={
          isAdmin ? (
            <Button variant="secondary" leftIcon={<Shield className="w-4 h-4 text-accent" />} onClick={() => setActivePage('admin_setup')}>
              Administrator Broker Console
            </Button>
          ) : undefined
        }
      />

      {/* Connected Accounts */}
      <div className="space-y-3">
        <h2 className="text-[15px] font-semibold text-terminal-fg">Your Connected Accounts</h2>
        <div className="grid lg:grid-cols-2 gap-4">
          {simConn && (
            <Card padding="md" className="space-y-2.5 text-xs">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <BrokerLogo brokerName="SIMULATED" />
                  <div>
                    <div className="text-sm font-bold text-terminal-fg">Paper Trading Workspace</div>
                    <div className="text-terminal-muted">Virtual ₹10,00,000 practice account · Always ready</div>
                  </div>
                </div>
                <Badge variant="bull" dot pulse>Connected</Badge>
              </div>
              <p className="text-terminal-muted leading-relaxed">
                Safe virtual trading environment to test strategies and option chains without placing real exchange orders.
              </p>
            </Card>
          )}

          {liveConnections.map((c) => {
            const funds = c.account_funds || {};
            const snap = c.synced_snapshot || {};
            const cat = catalog.find((b) => b.broker_name === c.broker_name);
            const isExpired = c.status === 'RECONNECT_REQUIRED' || c.reconnect_required;
            const isConnected = c.status === 'CONNECTED' && !isExpired;
            const isCompliantPending = c.status === 'PENDING_COMPLIANCE' && !isExpired;

            return (
              <Card key={c.id} padding="md" className="space-y-3 text-xs">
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
                  <Badge variant={isConnected ? 'bull' : isCompliantPending ? 'info' : 'warn'} dot={isConnected} pulse={isConnected}>
                    {isConnected ? 'Connected' : isCompliantPending ? 'Synced (Live Locked)' : 'Please Reconnect'}
                  </Badge>
                </div>

                {isExpired && (
                  <div className="p-2.5 rounded-xl bg-warn/15 border border-warn/40 text-warn flex flex-wrap items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      Your trading session has expired. Please reconnect your trading account.
                    </span>
                    {cat?.can_connect && (
                      <Button
                        size="sm"
                        variant="primary"
                        onClick={() => startOfficialLogin(c.broker_name, c.connection_mode === 'INDIVIDUAL' ? c.id : null)}
                      >
                        Reconnect Account
                      </Button>
                    )}
                  </div>
                )}

                {isCompliantPending && (
                  <div className="p-2.5 rounded-xl bg-warn/10 border border-warn/40 space-y-2.5 text-2xs">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-warn">
                      <span className="flex items-start gap-1.5 leading-relaxed">
                        <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" />
                        <span>
                          Your <strong>{c.display_name}</strong> daily session is active &amp; synced. Complete Static IPv4 &amp; SEBI compliance below (and confirm Risk Limits) to unlock Manual Live / Auto Live.
                        </span>
                      </span>
                      {c.connection_mode !== 'PLATFORM_OAUTH' && complianceTargetId !== c.id && (
                        <Button size="sm" variant="primary" onClick={() => openComplianceEditor(c)}>
                          Unlock Live Trading
                        </Button>
                      )}
                    </div>

                    {complianceTargetId === c.id && c.connection_mode !== 'PLATFORM_OAUTH' && (
                      <form onSubmit={(e) => submitCompliance(e, c)} className="pt-2 border-t border-warn/30 space-y-2.5 text-terminal-fg">
                        <div className="grid sm:grid-cols-2 gap-2">
                          <Input
                            label="Whitelisted Static IPv4"
                            mono
                            required
                            value={compIp}
                            onChange={(e) => setCompIp(e.target.value)}
                            placeholder="e.g. 203.0.113.10"
                          />
                          <Input
                            label="Exchange Algo ID"
                            mono
                            value={compAlgoId}
                            onChange={(e) => setCompAlgoId(e.target.value)}
                            placeholder="99999"
                          />
                        </div>
                        <label className="flex items-start gap-2 cursor-pointer text-terminal-muted leading-relaxed">
                          <input
                            type="checkbox"
                            className="mt-0.5"
                            checked={compIpAck}
                            onChange={(e) => setCompIpAck(e.target.checked)}
                            required
                          />
                          <span>
                            I confirm this Static IPv4 is whitelisted in my {c.display_name} API app and comply with SEBI retail algo rules (note: Vercel serverless uses dynamic IPs; continuous static-IP live routing requires a static-IP host).
                          </span>
                        </label>
                        <div className="flex justify-end gap-2">
                          <Button size="sm" variant="secondary" onClick={() => setComplianceTargetId(null)}>Cancel</Button>
                          <Button type="submit" size="sm" variant="success" loading={savingComp}>Verify &amp; Unlock</Button>
                        </div>
                      </form>
                    )}
                  </div>
                )}

                {c.authorized_segments && c.authorized_segments.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 text-2xs">
                    <span className="text-terminal-muted">Authorized Segments:</span>
                    {c.authorized_segments.map((seg) => (
                      <span key={seg} className="px-2 py-0.5 rounded bg-terminal-bg border border-terminal-border text-terminal-fg tp-num">
                        {seg}
                      </span>
                    ))}
                  </div>
                )}

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 p-2.5 rounded-xl bg-terminal-bg border border-terminal-border">
                  {PERM_LABELS.map(([k, label]) => {
                    const ok = Boolean(c.permissions?.[k]);
                    return (
                      <div key={k} className="flex items-center gap-1 text-2xs">
                        {ok ? <CheckCircle2 className="w-3.5 h-3.5 text-bull shrink-0" /> : <XCircle className="w-3.5 h-3.5 text-terminal-muted shrink-0" />}
                        <span className={ok ? 'text-terminal-fg' : 'text-terminal-muted'}>{label}</span>
                      </div>
                    );
                  })}
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 p-2.5 rounded-xl bg-terminal-bg border border-terminal-border tp-num text-2xs">
                  <div>
                    <div className="text-terminal-muted font-sans">Available Funds</div>
                    <div className="text-bull font-bold">{inr(funds.available_balance || 0)}</div>
                  </div>
                  <div>
                    <div className="text-terminal-muted font-sans">Available Margin</div>
                    <div className="text-terminal-fg font-semibold">{inr(funds.available_margin || funds.available_balance || 0)}</div>
                  </div>
                  <div>
                    <div className="text-terminal-muted font-sans">Holdings / Pos</div>
                    <div className="text-terminal-fg">{snap.holdings_count ?? 0} H / {snap.open_positions_count ?? 0} P</div>
                  </div>
                  <div>
                    <div className="text-terminal-muted font-sans">Orders / Trades</div>
                    <div className="text-terminal-fg">{snap.pending_orders_count ?? 0} Open / {snap.trades_count ?? 0} Trades</div>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  {cat?.can_connect && (
                    <Button
                      size="sm"
                      variant="primary"
                      disabled={connectingBroker === c.broker_name}
                      leftIcon={<ExternalLink className="w-3.5 h-3.5" />}
                      onClick={() => startOfficialLogin(c.broker_name, c.connection_mode === 'INDIVIDUAL' ? c.id : null)}
                    >
                      Reconnect Account
                    </Button>
                  )}
                  <Button size="sm" variant="secondary" leftIcon={<Wallet className="w-3.5 h-3.5" />} onClick={() => syncAccount(c.id)}>
                    Sync Account
                  </Button>
                  <Button size="sm" variant="secondary" leftIcon={<RefreshCw className="w-3.5 h-3.5" />} onClick={() => reconcile(c.id)}>
                    Reconcile Orders
                  </Button>
                  <Button size="sm" variant="danger" leftIcon={<Trash2 className="w-3.5 h-3.5" />} onClick={() => setRevokeTarget(c)}>
                    Disconnect
                  </Button>
                </div>
              </Card>
            );
          })}
        </div>
      </div>

      {/* Available Brokers */}
      <div className="space-y-3">
        <h2 className="text-[15px] font-semibold text-terminal-fg">Available Brokers</h2>
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {catalog.map((b) => {
            const devMeta = devCatalog.find((d) => d.broker_name === b.broker_name);
            return (
              <Card key={b.broker_name} hoverable className="flex flex-col justify-between gap-3 text-xs">
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <BrokerLogo brokerName={b.broker_name} />
                      <div>
                        <div className="text-sm font-bold text-terminal-fg">
                          {b.display_name}
                          {devMeta?.technical_name && (
                            <span className="ml-1.5 text-2xs font-normal text-terminal-muted">({devMeta.technical_name})</span>
                          )}
                        </div>
                        <div className="text-2xs text-terminal-muted">{b.capabilities.slice(0, 2).join(' · ')}</div>
                      </div>
                    </div>
                    <Badge variant={STATUS_BADGE_VARIANT[b.status] || 'neutral'}>{b.status_label}</Badge>
                  </div>

                  <p className="text-terminal-muted leading-relaxed">{b.status_summary}</p>
                </div>

                <div className="pt-2.5 border-t border-terminal-border space-y-2">
                  {b.can_connect && (
                    <Button
                      variant="success"
                      size="md"
                      loading={connectingBroker === b.broker_name}
                      leftIcon={<ShieldCheck className="w-4 h-4" />}
                      onClick={() => startOfficialLogin(b.broker_name, b.user_connection_id)}
                      className="w-full"
                    >
                      {b.reconnect_required
                        ? 'Reconnect Account'
                        : b.is_connected
                        ? 'Refresh Account Session'
                        : connectingBroker === b.broker_name
                        ? 'Opening Official Login...'
                        : 'Connect Account'}
                    </Button>
                  )}

                  {devMeta ? (
                    <Button
                      variant={b.can_connect ? 'secondary' : 'primary'}
                      size="md"
                      leftIcon={<KeyRound className="w-3.5 h-3.5" />}
                      onClick={() => openApiModal(devMeta)}
                      className="w-full"
                    >
                      {b.can_connect ? 'Update Own API Keys' : 'Connect via Broker API'}
                    </Button>
                  ) : !b.can_connect ? (
                    <div className="w-full py-2 px-3 rounded-lg bg-terminal-bg border border-terminal-border text-terminal-muted text-center">
                      {b.status_label}
                    </div>
                  ) : null}
                </div>
              </Card>
            );
          })}
        </div>
      </div>

      {/* Direct Broker API Integration Slide-over Sheet */}
      <Sheet
        open={Boolean(apiModalBroker)}
        onClose={() => setApiModalBroker(null)}
        title={apiModalBroker ? `Connect ${apiModalBroker.display_name} (${apiModalBroker.technical_name})` : ''}
        subtitle="Encrypted per-user API connection. Credentials stay strictly isolated to your account."
      >
        {apiModalBroker && (
          <div className="space-y-4 text-xs">
            {modalError && (
              <div className="p-2.5 rounded-lg bg-bear/15 border border-bear/40 text-bear">{modalError}</div>
            )}

            {apiModalBroker.individual_setup_steps?.length > 0 && (
              <div className="p-3 rounded-xl bg-terminal-bg border border-terminal-border space-y-2">
                <div className="font-semibold text-terminal-fg flex flex-wrap items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5">
                    <Code2 className="w-3.5 h-3.5 text-accent" /> Quick Setup Steps
                  </span>
                  <div className="flex items-center gap-2 text-2xs">
                    {apiModalBroker.developer_portal_url && (
                      <a href={apiModalBroker.developer_portal_url} target="_blank" rel="noreferrer" className="text-accent hover:underline inline-flex items-center gap-0.5">
                        Developer Portal <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                    {apiModalBroker.docs_url && (
                      <a href={apiModalBroker.docs_url} target="_blank" rel="noreferrer" className="text-accent hover:underline inline-flex items-center gap-0.5">
                        API Docs <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                </div>
                <ol className="list-decimal list-inside space-y-1 text-terminal-muted leading-relaxed">
                  {apiModalBroker.individual_setup_steps.map((step: string, idx: number) => (
                    <li key={idx}>{step}</li>
                  ))}
                </ol>
              </div>
            )}

            {apiModalBroker.oauth_supported && apiModalBroker.callback_url && (
              <div>
                <label className="tp-label block mb-1.5">Redirect / Callback URL</label>
                <div className="flex items-center gap-1.5">
                  <code className="flex-1 h-9 flex items-center px-2.5 rounded-lg bg-terminal-bg border border-terminal-border tp-num text-2xs truncate text-terminal-fg">
                    {apiModalBroker.callback_url}
                  </code>
                  <Button
                    size="sm"
                    variant="secondary"
                    leftIcon={<ClipboardCopy className="w-3.5 h-3.5" />}
                    onClick={() => {
                      navigator.clipboard.writeText(apiModalBroker.callback_url);
                      setCopiedUrl(true);
                      toast.info('Callback URL copied.');
                      setTimeout(() => setCopiedUrl(false), 2000);
                    }}
                  >
                    {copiedUrl ? 'Copied' : 'Copy'}
                  </Button>
                </div>
              </div>
            )}

            <form onSubmit={submitApiConnection} className="space-y-3">
              {apiModalBroker.individual_fields?.includes('client_id') && (
                <Input label="Broker Client ID" mono required value={apiClientId} onChange={(e) => setApiClientId(e.target.value)} placeholder="e.g. 1100XXXXXX" />
              )}
              {apiModalBroker.individual_fields?.includes('api_key') && (
                <Input label="API Key / App ID" type="password" mono required value={apiKey} onChange={(e) => setApiKey(e.target.value)} placeholder="Enter broker API Key" />
              )}
              {apiModalBroker.individual_fields?.includes('api_secret') && (
                <Input label="API Secret" type="password" mono required value={apiSecret} onChange={(e) => setApiSecret(e.target.value)} placeholder="Enter broker API Secret" />
              )}
              {apiModalBroker.individual_fields?.includes('access_token') && (
                <Input label="Daily Access Token" type="password" mono required value={apiToken} onChange={(e) => setApiToken(e.target.value)} placeholder="Paste today's Trading API token" />
              )}

              {apiModalBroker.supports_sandbox && (
                <label className="flex items-center gap-2 text-terminal-fg cursor-pointer">
                  <input type="checkbox" checked={apiSandbox} onChange={(e) => setApiSandbox(e.target.checked)} />
                  Use official broker sandbox mode
                </label>
              )}

              {apiModalBroker.sebi_notes && (
                <p className="text-2xs text-warn leading-relaxed">{apiModalBroker.sebi_notes}</p>
              )}

              <div className="flex justify-end gap-2 pt-2 border-t border-terminal-border">
                <Button variant="secondary" onClick={() => setApiModalBroker(null)}>Cancel</Button>
                <Button type="submit" variant="success" loading={savingApi}>
                  {savingApi
                    ? 'Connecting...'
                    : apiModalBroker.oauth_supported && !apiModalBroker.individual_fields?.includes('access_token')
                    ? 'Save API & Sign In with Broker'
                    : 'Verify & Connect Broker'}
                </Button>
              </div>
            </form>
          </div>
        )}
      </Sheet>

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
