import React, { useEffect, useState } from 'react';
import { BellRing, KeyRound, Save, Settings as SettingsIcon, Shield } from 'lucide-react';
import { apiRequest, setAuthToken } from '../services/api';
import { useAppStore } from '../store/useAppStore';

export const Settings: React.FC = () => {
  const { user, theme, setTheme, language, setLanguage, fontSize, setFontSize, setActivePage, refreshCoreData } = useAppStore();
  const [prefs, setPrefs] = useState<any>(null);
  const [browserAlerts, setBrowserAlerts] = useState(true);
  const [tradeSounds, setTradeSounds] = useState(true);
  const [msg, setMsg] = useState<string | null>(null);

  const [curPw, setCurPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [pwMsg, setPwMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const isAdmin = (user?.role || '').toUpperCase() === 'ADMIN';

  useEffect(() => {
    apiRequest('/api/settings/preferences')
      .then((res) => {
        setPrefs(res);
        setBrowserAlerts(res.notification_preferences?.browser_enabled !== false);
        setTradeSounds(res.notification_preferences?.sound_enabled !== false);
      })
      .catch(() => {});
  }, []);

  const savePrefs = async () => {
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
    setMsg('Your trading preferences have been saved.');
    await refreshCoreData();
    setTimeout(() => setMsg(null), 3000);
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

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-terminal-fg flex items-center gap-2">
            <SettingsIcon className="w-5 h-5 text-blue-500" /> Trader Settings &amp; Preferences
          </h1>
          <p className="text-xs text-terminal-muted">
            Customize your display theme, language (English / Telugu), text size, default chart timeframe, and trade notifications.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {isAdmin && (
            <button
              onClick={() => setActivePage('admin_setup')}
              className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-terminal-surface border border-terminal-border text-xs font-semibold text-terminal-fg hover:border-blue-500"
            >
              <Shield className="w-4 h-4 text-blue-500" /> Admin &amp; Developer Console
            </button>
          )}
          <button onClick={savePrefs} className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white">
            <Save className="w-4 h-4" /> Save Settings
          </button>
        </div>
      </div>

      {msg && <div className="p-2.5 rounded-lg bg-emerald-500/15 border border-emerald-500/40 text-xs text-emerald-500">{msg}</div>}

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
            Account Profile: <span className="text-terminal-fg font-semibold">{user?.full_name}</span> ({user?.email})
          </div>
        </div>
      </div>

      <form onSubmit={changePassword} className="p-4 rounded-xl bg-terminal-surface border border-terminal-border space-y-3 text-xs">
        <h3 className="text-sm font-semibold text-terminal-fg flex items-center gap-2">
          <KeyRound className="w-4 h-4 text-blue-500" /> Account Password ({user?.username})
        </h3>
        {user?.is_demo ? (
          <p className="text-terminal-muted">Temporary paper-demo sessions do not have a password. Create a personal account from the sign-in screen to save long-term settings.</p>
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
    </div>
  );
};
