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
    <div className="fixed right-0 top-0 bottom-0 z-50 w-full max-w-md bg-[#111827] border-l border-[#23304A] shadow-2xl flex flex-col">
      <div className="flex items-center justify-between px-4 py-3 border-b border-[#23304A]">
        <div className="flex items-center gap-2">
          <Bot className="w-5 h-5 text-blue-400" />
          <div>
            <h3 className="text-sm font-semibold text-white">Smart Analysis Assistant</h3>
            <p className="text-[11px] text-slate-400">Deterministic rule-grounded market summary</p>
          </div>
        </div>
        <div className="flex items-center gap-1">
          <button
            onClick={() => fetchAnalysis(question)}
            className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-300"
            title="Refresh analysis"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button onClick={() => setAssistantOpen(false)} className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-300">
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-3">
        {data ? (
          <>
            <div className="p-3 rounded-lg bg-[#161F33] border border-[#23304A] text-xs space-y-1.5">
              <div className="flex justify-between text-slate-400">
                <span>Instrument: <strong className="text-white">{data.symbol}</strong></span>
                <span>Source: <strong className="text-amber-400">{data.data_source}</strong></span>
              </div>
              <pre className="whitespace-pre-wrap font-sans text-slate-200 leading-relaxed pt-1">{data.summary}</pre>
            </div>
            {data.patterns?.length > 0 && (
              <div className="p-3 rounded-lg bg-[#161F33] border border-[#23304A]">
                <div className="text-xs font-semibold text-slate-300 mb-2">Recent Candlestick Patterns</div>
                <div className="space-y-1.5">
                  {data.patterns.map((p: any, i: number) => (
                    <div key={i} className="text-xs p-2 rounded bg-slate-900/60 border border-slate-800">
                      <span className={`font-semibold ${p.bias === 'BULLISH' ? 'text-emerald-400' : p.bias === 'BEARISH' ? 'text-red-400' : 'text-amber-400'}`}>
                        {p.pattern}
                      </span>
                      <p className="text-slate-400 mt-0.5">{p.explanation}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}
            <p className="text-[11px] text-slate-400 italic">{data.disclaimer}</p>
          </>
        ) : (
          <div className="text-sm text-slate-400">Loading verified market context...</div>
        )}
      </div>

      <div className="p-3 border-t border-[#23304A] flex gap-2">
        <input
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Ask about current indicators, signals, or exposure..."
          className="flex-1 px-3 py-2 rounded-lg bg-[#0B1120] border border-[#23304A] text-xs text-white focus:outline-none focus:border-blue-500"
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
