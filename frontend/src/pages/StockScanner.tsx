import React, { useEffect, useState } from 'react';
import { CandlestickChart, Filter, Radar } from 'lucide-react';
import { apiRequest } from '../services/api';
import { useAppStore } from '../store/useAppStore';
import { inr, pct, signClass } from '../lib/format';
import {
  Badge,
  Button,
  Card,
  DataTable,
  DataTableColumn,
  EmptyState,
  Input,
  PageHeader,
  Select,
  toast,
} from '../components/ui';

export const StockScanner: React.FC = () => {
  const { setSelectedSymbol, setActivePage } = useAppStore();
  const [vwapRel, setVwapRel] = useState('');
  const [stDir, setStDir] = useState('');
  const [rsiMin, setRsiMin] = useState('');
  const [rsiMax, setRsiMax] = useState('');
  const [unusualVol, setUnusualVol] = useState(false);
  const [rows, setRows] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const runScan = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (vwapRel) params.set('vwap_relation', vwapRel);
      if (stDir) params.set('supertrend_dir', stDir);
      if (rsiMin) params.set('rsi_min', rsiMin);
      if (rsiMax) params.set('rsi_max', rsiMax);
      if (unusualVol) params.set('unusual_volume', 'true');
      const res = await apiRequest(`/api/market/scanner?${params.toString()}`);
      setRows(res.results || []);
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    runScan();
  }, []);

  const columns: DataTableColumn<any>[] = [
    {
      key: 'symbol',
      header: 'Symbol',
      sortValue: (r) => r.trading_symbol,
      csvValue: (r) => r.trading_symbol,
      render: (r) => (
        <div>
          <div className="font-semibold text-terminal-fg">{r.trading_symbol}</div>
          <div className="text-2xs text-terminal-muted">{r.exchange}</div>
        </div>
      ),
    },
    { key: 'ltp', header: 'LTP', numeric: true, sortValue: (r) => r.ltp, csvValue: (r) => r.ltp, render: (r) => inr(r.ltp) },
    { key: 'chg', header: '% Chg', numeric: true, sortValue: (r) => r.change_pct, csvValue: (r) => r.change_pct, render: (r) => <span className={signClass(r.change_pct)}>{pct(r.change_pct)}</span> },
    { key: 'rsi', header: 'RSI (14)', numeric: true, sortValue: (r) => r.rsi_14, csvValue: (r) => r.rsi_14, render: (r) => r.rsi_14 },
    {
      key: 'vwap',
      header: 'VWAP',
      numeric: true,
      render: (r) => (
        <span className={r.vwap_status === 'ABOVE' ? 'text-bull font-semibold' : 'text-bear font-semibold'}>
          {inr(r.vwap)} ({r.vwap_status})
        </span>
      ),
    },
    {
      key: 'supertrend',
      header: 'Supertrend',
      render: (r) => <Badge variant={r.supertrend === 'BULLISH' ? 'bull' : 'bear'}>{r.supertrend}</Badge>,
    },
    { key: 'vol', header: 'Vol Ratio', numeric: true, sortValue: (r) => r.volume_ratio, render: (r) => `${r.volume_ratio}x` },
    {
      key: 'signal',
      header: 'Breakout / Pattern',
      hideMobile: true,
      render: (r) => (
        <div className="flex flex-wrap gap-1">
          {r.breakout !== 'NONE' && <Badge variant="warn">{r.breakout}</Badge>}
          {r.recent_pattern && <Badge variant="info">{r.recent_pattern}</Badge>}
        </div>
      ),
    },
    {
      key: 'chart',
      header: 'Chart',
      align: 'right',
      render: (r) => (
        <Button
          size="sm"
          variant="ghost"
          aria-label={`Open ${r.trading_symbol} chart`}
          onClick={() => {
            setSelectedSymbol(r.trading_symbol);
            setActivePage('charts');
          }}
        >
          <CandlestickChart className="w-4 h-4 text-accent" />
        </Button>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Stock Scanner & Screener"
        icon={<Radar className="w-5 h-5" />}
        subtitle="Scan Indian indices and stocks across 5m VWAP, Supertrend, RSI, volume surges, breakouts, and candlestick patterns."
        actions={
          <Button variant="primary" loading={loading} onClick={runScan}>
            {loading ? 'Scanning...' : 'Refresh Scan'}
          </Button>
        }
      />

      <Card padding="sm">
        <div className="flex flex-wrap items-end gap-3 text-xs">
          <div className="flex items-center gap-1.5 text-terminal-muted pb-2">
            <Filter className="w-4 h-4" />
            <span className="tp-label">Filters</span>
          </div>
          <div className="w-44">
            <Select
              label="VWAP Relation"
              value={vwapRel}
              onChange={(e) => setVwapRel(e.target.value)}
              options={[
                { value: '', label: 'VWAP: Any' },
                { value: 'ABOVE', label: 'Price Above VWAP' },
                { value: 'BELOW', label: 'Price Below VWAP' },
              ]}
            />
          </div>
          <div className="w-44">
            <Select
              label="Supertrend"
              value={stDir}
              onChange={(e) => setStDir(e.target.value)}
              options={[
                { value: '', label: 'Supertrend: Any' },
                { value: 'BULLISH', label: 'Supertrend Bullish' },
                { value: 'BEARISH', label: 'Supertrend Bearish' },
              ]}
            />
          </div>
          <div className="w-28">
            <Input label="Min RSI" type="number" mono placeholder="30" value={rsiMin} onChange={(e) => setRsiMin(e.target.value)} />
          </div>
          <div className="w-28">
            <Input label="Max RSI" type="number" mono placeholder="70" value={rsiMax} onChange={(e) => setRsiMax(e.target.value)} />
          </div>
          <label className="flex items-center gap-2 text-terminal-fg cursor-pointer pb-2">
            <input type="checkbox" checked={unusualVol} onChange={(e) => setUnusualVol(e.target.checked)} />
            Unusual Volume (≥1.2x)
          </label>
          <Button variant="success" size="md" loading={loading} onClick={runScan}>
            Apply Filters
          </Button>
        </div>
      </Card>

      <DataTable
        columns={columns}
        data={rows}
        rowKey={(r) => r.trading_symbol}
        loading={loading && rows.length === 0}
        exportFileName="tradepulse-scanner.csv"
        emptyState={
          <EmptyState
            icon={<Radar className="w-5 h-5" />}
            title="No stocks match these scanner filters"
            description="Relax your RSI bounds or Supertrend filter and re-run the 5-minute market scan."
            action={<Button size="sm" variant="secondary" onClick={runScan}>Run Scan Again</Button>}
          />
        }
      />
    </div>
  );
};
