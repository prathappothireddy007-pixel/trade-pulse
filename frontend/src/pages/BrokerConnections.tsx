import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  Lock,
  Plug,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Wallet,
  XCircle,
} from 'lucide-react';
import { apiRequest } from '../services/api';
import { useAppStore } from '../store/useAppStore';
import { BrokerConnectionItem } from '../types';

const PERM_LABELS: [string, string][] = [
  ['market_data', 'Live Market Data'],
  ['manual_orders', 'Manual API Orders'],
  ['auto_orders', 'Automated API Orders'],
  ['derivatives', 'Derivatives (F&O)'],
  ['options_buying', 'Options Buying'],
  ['options_selling', 'Options Selling'],
];

export const BrokerConnections: React.FC = () => {
  const { refreshCoreData } = useAppStore();
  const [supported, setSupported] = useState<Record<string, any>>({});
  const [connections, setConnections] = useState<BrokerConnectionItem[]>([]);
  const [brokerName, setBrokerName] = useState('DHAN');
  const [clientId, setClientId] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [apiSecret, setApiSecret] = useState('');
  const [accessToken, setAccessToken] = useState('');
  const [staticIp, setStaticIp] = useState('');
  const [algoId, setAlgoId] = useState('99999');
  const [sandboxMode, setSandboxMode] = useState(false);
  const [sebiChecked, setSebiChecked] = useState(false);
  const [ipChecked, setIpChecked] = useState(false);
  const [exchangeTokenById, setExchangeTokenById] = useState<Record<number, string>>({});
  const [msg, setMsg] = useState<string | null>(null);

  const load = async () => {
    const [sup, conns] = await Promise.all([
      apiRequest('/api/brokers/supported'),
      apiRequest<BrokerConnectionItem[]>('/api/brokers/connections'),
    ]);
    setSupported(sup);
    setConnections(conns);
  };

  useEffect(() => {
    load().catch(() => {});
  }, []);

  const meta = supported[brokerName] || {};

  const saveBroker = async () => {
    setMsg(null);
    try {
      await apiRequest('/api/brokers/connect', {
        method: 'POST',
        body: JSON.stringify({
          broker_name: brokerName,
          client_id: clientId,
          credentials: {
            client_id: clientId,
            api_key: apiKey,
            app_id: apiKey,
            api_secret: apiSecret,
            secret_key: apiSecret,
            access_token: accessToken,
          },
          sebi_compliance_verified: sebiChecked,
          static_ip_verified: ipChecked,
          static_ip_address: staticIp,
          algo_id: algoId || '99999',
          sandbox_mode: sandboxMode,
        }),
      });
      setApiKey('');
      setApiSecret('');
      setAccessToken('');
      setMsg('Credentials encrypted (Fernet) and saved. Click "Verify & Sync Session" on your broker card to activate.');
      await load();
      await refreshCoreData();
    } catch (err: any) {
      setMsg(`Error: ${err.message}`);
    }
  };

  const verifySession = async (id: number) => {
    setMsg(null);
    try {
      const res = await apiRequest(`/api/brokers/${id}/verify`, { method: 'POST' });
      setMsg(`Verification result (${res.status}): ${res.notes}`);
      await load();
      await refreshCoreData();
    } catch (err: any) {
      setMsg(`Verify failed: ${err.message}`);
    }
  };

  const openOAuth = async (id: number) => {
    try {
      const res = await apiRequest(`/api/brokers/${id}/oauth-url`);
      if (res.oauth_url) {
        window.open(res.oauth_url, '_blank', 'noopener,noreferrer');
        setMsg('Opened official broker login page. After login, paste the request_token/access_token into the session field and click Activate.');
      } else {
        setMsg(res.instructions || 'Generate a daily access token from your broker portal and submit it below.');
      }
    } catch (err: any) {
      setMsg(`OAuth error: ${err.message}`);
    }
  };

  const submitOAuthToken = async (c: BrokerConnectionItem) => {
    const val = (exchangeTokenById[c.id] || '').trim();
    if (!val) return;
    try {
      const body = c.broker_name === 'ZERODHA_KITE' ? { request_token: val } : { access_token: val };
      const res = await apiRequest(`/api/brokers/${c.id}/oauth-exchange`, {
        method: 'POST',
        body: JSON.stringify(body),
      });
      setExchangeTokenById((prev) => ({ ...prev, [c.id]: '' }));
      setMsg(`Token processed (${res.status}): ${res.notes}`);
      await load();
      await refreshCoreData();
    } catch (err: any) {
      setMsg(`Token exchange failed: ${err.message}`);
    }
  };

  const syncFunds = async (id: number) => {
    try {
      const res = await apiRequest(`/api/brokers/${id}/sync-funds`, { method: 'POST' });
      setMsg(`Synced balance: Available ₹${Number(res.funds.available_balance || 0).toLocaleString('en-IN')}`);
      await load();
      await refreshCoreData();
    } catch (err: any) {
      setMsg(`Fund sync error: ${err.message}`);
    }
  };

  const reconcile = async (id: number) => {
    try {
      const res = await apiRequest(`/api/brokers/${id}/reconcile`, { method: 'POST' });
      setMsg(
        `Reconciled: ${res.updated_orders?.length || 0} orders updated, ${res.discrepancies?.length || 0} discrepancies. Healthy: ${
          res.live_reconciliation_ok ? 'YES' : 'NO'
        }`
      );
      await load();
      await refreshCoreData();
    } catch (err: any) {
      setMsg(`Reconcile error: ${err.message}`);
    }
  };

  const revoke = async (id: number) => {
    await apiRequest(`/api/brokers/${id}/revoke`, { method: 'POST' });
    setMsg('Broker credentials cleared, permissions wiped, and access revoked.');
    await load();
    await refreshCoreData();
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-lg font-bold text-terminal-fg flex items-center gap-2">
          <Plug className="w-5 h-5 text-blue-500" /> Authorized Real-Broker Connections & SEBI Compliance
        </h1>
        <p className="text-xs text-terminal-muted">
          Official REST/OAuth broker adapters (DhanHQ v2, Zerodha Kite v3, Angel One SmartAPI, Upstox v2, Fyers v3). Passwords, login PINs, and TOTP secrets are never stored.
        </p>
      </div>

      {msg && <div className="p-3 rounded-lg bg-blue-500/15 border border-blue-500/40 text-xs text-blue-400">{msg}</div>}

      <div className="grid md:grid-cols-2 gap-4">
        {connections.map((c) => {
          const funds = c.account_funds || {};
          return (
            <div key={c.id} className="p-4 rounded-xl bg-terminal-surface border border-terminal-border space-y-3 text-xs">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-sm font-bold text-terminal-fg flex items-center gap-2">
                    <span>{c.display_name}</span>
                    {c.sandbox_mode && <span className="px-1.5 py-0.5 rounded bg-blue-500/15 text-blue-400 text-[10px]">SANDBOX</span>}
                  </div>
                  <div className="text-terminal-muted">
                    Client: {c.client_id_masked || '-'} · Algo ID: {c.algo_id || '99999'} · IP: {c.static_ip_address || 'Not set'}
                  </div>
                  {c.token_expires_at && (
                    <div className="text-[11px] text-terminal-muted">
                      Session expires: {new Date(c.token_expires_at).toLocaleString('en-IN')}
                    </div>
                  )}
                </div>
                <span
                  className={`px-2 py-0.5 rounded font-semibold shrink-0 ${
                    c.status === 'CONNECTED' ? 'bg-emerald-500/20 text-emerald-500' : 'bg-amber-500/20 text-amber-500'
                  }`}
                >
                  {c.status}
                </span>
              </div>

              <p className="text-terminal-muted">{c.notes}</p>

              {/* Eligibility Matrix */}
              {c.broker_name !== 'SIMULATED' && (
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

                  {/* Synchronized Funds */}
                  {funds.synced_at && (
                    <div className="grid grid-cols-3 gap-2 p-2.5 rounded-lg bg-terminal-bg border border-terminal-border font-mono text-[11px]">
                      <div>
                        <div className="text-terminal-muted text-[10px]">Avail Balance</div>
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

                  {/* Daily OAuth / Token Refresh */}
                  <div className="flex flex-wrap gap-1.5">
                    <input
                      value={exchangeTokenById[c.id] || ''}
                      onChange={(e) => setExchangeTokenById((prev) => ({ ...prev, [c.id]: e.target.value }))}
                      placeholder={c.broker_name === 'ZERODHA_KITE' ? 'Paste Kite request_token...' : 'Paste daily access_token...'}
                      className="flex-1 min-w-[160px] px-2.5 py-1.5 rounded bg-terminal-bg border border-terminal-border text-terminal-fg font-mono"
                    />
                    <button onClick={() => submitOAuthToken(c)} className="px-2.5 py-1.5 rounded bg-blue-600 text-white font-semibold">
                      Activate Token
                    </button>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    <button onClick={() => verifySession(c.id)} className="flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-600 text-white font-semibold">
                      <ShieldCheck className="w-3.5 h-3.5" /> Verify Session
                    </button>
                    <button onClick={() => openOAuth(c.id)} className="flex items-center gap-1 px-2.5 py-1 rounded bg-terminal-card border border-terminal-border text-terminal-fg">
                      <ExternalLink className="w-3.5 h-3.5" /> Official Login
                    </button>
                    <button onClick={() => syncFunds(c.id)} className="flex items-center gap-1 px-2.5 py-1 rounded bg-terminal-card border border-terminal-border text-terminal-fg">
                      <Wallet className="w-3.5 h-3.5" /> Sync Funds
                    </button>
                    <button onClick={() => reconcile(c.id)} className="flex items-center gap-1 px-2.5 py-1 rounded bg-terminal-card border border-terminal-border text-terminal-fg">
                      <RefreshCw className="w-3.5 h-3.5" /> Reconcile
                    </button>
                    <button onClick={() => revoke(c.id)} className="flex items-center gap-1 px-2.5 py-1 rounded bg-red-600 text-white font-semibold">
                      <Trash2 className="w-3.5 h-3.5" /> Revoke
                    </button>
                  </div>
                </>
              )}
            </div>
          );
        })}
      </div>

      {/* Add / Update Authorized Broker */}
      <div className="p-4 rounded-xl bg-terminal-surface border border-terminal-border space-y-3 text-xs">
        <div className="flex items-center gap-2 text-sm font-semibold text-terminal-fg">
          <Lock className="w-4 h-4 text-emerald-500" /> Configure Broker API & SEBI Static IP Compliance
        </div>

        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
          <div>
            <label className="text-terminal-muted block mb-1">Broker</label>
            <select value={brokerName} onChange={(e) => setBrokerName(e.target.value)} className="w-full px-3 py-2 rounded bg-terminal-bg border border-terminal-border text-terminal-fg">
              {Object.entries(supported)
                .filter(([k]) => k !== 'SIMULATED')
                .map(([k, v]: [string, any]) => (
                  <option key={k} value={k}>
                    {v.name}
                  </option>
                ))}
            </select>
          </div>
          <div>
            <label className="text-terminal-muted block mb-1">Broker Client ID</label>
            <input value={clientId} onChange={(e) => setClientId(e.target.value)} placeholder="e.g. 1100001234" className="w-full px-3 py-2 rounded bg-terminal-bg border border-terminal-border text-terminal-fg" />
          </div>
          <div>
            <label className="text-terminal-muted block mb-1">API Key / App ID</label>
            <input type="password" value={apiKey} onChange={(e) => setApiKey(e.target.value)} className="w-full px-3 py-2 rounded bg-terminal-bg border border-terminal-border text-terminal-fg" />
          </div>
          <div>
            <label className="text-terminal-muted block mb-1">API Secret (if applicable)</label>
            <input type="password" value={apiSecret} onChange={(e) => setApiSecret(e.target.value)} className="w-full px-3 py-2 rounded bg-terminal-bg border border-terminal-border text-terminal-fg" />
          </div>
          <div>
            <label className="text-terminal-muted block mb-1">Daily Access Token (Dhan / Direct)</label>
            <input type="password" value={accessToken} onChange={(e) => setAccessToken(e.target.value)} placeholder="Daily JWT / Access Token" className="w-full px-3 py-2 rounded bg-terminal-bg border border-terminal-border text-terminal-fg" />
          </div>
          <div>
            <label className="text-terminal-muted block mb-1">Whitelisted Static IPv4 & SEBI Algo ID</label>
            <div className="grid grid-cols-2 gap-2">
              <input value={staticIp} onChange={(e) => setStaticIp(e.target.value)} placeholder="e.g. 203.0.113.10" className="px-2.5 py-2 rounded bg-terminal-bg border border-terminal-border text-terminal-fg font-mono" />
              <input value={algoId} onChange={(e) => setAlgoId(e.target.value)} placeholder="99999" className="px-2.5 py-2 rounded bg-terminal-bg border border-terminal-border text-terminal-fg font-mono" />
            </div>
          </div>
        </div>

        <div className="space-y-2 text-terminal-fg">
          {meta.supports_sandbox && (
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={sandboxMode} onChange={(e) => setSandboxMode(e.target.checked)} />
              Use Official Broker Sandbox API (`sandbox.dhan.co/v2` / broker sandbox)
            </label>
          )}
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={sebiChecked} onChange={(e) => setSebiChecked(e.target.checked)} />
            I confirm SEBI/NSE/BSE retail algorithmic trading registration, daily 2FA, and broker API terms compliance.
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={ipChecked} onChange={(e) => setIpChecked(e.target.checked)} />
            My server static IPv4 is whitelisted in the broker developer portal & order rate stays within 10 orders/sec.
          </label>
        </div>

        {meta.sebi_notes && <div className="text-[11px] text-terminal-muted">{meta.sebi_notes}</div>}

        <button onClick={saveBroker} className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-semibold flex items-center gap-1.5">
          <ShieldCheck className="w-4 h-4" /> Save Encrypted Credentials
        </button>
      </div>
    </div>
  );
};
