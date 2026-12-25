import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Radio, Sparkles, Trophy, Zap, ArrowRight, AlertCircle, RefreshCw } from 'lucide-react';
import api, { extractApiError } from '../lib/api';
import MatchCard from '../components/MatchCard';
import BallBadge from '../components/BallBadge';
import { MatchCardSkeleton } from '../components/Skeletons';

export default function HomePage() {
  const [matches, setMatches] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const fetchMatches = async (showSpinner = true) => {
    if (showSpinner) setLoading(true);
    setError('');
    try {
      const { data } = await api.get('/api/matches');
      setMatches(Array.isArray(data?.matches) ? data.matches : []);
    } catch (err) {
      setError(extractApiError(err, 'Unable to load live matches.'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchMatches(true);
    const interval = setInterval(() => fetchMatches(false), 6000);
    return () => clearInterval(interval);
  }, []);

  const demoMatch = matches.find((m) => m.matchId === 'demo') || matches[0];

  return (
    <div className="max-w-7xl mx-auto px-4 py-6 sm:py-10 space-y-10">
      {/* Hero Banner */}
      <section className="relative overflow-hidden rounded-2xl border border-turf-500/25 bg-gradient-to-br from-pitch-900 via-pitch-900 to-turf-600/15 p-6 sm:p-10">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          <div className="lg:col-span-7 space-y-5">
            <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-turf-500/15 border border-turf-500/40 text-turf-400 text-xs font-semibold">
              <span className="w-2 h-2 rounded-full bg-turf-400 animate-live-pulse" />
              Always-Live Demo Match • Real-Time WebSockets
            </span>
            <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-white leading-tight">
              Every Ball. Live.
              <span className="block text-turf-400">Powered by Grounded AI.</span>
            </h1>
            <p className="text-sm sm:text-base text-slate-300 max-w-xl leading-relaxed">
              Follow sub-second ball-by-ball cricket updates with race-free reconnect replay,
              predict over runs to climb the leaderboard, chat safely with fans, and ask our
              database-backed AI assistant anything about the match.
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Link to="/matches/demo" className="btn-primary !px-5 !py-3">
                <Radio className="w-4 h-4" />
                Watch Demo Live
                <ArrowRight className="w-4 h-4" />
              </Link>
              <Link to="/leaderboard" className="btn-secondary !px-5 !py-3">
                <Trophy className="w-4 h-4" />
                View Leaderboard
              </Link>
            </div>
          </div>

          {/* Live Demo Spotlight Card */}
          <div className="lg:col-span-5">
            {demoMatch ? (
              <div className="card-surface p-5 border-turf-500/35 space-y-4">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    Featured • {demoMatch.format}
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-turf-400">
                    <span className="w-2 h-2 rounded-full bg-turf-400 animate-live-pulse" />
                    {demoMatch.status.toUpperCase()}
                  </span>
                </div>
                <div>
                  <p className="text-xs text-slate-400">{demoMatch.title}</p>
                  {demoMatch.score ? (
                    <div className="mt-1 flex items-baseline gap-3">
                      <span className="text-4xl font-extrabold font-mono tabular-nums text-white">
                        {demoMatch.score.runs}/{demoMatch.score.wickets}
                      </span>
                      <span className="text-sm font-mono tabular-nums text-slate-400">
                        ({demoMatch.score.overs} ov)
                      </span>
                      <span className="text-xs font-mono text-turf-400 font-semibold ml-auto">
                        CRR {demoMatch.score.runRate}
                      </span>
                    </div>
                  ) : (
                    <p className="text-lg font-bold text-slate-200 mt-1">Starting soon...</p>
                  )}
                </div>
                {demoMatch.score && (
                  <div className="grid grid-cols-2 gap-2 text-[11px] bg-pitch-850 rounded-lg p-3 border border-pitch-800">
                    <div>
                      <span className="text-slate-500 block">Batting</span>
                      <span className="text-slate-200 font-semibold truncate block">
                        {demoMatch.score.battingShortName} • {demoMatch.score.striker}*
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Bowling</span>
                      <span className="text-slate-200 font-semibold truncate block">
                        {demoMatch.score.currentBowler}
                      </span>
                    </div>
                  </div>
                )}
                {demoMatch.recentBalls?.length > 0 && (
                  <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-thin">
                    {demoMatch.recentBalls.slice(-6).map((b) => (
                      <BallBadge key={b.seq} badge={b.badge} size="sm" />
                    ))}
                  </div>
                )}
                <Link
                  to={`/matches/${demoMatch.matchId}`}
                  className="btn-secondary w-full !py-2 text-xs hover:border-turf-500"
                >
                  Open Live Match Centre
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </div>
            ) : (
              <MatchCardSkeleton />
            )}
          </div>
        </div>
      </section>

      {/* Matches Grid */}
      <section className="space-y-4">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h2 className="text-xl font-bold text-white">Live & Upcoming Matches</h2>
            <p className="text-xs text-slate-400">
              Auto-refreshes every 6s • Open any match for sub-second WebSocket streaming
            </p>
          </div>
          <button
            type="button"
            onClick={() => fetchMatches(true)}
            className="btn-secondary !px-3 !py-1.5 text-xs"
            aria-label="Refresh matches"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>

        {error && (
          <div
            role="alert"
            className="card-surface border-red-500/40 bg-red-500/10 p-4 flex items-center gap-3 text-sm text-red-300"
          >
            <AlertCircle className="w-5 h-5 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {loading && matches.length === 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            <MatchCardSkeleton />
            <MatchCardSkeleton />
          </div>
        ) : matches.length === 0 ? (
          <div className="card-surface p-10 text-center space-y-2">
            <p className="text-base font-semibold text-slate-200">No matches available</p>
            <p className="text-xs text-slate-500">
              Start the backend server to seed the always-live demo match.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {matches.map((match) => (
              <MatchCard key={match.matchId} match={match} />
            ))}
          </div>
        )}
      </section>

      {/* Platform Feature Highlights */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="card-surface p-5 space-y-2">
          <div className="w-9 h-9 rounded-lg bg-turf-500/15 border border-turf-500/30 flex items-center justify-center text-turf-400">
            <Zap className="w-4 h-4" />
          </div>
          <h3 className="text-sm font-bold text-white">Race-Free Replay</h3>
          <p className="text-xs text-slate-400 leading-relaxed">
            Lost internet mid-over? Our WebSocket hub buffers live balls during MongoDB replay so
            zero deliveries are lost, duplicated, or delivered out of order.
          </p>
        </div>
        <div className="card-surface p-5 space-y-2">
          <div className="w-9 h-9 rounded-lg bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-300">
            <Trophy className="w-4 h-4" />
          </div>
          <h3 className="text-sm font-bold text-white">Over Predictions</h3>
          <p className="text-xs text-slate-400 leading-relaxed">
            Predict runs per over (0–5, 6–10, 11+) before the first ball is bowled. Exact matches
            earn 10 points and adjacent buckets earn 3 points.
          </p>
        </div>
        <div className="card-surface p-5 space-y-2">
          <div className="w-9 h-9 rounded-lg bg-sky-500/15 border border-sky-500/30 flex items-center justify-center text-sky-300">
            <Sparkles className="w-4 h-4" />
          </div>
          <h3 className="text-sm font-bold text-white">Grounded Groq AI</h3>
          <p className="text-xs text-slate-400 leading-relaxed">
            Async ball commentary, fail-safe chat moderation, and Ask the Match powered strictly by
            verified statistics computed from MongoDB.
          </p>
        </div>
      </section>
    </div>
  );
}
