import React, { useEffect, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  ClipboardCopy,
  Database,
  ExternalLink,
  KeyRound,
  Plug,
  RefreshCw,
  Server,
  Shield,
  ShieldCheck,
  Trash2,
  WifiOff,
} from 'lucide-react';
import { apiRequest } from '../services/api';
import { useAppStore } from '../store/useAppStore';

interface WizardBroker {
  broker_name: string;
  display_name: string;
  technical_name?: string;
  auth_method: string;
  oauth_supported: boolean;
  supports_sandbox: boolean;
  multi_user_supported: boolean;
  multi_user_mode: string;
  developer_demat_required: boolean;
  partner_approval_notes: string;
  docs_url: string;
  developer_portal_url: string;
  api_cost_summary: string;
  required_permissions_summary: string[];
  required_fields: string[];
  sebi_notes: string;
  suggested_redirect_uri: string;
  configured: boolean;
  api_key_masked: string;
  redirect_uri: string;
  sandbox_mode: boolean;
  static_ip_address: string;
  static_ip_verified: boolean;
  algo_id: string;
  sebi_compliance_verified: boolean;
  docs_verified: boolean;
  credentials_validated: boolean;
  auth_flow_configured: boolean;
  safe_test_passed: boolean;
  is_enabled_for_traders: boolean;
  readiness_status: string;
  readiness_report: Record<string, any>;
  last_tested_at?: string | null;
}

