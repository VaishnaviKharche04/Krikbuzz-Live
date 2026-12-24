import React, { useEffect, useState } from 'react';
import {
  ShieldCheck,
  Play,
  Pause,
  RotateCcw,
  PlusCircle,
  Activity,
  Users,
  Radio,
  Sparkles,
  Loader2,
} from 'lucide-react';
import api, { extractApiError } from '../lib/api';

const OUTCOMES = ['', 'dot', '1', '2', '3', '4', '6', 'wide', 'noball', 'bye', 'legbye', 'wicket'];

export default function AdminDashboardPage() {
  const [overview, setOverview] = useState(null);
  const [loading, setLoading] = useState(true);
  const [selectedMatchId, setSelectedMatchId] = useState('demo');
  const [outcome, setOutcome] = useState('');
  const [count, setCount] = useState(1);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);

  const [newMatch, setNewMatch] = useState({
    matchId: '',
    teamAName: '',
    teamAShort: '',
    teamBName: '',
    teamBShort: '',
    venue: '',
    format: 'T20',
  });

  const loadOverview = async () => {
    try {
      const { data } = await api.get('/api/admin/overview');
      setOverview(data);
    } catch (err) {
      setNotice({ type: 'error', text: extractApiError(err, 'Failed to load admin overview.') });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadOverview();
    const timer = setInterval(loadOverview, 8000);
    return () => clearInterval(timer);
  }, []);

  const runSimulationAction = async (payload, label) => {
    setBusy(true);
    setNotice(null);
    try {
      const { data } = await api.post(`/api/matches/${selectedMatchId}/simulate`, payload);
      setNotice({ type: 'success', text: data.message || label });
      await loadOverview();
    } catch (err) {
      setNotice({ type: 'error', text: extractApiError(err, 'Simulation request failed.') });
    } finally {
      setBusy(false);
    }
  };

  const handleCreateMatch = async (e) => {
    e.preventDefault();
    setBusy(true);
    setNotice(null);
    try {
      await api.post('/api/matches', newMatch);
      setNotice({ type: 'success', text: `Created match "${newMatch.matchId}".` });
      setNewMatch({
        matchId: '',
        teamAName: '',
        teamAShort: '',
        teamBName: '',
        teamBShort: '',
        venue: '',
        format: 'T20',
      });
      await loadOverview();
    } catch (err) {
      setNotice({ type: 'error', text: extractApiError(err, 'Failed to create match.') });
    } finally {
      setBusy(false);
    }
  };

  if (loading && !overview) {
    return (
      <div className="min-h-[50vh] flex items-center justify-center">
        <Loader2 className="w-7 h-7 animate-spin text-turf-400" />
      </div>
    );
  }

  const sys = overview?.system;
  const counts = overview?.counts;
  const matches = overview?.matches || [];
  const selectedMatch = matches.find((m) => m.matchId === selectedMatchId);

  return (
    <div className="max-w-6xl mx-auto px-4 py-8 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-amber-300">
            <ShieldCheck className="w-4 h-4" />
            Admin Control Centre
          </span>
          <h1 className="text-3xl font-extrabold text-white mt-1">Match & Simulator Dashboard</h1>
        </div>
      </div>

      {notice && (
        <div
          role="alert"
          className={`rounded-xl border px-4 py-3 text-xs ${
            notice.type === 'success'
              ? 'bg-turf-500/10 border-turf-500/40 text-turf-300'
              : 'bg-red-500/10 border-red-500/40 text-red-300'
          }`}
        >
          {notice.text}
        </div>
      )}

      {/* System Metrics */}
      {sys && counts && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <div className="card-surface p-4 space-y-1">
            <span className="text-[11px] text-slate-500 flex items-center gap-1">
              <Radio className="w-3.5 h-3.5 text-turf-400" />
              WS Clients
            </span>
            <div className="text-2xl font-extrabold font-mono text-white">
              {sys.ws.totalClients}
            </div>
          </div>
          <div className="card-surface p-4 space-y-1">
            <span className="text-[11px] text-slate-500 flex items-center gap-1">
              <Activity className="w-3.5 h-3.5 text-sky-400" />
              Persisted Balls
            </span>
            <div className="text-2xl font-extrabold font-mono text-white">{counts.balls}</div>
          </div>
          <div className="card-surface p-4 space-y-1">
            <span className="text-[11px] text-slate-500 flex items-center gap-1">
              <Users className="w-3.5 h-3.5 text-amber-300" />
              Users / Predictions
            </span>
            <div className="text-2xl font-extrabold font-mono text-white">
              {counts.users} / {counts.predictions}
            </div>
          </div>
          <div className="card-surface p-4 space-y-1">
            <span className="text-[11px] text-slate-500 flex items-center gap-1">
              <Sparkles className="w-3.5 h-3.5 text-turf-400" />
              Gemini AI
            </span>
            <div
              className={`text-sm font-bold ${
                sys.geminiConfigured ? 'text-turf-400' : 'text-amber-300'
              }`}
            >
              {sys.geminiConfigured ? 'Configured' : 'Key Missing'}
            </div>
          </div>
        </div>
      )}

      {/* Simulator Controls */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="card-surface p-5 space-y-4">
          <h2 className="text-base font-bold text-white">Simulate Deliveries</h2>

          <div>
            <label htmlFor="sim-match" className="block text-xs text-slate-400 mb-1">
              Target Match
            </label>
            <select
              id="sim-match"
              value={selectedMatchId}
              onChange={(e) => setSelectedMatchId(e.target.value)}
              className="input-field !py-2 text-xs"
            >
              {matches.map((m) => (
                <option key={m.matchId} value={m.matchId}>
                  {m.matchId} — {m.title} ({m.score ? `${m.score.runs}/${m.score.wickets}` : '0/0'})
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="sim-outcome" className="block text-xs text-slate-400 mb-1">
                Outcome (optional)
              </label>
              <select
                id="sim-outcome"
                value={outcome}
                onChange={(e) => setOutcome(e.target.value)}
                className="input-field !py-2 text-xs"
              >
                {OUTCOMES.map((o) => (
                  <option key={o || 'random'} value={o}>
                    {o ? o.toUpperCase() : 'Random realistic'}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="sim-count" className="block text-xs text-slate-400 mb-1">
                Balls (1–12)
              </label>
              <input
                id="sim-count"
                type="number"
                min={1}
                max={12}
                value={count}
                onChange={(e) => setCount(Number(e.target.value))}
                className="input-field !py-2 text-xs font-mono"
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                runSimulationAction(
                  { count: Number(count), ...(outcome ? { outcome } : {}) },
                  'Simulated delivery.'
                )
              }
              className="btn-primary text-xs"
            >
              <Play className="w-3.5 h-3.5" />
              Bowl {count} Ball{count > 1 ? 's' : ''}
            </button>

            <button
              type="button"
              disabled={busy}
              onClick={() =>
                runSimulationAction(
                  { action: selectedMatch?.simulatorEnabled ? 'pause' : 'resume' },
                  'Updated simulator status.'
                )
              }
              className="btn-secondary text-xs"
            >
              {selectedMatch?.simulatorEnabled ? (
                <>
                  <Pause className="w-3.5 h-3.5" />
                  Pause Auto-Sim
                </>
              ) : (
                <>
                  <Play className="w-3.5 h-3.5" />
                  Resume Auto-Sim
                </>
              )}
            </button>

            <button
              type="button"
              disabled={busy}
              onClick={() =>
                runSimulationAction({ action: 'new_cycle' }, 'Started new match cycle.')
              }
              className="btn-secondary text-xs"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              New Cycle
            </button>
          </div>
        </div>

        {/* Create New Match */}
        <form onSubmit={handleCreateMatch} className="card-surface p-5 space-y-3">
          <div className="flex items-center gap-2">
            <PlusCircle className="w-4 h-4 text-turf-400" />
            <h2 className="text-base font-bold text-white">Create Match</h2>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <input
              required
              placeholder="match-id (e.g. hyd-vs-kol)"
              value={newMatch.matchId}
              onChange={(e) => setNewMatch((p) => ({ ...p, matchId: e.target.value }))}
              className="input-field !py-2 text-xs font-mono"
            />
            <select
              value={newMatch.format}
              onChange={(e) => setNewMatch((p) => ({ ...p, format: e.target.value }))}
              className="input-field !py-2 text-xs"
            >
              <option value="T20">T20</option>
              <option value="T10">T10</option>
              <option value="T5">T5</option>
              <option value="ODI">ODI</option>
            </select>
            <input
              required
              placeholder="Team A name"
              value={newMatch.teamAName}
              onChange={(e) => setNewMatch((p) => ({ ...p, teamAName: e.target.value }))}
              className="input-field !py-2 text-xs"
            />
            <input
              required
              maxLength={5}
              placeholder="Short (e.g. HYD)"
              value={newMatch.teamAShort}
              onChange={(e) => setNewMatch((p) => ({ ...p, teamAShort: e.target.value }))}
              className="input-field !py-2 text-xs uppercase"
            />
            <input
              required
              placeholder="Team B name"
              value={newMatch.teamBName}
              onChange={(e) => setNewMatch((p) => ({ ...p, teamBName: e.target.value }))}
              className="input-field !py-2 text-xs"
            />
            <input
              required
              maxLength={5}
              placeholder="Short (e.g. KOL)"
              value={newMatch.teamBShort}
              onChange={(e) => setNewMatch((p) => ({ ...p, teamBShort: e.target.value }))}
              className="input-field !py-2 text-xs uppercase"
            />
          </div>
          <input
            placeholder="Venue (optional)"
            value={newMatch.venue}
            onChange={(e) => setNewMatch((p) => ({ ...p, venue: e.target.value }))}
            className="input-field !py-2 text-xs"
          />
          <button type="submit" disabled={busy} className="btn-primary text-xs">
            Create Match
          </button>
        </form>
      </div>
    </div>
  );
}
