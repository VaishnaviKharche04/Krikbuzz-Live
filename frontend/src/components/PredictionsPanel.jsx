import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Lock, CheckCircle2, Target, AlertCircle, Loader2 } from 'lucide-react';
import api, { extractApiError } from '../lib/api';
import { useAuth } from '../context/AuthContext';

const BUCKETS = [
  { value: '0-5', label: '0–5 runs', hint: 'Quiet over' },
  { value: '6-10', label: '6–10 runs', hint: 'Steady over' },
  { value: '11+', label: '11+ runs', hint: 'Big over' },
];

export default function PredictionsPanel({
  matchId,
  match,
  lastPredictionEvent,
  onPredictionSubmitted,
}) {
  const { isAuthenticated, isFan } = useAuth();
  const currentInnings = match?.currentInnings || 1;
  const startedOver = match?.score?.startedOver || 0;
  const totalOvers = match?.totalOvers || 20;

  // Next open over in the current innings
  const nextOpenOver = useMemo(() => {
    const candidate = startedOver + 1;
    return Math.min(candidate, totalOvers);
  }, [startedOver, totalOvers]);

  const [innings, setInnings] = useState(currentInnings);
  const [over, setOver] = useState(nextOpenOver);
  const [bucket, setBucket] = useState('6-10');
  const [myPredictions, setMyPredictions] = useState([]);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState(null);

  // Sync default target over forward when the previous over starts
  useEffect(() => {
    setInnings((prevInn) => (prevInn < currentInnings ? currentInnings : prevInn));
    setOver((prevOver) => {
      if (innings === currentInnings && prevOver <= startedOver) {
        return Math.min(startedOver + 1, totalOvers);
      }
      return prevOver;
    });
  }, [currentInnings, startedOver, totalOvers, innings]);

  const fetchMyPredictions = async () => {
    if (!isAuthenticated) {
      setMyPredictions([]);
      return;
    }
    setLoading(true);
    try {
      const { data } = await api.get(`/api/matches/${matchId}/predictions/me`);
      setMyPredictions(data.predictions || []);
    } catch {
      // ignore silently
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchMyPredictions();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [matchId, isAuthenticated, lastPredictionEvent]);

  const isSelectedOverLocked =
    match?.status === 'completed' ||
    innings < currentInnings ||
    (innings === currentInnings && over <= startedOver);

  const alreadyPredicted = myPredictions.some(
    (p) =>
      p.cycle === match?.currentCycle &&
      p.innings === Number(innings) &&
      p.over === Number(over)
  );

  const handleSubmit = async (e) => {
    e.preventDefault();
    setFeedback(null);
    setSubmitting(true);
    try {
      await api.post(`/api/matches/${matchId}/predictions`, {
        innings: Number(innings),
        over: Number(over),
        bucket,
      });
      setFeedback({
        type: 'success',
        text: `Prediction locked in: Innings ${innings}, Over ${over} → ${bucket} runs.`,
      });
      await fetchMyPredictions();
      onPredictionSubmitted?.();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: extractApiError(err, 'Could not submit prediction.'),
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="card-surface p-4 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Target className="w-4 h-4 text-turf-400" />
            <h3 className="text-sm font-bold text-white">Predict Over Runs</h3>
          </div>
          <span className="text-[11px] text-slate-400">
            Exact: <strong className="text-turf-400">10 pts</strong> • Adjacent:{' '}
            <strong className="text-amber-300">3 pts</strong>
          </span>
        </div>

        {!isAuthenticated ? (
          <div className="rounded-lg bg-pitch-850 border border-pitch-700 p-4 text-center space-y-2.5">
            <p className="text-xs text-slate-300">
              Sign in as a fan to predict upcoming overs and climb the leaderboard.
            </p>
            <div className="flex justify-center gap-2">
              <Link to="/login" className="btn-primary !px-3.5 !py-1.5 text-xs">
                Login
              </Link>
              <Link to="/signup" className="btn-secondary !px-3.5 !py-1.5 text-xs">
                Create account
              </Link>
            </div>
          </div>
        ) : !isFan ? (
          <div className="rounded-lg bg-amber-500/10 border border-amber-500/30 p-3 text-xs text-amber-200 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              Predictions are restricted to fan accounts. Sign in with a fan account to place
              over predictions.
            </span>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="pred-innings" className="block text-[11px] text-slate-400 mb-1">
                  Innings
                </label>
                <select
                  id="pred-innings"
                  value={innings}
                  onChange={(e) => setInnings(Number(e.target.value))}
                  className="input-field !py-2 text-xs"
                >
                  <option value={1} disabled={currentInnings > 1}>
                    Innings 1 {currentInnings > 1 ? '(Closed)' : ''}
                  </option>
                  <option value={2}>Innings 2</option>
                </select>
              </div>
              <div>
                <label htmlFor="pred-over" className="block text-[11px] text-slate-400 mb-1">
                  Over (1–{totalOvers})
                </label>
                <input
                  id="pred-over"
                  type="number"
                  min={1}
                  max={totalOvers}
                  value={over}
                  onChange={(e) => setOver(Number(e.target.value))}
                  className="input-field !py-2 text-xs font-mono"
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Runs bucket">
              {BUCKETS.map((b) => {
                const active = bucket === b.value;
                return (
                  <button
                    key={b.value}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => setBucket(b.value)}
                    className={`rounded-lg border p-2.5 text-center transition-all ${
                      active
                        ? 'bg-turf-500/20 border-turf-500 text-turf-400'
                        : 'bg-pitch-850 border-pitch-700 text-slate-300 hover:border-pitch-600'
                    }`}
                  >
                    <div className="text-xs font-bold font-mono">{b.label}</div>
                    <div className="text-[10px] text-slate-400 mt-0.5">{b.hint}</div>
                  </button>
                );
              })}
            </div>

            {isSelectedOverLocked && (
              <p className="text-[11px] text-amber-300 flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 shrink-0" />
                Over {over} has already started — pick Over {Math.min(startedOver + 1, totalOvers)} or later.
              </p>
            )}
            {!isSelectedOverLocked && alreadyPredicted && (
              <p className="text-[11px] text-sky-300 flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                You already predicted Innings {innings}, Over {over}.
              </p>
            )}

            {feedback && (
              <div
                role="alert"
                className={`rounded-lg border px-3 py-2 text-xs ${
                  feedback.type === 'success'
                    ? 'bg-turf-500/10 border-turf-500/40 text-turf-400'
                    : 'bg-red-500/10 border-red-500/40 text-red-300'
                }`}
              >
                {feedback.text}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting || isSelectedOverLocked || alreadyPredicted}
              className="btn-primary w-full !py-2 text-xs"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  Submitting...
                </>
              ) : (
                'Submit Prediction'
              )}
            </button>
          </form>
        )}
      </div>

      {/* My Predictions History */}
      {isAuthenticated && (
        <div className="card-surface p-4 space-y-3">
          <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400">
            My Predictions ({myPredictions.length})
          </h4>
          {loading ? (
            <p className="text-xs text-slate-500">Loading predictions...</p>
          ) : myPredictions.length === 0 ? (
            <p className="text-xs text-slate-500">No predictions placed for this match yet.</p>
          ) : (
            <div className="space-y-2 max-h-60 overflow-y-auto scrollbar-thin pr-1">
              {myPredictions.map((p) => (
                <div
                  key={p._id || p.id}
                  className="flex items-center justify-between gap-2 rounded-lg bg-pitch-850 border border-pitch-700/70 px-3 py-2 text-xs"
                >
                  <div>
                    <div className="font-semibold text-slate-200">
                      Inn {p.innings} • Over {p.over}{' '}
                      <span className="font-mono text-turf-400">{p.bucket}</span>
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {p.scored
                        ? `Actual: ${p.actualRuns} runs (${p.actualBucket})`
                        : 'Pending over completion'}
                    </div>
                  </div>
                  <span
                    className={`font-mono font-bold px-2 py-0.5 rounded-full text-[11px] ${
                      !p.scored
                        ? 'bg-pitch-800 text-slate-400'
                        : p.points === 10
                          ? 'bg-turf-500/20 text-turf-400'
                          : p.points === 3
                            ? 'bg-amber-500/20 text-amber-300'
                            : 'bg-red-500/15 text-red-400'
                    }`}
                  >
                    {p.scored ? `+${p.points}` : 'WAIT'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