export const AdminSetup: React.FC = () => {
  const { user, refreshCoreData } = useAppStore();
  const [tab, setTab] = useState<'wizard' | 'market' | 'diagnostics'>('wizard');
  const [brokers, setBrokers] = useState<WizardBroker[]>([]);
  const [selected, setSelected] = useState<string>('ZERODHA_KITE');
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  // Step 2: Credentials form
  const [apiKey, setApiKey] = useState('');
  const [apiSecret, setApiSecret] = useState('');
  const [partnerId, setPartnerId] = useState('');
  const [partnerSecret, setPartnerSecret] = useState('');
  const [redirectUri, setRedirectUri] = useState('');
  const [sandboxMode, setSandboxMode] = useState(false);

  // Step 3: Compliance form
  const [staticIp, setStaticIp] = useState('');
  const [ipVerified, setIpVerified] = useState(false);
  const [algoId, setAlgoId] = useState('99999');
  const [sebiVerified, setSebiVerified] = useState(false);

  // Step 4: Safe test token (optional)
  const [testToken, setTestToken] = useState('');

  // Market & Integrations
  const [sysCfg, setSysCfg] = useState<any>(null);
  const [tgToken, setTgToken] = useState('');
  const [tgChatId, setTgChatId] = useState('');
  const [tgEnabled, setTgEnabled] = useState(false);
  const [diagnostics, setDiagnostics] = useState<any>(null);

  const isAdmin = (user?.role || '').toUpperCase() === 'ADMIN';

  const loadAll = async () => {
    const [wiz, sc, diag, prefs] = await Promise.all([
      apiRequest<{ brokers: WizardBroker[] }>('/api/admin/brokers/wizard'),
      apiRequest('/api/admin/system-config'),
      apiRequest('/api/admin/diagnostics'),
      apiRequest('/api/settings/preferences'),
    ]);
    setBrokers(wiz.brokers || []);
    setSysCfg(sc);
    setDiagnostics(diag);
    setTgEnabled(Boolean(prefs.notification_preferences?.telegram_enabled));
    setTgChatId(prefs.notification_preferences?.telegram_chat_id || '');
  };

  useEffect(() => {
    if (isAdmin) {
      loadAll().catch((e) => setMsg({ ok: false, text: e.message }));
    }
  }, [isAdmin]);

  const current = brokers.find((b) => b.broker_name === selected) || brokers[0];

  useEffect(() => {
    if (!current) return;
    setRedirectUri(current.redirect_uri || current.suggested_redirect_uri);
    setSandboxMode(Boolean(current.sandbox_mode));
    setStaticIp(current.static_ip_address || '');
    setIpVerified(Boolean(current.static_ip_verified));
    setAlgoId(current.algo_id || '99999');
    setSebiVerified(Boolean(current.sebi_compliance_verified));
  }, [current?.broker_name, current?.redirect_uri]);

  if (!isAdmin) {
    return (
      <div className="p-6 rounded-xl bg-terminal-surface border border-red-500/40 text-xs text-red-400">
        Restricted Area: Administrator privileges are required to view developer or server configurations.
      </div>
    );
  }

  const runStep1Docs = async () => {
    if (!current) return;
    setMsg(null);
    try {
      const updated = await apiRequest<WizardBroker>(`/api/admin/brokers/${current.broker_name}/verify-docs`, {
        method: 'POST',
        body: JSON.stringify({ acknowledged_costs_and_permissions: true }),
      });
      setBrokers((prev) => prev.map((b) => (b.broker_name === updated.broker_name ? updated : b)));
      setMsg({ ok: true, text: `Step 1 complete: ${updated.display_name} official documentation & permissions verified.` });
      setStep(2);
    } catch (e: any) {
      setMsg({ ok: false, text: e.message });
    }
  };

  const runStep2Credentials = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!current) return;
    setMsg(null);
    try {
      const updated = await apiRequest<WizardBroker>(`/api/admin/brokers/${current.broker_name}/credentials`, {
        method: 'POST',
        body: JSON.stringify({
          api_key: apiKey,
          api_secret: apiSecret,
          partner_id: partnerId,
          partner_secret: partnerSecret,
          redirect_uri: redirectUri,
          sandbox_mode: sandboxMode,
        }),
      });
      setApiKey('');
      setApiSecret('');
      setPartnerId('');
      setPartnerSecret('');
      setBrokers((prev) => prev.map((b) => (b.broker_name === updated.broker_name ? updated : b)));
      setMsg({ ok: true, text: 'Step 2 complete: App credentials validated & encrypted with Fernet at rest.' });
      setStep(3);
    } catch (e: any) {
      setMsg({ ok: false, text: e.message });
    }
  };

  const runStep3Compliance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!current) return;
    setMsg(null);
    try {
      const updated = await apiRequest<WizardBroker>(`/api/admin/brokers/${current.broker_name}/compliance`, {
        method: 'POST',
        body: JSON.stringify({
          static_ip_address: staticIp,
          static_ip_verified: ipVerified,
          algo_id: algoId,
          sebi_compliance_verified: sebiVerified,
        }),
      });
      setBrokers((prev) => prev.map((b) => (b.broker_name === updated.broker_name ? updated : b)));
      setMsg({ ok: true, text: 'Step 3 complete: SEBI & static IPv4 compliance settings saved.' });
      setStep(4);
    } catch (e: any) {
      setMsg({ ok: false, text: e.message });
    }
  };

  const runStep4SafeTest = async () => {
    if (!current) return;
    setMsg(null);
    try {
      const updated = await apiRequest<WizardBroker>(`/api/admin/brokers/${current.broker_name}/test-connection`, {
        method: 'POST',
        body: JSON.stringify({ test_access_token: testToken || undefined }),
      });
      setTestToken('');
      setBrokers((prev) => prev.map((b) => (b.broker_name === updated.broker_name ? updated : b)));
      setMsg({
        ok: updated.safe_test_passed,
        text: updated.safe_test_passed
          ? `Safe non-financial test passed for ${updated.display_name}. Zero financial orders sent.`
          : 'Safe test requires valid credentials or session verification. Review the readiness report below.',
      });
    } catch (e: any) {
      setMsg({ ok: false, text: e.message });
    }
  };

  const toggleBrokerForTraders = async (enabled: boolean) => {
    if (!current) return;
    setMsg(null);
    try {
      const updated = await apiRequest<WizardBroker>(`/api/admin/brokers/${current.broker_name}/toggle`, {
        method: 'POST',
        body: JSON.stringify({ enabled }),
      });
      setBrokers((prev) => prev.map((b) => (b.broker_name === updated.broker_name ? updated : b)));
      setMsg({
        ok: true,
        text: updated.is_enabled_for_traders
          ? `${updated.display_name} is now active for non-technical traders on Login & Trading Accounts.`
          : `${updated.display_name} disabled for traders.`,
      });
      await refreshCoreData();
    } catch (e: any) {
      setMsg({ ok: false, text: e.message });
    }
  };

  const removeAppConfig = async () => {
    if (!current) return;
    setMsg(null);
    try {
      await apiRequest(`/api/admin/brokers/${current.broker_name}`, { method: 'DELETE' });
      setMsg({ ok: true, text: `Removed ${current.display_name} developer registration.` });
      await loadAll();
    } catch (e: any) {
      setMsg({ ok: false, text: e.message });
    }
  };

  const saveMarketAndIntegrations = async () => {
    setMsg(null);
    try {
      const updated = await apiRequest('/api/admin/system-config', {
        method: 'PUT',
        body: JSON.stringify({
          market_data_provider: sysCfg.market_data_provider,
          market_data_stale_seconds: Number(sysCfg.market_data_stale_seconds),
          replay_tick_interval_seconds: Number(sysCfg.replay_tick_interval_seconds),
          default_paper_balance: Number(sysCfg.default_paper_balance),
        }),
      });
      setSysCfg(updated);
      await apiRequest('/api/settings/preferences', {
        method: 'PUT',
        body: JSON.stringify({
          notification_preferences: { telegram_enabled: tgEnabled, telegram_chat_id: tgChatId },
          telegram_bot_token: tgToken || undefined,
        }),
      });
      setTgToken('');
      setMsg({ ok: true, text: 'Administrator market data & notification integration settings updated.' });
      await loadAll();
    } catch (e: any) {
      setMsg({ ok: false, text: e.message });
    }
  };

  const toggleFeedTest = async () => {
    const next = !diagnostics?.server?.feed_interrupted;
    await apiRequest(`/api/admin/diagnostics/simulate-interruption?interrupted=${next}`, { method: 'POST' });
    await loadAll();
    await refreshCoreData();
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-terminal-fg flex items-center gap-2">
            <Shield className="w-5 h-5 text-blue-500" /> Administrator &amp; Developer Console
          </h1>
          <p className="text-xs text-terminal-muted">
            One-time broker API registration wizard, OAuth redirect setup, market data provider settings, and system diagnostics. Hidden from non-technical traders.
          </p>
        </div>

        <div className="flex items-center gap-1.5 text-xs bg-terminal-surface border border-terminal-border rounded-lg p-1">
          {[
            ['wizard', '1-Time Broker Wizard'],
            ['market', 'Market Data & Integrations'],
            ['diagnostics', 'Server, DB & Logs'],
          ].map(([k, label]) => (
            <button
              key={k}
              onClick={() => setTab(k as any)}
              className={`px-3 py-1.5 rounded-md font-semibold ${
                tab === k ? 'bg-blue-600 text-white' : 'text-terminal-muted hover:text-terminal-fg'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {msg && (
        <div
          className={`p-3 rounded-lg border text-xs ${
            msg.ok ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-500' : 'bg-red-500/15 border-red-500/40 text-red-400'
          }`}
        >
          {msg.text}
        </div>
      )}

      {tab === 'wizard' && current && (
        <div className="grid lg:grid-cols-12 gap-4 text-xs">
          {/* Broker Selector */}
          <div className="lg:col-span-4 space-y-2">
            {brokers.map((b) => (
              <button
                key={b.broker_name}
                onClick={() => setSelected(b.broker_name)}
                className={`w-full text-left p-3 rounded-xl border transition-colors ${
                  selected === b.broker_name
                    ? 'bg-blue-600/10 border-blue-500 text-terminal-fg'
                    : 'bg-terminal-surface border-terminal-border text-terminal-muted hover:text-terminal-fg'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-sm text-terminal-fg">{b.display_name}</span>
                  <span
                    className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                      b.is_enabled_for_traders
                        ? 'bg-emerald-500/20 text-emerald-500'
                        : b.readiness_status === 'READY'
                        ? 'bg-blue-500/20 text-blue-400'
                        : 'bg-terminal-card text-terminal-muted'
                    }`}
                  >
                    {b.is_enabled_for_traders ? 'LIVE FOR TRADERS' : b.readiness_status}
                  </span>
                </div>
                <div className="text-[11px] text-terminal-muted mt-1">{b.auth_method}</div>
              </button>
            ))}
          </div>

          {/* 4-Step Setup Wizard */}
          <div className="lg:col-span-8 p-4 rounded-xl bg-terminal-surface border border-terminal-border space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-terminal-border pb-3">
              <div>
                <h2 className="text-base font-bold text-terminal-fg">{current.display_name} Setup Wizard</h2>
                <div className="text-[11px] text-terminal-muted">API Key Stored: {current.api_key_masked || 'Not configured'}</div>
              </div>
              <div className="flex items-center gap-1.5">
                {[1, 2, 3, 4].map((n) => (
                  <button
                    key={n}
                    onClick={() => setStep(n as any)}
                    className={`px-2.5 py-1 rounded font-semibold ${
                      step === n ? 'bg-blue-600 text-white' : 'bg-terminal-card border border-terminal-border text-terminal-muted'
                    }`}
                  >
                    Step {n}
                  </button>
                ))}
              </div>
            </div>

            {step === 1 && (
              <div className="space-y-3">
                <h3 className="text-sm font-semibold text-terminal-fg">Step 1: Verify Official API Docs, Registration &amp; Costs</h3>
                <p className="text-terminal-muted leading-relaxed">
                  Review the broker&apos;s multi-user / partner requirements. TradePulse Pro uses official OAuth partner flows where supported so the platform developer does not use personal trading accounts for end-users.
                </p>
                <div className="p-3 rounded-lg bg-terminal-bg border border-terminal-border space-y-2">
                  <div className="flex flex-wrap gap-2">
                    <span className={`px-2 py-0.5 rounded text-[10px] font-semibold ${current.developer_demat_required ? 'bg-amber-500/20 text-amber-400' : 'bg-emerald-500/20 text-emerald-500'}`}>
                      {current.developer_demat_required ? 'Developer Demat Account Required by Broker' : 'No Personal Trading Account Required from Developer'}
                    </span>
                    <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-terminal-card border border-terminal-border text-terminal-fg">
                      {current.multi_user_mode}
                    </span>
                  </div>
                  <div>
                    <span className="text-terminal-muted">Multi-User / Partner Model:</span>{' '}
                    <span className="text-terminal-fg">{current.partner_approval_notes}</span>
                  </div>
                  <div>
                    <span className="text-terminal-muted">API Pricing &amp; Tariff:</span>{' '}
                    <span className="text-terminal-fg">{current.api_cost_summary}</span>
                  </div>
                  <div>
                    <span className="text-terminal-muted">Required Permissions:</span>{' '}
                    <span className="text-terminal-fg">{current.required_permissions_summary.join(', ')}</span>
                  </div>
                  <div>
                    <span className="text-terminal-muted">Regulatory / SEBI Notes:</span>{' '}
                    <span className="text-terminal-fg">{current.sebi_notes}</span>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  {current.docs_url && (
                    <a
                      href={current.docs_url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-terminal-card border border-terminal-border text-terminal-fg"
                    >
                      <ExternalLink className="w-3.5 h-3.5" /> Official API Docs
                    </a>
                  )}
                  {current.developer_portal_url && (
                    <a
                      href={current.developer_portal_url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-terminal-card border border-terminal-border text-terminal-fg"
                    >
                      <ExternalLink className="w-3.5 h-3.5" /> Open Developer Portal
                    </a>
                  )}
                  <button
                    onClick={runStep1Docs}
                    className="ml-auto px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-semibold"
                  >
                    Verify Official Docs &amp; Continue
                  </button>
                </div>
              </div>
            )}

            {step === 2 && (
              <form onSubmit={runStep2Credentials} className="space-y-3">
                <h3 className="text-sm font-semibold text-terminal-fg">Step 2: Configure Platform / Partner Credentials &amp; Redirect URL</h3>
                {!current.multi_user_supported ? (
                  <div className="p-3 rounded-lg bg-amber-500/15 border border-amber-500/40 text-amber-400">
                    {current.display_name} only supports per-user Individual Account connections (each trader connects their own private token in Trading Accounts). Shared platform registration is disabled for this broker.
                  </div>
                ) : (
                  <>
                <div className="p-3 rounded-lg bg-terminal-bg border border-terminal-border space-y-1.5">
                  <div className="text-[11px] text-terminal-muted">
                    Paste this exact Callback / Redirect URL into your {current.display_name} Partner / Developer App Console:
                  </div>
                  <div className="flex items-center gap-2">
                    <code className="flex-1 px-2.5 py-1.5 rounded bg-terminal-surface border border-terminal-border font-mono text-[11px] text-blue-400 break-all">
                      {current.suggested_redirect_uri}
                    </code>
                    <button
                      type="button"
                      onClick={() => navigator.clipboard.writeText(current.suggested_redirect_uri)}
                      className="px-2.5 py-1.5 rounded bg-terminal-card border border-terminal-border text-terminal-fg flex items-center gap-1"
                    >
                      <ClipboardCopy className="w-3.5 h-3.5" /> Copy
                    </button>
                  </div>
                </div>

                <div className="grid sm:grid-cols-2 gap-3">
                  {current.broker_name === 'DHAN' ? (
                    <>
                      <div>
                        <label className="text-terminal-muted block mb-1">Dhan Partner ID (from api@dhan.co) *</label>
                        <input
                          type="password"
                          required
                          value={partnerId}
                          onChange={(e) => setPartnerId(e.target.value)}
                          placeholder={current.api_key_masked ? `Saved: ${current.api_key_masked}` : 'Issued Partner ID (no Demat required)'}
                          className="w-full px-3 py-2 rounded bg-terminal-bg border border-terminal-border text-terminal-fg font-mono"
                        />
                      </div>
                      <div>
                        <label className="text-terminal-muted block mb-1">Dhan Partner Secret *</label>
                        <input
                          type="password"
                          required
                          value={partnerSecret}
                          onChange={(e) => setPartnerSecret(e.target.value)}
                          placeholder="Stored encrypted via Fernet"
                          className="w-full px-3 py-2 rounded bg-terminal-bg border border-terminal-border text-terminal-fg font-mono"
                        />
                      </div>
                    </>
                  ) : (
                    <>
                      <div>
                        <label className="text-terminal-muted block mb-1">Platform API Key / App ID *</label>
                        <input
                          type="password"
                          required
                          value={apiKey}
                          onChange={(e) => setApiKey(e.target.value)}
                          placeholder={current.api_key_masked ? `Saved: ${current.api_key_masked}` : 'Enter partner/platform API Key'}
                          className="w-full px-3 py-2 rounded bg-terminal-bg border border-terminal-border text-terminal-fg font-mono"
                        />
                      </div>
                      <div>
                        <label className="text-terminal-muted block mb-1">Platform API Secret / App Secret</label>
                        <input
                          type="password"
                          required={current.required_fields.includes('api_secret')}
                          value={apiSecret}
                          onChange={(e) => setApiSecret(e.target.value)}
                          placeholder="Stored encrypted via Fernet"
                          className="w-full px-3 py-2 rounded bg-terminal-bg border border-terminal-border text-terminal-fg font-mono"
                        />
                      </div>
                    </>
                  )}
                  <div>
                    <label className="text-terminal-muted block mb-1">Registered Redirect URL</label>
                    <input
                      value={redirectUri}
                      onChange={(e) => setRedirectUri(e.target.value)}
                      className="w-full px-3 py-2 rounded bg-terminal-bg border border-terminal-border text-terminal-fg font-mono"
                    />
                  </div>
                </div>

                {current.supports_sandbox && (
                  <label className="flex items-center gap-2 text-terminal-fg">
                    <input type="checkbox" checked={sandboxMode} onChange={(e) => setSandboxMode(e.target.checked)} />
                    Enable Broker Sandbox Mode for initial validation
                  </label>
                )}

                <button type="submit" className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-semibold">
                  Encrypt Platform Credentials &amp; Save
                </button>
                  </>
                )}
              </form>
            )}

            {step === 3 && (
              <form onSubmit={runStep3Compliance} className="space-y-3">
                <h3 className="text-sm font-semibold text-terminal-fg">Step 3: Regulatory, Static IP &amp; SEBI Compliance</h3>
                <div className="grid sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-terminal-muted block mb-1">Registered Static IPv4 Address</label>
                    <input
                      value={staticIp}
                      onChange={(e) => setStaticIp(e.target.value)}
                      placeholder="e.g. 203.0.113.10"
                      className="w-full px-3 py-2 rounded bg-terminal-bg border border-terminal-border text-terminal-fg font-mono"
                    />
                  </div>
                  <div>
                    <label className="text-terminal-muted block mb-1">SEBI / Exchange Algo ID</label>
                    <input
                      value={algoId}
                      onChange={(e) => setAlgoId(e.target.value)}
                      className="w-full px-3 py-2 rounded bg-terminal-bg border border-terminal-border text-terminal-fg font-mono"
                    />
                  </div>
                </div>
                <label className="flex items-center gap-2 text-terminal-fg">
                  <input type="checkbox" checked={ipVerified} onChange={(e) => setIpVerified(e.target.checked)} />
                  Static IPv4 is whitelisted in the broker&apos;s developer console
                </label>
                <label className="flex items-center gap-2 text-terminal-fg">
                  <input type="checkbox" checked={sebiVerified} onChange={(e) => setSebiVerified(e.target.checked)} />
                  SEBI &amp; exchange retail algorithmic order-rate limits (10 OPS) and daily 2FA requirements verified
                </label>
                <button type="submit" className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-semibold">
                  Save Compliance Checklist &amp; Continue
                </button>
              </form>
            )}

            {step === 4 && (
              <div className="space-y-3">
                <h3 className="text-sm font-semibold text-terminal-fg">Step 4: Safe Non-Financial Test &amp; Connection Readiness</h3>
                <p className="text-terminal-muted">
                  Validates OAuth login construction, official API gateway reachability, and read-only session checks without sending any order.
                </p>
                <div className="grid sm:grid-cols-2 gap-2 p-3 rounded-lg bg-terminal-bg border border-terminal-border">
                  {[
                    ['Official Docs & Costs Reviewed', current.docs_verified],
                    ['Credentials Validated & Encrypted', current.credentials_validated],
                    ['OAuth Authorization Flow Configured', current.auth_flow_configured],
                    ['SEBI & Static IPv4 Checked', current.sebi_compliance_verified && current.static_ip_verified],
                    ['Safe Read-Only Test Passed', current.safe_test_passed],
                    ['Enabled for Traders', current.is_enabled_for_traders],
                  ].map(([label, ok]) => (
                    <div key={String(label)} className="flex items-center gap-1.5">
                      <CheckCircle2 className={`w-4 h-4 shrink-0 ${ok ? 'text-emerald-500' : 'text-terminal-muted'}`} />
                      <span className={ok ? 'text-terminal-fg font-medium' : 'text-terminal-muted'}>{label}</span>
                    </div>
                  ))}
                </div>

                <div className="flex flex-wrap items-end gap-2">
                  <div className="flex-1 min-w-[200px]">
                    <label className="text-terminal-muted block mb-1">Optional Read-Only Session Token (to verify fund sync)</label>
                    <input
                      type="password"
                      value={testToken}
                      onChange={(e) => setTestToken(e.target.value)}
                      placeholder="Leave empty to run safe dry-run OAuth readiness test"
                      className="w-full px-3 py-2 rounded bg-terminal-bg border border-terminal-border text-terminal-fg font-mono"
                    />
                  </div>
                  <button
                    onClick={runStep4SafeTest}
                    className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-semibold flex items-center gap-1.5"
                  >
                    <ShieldCheck className="w-4 h-4" /> Run Safe Test
                  </button>
                </div>

                {current.readiness_report?.safe_test && (
                  <pre className="p-3 rounded-lg bg-terminal-bg border border-terminal-border text-[11px] text-terminal-fg overflow-x-auto">
                    {JSON.stringify(current.readiness_report.safe_test, null, 2)}
                  </pre>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-terminal-border">
                  <button
                    onClick={removeAppConfig}
                    className="px-3 py-2 rounded-lg bg-red-600/15 border border-red-500/40 text-red-400 font-semibold flex items-center gap-1"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Reset Broker Registration
                  </button>
                  <button
                    onClick={() => toggleBrokerForTraders(!current.is_enabled_for_traders)}
                    className={`px-4 py-2 rounded-lg font-semibold text-white flex items-center gap-1.5 ${
                      current.is_enabled_for_traders ? 'bg-amber-600 hover:bg-amber-500' : 'bg-emerald-600 hover:bg-emerald-500'
                    }`}
                  >
                    <Plug className="w-4 h-4" />
                    {current.is_enabled_for_traders ? 'Disable for Traders' : 'Publish & Enable for Traders'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'market' && sysCfg && (
        <div className="grid md:grid-cols-2 gap-4 text-xs">
          <div className="p-4 rounded-xl bg-terminal-surface border border-terminal-border space-y-3">
            <h3 className="text-sm font-semibold text-terminal-fg flex items-center gap-2">
              <Server className="w-4 h-4 text-blue-500" /> Market Data Provider &amp; Runtime Controls
            </h3>
            <div>
              <label className="text-terminal-muted block mb-1">Market Data Provider</label>
              <select
                value={sysCfg.market_data_provider}
                onChange={(e) => setSysCfg({ ...sysCfg, market_data_provider: e.target.value })}
                className="w-full px-3 py-2 rounded bg-terminal-bg border border-terminal-border text-terminal-fg"
              >
                <option value="HISTORICAL_REPLAY">HISTORICAL_REPLAY (Default Safe Feed)</option>
                <option value="YAHOO_FINANCE">YAHOO_FINANCE (Delayed / Synced NSE &amp; BSE Feed)</option>
                <option value="BROKER_FEED">BROKER_FEED (Requires Authorized Live Broker)</option>
              </select>
            </div>
            <div>
              <label className="text-terminal-muted block mb-1">Stale Data Protection Threshold (seconds)</label>
              <input
                type="number"
                value={sysCfg.market_data_stale_seconds}
                onChange={(e) => setSysCfg({ ...sysCfg, market_data_stale_seconds: e.target.value })}
                className="w-full px-3 py-2 rounded bg-terminal-bg border border-terminal-border text-terminal-fg"
              />
            </div>
            <div>
              <label className="text-terminal-muted block mb-1">Default Virtual Paper Capital (₹)</label>
              <input
                type="number"
                value={sysCfg.default_paper_balance}
                onChange={(e) => setSysCfg({ ...sysCfg, default_paper_balance: e.target.value })}
                className="w-full px-3 py-2 rounded bg-terminal-bg border border-terminal-border text-terminal-fg"
              />
            </div>
            <div className="text-[11px] text-terminal-muted">
              Server Flag `ALLOW_LIVE_TRADING`: <span className="font-mono text-terminal-fg">{String(sysCfg.allow_live_trading)}</span> · Env: <span className="font-mono text-terminal-fg">{sysCfg.environment}</span>
            </div>
          </div>

          <div className="p-4 rounded-xl bg-terminal-surface border border-terminal-border space-y-3">
            <h3 className="text-sm font-semibold text-terminal-fg flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-emerald-500" /> Telegram Notification Gateway (Developer Config)
            </h3>
            <label className="flex items-center gap-2 text-terminal-fg">
              <input type="checkbox" checked={tgEnabled} onChange={(e) => setTgEnabled(e.target.checked)} />
              Enable Telegram Bot Alerts
            </label>
            <div>
              <label className="text-terminal-muted block mb-1">Telegram Bot Token (Encrypted at Rest)</label>
              <input
                type="password"
                value={tgToken}
                onChange={(e) => setTgToken(e.target.value)}
                placeholder="Leave blank to keep stored token"
                className="w-full px-3 py-2 rounded bg-terminal-bg border border-terminal-border text-terminal-fg font-mono"
              />
            </div>
            <div>
              <label className="text-terminal-muted block mb-1">Telegram Chat ID</label>
              <input
                value={tgChatId}
                onChange={(e) => setTgChatId(e.target.value)}
                className="w-full px-3 py-2 rounded bg-terminal-bg border border-terminal-border text-terminal-fg font-mono"
              />
            </div>
            <button
              onClick={saveMarketAndIntegrations}
              className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold"
            >
              Save Provider &amp; Integration Config
            </button>
          </div>
        </div>
      )}

      {tab === 'diagnostics' && diagnostics && (
        <div className="space-y-4 text-xs">
          <div className="grid md:grid-cols-3 gap-4">
            <div className="p-4 rounded-xl bg-terminal-surface border border-terminal-border space-y-1.5">
              <div className="font-semibold text-terminal-fg flex items-center gap-1.5">
                <Database className="w-4 h-4 text-blue-500" /> Database Status
              </div>
              <div className="text-terminal-muted">Dialect: <span className="text-terminal-fg font-mono">{diagnostics.database.dialect}</span></div>
              <div className="text-terminal-muted">Alembic Revision: <span className="text-terminal-fg font-mono">{diagnostics.database.alembic_revision}</span></div>
              <div className="text-terminal-muted">Health: <span className="text-emerald-500 font-semibold">{diagnostics.database.healthy ? 'HEALTHY' : 'OFFLINE'}</span></div>
            </div>

            <div className="p-4 rounded-xl bg-terminal-surface border border-terminal-border space-y-1.5">
              <div className="font-semibold text-terminal-fg flex items-center gap-1.5">
                <Activity className="w-4 h-4 text-emerald-500" /> Server Runtime
              </div>
              <div className="text-terminal-muted">Environment: <span className="text-terminal-fg font-mono">{diagnostics.server.environment}</span></div>
              <div className="text-terminal-muted">Message Bus: <span className="text-terminal-fg font-mono">{diagnostics.server.message_bus}</span></div>
              <div className="text-terminal-muted">Secrets Valid: <span className="text-emerald-500 font-semibold">{String(diagnostics.server.secrets_valid)}</span></div>
              <div className="text-terminal-muted">Google Sign-In: <span className={diagnostics.server.google_oauth_configured ? 'text-emerald-500 font-semibold' : 'text-amber-400'}>{diagnostics.server.google_oauth_configured ? 'ENABLED' : 'ENV VARS NEEDED'}</span></div>
              <div className="text-terminal-muted">SMTP Email: <span className={diagnostics.server.smtp_configured ? 'text-emerald-500 font-semibold' : 'text-amber-400'}>{diagnostics.server.smtp_configured ? 'ENABLED' : 'LOG FALLBACK'}</span></div>
              {diagnostics.server.google_callback_url && (
                <div className="pt-1 text-[10px] text-terminal-muted break-all">
                  Google OAuth Callback: <code className="text-blue-400">{diagnostics.server.google_callback_url}</code>
                </div>
              )}
            </div>

            <div className="p-4 rounded-xl bg-terminal-surface border border-terminal-border space-y-2">
              <div className="font-semibold text-terminal-fg">Safety Diagnostics</div>
              <button
                onClick={toggleFeedTest}
                className={`w-full flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg font-semibold text-white ${
                  diagnostics.server.feed_interrupted ? 'bg-emerald-600' : 'bg-amber-600'
                }`}
              >
                <WifiOff className="w-3.5 h-3.5" />
                {diagnostics.server.feed_interrupted ? 'Restore Market Data Feed' : 'Simulate Feed Interruption'}
              </button>
              <button
                onClick={() => loadAll()}
                className="w-full flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-terminal-card border border-terminal-border text-terminal-fg"
              >
                <RefreshCw className="w-3.5 h-3.5" /> Refresh Diagnostics
              </button>
            </div>
          </div>

          <div className="p-4 rounded-xl bg-terminal-surface border border-terminal-border space-y-2">
            <h3 className="text-sm font-semibold text-terminal-fg">Deployment &amp; Static Outgoing IP Architecture (SEBI Requirement)</h3>
            <p className="text-terminal-muted leading-relaxed">
              Vercel Serverless cleanly serves the React UI, Postgres API, and OAuth callbacks (`/api/brokers/callback/*`), but Vercel functions use dynamic IPs and short timeouts. Under SEBI Circular `SEBI/HO/MIRSD/MIRSD-PoD/P/CIR/2025/0000013`, Indian brokers require a **dedicated Static IPv4** and continuous WebSocket/background execution for automated live orders. For multi-user Automated Live Trading, run the FastAPI backend + `trading_worker` on a persistent Docker VPS / cloud VM in Mumbai (`ap-south-1`) with a reserved Elastic Static IPv4 pointed at the same Neon PostgreSQL database.
            </p>
          </div>

          <div className="p-4 rounded-xl bg-terminal-surface border border-terminal-border space-y-2">
            <h3 className="text-sm font-semibold text-terminal-fg">Recent Security &amp; Integration Audit Logs</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-terminal-border text-terminal-muted">
                    <th className="py-1.5 pr-3 whitespace-nowrap">Time</th>
                    <th className="py-1.5 pr-3 whitespace-nowrap">Action</th>
                    <th className="py-1.5 pr-3 whitespace-nowrap">Resource</th>
                    <th className="py-1.5 pr-3 whitespace-nowrap">User ID</th>
                    <th className="py-1.5 whitespace-nowrap">IP</th>
                  </tr>
                </thead>
                <tbody>
                  {(diagnostics.audit_logs || []).slice(0, 25).map((l: any) => (
                    <tr key={l.id} className="border-b border-terminal-border/50">
                      <td className="py-1.5 pr-3 font-mono whitespace-nowrap text-terminal-muted">{l.created_at ? new Date(l.created_at).toLocaleString('en-IN') : '-'}</td>
                      <td className="py-1.5 pr-3 font-semibold text-terminal-fg whitespace-nowrap">{l.action}</td>
                      <td className="py-1.5 pr-3 text-terminal-muted whitespace-nowrap">{l.resource}</td>
                      <td className="py-1.5 pr-3 font-mono text-terminal-muted">{l.user_id ?? '-'}</td>
                      <td className="py-1.5 font-mono text-terminal-muted">{l.ip_address}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
