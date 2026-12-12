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
import { Badge, Button, Card, Input, PageHeader, Select, toast } from '../components/ui';

export const Settings: React.FC = () => {
  const { user, updateUserLocal, logout, theme, setTheme, language, setLanguage, fontSize, setFontSize, setActivePage, refreshCoreData } = useAppStore();
  const [prefs, setPrefs] = useState<any>(null);
  const [browserAlerts, setBrowserAlerts] = useState(true);
  const [tradeSounds, setTradeSounds] = useState(true);
  const [fullName, setFullName] = useState(user?.full_name || '');
  const [preferredBroker, setPreferredBroker] = useState(user?.preferred_broker || '');
  const [verifyTokenInput, setVerifyTokenInput] = useState('');
  const [savingPrefs, setSavingPrefs] = useState(false);

  const [curPw, setCurPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [savingPw, setSavingPw] = useState(false);

  // Optional Developer-Only Self-Managed API Section
  const [showAdvancedDev, setShowAdvancedDev] = useState(false);
  const [devCatalog, setDevCatalog] = useState<any[]>([]);
  const [devBroker, setDevBroker] = useState('ZERODHA_KITE');
  const [devClientId, setDevClientId] = useState('');
  const [devApiKey, setDevApiKey] = useState('');
  const [devApiSecret, setDevApiSecret] = useState('');
  const [devAccessToken, setDevAccessToken] = useState('');
  const [savingDev, setSavingDev] = useState(false);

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
    setSavingPrefs(true);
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
      toast.success('Your profile and trading preferences have been saved.');
      await refreshCoreData();
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setSavingPrefs(false);
    }
  };

  const sendVerificationEmail = async () => {
    try {
      const res = await apiRequest<{ message: string }>('/api/auth/send-verification', { method: 'POST' });
      toast.info(res.message);
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const confirmVerificationToken = async () => {
    if (!verifyTokenInput.trim()) return;
    try {
      const res = await apiRequest<{ message: string; email_verified: boolean }>('/api/auth/verify-email', {
        method: 'POST',
        body: JSON.stringify({ token: verifyTokenInput.trim() }),
      });
      updateUserLocal({ email_verified: res.email_verified });
      setVerifyTokenInput('');
      toast.success(res.message);
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const logoutAllDevices = async () => {
    try {
      await apiRequest('/api/auth/logout-all', { method: 'POST' });
      logout();
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const changePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingPw(true);
    try {
      const res = await apiRequest<{ message: string; access_token?: string }>('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ current_password: curPw, new_password: newPw }),
      });
      if (res.access_token) setAuthToken(res.access_token);
      setCurPw('');
      setNewPw('');
      toast.success(res.message);
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setSavingPw(false);
    }
  };

  const currentDevMeta = devCatalog.find((b) => b.broker_name === devBroker);

  const submitAdvancedDevBroker = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingDev(true);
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
      toast.success(res.connection.notes || 'Self-managed connection verified cleanly.');
      await refreshCoreData();
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setSavingDev(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Account Profile & Preferences"
        icon={<SettingsIcon className="w-5 h-5" />}
        subtitle="Manage your profile, email verification, display theme, language, and password security."
        actions={
          <div className="flex items-center gap-2">
            {isAdmin && (
              <Button variant="secondary" leftIcon={<Shield className="w-4 h-4 text-accent" />} onClick={() => setActivePage('admin_setup')}>
                Administrator Console
              </Button>
            )}
            <Button variant="success" loading={savingPrefs} leftIcon={<Save className="w-4 h-4" />} onClick={savePrefs}>
              Save Changes
            </Button>
          </div>
        }
      />

      <Card
        title="Account Profile"
        icon={<UserCheck className="w-4 h-4 text-accent" />}
        actions={
          <Button variant="secondary" size="sm" leftIcon={<LogOut className="w-3.5 h-3.5 text-bear" />} onClick={logoutAllDevices}>
            Sign Out All Devices
          </Button>
        }
      >
        <div className="space-y-3 text-xs">
          <div className="grid sm:grid-cols-3 gap-3">
            <Input
              label="Full Name"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              disabled={Boolean(user?.is_demo)}
            />
            <div>
              <label className="tp-label block mb-1.5">Email Address</label>
              <div className="h-9 flex items-center gap-2 px-3 rounded-lg bg-terminal-bg border border-terminal-border text-terminal-fg">
                <span className="truncate flex-1">{user?.email}</span>
                {user?.email_verified ? (
                  <Badge variant="bull"><CheckCircle2 className="w-3 h-3" /> Verified</Badge>
                ) : (
                  <Badge variant="warn">Unverified</Badge>
                )}
              </div>
            </div>
            <Select
              label="Preferred Broker"
              value={preferredBroker}
              onChange={(e) => setPreferredBroker(e.target.value)}
              options={[
                { value: '', label: 'None / Paper Mode' },
                { value: 'ZERODHA_KITE', label: 'Zerodha' },
                { value: 'ANGEL_ONE', label: 'Angel One' },
                { value: 'DHAN', label: 'Dhan' },
                { value: 'UPSTOX', label: 'Upstox' },
                { value: 'FYERS', label: 'Fyers' },
                { value: 'GROWW', label: 'Groww' },
              ]}
            />
          </div>

          {!user?.is_demo && !user?.email_verified && (
            <div className="p-3 rounded-xl bg-warn/10 border border-warn/30 flex flex-wrap items-center justify-between gap-2">
              <span className="text-warn">Verify your email address to enable account recovery emails.</span>
              <div className="flex flex-wrap items-center gap-2">
                <Button size="sm" variant="primary" leftIcon={<Mail className="w-3.5 h-3.5" />} onClick={sendVerificationEmail}>
                  Send Verification Email
                </Button>
                <div className="w-44">
                  <Input
                    mono
                    value={verifyTokenInput}
                    onChange={(e) => setVerifyTokenInput(e.target.value)}
                    placeholder="Verification code..."
                  />
                </div>
                <Button size="sm" variant="success" onClick={confirmVerificationToken}>
                  Verify
                </Button>
              </div>
            </div>
          )}
        </div>
      </Card>

      <div className="grid md:grid-cols-2 gap-4 text-xs">
        <Card title="Display & Chart Preferences">
          <div className="space-y-3">
            <Select
              label="Appearance Theme"
              value={theme}
              onChange={(e) => setTheme(e.target.value as any)}
              options={[
                { value: 'dark', label: 'Dark Terminal (Recommended)' },
                { value: 'light', label: 'Light Theme' },
              ]}
            />
            <Select
              label="Language"
              value={language}
              onChange={(e) => setLanguage(e.target.value as any)}
              options={[
                { value: 'en', label: 'English' },
                { value: 'te', label: 'తెలుగు (Telugu)' },
              ]}
            />
            <Select
              label="Text Size"
              value={fontSize}
              onChange={(e) => setFontSize(e.target.value as any)}
              options={[
                { value: 'compact', label: 'Compact' },
                { value: 'normal', label: 'Normal' },
                { value: 'large', label: 'Large' },
              ]}
            />
            {prefs && (
              <Select
                label="Default Chart Interval"
                value={prefs.default_timeframe}
                onChange={(e) => setPrefs({ ...prefs, default_timeframe: e.target.value })}
                options={[
                  { value: '5m', label: '5 Minutes (Recommended Default)' },
                  { value: '1m', label: '1 Minute' },
                  { value: '15m', label: '15 Minutes' },
                ]}
              />
            )}
          </div>
        </Card>

        <Card title="Trade & Alert Notifications" icon={<BellRing className="w-4 h-4 text-warn" />}>
          <div className="space-y-3">
            <label className="flex items-center gap-2 text-terminal-fg cursor-pointer">
              <input type="checkbox" checked={browserAlerts} onChange={(e) => setBrowserAlerts(e.target.checked)} />
              Show buy/sell signals and order updates in notification tray
            </label>
            <label className="flex items-center gap-2 text-terminal-fg cursor-pointer">
              <input type="checkbox" checked={tradeSounds} onChange={(e) => setTradeSounds(e.target.checked)} />
              Highlight urgent stop-loss and risk limit alerts
            </label>
            <div className="p-3 rounded-xl bg-terminal-bg border border-terminal-border text-terminal-muted leading-relaxed">
              Sign-In Method: <span className="text-terminal-fg font-semibold capitalize">{user?.auth_provider || 'password'}</span> · Account ID:{' '}
              <span className="tp-num text-terminal-fg">{user?.username}</span>
            </div>
          </div>
        </Card>
      </div>

      <Card title="Account Password" icon={<KeyRound className="w-4 h-4 text-accent" />}>
        <form onSubmit={changePassword} className="space-y-3 text-xs">
          {user?.is_demo ? (
            <p className="text-terminal-muted">Temporary paper-demo sessions do not have a password. Create a personal account from the sign-in screen to save long-term settings.</p>
          ) : user?.auth_provider === 'google' ? (
            <p className="text-terminal-muted">Your account signs in using Google. Password management is handled through Google Account security.</p>
          ) : (
            <div className="grid sm:grid-cols-3 gap-3 items-end">
              <Input label="Current Password" type="password" required value={curPw} onChange={(e) => setCurPw(e.target.value)} />
              <Input label="New Password (8+ chars, letter & number)" type="password" required value={newPw} onChange={(e) => setNewPw(e.target.value)} />
              <Button type="submit" variant="primary" loading={savingPw}>
                Update Password
              </Button>
            </div>
          )}
        </form>
      </Card>

      <Card>
        <label className="flex items-center justify-between gap-3 cursor-pointer text-xs">
          <span className="flex items-center gap-2 font-semibold text-terminal-muted">
            <Code2 className="w-4 h-4" /> Advanced: Self-Managed Personal Broker API Connection (Quick Shortcut)
          </span>
          <input type="checkbox" checked={showAdvancedDev} onChange={(e) => setShowAdvancedDev(e.target.checked)} />
        </label>

        {showAdvancedDev && (
          <form onSubmit={submitAdvancedDevBroker} className="pt-3 mt-3 border-t border-terminal-border space-y-3 text-xs">
            <p className="text-terminal-muted">
              You can also configure these directly on the <strong>Trading Accounts</strong> page. Credentials stay strictly encrypted per user.
            </p>
            <div className="grid sm:grid-cols-2 gap-3">
              <Select
                label="Broker"
                value={devBroker}
                onChange={(e) => setDevBroker(e.target.value)}
                options={devCatalog.map((b) => ({
                  value: b.broker_name,
                  label: `${b.display_name} (${b.technical_name})`,
                }))}
              />
              {currentDevMeta?.oauth_supported && (
                <div>
                  <label className="tp-label block mb-1.5">Callback URL</label>
                  <div className="flex items-center gap-1.5">
                    <code className="flex-1 h-9 flex items-center px-2.5 rounded-lg bg-terminal-bg border border-terminal-border tp-num text-2xs truncate">
                      {currentDevMeta.callback_url}
                    </code>
                    <Button
                      size="sm"
                      variant="secondary"
                      aria-label="Copy callback URL"
                      onClick={() => {
                        navigator.clipboard.writeText(currentDevMeta.callback_url);
                        toast.info('Callback URL copied.');
                      }}
                    >
                      <ClipboardCopy className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                </div>
              )}
              {currentDevMeta?.individual_fields?.includes('client_id') && (
                <Input label="Client ID" mono required value={devClientId} onChange={(e) => setDevClientId(e.target.value)} />
              )}
              {currentDevMeta?.individual_fields?.includes('api_key') && (
                <Input label="API Key / App ID" type="password" mono required value={devApiKey} onChange={(e) => setDevApiKey(e.target.value)} />
              )}
              {currentDevMeta?.individual_fields?.includes('api_secret') && (
                <Input label="API Secret" type="password" mono required value={devApiSecret} onChange={(e) => setDevApiSecret(e.target.value)} />
              )}
              {currentDevMeta?.individual_fields?.includes('access_token') && (
                <Input label="Access Token" type="password" mono required value={devAccessToken} onChange={(e) => setDevAccessToken(e.target.value)} />
              )}
            </div>
            <Button type="submit" variant="primary" loading={savingDev}>
              Connect Self-Managed Account
            </Button>
          </form>
        )}
      </Card>
    </div>
  );
};
