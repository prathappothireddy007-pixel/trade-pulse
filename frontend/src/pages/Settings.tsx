import React, { useEffect, useState } from 'react';
import {
  BellRing,
  CheckCircle2,
  ClipboardCopy,
  Code2,
  KeyRound,
  LogOut,
  Mail,
  Save,
  Settings as SettingsIcon,
  Shield,
  UserCheck,
} from 'lucide-react';
import { apiRequest, setAuthToken } from '../services/api';
import { useAppStore } from '../store/useAppStore';

export const Settings: React.FC = () => {
  const { user, updateUserLocal, logout, theme, setTheme, language, setLanguage, fontSize, setFontSize, setActivePage, refreshCoreData } = useAppStore();
  const [prefs, setPrefs] = useState<any>(null);
  const [browserAlerts, setBrowserAlerts] = useState(true);
  const [tradeSounds, setTradeSounds] = useState(true);
  const [fullName, setFullName] = useState(user?.full_name || '');
  const [preferredBroker, setPreferredBroker] = useState(user?.preferred_broker || '');
  const [verifyTokenInput, setVerifyTokenInput] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const [curPw, setCurPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [pwMsg, setPwMsg] = useState<{ ok: boolean; text: string } | null>(null);

  // Optional Developer-Only Self-Managed API Section (hidden by default from normal traders)
  const [showAdvancedDev, setShowAdvancedDev] = useState(false);
  const [devCatalog, setDevCatalog] = useState<any[]>([]);
  const [devBroker, setDevBroker] = useState('ZERODHA_KITE');
  const [devClientId, setDevClientId] = useState('');
  const [devApiKey, setDevApiKey] = useState('');
  const [devApiSecret, setDevApiSecret] = useState('');
  const [devAccessToken, setDevAccessToken] = useState('');
  const [devMsg, setDevMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const isAdmin = (user?.role || '').toUpperCase() === 'ADMIN';

  useEffect(() => {
    setFullName(user?.full_name || '');
    setPreferredBroker(user?.preferred_broker || '');
  }, [user?.full_name, user?.preferred_broker]);

  useEffect(() => {
    apiRequest('/api/settings/preferences')
      .then((res) => {
        setPrefs(res);
        setBrowserAlerts(res.notification_preferences?.browser_enabled !== false);
        setTradeSounds(res.notification_preferences?.sound_enabled !== false);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (showAdvancedDev && devCatalog.length === 0) {
      apiRequest<{ brokers: any[] }>('/api/brokers/advanced-developer-catalog')
        .then((res) => setDevCatalog(res.brokers || []))
        .catch(() => {});
    }
  }, [showAdvancedDev]);

  const savePrefs = async () => {
    setMsg(null);
    try {
      await apiRequest('/api/settings/preferences', {
        method: 'PUT',
        body: JSON.stringify({
          default_symbol: prefs?.default_symbol || 'NIFTY 50',
          default_timeframe: prefs?.default_timeframe || '5m',
          default_chart_type: prefs?.default_chart_type || 'candlestick',
          theme,
          language,
          font_size: fontSize,
          notification_preferences: {
            browser_enabled: browserAlerts,
            sound_enabled: tradeSounds,
          },
        }),
      });
      if (!user?.is_demo) {
        const updatedUser = await apiRequest<any>('/api/auth/profile', {
          method: 'PATCH',
          body: JSON.stringify({
            full_name: fullName.trim() || undefined,
            preferred_broker: preferredBroker || '',
          }),
        });
        updateUserLocal(updatedUser);
      }
      setMsg({ ok: true, text: 'Your profile and trading preferences have been saved.' });
      await refreshCoreData();
    } catch (err: any) {
      setMsg({ ok: false, text: err.message });
    }
  };

  const sendVerificationEmail = async () => {
    setMsg(null);
    try {
      const res = await apiRequest<{ message: string }>('/api/auth/send-verification', { method: 'POST' });
      setMsg({ ok: true, text: res.message });
    } catch (err: any) {
      setMsg({ ok: false, text: err.message });
    }
  };

  const confirmVerificationToken = async () => {
    if (!verifyTokenInput.trim()) return;
    setMsg(null);
    try {
      const res = await apiRequest<{ message: string; email_verified: boolean }>('/api/auth/verify-email', {
        method: 'POST',
        body: JSON.stringify({ token: verifyTokenInput.trim() }),
      });
      updateUserLocal({ email_verified: res.email_verified });
      setVerifyTokenInput('');
      setMsg({ ok: true, text: res.message });
    } catch (err: any) {
      setMsg({ ok: false, text: err.message });
    }
  };

  const logoutAllDevices = async () => {
    try {
      await apiRequest('/api/auth/logout-all', { method: 'POST' });
      logout();
    } catch (err: any) {
      setMsg({ ok: false, text: err.message });
    }
  };

  const changePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwMsg(null);
    try {
      const res = await apiRequest<{ message: string; access_token?: string }>('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ current_password: curPw, new_password: newPw }),
      });
      if (res.access_token) {
        setAuthToken(res.access_token);
      }
      setCurPw('');
      setNewPw('');
      setPwMsg({ ok: true, text: res.message });
    } catch (err: any) {
      setPwMsg({ ok: false, text: err.message });
    }
  };

  const currentDevMeta = devCatalog.find((b) => b.broker_name === devBroker);

  const submitAdvancedDevBroker = async (e: React.FormEvent) => {
    e.preventDefault();
    setDevMsg(null);
    try {
      const res = await apiRequest<{ next_step: string; connection: any }>('/api/brokers/individual/connect', {
        method: 'POST',
        body: JSON.stringify({
          broker_name: devBroker,
          client_id: devClientId,
          api_key: devApiKey,
          api_secret: devApiSecret,
          access_token: devAccessToken,
        }),
      });
      setDevApiKey('');
      setDevApiSecret('');
      setDevAccessToken('');
      if (res.next_step === 'OFFICIAL_OAUTH_REDIRECT') {
        const oauth = await apiRequest<{ oauth_url: string }>(`/api/brokers/connections/${res.connection.id}/oauth/start`, {
          method: 'POST',
        });
        if (oauth.oauth_url) {
          window.location.assign(oauth.oauth_url);
          return;
        }
      }
      setDevMsg({ ok: true, text: res.connection.notes || 'Self-managed connection verified cleanly.' });
      await refreshCoreData();
    } catch (err: any) {
      setDevMsg({ ok: false, text: err.message });
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-terminal-fg flex items-center gap-2">
            <SettingsIcon className="w-5 h-5 text-blue-500" /> Account Profile &amp; Preferences
          </h1>
          <p className="text-xs text-terminal-muted">
            Manage your profile, email verification, display theme, language, and password security.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {isAdmin && (
            <button
              onClick={() => setActivePage('admin_setup')}
              className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-terminal-surface border border-terminal-border text-xs font-semibold text-terminal-fg hover:border-blue-500"
            >
              <Shield className="w-4 h-4 text-blue-500" /> Administrator Console
            </button>
          )}
          <button onClick={savePrefs} className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white">
            <Save className="w-4 h-4" /> Save Changes
          </button>
        </div>
      </div>

      {msg && (
        <div className={`p-2.5 rounded-lg border text-xs ${msg.ok ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-500' : 'bg-red-500/15 border-red-500/40 text-red-400'}`}>
          {msg.text}
        </div>
      )}

      {/* Account Profile & Email Verification */}
      <div className="p-4 rounded-xl bg-terminal-surface border border-terminal-border space-y-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-terminal-fg flex items-center gap-2">
            <UserCheck className="w-4 h-4 text-blue-500" /> Account Profile
          </h3>
          <button
            type="button"
            onClick={logoutAllDevices}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-terminal-card border border-terminal-border text-terminal-muted hover:text-red-400"
          >
            <LogOut className="w-3.5 h-3.5" /> Sign Out All Devices
          </button>
        </div>

        <div className="grid sm:grid-cols-3 gap-3">
          <div>
            <label className="text-terminal-muted block mb-1">Full Name</label>
            <input
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              disabled={Boolean(user?.is_demo)}
              className="w-full px-3 py-2 rounded bg-terminal-bg border border-terminal-border text-terminal-fg"
            />
          </div>
          <div>
            <label className="text-terminal-muted block mb-1">Email Address</label>
            <div className="flex items-center gap-2 px-3 py-2 rounded bg-terminal-bg border border-terminal-border text-terminal-fg">
              <span className="truncate flex-1">{user?.email}</span>
              {user?.email_verified ? (
                <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-500 shrink-0">
                  <CheckCircle2 className="w-3 h-3" /> Verified
                </span>
              ) : (
                <span className="text-[10px] font-semibold text-amber-500 shrink-0">Unverified</span>
              )}
            </div>
          </div>
          <div>
            <label className="text-terminal-muted block mb-1">Preferred Broker</label>
            <select
              value={preferredBroker}
              onChange={(e) => setPreferredBroker(e.target.value)}
              className="w-full px-3 py-2 rounded bg-terminal-bg border border-terminal-border text-terminal-fg"
            >
              <option value="">None / Paper Mode</option>
              <option value="ZERODHA_KITE">Zerodha</option>
              <option value="ANGEL_ONE">Angel One</option>
              <option value="DHAN">Dhan</option>
              <option value="UPSTOX">Upstox</option>
              <option value="FYERS">Fyers</option>
              <option value="GROWW">Groww</option>
            </select>
          </div>
        </div>

        {!user?.is_demo && !user?.email_verified && (
          <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/30 flex flex-wrap items-center justify-between gap-2">
            <span className="text-amber-400">Verify your email address to enable account recovery emails.</span>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" onClick={sendVerificationEmail} className="inline-flex items-center gap-1 px-3 py-1.5 rounded bg-blue-600 text-white font-semibold">
                <Mail className="w-3.5 h-3.5" /> Send Verification Email
              </button>
              <input
                value={verifyTokenInput}
                onChange={(e) => setVerifyTokenInput(e.target.value)}
                placeholder="Or paste verification code"
                className="px-2.5 py-1.5 rounded bg-terminal-bg border border-terminal-border text-terminal-fg font-mono"
              />
              <button type="button" onClick={confirmVerificationToken} className="px-2.5 py-1.5 rounded bg-emerald-600 text-white font-semibold">
                Verify
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="grid md:grid-cols-2 gap-4 text-xs">
        <div className="p-4 rounded-xl bg-terminal-surface border border-terminal-border space-y-3">
          <h3 className="text-sm font-semibold text-terminal-fg">Display &amp; Chart Preferences</h3>
          <div>
            <label className="text-terminal-muted block mb-1">Appearance Theme</label>
            <select value={theme} onChange={(e) => setTheme(e.target.value as any)} className="w-full px-3 py-2 rounded bg-terminal-bg border border-terminal-border text-terminal-fg">
              <option value="dark">Dark Terminal (Recommended)</option>
              <option value="light">Light Theme</option>
            </select>
          </div>
          <div>
            <label className="text-terminal-muted block mb-1">Language</label>
            <select value={language} onChange={(e) => setLanguage(e.target.value as any)} className="w-full px-3 py-2 rounded bg-terminal-bg border border-terminal-border text-terminal-fg">
              <option value="en">English</option>
              <option value="te">తెలుగు (Telugu)</option>
            </select>
          </div>
          <div>
            <label className="text-terminal-muted block mb-1">Text Size</label>
            <select value={fontSize} onChange={(e) => setFontSize(e.target.value as any)} className="w-full px-3 py-2 rounded bg-terminal-bg border border-terminal-border text-terminal-fg">
              <option value="compact">Compact</option>
              <option value="normal">Normal</option>
              <option value="large">Large</option>
            </select>
          </div>
          {prefs && (
            <div>
              <label className="text-terminal-muted block mb-1">Default Chart Interval</label>
              <select
                value={prefs.default_timeframe}
                onChange={(e) => setPrefs({ ...prefs, default_timeframe: e.target.value })}
                className="w-full px-3 py-2 rounded bg-terminal-bg border border-terminal-border text-terminal-fg"
              >
                <option value="5m">5 Minutes (Recommended Default)</option>
                <option value="1m">1 Minute</option>
                <option value="15m">15 Minutes</option>
              </select>
            </div>
          )}
        </div>

        <div className="p-4 rounded-xl bg-terminal-surface border border-terminal-border space-y-3">
          <h3 className="text-sm font-semibold text-terminal-fg flex items-center gap-2">
            <BellRing className="w-4 h-4 text-amber-500" /> Trade &amp; Alert Notifications
          </h3>
          <label className="flex items-center gap-2 text-terminal-fg cursor-pointer">
            <input type="checkbox" checked={browserAlerts} onChange={(e) => setBrowserAlerts(e.target.checked)} />
            Show buy/sell signals and order updates in notification tray
          </label>
          <label className="flex items-center gap-2 text-terminal-fg cursor-pointer">
            <input type="checkbox" checked={tradeSounds} onChange={(e) => setTradeSounds(e.target.checked)} />
            Highlight urgent stop-loss and risk limit alerts
          </label>
          <div className="p-3 rounded-lg bg-terminal-bg border border-terminal-border text-terminal-muted leading-relaxed">
            Sign-In Method: <span className="text-terminal-fg font-semibold capitalize">{user?.auth_provider || 'password'}</span> · Account ID: <span className="font-mono text-terminal-fg">{user?.username}</span>
          </div>
        </div>
      </div>

      <form onSubmit={changePassword} className="p-4 rounded-xl bg-terminal-surface border border-terminal-border space-y-3 text-xs">
        <h3 className="text-sm font-semibold text-terminal-fg flex items-center gap-2">
          <KeyRound className="w-4 h-4 text-blue-500" /> Account Password
        </h3>
        {user?.is_demo ? (
          <p className="text-terminal-muted">Temporary paper-demo sessions do not have a password. Create a personal account from the sign-in screen to save long-term settings.</p>
        ) : user?.auth_provider === 'google' ? (
          <p className="text-terminal-muted">Your account signs in using Google. Password management is handled through Google Account security.</p>
        ) : (
          <div className="grid sm:grid-cols-3 gap-3 items-end">
            <div>
              <label className="text-terminal-muted block mb-1">Current Password</label>
              <input type="password" required value={curPw} onChange={(e) => setCurPw(e.target.value)} className="w-full px-3 py-2 rounded bg-terminal-bg border border-terminal-border text-terminal-fg" />
            </div>
            <div>
              <label className="text-terminal-muted block mb-1">New Password (8+ chars, letter &amp; number)</label>
              <input type="password" required value={newPw} onChange={(e) => setNewPw(e.target.value)} className="w-full px-3 py-2 rounded bg-terminal-bg border border-terminal-border text-terminal-fg" />
            </div>
            <button type="submit" className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-semibold">
              Update Password
            </button>
          </div>
        )}
        {pwMsg && (
          <div className={`p-2 rounded border ${pwMsg.ok ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-500' : 'bg-red-500/15 border-red-500/40 text-red-500'}`}>
            {pwMsg.text}
          </div>
        )}
      </form>

      {/* Optional Advanced Developer Section (Hidden by Default — Never Shown During Normal Onboarding or Trading Accounts) */}
      <div className="p-4 rounded-xl bg-terminal-surface border border-terminal-border space-y-3 text-xs">
        <label className="flex items-center justify-between gap-3 cursor-pointer">
          <span className="flex items-center gap-2 font-semibold text-terminal-muted">
            <Code2 className="w-4 h-4" /> Advanced: Self-Managed Personal Broker API Connection (For Developers Only)
          </span>
          <input type="checkbox" checked={showAdvancedDev} onChange={(e) => setShowAdvancedDev(e.target.checked)} />
        </label>

        {showAdvancedDev && (
          <form onSubmit={submitAdvancedDevBroker} className="pt-3 border-t border-terminal-border space-y-3">
            <p className="text-terminal-muted">
              Ordinary traders do not need this section. Only use this if you registered your own personal developer app with a broker. Credentials entered here remain strictly isolated to your user account and are never shared.
            </p>
            {devMsg && (
              <div className={`p-2 rounded border ${devMsg.ok ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-500' : 'bg-red-500/15 border-red-500/40 text-red-400'}`}>
                {devMsg.text}
              </div>
            )}
            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <label className="text-terminal-muted block mb-1">Broker</label>
                <select value={devBroker} onChange={(e) => setDevBroker(e.target.value)} className="w-full px-3 py-2 rounded bg-terminal-bg border border-terminal-border text-terminal-fg">
                  {devCatalog.map((b) => (
                    <option key={b.broker_name} value={b.broker_name}>
                      {b.display_name} ({b.technical_name})
                    </option>
                  ))}
                </select>
              </div>
              {currentDevMeta?.oauth_supported && (
                <div>
                  <label className="text-terminal-muted block mb-1">Callback URL</label>
                  <div className="flex items-center gap-1.5">
                    <code className="flex-1 px-2 py-2 rounded bg-terminal-bg border border-terminal-border font-mono text-[10px] truncate">{currentDevMeta.callback_url}</code>
                    <button type="button" onClick={() => navigator.clipboard.writeText(currentDevMeta.callback_url)} className="px-2 py-2 rounded bg-terminal-card border border-terminal-border">
                      <ClipboardCopy className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )}
              {currentDevMeta?.individual_fields?.includes('client_id') && (
                <div>
                  <label className="text-terminal-muted block mb-1">Client ID</label>
                  <input required value={devClientId} onChange={(e) => setDevClientId(e.target.value)} className="w-full px-3 py-2 rounded bg-terminal-bg border border-terminal-border text-terminal-fg font-mono" />
                </div>
              )}
              {currentDevMeta?.individual_fields?.includes('api_key') && (
                <div>
                  <label className="text-terminal-muted block mb-1">API Key / App ID</label>
                  <input type="password" required value={devApiKey} onChange={(e) => setDevApiKey(e.target.value)} className="w-full px-3 py-2 rounded bg-terminal-bg border border-terminal-border text-terminal-fg font-mono" />
                </div>
              )}
              {currentDevMeta?.individual_fields?.includes('api_secret') && (
                <div>
                  <label className="text-terminal-muted block mb-1">API Secret</label>
                  <input type="password" required value={devApiSecret} onChange={(e) => setDevApiSecret(e.target.value)} className="w-full px-3 py-2 rounded bg-terminal-bg border border-terminal-border text-terminal-fg font-mono" />
                </div>
              )}
              {currentDevMeta?.individual_fields?.includes('access_token') && (
                <div>
                  <label className="text-terminal-muted block mb-1">Access Token</label>
                  <input type="password" required value={devAccessToken} onChange={(e) => setDevAccessToken(e.target.value)} className="w-full px-3 py-2 rounded bg-terminal-bg border border-terminal-border text-terminal-fg font-mono" />
                </div>
              )}
            </div>
            <button type="submit" className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-semibold">
              Connect Self-Managed Account
            </button>
          </form>
        )}
      </div>
    </div>
  );
};
