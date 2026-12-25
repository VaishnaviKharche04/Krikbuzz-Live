import React, { useState } from 'react';
import { Sparkles, Send, Loader2, Database } from 'lucide-react';
import api, { extractApiError } from '../lib/api';

const QUICK_QUESTIONS = [
  'Who is the top scorer?',
  'How many sixes have been hit?',
  'What is the current run rate?',
  'What happened in the last over?',
  'How many wickets have fallen?',
];

export default function AskAiPanel({ matchId }) {
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const [history, setHistory] = useState([
    {
      role: 'assistant',
      text: 'Ask me anything grounded in this match’s live MongoDB stats — top scorer, run rate, wickets, boundaries, or a specific over.',
      source: 'info',
    },
  ]);

  const ask = async (rawQ) => {
    const q = (rawQ ?? question).trim();
    if (!q || loading) return;

    setQuestion('');
    setHistory((prev) => [...prev, { role: 'user', text: q }]);
    setLoading(true);
    try {
      const { data } = await api.post(`/api/matches/${matchId}/ask`, { question: q });
      setHistory((prev) => [
        ...prev,
        {
          role: 'assistant',
          text: data.answer,
          source: data.source,
          supported: data.supported,
        },
      ]);
    } catch (err) {
      setHistory((prev) => [
        ...prev,
        {
          role: 'assistant',
          text: extractApiError(err, 'Failed to query match statistics.'),
          source: 'error',
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    ask(question);
  };

  return (
    <div className="card-surface flex flex-col h-[460px]">
      <div className="px-4 py-3 border-b border-pitch-800 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-turf-400" />
          <h3 className="text-sm font-bold text-white">Ask the Match AI</h3>
        </div>
        <span className="inline-flex items-center gap-1 text-[10px] text-turf-400 font-medium">
          <Database className="w-3 h-3" />
          Verified data
        </span>
      </div>

      {/* Quick chips */}
      <div className="px-3 pt-2.5 pb-1.5 flex gap-1.5 overflow-x-auto scrollbar-thin">
        {QUICK_QUESTIONS.map((q) => (
          <button
            key={q}
            type="button"
            onClick={() => ask(q)}
            disabled={loading}
            className="px-2.5 py-1 rounded-full bg-pitch-850 border border-pitch-700 hover:border-turf-500/50 text-[11px] text-slate-300 hover:text-white whitespace-nowrap transition-colors shrink-0"
          >
            {q}
          </button>
        ))}
      </div>

      {/* Messages */}
      <div className="flex-1 overflow-y-auto p-3.5 space-y-2.5 scrollbar-thin">
        {history.map((item, idx) => (
          <div
            key={idx}
            className={`rounded-lg px-3 py-2.5 text-xs leading-relaxed ${
              item.role === 'user'
                ? 'bg-turf-500/15 border border-turf-500/30 text-turf-100 ml-8'
                : item.source === 'error'
                  ? 'bg-red-500/10 border border-red-500/30 text-red-300 mr-4'
                  : 'bg-pitch-850 border border-pitch-700/80 text-slate-200 mr-4'
            }`}
          >
            <p>{item.text}</p>
            {item.role === 'assistant' && item.source && item.source !== 'info' && (
              <span className="inline-block mt-1.5 text-[10px] uppercase tracking-wide text-slate-500">
                {item.source === 'ai-grounded'
                  ? 'Groq AI • Verified Match Stats'
                  : item.source === 'verified-stats'
                    ? 'Verified DB Stats'
                    : item.source === 'grounded-refusal'
                      ? 'Insufficient Data Refusal'
                      : ''}
              </span>
            )}
          </div>
        ))}
        {loading && (
          <div className="flex items-center gap-2 text-xs text-slate-400 px-2">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-turf-400" />
            Checking stored match data...
          </div>
        )}
      </div>

      {/* Input */}
      <form onSubmit={handleSubmit} className="p-3 border-t border-pitch-800 flex items-center gap-2">
        <label htmlFor="ask-ai-input" className="sr-only">
          Ask a question about the match
        </label>
        <input
          id="ask-ai-input"
          type="text"
          maxLength={300}
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Ask about scores, wickets, overs..."
          className="input-field !py-2 text-xs flex-1"
        />
        <button
          type="submit"
          disabled={loading || !question.trim()}
          className="btn-primary !px-3 !py-2 text-xs shrink-0"
          aria-label="Ask AI"
        >
          <Send className="w-4 h-4" />
        </button>
      </form>
    </div>
  );
}
