import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { MessageSquare, Send, ShieldAlert, Loader2 } from 'lucide-react';
import api, { extractApiError } from '../lib/api';
import { useAuth } from '../context/AuthContext';

function formatTime(iso) {
  try {
    return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

export default function ChatPanel({ matchId, messages = [] }) {
  const { isAuthenticated } = useAuth();
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState(null);
  const endRef = useRef(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed) {
      setError({ status: 400, text: 'Please enter a message.' });
      return;
    }

    setError(null);
    setSending(true);
    try {
      await api.post(`/api/matches/${matchId}/chat`, { text: trimmed });
      setText('');
    } catch (err) {
      const status = err?.response?.status;
      setError({
        status,
        text: extractApiError(err, 'Unable to send chat message.'),
      });
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="card-surface flex flex-col h-[460px]">
      <div className="px-4 py-3 border-b border-pitch-800 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <MessageSquare className="w-4 h-4 text-turf-400" />
          <h3 className="text-sm font-bold text-white">Live Fan Chat</h3>
        </div>
        <span className="text-[10px] text-slate-400">AI Moderated • 5/10s limit</span>
      </div>

      <div className="flex-1 overflow-y-auto p-3.5 space-y-2.5 scrollbar-thin">
        {messages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center text-xs text-slate-500 px-4">
            <MessageSquare className="w-6 h-6 mb-2 text-slate-700" />
            No messages yet. Start the match conversation!
          </div>
        ) : (
          messages.map((msg) => (
            <div
              key={msg.id}
              className="rounded-lg bg-pitch-850/90 border border-pitch-800 px-3 py-2 text-xs space-y-1"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="font-semibold text-turf-400 truncate">{msg.userName}</span>
                  {msg.userRole === 'admin' && (
                    <span className="px-1.5 py-0.2 rounded bg-amber-500/20 text-amber-300 text-[9px] font-bold uppercase">
                      Admin
                    </span>
                  )}
                </div>
                <span className="text-[10px] text-slate-500 shrink-0 tabular-nums">
                  {formatTime(msg.createdAt)}
                </span>
              </div>
              <p className="text-slate-200 break-words leading-relaxed">{msg.text}</p>
            </div>
          ))
        )}
        <div ref={endRef} />
      </div>

      <div className="p-3 border-t border-pitch-800 space-y-2">
        {error && (
          <div
            role="alert"
            className={`rounded-lg border px-2.5 py-2 text-[11px] flex items-start gap-1.5 ${
              error.status === 422
                ? 'bg-red-500/15 border-red-500/40 text-red-300'
                : error.status === 429
                  ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                  : 'bg-pitch-800 border-pitch-600 text-slate-300'
            }`}
          >
            <ShieldAlert className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span>{error.text}</span>
          </div>
        )}

        {isAuthenticated ? (
          <form onSubmit={handleSubmit} className="flex items-center gap-2">
            <label htmlFor="chat-input" className="sr-only">
              Fan chat message
            </label>
            <input
              id="chat-input"
              type="text"
              maxLength={300}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Say something respectful..."
              className="input-field !py-2 text-xs flex-1"
            />
            <button
              type="submit"
              disabled={sending || !text.trim()}
              className="btn-primary !px-3 !py-2 text-xs shrink-0"
              aria-label="Send message"
            >
              {sending ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Send className="w-4 h-4" />
              )}
            </button>
          </form>
        ) : (
          <div className="text-center text-xs text-slate-400 py-1">
            <Link to="/login" className="text-turf-400 hover:underline font-semibold">
              Login
            </Link>{' '}
            to join the live fan chat.
          </div>
        )}
      </div>
    </div>
  );
}
