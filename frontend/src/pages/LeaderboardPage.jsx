import React, { useEffect, useState } from 'react';
import { Trophy, RefreshCw, AlertCircle } from 'lucide-react';
import api, { extractApiError } from '../lib/api';
import LeaderboardPanel from '../components/LeaderboardPanel';

export default function LeaderboardPage() {
  const [matches, setMatches] = useState([]);
  const [selectedMatchId, setSelectedMatchId] = useState('demo');
  const [entries, setEntries] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    api
      .get('/api/matches')
      .then(({ data }) => {
        setMatches(data.matches || []);
      })
      .catch(() => {});
  }, []);

  const fetchLeaderboard = async (matchId) => {
    setLoading(true);
    setError('');
    try {
      const { data } = await api.get(`/api/matches/${matchId}/leaderboard`);
      setEntries(data.leaderboard || []);
    } catch (err) {
      setError(extractApiError(err, 'Failed to load leaderboard.'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchLeaderboard(selectedMatchId);
  }, [selectedMatchId]);

  const topThree = entries.slice(0, 3);

  return (
    <div className="max-w-5xl mx-auto px-4 py-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-300 uppercase tracking-wider">
            <Trophy className="w-3.5 h-3.5" />
            Predictions Arena
          </span>
          <h1 className="text-3xl font-extrabold text-white mt-1">Match Leaderboard</h1>
          <p className="text-xs text-slate-400 mt-1">
            Exact bucket: <strong className="text-turf-400">10 pts</strong> • Adjacent bucket:{' '}
            <strong className="text-amber-300">3 pts</strong> • Other: 0 pts
          </p>
        </div>

        <div className="flex items-center gap-2">
          <label htmlFor="lb-match-select" className="sr-only">
            Select match
          </label>
          <select
            id="lb-match-select"
            value={selectedMatchId}
            onChange={(e) => setSelectedMatchId(e.target.value)}
            className="input-field !py-2 text-xs min-w-[200px]"
          >
            {matches.length === 0 ? (
              <option value="demo">Demo Match</option>
            ) : (
              matches.map((m) => (
                <option key={m.matchId} value={m.matchId}>
                  {m.title} ({m.matchId})
                </option>
              ))
            )}
          </select>
          <button
            type="button"
            onClick={() => fetchLeaderboard(selectedMatchId)}
            className="btn-secondary !p-2"
            aria-label="Refresh leaderboard"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="card-surface border-red-500/40 bg-red-500/10 p-4 flex items-center gap-2 text-xs text-red-300"
        >
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {topThree.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {topThree.map((row) => (
            <div
              key={row.userId}
              className={`card-surface p-5 text-center space-y-2 ${
                row.rank === 1 ? 'border-amber-400/50 bg-amber-500/5' : ''
              }`}
            >
              <div
                className={`text-xs font-bold uppercase tracking-wider ${
                  row.rank === 1
                    ? 'text-amber-400'
                    : row.rank === 2
                      ? 'text-slate-300'
                      : 'text-orange-400'
                }`}
              >
                #{row.rank} Rank
              </div>
              <div className="text-lg font-bold text-white truncate">{row.username}</div>
              <div className="text-3xl font-extrabold font-mono tabular-nums text-turf-400">
                {row.totalPoints}
                <span className="text-xs font-sans text-slate-400 ml-1">pts</span>
              </div>
              <div className="text-[11px] text-slate-400">
                {row.correctPredictions} exact / {row.totalPredictions} predictions
              </div>
            </div>
          ))}
        </div>
      )}

      <LeaderboardPanel entries={entries} loading={loading} />
    </div>
  );
}
