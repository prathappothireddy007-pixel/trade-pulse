import React, { useEffect, useState } from 'react';
import { Lock, Plug, ShieldCheck, Trash2 } from 'lucide-react';
import { apiRequest } from '../services/api';

export const BrokerConnections: React.FC = () => {
  const [supported, setSupported] = useState<Record<string, any>>({});
  const [connections, setConnections] = useState<any[]>([]);
  const [brokerName, setBrokerName] = useState('ZERODHA_KITE');
  const [clientId, setClientId] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [apiSecret, setApiSecret] = useState('');
  const [sebiChecked, setSebiChecked] = useState(false);
  const [ipChecked, setIpChecked] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const load = async () => {
    const [sup, conns] = await Promise.all([
      apiRequest('/api/brokers/supported'),
      apiRequest('/api/brokers/connections'),
    ]);
    setSupported(sup);
    setConnections(conns);
  };

  useEffect(() => {
    load().catch(() => {});
  }, []);

  const saveBroker = async () => {
    try {
      await apiRequest('/api/brokers/connect', {
        method: 'POST',
        body: JSON.stringify({
          broker_name: brokerName,
          client_id: clientId,
          credentials: { api_key: apiKey, api_secret: apiSecret },
          sebi_compliance_verified: sebiChecked,
          static_ip_verified: ipChecked,
        }),
      });
      setApiKey('');
      setApiSecret('');
      setMsg('Broker credentials encrypted and stored safely. Live execution remains disabled until official OAuth session & SEBI approval.');
      await load();
    } catch (err: any) {
      setMsg(`Error: ${err.message}`);
    }
  };

  const revoke = async (id: number) => {
    await apiRequest(`/api/brokers/${id}/revoke`, { method: 'POST' });
    setMsg('Broker credentials cleared and access revoked.');
    await load();
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-lg font-bold text-terminal-fg flex items-center gap-2">
          <Plug className="w-5 h-5 text-blue-500" /> Authorized Broker Connections
        </h1>
        <p className="text-xs text-terminal-muted">
          Credentials are encrypted at rest with Fernet AES-128 and never exposed to frontend code. Passwords/PINs/OTPs are never stored.
        </p>
      </div>

      {msg && <div className="p-3 rounded-lg bg-blue-500/15 border border-blue-500/40 text-xs text-blue-500">{msg}</div>}

      <div className="grid md:grid-cols-2 gap-3">
        {connections.map((c) => (
          <div key={c.id} className="p-4 rounded-xl bg-terminal-surface border border-terminal-border space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-sm font-bold text-terminal-fg">{c.display_name}</div>
                <div className="text-terminal-muted">Client: {c.client_id_masked || '-'}</div>
              </div>
              <span className={`px-2 py-0.5 rounded font-semibold ${c.status === 'CONNECTED' ? 'bg-emerald-500/20 text-emerald-500' : 'bg-amber-500/20 text-amber-500'}`}>
                {c.status}
              </span>
            </div>
            <p className="text-terminal-muted">{c.notes}</p>
            {c.broker_name !== 'SIMULATED' && (
              <button onClick={() => revoke(c.id)} className="flex items-center gap-1 px-2.5 py-1 rounded bg-red-600 text-white font-semibold">
                <Trash2 className="w-3.5 h-3.5" /> Revoke Access
              </button>
            )}
          </div>
        ))}
      </div>

      <div className="p-4 rounded-xl bg-terminal-surface border border-terminal-border space-y-3 text-xs">
        <div className="flex items-center gap-2 text-sm font-semibold text-terminal-fg">
          <Lock className="w-4 h-4 text-emerald-500" /> Connect Authorized Indian Stock Broker API
        </div>

        <div className="grid sm:grid-cols-2 gap-3">
          <div>
            <label className="text-terminal-muted block mb-1">Broker</label>
            <select value={brokerName} onChange={(e) => setBrokerName(e.target.value)} className="w-full px-3 py-2 rounded bg-terminal-bg border border-terminal-border text-terminal-fg">
              {Object.entries(supported)
                .filter(([k]) => k !== 'SIMULATED')
                .map(([k, v]: [string, any]) => (
                  <option key={k} value={k}>{v.name}</option>
                ))}
            </select>
          </div>
          <div>
            <label className="text-terminal-muted block mb-1">Broker Client ID</label>
            <input value={clientId} onChange={(e) => setClientId(e.target.value)} placeholder="e.g. AB1234" className="w-full px-3 py-2 rounded bg-terminal-bg border border-terminal-border text-terminal-fg" />
          </div>
          <div>
            <label className="text-terminal-muted block mb-1">API Key / App ID</label>
            <input type="password" value={apiKey} onChange={(e) => setApiKey(e.target.value)} className="w-full px-3 py-2 rounded bg-terminal-bg border border-terminal-border text-terminal-fg" />
          </div>
          <div>
            <label className="text-terminal-muted block mb-1">API Secret / Token</label>
            <input type="password" value={apiSecret} onChange={(e) => setApiSecret(e.target.value)} className="w-full px-3 py-2 rounded bg-terminal-bg border border-terminal-border text-terminal-fg" />
          </div>
        </div>

        {supported[brokerName] && (
          <div className="p-3 rounded-lg bg-terminal-bg border border-terminal-border text-terminal-fg space-y-1">
            <div className="font-semibold text-amber-500 flex items-center gap-1">
              <ShieldCheck className="w-4 h-4" /> Official Auth & SEBI Regulatory Requirements
            </div>
            <div>Auth Flow: {supported[brokerName].auth_method}</div>
            <div className="text-terminal-muted">Compliance: {supported[brokerName].sebi_notes}</div>
          </div>
        )}

        <div className="flex flex-wrap gap-4">
          <label className="flex items-center gap-2 text-terminal-fg cursor-pointer">
            <input type="checkbox" checked={sebiChecked} onChange={(e) => setSebiChecked(e.target.checked)} />
            SEBI/Exchange Retail Algo Compliance Verified
          </label>
          <label className="flex items-center gap-2 text-terminal-fg cursor-pointer">
            <input type="checkbox" checked={ipChecked} onChange={(e) => setIpChecked(e.target.checked)} />
            Static IP Whitelisted with Broker
          </label>
        </div>

        <button onClick={saveBroker} className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-semibold">
          Save Encrypted Broker Credentials (Keep Disabled Until Verified)
        </button>
      </div>
    </div>
  );
};
