import React from 'react';
import { Trophy } from 'lucide-react';

export default function LeaderboardPanel({ entries = [], loading = false, compact = false }) {
  if (loading) {
    return (
      <div className="card-surface p-5 space-y-2 animate-pulse">
        {[1, 2, 3].map((i) => (
          <div key={i} className="h-9 rounded bg-pitch-800" />
        ))}
      </div>
    );
  }

  if (!entries.length) {
    return (
      <div className="card-surface p-6 text-center space-y-2">
        <Trophy className="w-6 h-6 mx-auto text-slate-600" />
        <p className="text-sm font-medium text-slate-300">No leaderboard entries yet</p>
        <p className="text-xs text-slate-500">
          Submit an over prediction before the over starts to appear here!
        </p>
      </div>
    );
  }

  return (
    <div className="card-surface overflow-hidden">
      <div className="px-4 py-3 border-b border-pitch-800 flex items-center gap-2">
        <Trophy className="w-4 h-4 text-amber-400" />
        <h3 className="text-sm font-bold text-white">Prediction Leaderboard</h3>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="bg-pitch-850 text-slate-400 uppercase tracking-wider">
            <tr>
              <th className="py-2.5 px-3 font-semibold w-12">Rank</th>
              <th className="py-2.5 px-3 font-semibold">Fan</th>
              <th className="py-2.5 px-3 text-right font-semibold">Pts</th>
              {!compact && (
                <>
                  <th className="py-2.5 px-3 text-right font-semibold">Exact</th>
                  <th className="py-2.5 px-3 text-right font-semibold">Total</th>
                </>
              )}
              {compact && <th className="py-2.5 px-3 text-right font-semibold">Hit/All</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-pitch-800/80">
            {entries.map((row) => (
              <tr key={row.userId} className="hover:bg-pitch-850/60 transition-colors">
                <td className="py-2.5 px-3 font-mono font-bold">
                  <span
                    className={
                      row.rank === 1
                        ? 'text-amber-400'
                        : row.rank === 2
                          ? 'text-slate-300'
                          : row.rank === 3
                            ? 'text-orange-400'
                            : 'text-slate-500'
                    }
                  >
                    #{row.rank}
                  </span>
                </td>
                <td className="py-2.5 px-3 font-semibold text-slate-100 truncate max-w-[140px]">
                  {row.username}
                </td>
                <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold text-turf-400">
                  {row.totalPoints}
                </td>
                {!compact ? (
                  <>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-300">
                      {row.correctPredictions}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-400">
                      {row.totalPredictions}
                    </td>
                  </>
                ) : (
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-400">
                    {row.correctPredictions}/{row.totalPredictions}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
