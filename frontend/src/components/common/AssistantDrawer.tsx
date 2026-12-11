import React, { useEffect, useState } from 'react';
import { Bot, RefreshCw, X } from 'lucide-react';
import { apiRequest } from '../../services/api';
import { useAppStore } from '../../store/useAppStore';

export const AssistantDrawer: React.FC = () => {
  const { assistantOpen, setAssistantOpen, selectedSymbol } = useAppStore();
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<any>(null);

  const fetchAnalysis = async (q = '') => {
    setLoading(true);
    try {
      const res = await apiRequest('/api/settings/assistant', {
        method: 'POST',
        body: JSON.stringify({ symbol: selectedSymbol, question: q }),
      });
      setData(res);
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (assistantOpen) {
      fetchAnalysis();
    }
  }, [assistantOpen, selectedSymbol]);

  if (!assistantOpen) return null;

  return (
    <div className="fixed right-0 top-0 bottom-0 z-50 w-full max-w-md bg-terminal-surface border-l border-terminal-border shadow-2xl flex flex-col">
      <div className="flex items-center justify-between px-4 py-3 border-b border-terminal-border">
        <div className="flex items-center gap-2">
          <Bot className="w-5 h-5 text-blue-400" />
          <div>
            <h3 className="text-sm font-semibold text-terminal-fg">Smart Analysis Assistant</h3>
            <p className="text-[11px] text-terminal-muted">Deterministic rule-grounded market summary</p>
          </div>
        </div>
        <div className="flex items-center gap-1">
          <button
            onClick={() => fetchAnalysis(question)}
            className="p-1.5 rounded-lg hover:bg-terminal-card text-terminal-muted hover:text-terminal-fg"
            title="Refresh analysis"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button onClick={() => setAssistantOpen(false)} className="p-1.5 rounded-lg hover:bg-terminal-card text-terminal-muted hover:text-terminal-fg">
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-3">
        {data ? (
          <>
            <div className="p-3 rounded-lg bg-terminal-card border border-terminal-border text-xs space-y-1.5">
              <div className="flex justify-between text-terminal-muted">
                <span>Instrument: <strong className="text-terminal-fg">{data.symbol}</strong></span>
                <span>Source: <strong className="text-amber-500">{data.data_source}</strong></span>
              </div>
              <pre className="whitespace-pre-wrap font-sans text-terminal-fg leading-relaxed pt-1">{data.summary}</pre>
            </div>
            {data.patterns?.length > 0 && (
              <div className="p-3 rounded-lg bg-terminal-card border border-terminal-border">
                <div className="text-xs font-semibold text-terminal-fg mb-2">Recent Candlestick Patterns</div>
                <div className="space-y-1.5">
                  {data.patterns.map((p: any, i: number) => (
                    <div key={i} className="text-xs p-2 rounded bg-terminal-bg border border-terminal-border">
                      <span className={`font-semibold ${p.bias === 'BULLISH' ? 'text-emerald-500' : p.bias === 'BEARISH' ? 'text-red-500' : 'text-amber-500'}`}>
                        {p.pattern}
                      </span>
                      <p className="text-terminal-muted mt-0.5">{p.explanation}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}
            <p className="text-[11px] text-terminal-muted italic">{data.disclaimer}</p>
          </>
        ) : (
          <div className="text-sm text-terminal-muted">Loading verified market context...</div>
        )}
      </div>

      <div className="p-3 border-t border-terminal-border flex gap-2">
        <input
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Ask about current indicators, signals, or exposure..."
          className="flex-1 px-3 py-2 rounded-lg bg-terminal-bg border border-terminal-border text-xs text-terminal-fg focus:outline-none focus:border-blue-500"
        />
        <button
          onClick={() => fetchAnalysis(question)}
          className="px-3 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white"
        >
          Analyze
        </button>
      </div>
    </div>
  );
};
