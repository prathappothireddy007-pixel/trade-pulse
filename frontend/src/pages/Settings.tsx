import React, { useEffect, useState } from 'react';
import { Activity, KeyRound, Save, Settings as SettingsIcon, WifiOff } from 'lucide-react';
import { apiRequest, setAuthToken } from '../services/api';
import { useAppStore } from '../store/useAppStore';

export const Settings: React.FC = () => {
  const { user, theme, setTheme, language, setLanguage, fontSize, setFontSize, systemHealth, refreshCoreData } = useAppStore();
  const [prefs, setPrefs] = useState<any>(null);
  const [tgToken, setTgToken] = useState('');
  const [tgChatId, setTgChatId] = useState('');
  const [tgEnabled, setTgEnabled] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [feedInterrupted, setFeedInterrupted] = useState(false);

  const [curPw, setCurPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [pwMsg, setPwMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    apiRequest('/api/settings/preferences')
      .then((res) => {
        setPrefs(res);
        setTgEnabled(Boolean(res.notification_preferences?.telegram_enabled));
        setTgChatId(res.notification_preferences?.telegram_chat_id || '');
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
          telegram_enabled: tgEnabled,
          telegram_chat_id: tgChatId,
        },
        telegram_bot_token: tgToken || undefined,
      }),
    });
    setTgToken('');
    setMsg('Preferences saved.');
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

  const toggleFeedTest = async () => {
    const next = !feedInterrupted;
    await apiRequest(`/api/market/simulate-interruption?interrupted=${next}`, { method: 'POST' });
    setFeedInterrupted(next);
    await refreshCoreData();
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-terminal-fg flex items-center gap-2">
            <SettingsIcon className="w-5 h-5 text-blue-500" /> Platform Settings & System Diagnostics
          </h1>
          <p className="text-xs text-terminal-muted">
            Customize chart defaults, localization (English / Telugu), accessibility, password security, Telegram alerts, and inspect service health.
          </p>
        </div>
        <button onClick={savePrefs} className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white">
          <Save className="w-4 h-4" /> Save Settings
        </button>
      </div>

      {msg && <div className="p-2.5 rounded-lg bg-emerald-500/15 border border-emerald-500/40 text-xs text-emerald-500">{msg}</div>}

      <div className="grid md:grid-cols-2 gap-4 text-xs">
        <div className="p-4 rounded-xl bg-terminal-surface border border-terminal-border space-y-3">
          <h3 className="text-sm font-semibold text-terminal-fg">Interface & Chart Defaults</h3>
          <div>
            <label className="text-terminal-muted block mb-1">Theme</label>
            <select value={theme} onChange={(e) => setTheme(e.target.value as any)} className="w-full px-3 py-2 rounded bg-terminal-bg border border-terminal-border text-terminal-fg">
              <option value="dark">Dark Terminal (Default)</option>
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
            <label className="text-terminal-muted block mb-1">Font Size (Accessibility)</label>
            <select value={fontSize} onChange={(e) => setFontSize(e.target.value as any)} className="w-full px-3 py-2 rounded bg-terminal-bg border border-terminal-border text-terminal-fg">
              <option value="compact">Compact</option>
              <option value="normal">Normal</option>
              <option value="large">Large</option>
            </select>
          </div>
          {prefs && (
            <div>
              <label className="text-terminal-muted block mb-1">Default Timeframe</label>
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
          <h3 className="text-sm font-semibold text-terminal-fg">Optional Telegram Notifications (Encrypted)</h3>
          <label className="flex items-center gap-2 text-terminal-fg cursor-pointer">
            <input type="checkbox" checked={tgEnabled} onChange={(e) => setTgEnabled(e.target.checked)} />
            Enable Telegram Alerts
          </label>
          <div>
            <label className="text-terminal-muted block mb-1">Telegram Bot Token (Encrypted at Rest)</label>
            <input type="password" value={tgToken} onChange={(e) => setTgToken(e.target.value)} placeholder="Leave blank to keep existing" className="w-full px-3 py-2 rounded bg-terminal-bg border border-terminal-border text-terminal-fg" />
          </div>
          <div>
            <label className="text-terminal-muted block mb-1">Telegram Chat ID</label>
            <input value={tgChatId} onChange={(e) => setTgChatId(e.target.value)} className="w-full px-3 py-2 rounded bg-terminal-bg border border-terminal-border text-terminal-fg font-mono" />
          </div>
        </div>
      </div>

      {/* Change Password Form */}
      <form onSubmit={changePassword} className="p-4 rounded-xl bg-terminal-surface border border-terminal-border space-y-3 text-xs">
        <h3 className="text-sm font-semibold text-terminal-fg flex items-center gap-2">
          <KeyRound className="w-4 h-4 text-blue-500" /> Change Password ({user?.username})
        </h3>
        {user?.is_demo ? (
          <p className="text-terminal-muted">Demo sessions are temporary and do not support password changes. Register a personal account to set a password.</p>
        ) : (
          <div className="grid sm:grid-cols-3 gap-3 items-end">
            <div>
              <label className="text-terminal-muted block mb-1">Current Password</label>
              <input type="password" required value={curPw} onChange={(e) => setCurPw(e.target.value)} className="w-full px-3 py-2 rounded bg-terminal-bg border border-terminal-border text-terminal-fg" />
            </div>
            <div>
              <label className="text-terminal-muted block mb-1">New Password (8+ chars, letter & number)</label>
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

      {systemHealth && (
        <div className="p-4 rounded-xl bg-terminal-surface border border-terminal-border space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-terminal-fg flex items-center gap-2">
              <Activity className="w-4 h-4 text-emerald-500" /> Real-Time Service Health Monitor
            </h3>
            <button
              onClick={toggleFeedTest}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-semibold ${
                feedInterrupted ? 'bg-emerald-600 text-white' : 'bg-amber-600 text-white'
              }`}
            >
              <WifiOff className="w-3.5 h-3.5" /> {feedInterrupted ? 'Restore Replay Feed' : 'Test Feed Interruption Safety'}
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
            {[
              ['Database', systemHealth.database],
              ['Market Data Service', systemHealth.market_data_service],
              ['Strategy Engine', systemHealth.strategy_engine],
              ['Order Engine', systemHealth.order_engine],
              ['Notification Service', systemHealth.notification_service],
              ['Message Bus', systemHealth.message_bus],
            ].map(([name, st]) => (
              <div key={String(name)} className="p-2.5 rounded bg-terminal-bg border border-terminal-border flex justify-between">
                <span className="text-terminal-muted">{name}</span>
                <span className={String(st).includes('DISCONNECTED') || String(st).includes('OFFLINE') ? 'text-red-500 font-semibold' : 'text-emerald-500 font-semibold'}>
                  {st}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
