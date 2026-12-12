import React, { useEffect, useState } from 'react';
import { BellRing, CheckCheck, Plus, Trash2 } from 'lucide-react';
import { apiRequest } from '../services/api';
import { useAppStore } from '../store/useAppStore';
import { inr, relativeTime } from '../lib/format';
import { Badge, Button, Card, EmptyState, Input, PageHeader, Select, toast } from '../components/ui';

export const Alerts: React.FC = () => {
  const { alerts, refreshCoreData } = useAppStore();
  const [rules, setRules] = useState<any[]>([]);
  const [instruments, setInstruments] = useState<any[]>([]);
  const [symbol, setSymbol] = useState('NIFTY 50');
  const [condition, setCondition] = useState<'ABOVE' | 'BELOW'>('ABOVE');
  const [targetPrice, setTargetPrice] = useState(25000);
  const [saving, setSaving] = useState(false);

  const loadRules = async () => {
    const [res, insts] = await Promise.all([
      apiRequest('/api/alerts/price-rules'),
      apiRequest('/api/market/instruments'),
    ]);
    setRules(res);
    setInstruments(insts);
  };

  useEffect(() => {
    loadRules().catch(() => {});
  }, []);

  const addRule = async () => {
    setSaving(true);
    try {
      await apiRequest('/api/alerts/price-rules', {
        method: 'POST',
        body: JSON.stringify({ trading_symbol: symbol, condition, target_price: targetPrice }),
      });
      toast.success(`Created price alert for ${symbol} (${condition} ${inr(targetPrice)}).`);
      await loadRules();
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  const delRule = async (id: number) => {
    try {
      await apiRequest(`/api/alerts/price-rules/${id}`, { method: 'DELETE' });
      toast.info('Price alert deleted.');
      await loadRules();
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const markAllRead = async () => {
    await apiRequest('/api/alerts/read-all', { method: 'POST' });
    toast.success('All notifications marked read.');
    await refreshCoreData();
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Notifications & Price Alerts"
        icon={<BellRing className="w-5 h-5" />}
        subtitle="Signals, order updates, risk blocks, feed interruptions, and price triggers. Alerts are informational, not fill confirmations."
        actions={
          <Button variant="secondary" leftIcon={<CheckCheck className="w-3.5 h-3.5" />} onClick={markAllRead}>
            Mark All Read
          </Button>
        }
      />

      <Card title="Create Price Alert Rule">
        <div className="flex flex-wrap items-end gap-3 text-xs">
          <div className="w-52">
            <Input
              label={`Symbol (${instruments.length})`}
              list="alert-symbols-list"
              mono
              value={symbol}
              onChange={(e) => setSymbol(e.target.value)}
            />
            <datalist id="alert-symbols-list">
              {instruments.map((i) => (
                <option key={i.trading_symbol} value={i.trading_symbol}>
                  {i.name}
                </option>
              ))}
            </datalist>
          </div>
          <div className="w-40">
            <Select
              label="Condition"
              value={condition}
              onChange={(e) => setCondition(e.target.value as any)}
              options={[
                { value: 'ABOVE', label: 'Crosses Above' },
                { value: 'BELOW', label: 'Crosses Below' },
              ]}
            />
          </div>
          <div className="w-40">
            <Input
              label="Target Price (₹)"
              type="number"
              mono
              value={targetPrice}
              onChange={(e) => setTargetPrice(Number(e.target.value))}
            />
          </div>
          <Button variant="primary" loading={saving} leftIcon={<Plus className="w-3.5 h-3.5" />} onClick={addRule}>
            Create Price Alert
          </Button>
        </div>
      </Card>

      <div className="grid md:grid-cols-2 gap-4">
        <Card title="Notification Feed">
          {alerts.length === 0 ? (
            <EmptyState
              icon={<BellRing className="w-5 h-5" />}
              title="No notifications yet"
              description="Execution alerts, risk warnings, and triggered price rules appear here."
            />
          ) : (
            <div className="space-y-2 max-h-96 overflow-y-auto">
              {alerts.map((a) => (
                <div
                  key={a.id}
                  className={`p-3 rounded-xl border text-xs ${
                    a.is_read ? 'bg-terminal-bg border-terminal-border' : 'bg-terminal-card-hi border-accent/40'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-terminal-fg">{a.title}</span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <Badge variant="warn">{a.category}</Badge>
                      <span className="text-2xs text-terminal-muted">{relativeTime(a.created_at)}</span>
                    </div>
                  </div>
                  <p className="mt-1 text-terminal-muted leading-snug">{a.message}</p>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card title="Active Price Alert Rules">
          {rules.length === 0 ? (
            <EmptyState
              icon={<BellRing className="w-5 h-5" />}
              title="No price alerts configured"
              description="Use the form above to monitor breakout or support price targets."
            />
          ) : (
            <div className="space-y-2">
              {rules.map((r) => (
                <div key={r.id} className="p-3 rounded-xl bg-terminal-bg border border-terminal-border flex items-center justify-between text-xs">
                  <div>
                    <strong className="text-terminal-fg tp-num">{r.trading_symbol}</strong>{' '}
                    <span className="text-terminal-muted">{r.condition} {inr(r.target_price)}</span>
                    <div className="text-2xs text-terminal-muted mt-0.5">
                      {r.is_active ? 'Active' : `Triggered: ${r.triggered_at}`}
                    </div>
                  </div>
                  <Button variant="ghost" size="sm" aria-label="Delete rule" onClick={() => delRule(r.id)}>
                    <Trash2 className="w-3.5 h-3.5 text-bear" />
                  </Button>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
};
