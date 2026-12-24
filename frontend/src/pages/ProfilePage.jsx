import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { User, Trophy, Target, CheckCircle2, AlertCircle, Loader2 } from 'lucide-react';
import api, { extractApiError } from '../lib/api';

export default function ProfilePage() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    api
      .get('/api/auth/profile')
      .then(({ data: res }) => setData(res))
      .catch((err) => setError(extractApiError(err, 'Could not load profile.')))
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return (
      <div className="min-h-[50vh] flex items-center justify-center">
        <Loader2 className="w-7 h-7 animate-spin text-turf-400" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="max-w-lg mx-auto px-4 py-12">
        <div className="card-surface p-6 text-center text-sm text-red-300 flex items-center justify-center gap-2">
          <AlertCircle className="w-5 h-5" />
          <span>{error || 'Profile unavailable.'}</span>
        </div>
      </div>
    );
  }

  const { user, stats, predictions } = data;

  return (
    <div className="max-w-5xl mx-auto px-4 py-8 space-y-6">
      {/* Header */}
      <div className="card-surface p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <div className="w-14 h-14 rounded-2xl bg-turf-500/15 border border-turf-500/40 flex items-center justify-center text-turf-400 shrink-0">
            <User className="w-7 h-7" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-2xl font-extrabold text-white">{user.name}</h1>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                  user.role === 'admin'
                    ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                    : 'bg-turf-500/15 text-turf-400 border border-turf-500/30'
                }`}
              >
                {user.role}
              </span>
            </div>
            <p className="text-xs text-slate-400 mt-0.5">{user.email}</p>
          </div>
        </div>
        <Link to="/matches/demo" className="btn-primary text-xs">
          Go to Live Match
        </Link>
      </div>

      {/* Stat Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <div className="card-surface p-4 space-y-1">
          <span className="text-[11px] uppercase tracking-wider text-slate-500 flex items-center gap-1">
            <Trophy className="w-3.5 h-3.5 text-amber-400" />
            Total Points
          </span>
          <div className="text-2xl font-extrabold font-mono text-turf-400">
            {stats.totalPoints}
          </div>
        </div>
        <div className="card-surface p-4 space-y-1">
          <span className="text-[11px] uppercase tracking-wider text-slate-500 flex items-center gap-1">
            <Target className="w-3.5 h-3.5 text-sky-400" />
            Predictions
          </span>
          <div className="text-2xl font-extrabold font-mono text-white">
            {stats.totalPredictions}
          </div>
        </div>
        <div className="card-surface p-4 space-y-1">
          <span className="text-[11px] uppercase tracking-wider text-slate-500 flex items-center gap-1">
            <CheckCircle2 className="w-3.5 h-3.5 text-turf-400" />
            Exact Hits
          </span>
          <div className="text-2xl font-extrabold font-mono text-white">{stats.exactHits}</div>
        </div>
        <div className="card-surface p-4 space-y-1">
          <span className="text-[11px] uppercase tracking-wider text-slate-500">Accuracy</span>
          <div className="text-2xl font-extrabold font-mono text-slate-200">{stats.accuracy}%</div>
        </div>
      </div>

      {/* Prediction History Table */}
      <div className="card-surface overflow-hidden">
        <div className="px-5 py-3.5 border-b border-pitch-800">
          <h2 className="text-sm font-bold text-white">Prediction History</h2>
        </div>
        {predictions.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-400 space-y-2">
            <p>You haven’t submitted any over predictions yet.</p>
            <Link to="/matches/demo" className="text-turf-400 font-semibold hover:underline">
              Predict an upcoming over in the demo match →
            </Link>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-pitch-850 text-slate-400 uppercase tracking-wider">
                <tr>
                  <th className="py-2.5 px-4 font-semibold">Match</th>
                  <th className="py-2.5 px-3 font-semibold">Inn / Over</th>
                  <th className="py-2.5 px-3 font-semibold">Pick</th>
                  <th className="py-2.5 px-3 font-semibold">Actual</th>
                  <th className="py-2.5 px-4 text-right font-semibold">Points</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-pitch-800/80">
                {predictions.map((p) => (
                  <tr key={p._id}>
                    <td className="py-2.5 px-4 font-mono text-slate-300">
                      <Link
                        to={`/matches/${p.matchId}`}
                        className="hover:text-turf-400 underline-offset-2 hover:underline"
                      >
                        {p.matchId}
                      </Link>
                    </td>
                    <td className="py-2.5 px-3 text-slate-300">
                      Inn {p.innings}, Over {p.over}
                    </td>
                    <td className="py-2.5 px-3 font-mono font-semibold text-turf-400">
                      {p.bucket}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-slate-400">
                      {p.scored ? `${p.actualRuns} (${p.actualBucket})` : 'Pending'}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono font-bold">
                      {p.scored ? (
                        <span
                          className={
                            p.points === 10
                              ? 'text-turf-400'
                              : p.points === 3
                                ? 'text-amber-300'
                                : 'text-slate-500'
                          }
                        >
                          +{p.points}
                        </span>
                      ) : (
                        <span className="text-slate-500">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
