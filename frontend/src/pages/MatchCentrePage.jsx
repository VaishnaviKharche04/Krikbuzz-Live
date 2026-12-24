import React, { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  Wifi,
  WifiOff,
  RefreshCw,
  ArrowLeft,
  Sparkles,
  MessageSquare,
  Target,
  Trophy,
  ClipboardList,
  Radio,
  AlertCircle,
} from 'lucide-react';
import api, { extractApiError } from '../lib/api';
import { useMatchSocket } from '../hooks/useMatchSocket';
import BallBadge from '../components/BallBadge';
import ScorecardPanel from '../components/ScorecardPanel';
import PredictionsPanel from '../components/PredictionsPanel';
import LeaderboardPanel from '../components/LeaderboardPanel';
import ChatPanel from '../components/ChatPanel';
import AskAiPanel from '../components/AskAiPanel';
import { MatchCentreSkeleton } from '../components/Skeletons';

const STATUS_BADGE = {
  live: { label: 'Live', dot: 'bg-turf-400 animate-live-pulse', cls: 'text-turf-400 border-turf-500/40 bg-turf-500/10' },
  replaying: { label: 'Replaying...', dot: 'bg-sky-400 animate-pulse', cls: 'text-sky-300 border-sky-500/40 bg-sky-500/10' },
  connecting: { label: 'Connecting...', dot: 'bg-amber-400 animate-pulse', cls: 'text-amber-300 border-amber-500/40 bg-amber-500/10' },
  reconnecting: { label: 'Reconnecting...', dot: 'bg-amber-400 animate-pulse', cls: 'text-amber-300 border-amber-500/40 bg-amber-500/10' },
  offline: { label: 'Offline', dot: 'bg-red-400', cls: 'text-red-300 border-red-500/40 bg-red-500/10' },
};

