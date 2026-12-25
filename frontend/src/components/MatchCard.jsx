import React from 'react';
import { Link } from 'react-router-dom';
import { MapPin, ArrowRight } from 'lucide-react';
import BallBadge from './BallBadge';

export default function MatchCard({ match }) {
  const isLive = match.status === 'live';
  const isCompleted = match.status === 'completed';

  const inn1 = match.inningsSummaries?.[0];
  const inn2 = match.inningsSummaries?.[1];

  return (
    <Link
      to={`/matches/${match.matchId}`}
      className="card-surface p-5 flex flex-col justify-between gap-4 hover:border-turf-500/50 transition-all group"
    >
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-medium text-slate-400 uppercase tracking-wide truncate">
            {match.series} • {match.format}
          </span>
          {isLive ? (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-turf-500/15 text-turf-400 border border-turf-500/40 shrink-0">
              <span className="w-1.5 h-1.5 rounded-full bg-turf-400 animate-live-pulse" />
              LIVE
            </span>
          ) : isCompleted ? (
            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-pitch-800 text-slate-300 border border-pitch-600 shrink-0">
              RESULT
            </span>
          ) : (
            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-amber-500/15 text-amber-300 border border-amber-500/40 shrink-0">
              UPCOMING
            </span>
          )}
        </div>

        {/* Team Scores */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <span
                className="w-2.5 h-2.5 rounded-full shrink-0"
                style={{ backgroundColor: match.teamA?.color || '#38bdf8' }}
              />
              <span className="font-semibold text-white truncate">
                {inn1 ? inn1.battingTeam : match.teamA?.name || 'Team A'}
              </span>
            </div>
            <span className="font-mono tabular-nums text-sm font-bold text-slate-100 shrink-0">
              {inn1 ? `${inn1.runs}/${inn1.wickets} (${inn1.overs})` : '—'}
            </span>
          </div>

          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <span
                className="w-2.5 h-2.5 rounded-full shrink-0"
                style={{ backgroundColor: match.teamB?.color || '#ef4444' }}
              />
              <span className="font-semibold text-slate-300 truncate">
                {inn2
                  ? inn2.battingTeam
                  : inn1
                    ? inn1.bowlingTeam
                    : match.teamB?.name || 'Team B'}
              </span>
            </div>
            <span className="font-mono tabular-nums text-sm font-bold text-slate-200 shrink-0">
              {inn2 ? `${inn2.runs}/${inn2.wickets} (${inn2.overs})` : isLive ? 'Yet to bat' : '—'}
            </span>
          </div>
        </div>

        {/* Recent balls strip */}
        {match.recentBalls && match.recentBalls.length > 0 && (
          <div className="flex items-center gap-1.5 pt-1 overflow-x-auto scrollbar-thin">
            {match.recentBalls.slice(-6).map((rb) => (
              <BallBadge key={rb.seq} badge={rb.badge} size="sm" />
            ))}
          </div>
        )}
      </div>

      <div className="pt-3 border-t border-pitch-800 flex items-center justify-between gap-2 text-xs">
        <span className="flex items-center gap-1 text-slate-400 truncate">
          <MapPin className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">{match.resultText || match.venue}</span>
        </span>
        <span className="inline-flex items-center gap-1 font-semibold text-turf-400 group-hover:translate-x-0.5 transition-transform shrink-0">
          Open
          <ArrowRight className="w-3.5 h-3.5" />
        </span>
      </div>
    </Link>
  );
}