export default function MatchCentrePage() {
  const { id: matchId = 'demo' } = useParams();

  const [match, setMatch] = useState(null);
  const [balls, setBalls] = useState([]); // ascending by seq
  const [chatMessages, setChatMessages] = useState([]);
  const [leaderboard, setLeaderboard] = useState([]);
  const [initialLastSeq, setInitialLastSeq] = useState(0);
  const [hydrated, setHydrated] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [mainTab, setMainTab] = useState('commentary'); // commentary | scorecard
  const [sideTab, setSideTab] = useState('predict'); // predict | chat | ai | leaderboard
  const [lastPredictionEvent, setLastPredictionEvent] = useState(null);
  const [toast, setToast] = useState(null);

  const showToast = useCallback((text) => {
    setToast(text);
    setTimeout(() => setToast((cur) => (cur === text ? null : cur)), 4500);
  }, []);

  const refreshMatchDetail = useCallback(async () => {
    try {
      const { data } = await api.get(`/api/matches/${matchId}`);
      if (data.match) setMatch(data.match);
    } catch {
      // ignore transient refresh failure
    }
  }, [matchId]);

  const fetchLeaderboard = useCallback(async () => {
    try {
      const { data } = await api.get(`/api/matches/${matchId}/leaderboard`);
      setLeaderboard(data.leaderboard || []);
    } catch {
      // ignore
    }
  }, [matchId]);

  // Initial HTTP hydration
  useEffect(() => {
    let active = true;
    setHydrated(false);
    setLoading(true);
    setError('');
    setBalls([]);
    setChatMessages([]);

    async function load() {
      try {
        const [matchRes, ballsRes, chatRes, lbRes] = await Promise.all([
          api.get(`/api/matches/${matchId}`),
          api.get(`/api/matches/${matchId}/balls?since=0`),
          api.get(`/api/matches/${matchId}/chat`),
          api.get(`/api/matches/${matchId}/leaderboard`),
        ]);

        if (!active) return;

        const loadedBalls = ballsRes.data.balls || [];
        const maxSeq =
          loadedBalls.length > 0
            ? loadedBalls[loadedBalls.length - 1].seq
            : matchRes.data.match?.lastSeq || 0;

        setMatch(matchRes.data.match);
        setBalls(loadedBalls);
        setChatMessages(chatRes.data.messages || []);
        setLeaderboard(lbRes.data.leaderboard || []);
        setInitialLastSeq(maxSeq);
        setHydrated(true);
      } catch (err) {
        if (active) setError(extractApiError(err, 'Failed to load match data.'));
      } finally {
        if (active) setLoading(false);
      }
    }

    load();
    return () => {
      active = false;
    };
  }, [matchId]);

  // Live WebSocket stream with race-free replay
  const { status: wsStatus, lastSeq, replayedCount, reconnectAttempt, manualReconnect } =
    useMatchSocket(matchId, initialLastSeq, hydrated, {
      onSnapshot: (msg) => {
        if (msg.match) {
          setMatch((prev) => (prev ? { ...prev, ...msg.match } : msg.match));
        }
      },
      onBall: (msg) => {
        const incoming = msg.ball || msg;
        setBalls((prev) => {
          if (prev.some((b) => b.seq === incoming.seq)) return prev;
          const next = [...prev, incoming];
          next.sort((a, b) => a.seq - b.seq);
          return next;
        });
        if (msg.match) {
          setMatch((prev) => (prev ? { ...prev, ...msg.match } : msg.match));
        }
        // Periodically keep full scorecard tables fresh on live ball
        if (!msg.replayed) {
          refreshMatchDetail();
        }
      },
      onCommentary: (msg) => {
        setBalls((prev) =>
          prev.map((b) =>
            b.seq === msg.seq
              ? { ...b, commentary: msg.commentary, commentarySource: msg.commentarySource }
              : b
          )
        );
      },
      onChat: (msg) => {
        const item = msg.message;
        if (!item) return;
        setChatMessages((prev) => {
          if (prev.some((m) => m.id === item.id)) return prev;
          return [...prev.slice(-99), item];
        });
      },
      onPredictionScored: (msg) => {
        setLastPredictionEvent(Date.now());
        showToast(
          `Over ${msg.over} (Inn ${msg.innings}) scored! Actual: ${msg.actualRuns} runs (${msg.actualBucket}).`
        );
      },
      onLeaderboard: (msg) => {
        if (Array.isArray(msg.leaderboard)) {
          setLeaderboard(msg.leaderboard);
        }
      },
      onMatchUpdate: (msg) => {
        if (msg.match) {
          refreshMatchDetail();
        }
      },
    });

  if (loading) {
    return <MatchCentreSkeleton />;
  }

  if (error || !match) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16">
        <div className="card-surface p-8 text-center space-y-4">
          <AlertCircle className="w-8 h-8 mx-auto text-red-400" />
          <h1 className="text-xl font-bold text-white">Match Unavailable</h1>
          <p className="text-sm text-slate-400">{error || 'Match not found.'}</p>
          <Link to="/" className="btn-primary inline-flex">
            <ArrowLeft className="w-4 h-4" />
            Back to Matches
          </Link>
        </div>
      </div>
    );
  }

  const score = match.score;
  const connBadge = STATUS_BADGE[wsStatus] || STATUS_BADGE.connecting;
  const displayBalls = [...balls].reverse().slice(0, 80); // newest first

  return (
    <div className="max-w-7xl mx-auto px-4 py-5 space-y-5">
      {/* Live toast notification */}
      {toast && (
        <div
          role="status"
          className="fixed bottom-5 right-5 z-50 rounded-xl bg-pitch-900 border border-turf-500/50 px-4 py-3 text-xs text-turf-300 shadow-xl"
        >
          {toast}
        </div>
      )}

      {/* Top breadcrumb + connection bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link
          to="/"
          className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-white transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          All Matches
        </Link>

        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-semibold ${connBadge.cls}`}
            aria-live="polite"
          >
            <span className={`w-2 h-2 rounded-full ${connBadge.dot}`} />
            {wsStatus === 'offline' ? (
              <WifiOff className="w-3 h-3" />
            ) : (
              <Wifi className="w-3 h-3" />
            )}
            {connBadge.label}
            {wsStatus === 'reconnecting' && reconnectAttempt > 0 && ` (#${reconnectAttempt})`}
          </span>

          <span className="px-2.5 py-1 rounded-full bg-pitch-900 border border-pitch-700 text-[11px] font-mono tabular-nums text-slate-400">
            Seq #{lastSeq}
          </span>

          {replayedCount > 0 && (
            <span className="px-2.5 py-1 rounded-full bg-sky-500/10 border border-sky-500/30 text-[11px] text-sky-300">
              Replayed {replayedCount}
            </span>
          )}

          {wsStatus !== 'live' && wsStatus !== 'connecting' && (
            <button
              type="button"
              onClick={manualReconnect}
              className="p-1.5 rounded-lg border border-pitch-700 text-slate-400 hover:text-white hover:border-turf-500/50"
              aria-label="Reconnect live stream"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Live Match Header / Scoreboard */}
      <section className="card-surface p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-[11px] uppercase tracking-wider text-slate-400">
              <span>{match.series}</span>
              <span>•</span>
              <span>{match.format}</span>
              <span>•</span>
              <span>{match.venue}</span>
              {match.currentCycle > 1 && (
                <>
                  <span>•</span>
                  <span className="text-sky-300">Cycle #{match.currentCycle}</span>
                </>
              )}
            </div>
            <h1 className="text-xl sm:text-2xl font-extrabold text-white mt-1">{match.title}</h1>
          </div>

          {match.status === 'live' ? (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-turf-500/15 border border-turf-500/40 text-turf-400 text-xs font-bold">
              <Radio className="w-3.5 h-3.5 animate-pulse" />
              INNINGS {match.currentInnings} LIVE
            </span>
          ) : match.status === 'completed' ? (
            <span className="px-3 py-1 rounded-full bg-pitch-800 border border-pitch-600 text-slate-200 text-xs font-bold">
              COMPLETED
            </span>
          ) : (
            <span className="px-3 py-1 rounded-full bg-amber-500/15 border border-amber-500/40 text-amber-300 text-xs font-bold">
              UPCOMING
            </span>
          )}
        </div>

        {/* Score hero row */}
        {score && (
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-y border-pitch-800 py-4">
            <div className="space-y-1">
              <div className="text-xs font-semibold text-slate-400">
                {score.battingTeam}{' '}
                <span className="text-slate-600">vs {score.bowlingTeam}</span>
              </div>
              <div className="flex flex-wrap items-baseline gap-3">
                <span className="text-4xl sm:text-5xl font-extrabold font-mono tabular-nums text-white tracking-tight">
                  {score.runs}/{score.wickets}
                </span>
                <span className="text-lg font-mono tabular-nums text-slate-400">
                  ({score.overs} / {match.totalOvers} ov)
                </span>
              </div>
              {match.resultText ? (
                <p className="text-sm font-semibold text-turf-400">{match.resultText}</p>
              ) : score.target ? (
                <p className="text-xs text-amber-300">
                  Target: <strong>{score.target}</strong> • Need{' '}
                  <strong>{Math.max(0, score.target - score.runs)}</strong> runs from{' '}
                  <strong>{Math.max(0, match.totalOvers * 6 - score.legalBalls)}</strong> balls
                  {score.requiredRunRate !== null && ` (RRR ${score.requiredRunRate})`}
                </p>
              ) : (
                <p className="text-xs text-slate-500">{match.tossText}</p>
              )}
            </div>

            <div className="grid grid-cols-3 gap-3 sm:gap-5 text-center sm:text-right">
              <div>
                <div className="text-[10px] uppercase tracking-wider text-slate-500">CRR</div>
                <div className="text-lg font-mono tabular-nums font-bold text-turf-400">
                  {score.runRate}
                </div>
              </div>
              <div>
                <div className="text-[10px] uppercase tracking-wider text-slate-500">4s / 6s</div>
                <div className="text-lg font-mono tabular-nums font-bold text-slate-200">
                  {score.fours}/{score.sixes}
                </div>
              </div>
              <div>
                <div className="text-[10px] uppercase tracking-wider text-slate-500">Extras</div>
                <div className="text-lg font-mono tabular-nums font-bold text-slate-300">
                  {score.extras?.total || 0}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Active players & previous innings summary */}
        {score && (
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5">
              <span>
                <span className="text-slate-500">Striker: </span>
                <strong className="text-white">{score.striker}*</strong>
              </span>
              <span>
                <span className="text-slate-500">Non-striker: </span>
                <strong className="text-slate-300">{score.nonStriker}</strong>
              </span>
              <span>
                <span className="text-slate-500">Bowler: </span>
                <strong className="text-turf-400">{score.currentBowler}</strong>
              </span>
            </div>
            {match.inningsSummaries?.[0] && match.currentInnings === 2 && (
              <span className="text-slate-400 font-mono">
                1st Inn ({match.inningsSummaries[0].battingShortName}):{' '}
                <strong className="text-slate-200">
                  {match.inningsSummaries[0].runs}/{match.inningsSummaries[0].wickets} (
                  {match.inningsSummaries[0].overs})
                </strong>
              </span>
            )}
          </div>
        )}

        {/* Recent Balls Ribbon */}
        <div className="flex items-center gap-2 pt-1 overflow-x-auto scrollbar-thin">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 shrink-0 mr-1">
            Recent:
          </span>
          {balls.length === 0 ? (
            <span className="text-xs text-slate-500">Waiting for the first delivery...</span>
          ) : (
            balls.slice(-12).map((b) => <BallBadge key={b.seq} badge={b.badge} size="md" />)
          )}
        </div>
      </section>

      {/* Main Split Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left Main Column: Commentary + Scorecard */}
        <div className="lg:col-span-7 xl:col-span-8 space-y-4">
          <div className="flex gap-2" role="tablist" aria-label="Match centre view">
            <button
              type="button"
              role="tab"
              aria-selected={mainTab === 'commentary'}
              onClick={() => setMainTab('commentary')}
              className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold border transition-colors ${
                mainTab === 'commentary'
                  ? 'bg-turf-500/15 border-turf-500/40 text-turf-400'
                  : 'bg-pitch-900 border-pitch-700 text-slate-400 hover:text-white'
              }`}
            >
              <Radio className="w-3.5 h-3.5" />
              Ball-by-Ball Commentary ({balls.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mainTab === 'scorecard'}
              onClick={() => setMainTab('scorecard')}
              className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold border transition-colors ${
                mainTab === 'scorecard'
                  ? 'bg-turf-500/15 border-turf-500/40 text-turf-400'
                  : 'bg-pitch-900 border-pitch-700 text-slate-400 hover:text-white'
              }`}
            >
              <ClipboardList className="w-3.5 h-3.5" />
              Scorecard
            </button>
          </div>

          {mainTab === 'commentary' ? (
            <div className="card-surface divide-y divide-pitch-800/80 max-h-[680px] overflow-y-auto scrollbar-thin">
              {displayBalls.length === 0 ? (
                <div className="p-10 text-center space-y-2">
                  <Radio className="w-6 h-6 mx-auto text-slate-600" />
                  <p className="text-sm font-medium text-slate-300">No deliveries yet</p>
                  <p className="text-xs text-slate-500">
                    Live deliveries stream automatically every 3 seconds when simulation is active.
                  </p>
                </div>
              ) : (
                displayBalls.map((ball) => (
                  <article
                    key={ball.seq}
                    className={`p-4 flex gap-3.5 transition-colors ${
                      ball.isWicket
                        ? 'bg-red-500/5'
                        : ball.isSix
                          ? 'bg-turf-500/5'
                          : ball.isBoundary
                            ? 'bg-sky-500/5'
                            : 'hover:bg-pitch-850/40'
                    }`}
                  >
                    <div className="flex flex-col items-center gap-1 shrink-0 w-12">
                      <span className="font-mono tabular-nums text-xs font-bold text-slate-300">
                        {ball.overLabel}
                      </span>
                      <BallBadge badge={ball.badge} size="md" />
                    </div>
                    <div className="flex-1 min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-white">
                          {ball.bowler}{' '}
                          <span className="text-slate-500 font-normal">to</span> {ball.batter}
                        </span>
                        <span className="font-mono tabular-nums text-[11px] text-slate-400">
                          {ball.cycle > 1 ? `C${ball.cycle} • ` : ''}Inn {ball.innings} •{' '}
                          {ball.scoreAfter?.runs}/{ball.scoreAfter?.wickets} • #{ball.seq}
                        </span>
                      </div>
                      <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                        {ball.commentary ||
                          `${ball.totalRuns} run${ball.totalRuns === 1 ? '' : 's'} scored${
                            ball.isWicket ? ' — WICKET!' : ''
                          }.`}
                      </p>
                      <div className="flex items-center gap-2 pt-0.5 text-[10px] text-slate-500">
                        {ball.commentarySource === 'ai' ? (
                          <span className="inline-flex items-center gap-1 text-turf-400 font-medium">
                            <Sparkles className="w-2.5 h-2.5" />
                            Gemini AI Commentary
                          </span>
                        ) : ball.commentarySource === 'template' ? (
                          <span>Factual Feed Commentary</span>
                        ) : (
                          <span>Generating commentary...</span>
                        )}
                      </div>
                    </div>
                  </article>
                ))
              )}
            </div>
          ) : (
            <ScorecardPanel match={match} />
          )}
        </div>

        {/* Right Interactive Rail: Predictions / Chat / Ask AI / Leaderboard */}
        <div className="lg:col-span-5 xl:col-span-4 space-y-4">
          <div className="grid grid-cols-4 gap-1.5" role="tablist" aria-label="Interactive panels">
            {[
              { key: 'predict', label: 'Predict', icon: Target },
              { key: 'chat', label: 'Chat', icon: MessageSquare },
              { key: 'ai', label: 'Ask AI', icon: Sparkles },
              { key: 'leaderboard', label: 'Ranks', icon: Trophy },
            ].map(({ key, label, icon: Icon }) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={sideTab === key}
                onClick={() => setSideTab(key)}
                className={`flex flex-col items-center gap-1 py-2 px-1 rounded-lg text-[11px] font-semibold border transition-colors ${
                  sideTab === key
                    ? 'bg-turf-500/15 border-turf-500/40 text-turf-400'
                    : 'bg-pitch-900 border-pitch-700 text-slate-400 hover:text-white'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {label}
              </button>
            ))}
          </div>

          {sideTab === 'predict' && (
            <PredictionsPanel
              matchId={matchId}
              match={match}
              lastPredictionEvent={lastPredictionEvent}
              onPredictionSubmitted={fetchLeaderboard}
            />
          )}
          {sideTab === 'chat' && <ChatPanel matchId={matchId} messages={chatMessages} />}
          {sideTab === 'ai' && <AskAiPanel matchId={matchId} />}
          {sideTab === 'leaderboard' && <LeaderboardPanel entries={leaderboard} compact />}
        </div>
      </div>
    </div>
  );
}
