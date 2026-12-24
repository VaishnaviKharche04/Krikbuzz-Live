import { useCallback, useEffect, useRef, useState } from 'react';
import { buildWsUrl } from '../lib/api';

/**
 * Reliable, race-free WebSocket client hook for a live match.
 * - Waits until `ready` is true (initial HTTP hydration done) so `initialLastSeq`
 *   matches the exact balls already in state.
 * - Reconnects with `?matchId=<id>&since=<lastSeq>` using exponential backoff.
 * - Deduplicates incoming ball messages by sequence number.
 * - Listens to browser online/offline events for instant recovery.
 */
export function useMatchSocket(matchId, initialLastSeq = 0, ready = true, handlers = {}) {
  const [status, setStatus] = useState('connecting');
  const [lastSeq, setLastSeq] = useState(initialLastSeq);
  const [replayedCount, setReplayedCount] = useState(0);
  const [reconnectAttempt, setReconnectAttempt] = useState(0);

  const lastSeqRef = useRef(initialLastSeq);
  const seenSeqsRef = useRef(new Set());
  const wsRef = useRef(null);
  const reconnectTimerRef = useRef(null);
  const attemptRef = useRef(0);
  const unmountedRef = useRef(false);
  const handlersRef = useRef(handlers);

  handlersRef.current = handlers;

  const markSeqSeen = useCallback((seq) => {
    if (!Number.isInteger(seq)) return false;
    if (seenSeqsRef.current.has(seq)) return false;
    seenSeqsRef.current.add(seq);
    if (seq > lastSeqRef.current) {
      lastSeqRef.current = seq;
      setLastSeq(seq);
    }
    return true;
  }, []);

  // Reset tracking when switching match
  useEffect(() => {
    lastSeqRef.current = 0;
    seenSeqsRef.current = new Set();
    setLastSeq(0);
    setReplayedCount(0);
  }, [matchId]);

  useEffect(() => {
    if (!matchId || !ready) return undefined;

    // Seed watermark from initial HTTP load once when becoming ready
    if (initialLastSeq > lastSeqRef.current) {
      lastSeqRef.current = initialLastSeq;
      setLastSeq(initialLastSeq);
    }

    unmountedRef.current = false;

    const clearReconnectTimer = () => {
      if (reconnectTimerRef.current) {
        clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
    };

    const connect = (isRetry = false) => {
      if (unmountedRef.current) return;
      clearReconnectTimer();

      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        setStatus('offline');
        return;
      }

      setStatus(isRetry ? 'reconnecting' : 'connecting');
      const since = lastSeqRef.current >= 0 ? lastSeqRef.current : 0;
      const ws = new WebSocket(buildWsUrl(matchId, since));
      wsRef.current = ws;

      ws.onopen = () => {
        if (unmountedRef.current || wsRef.current !== ws) {
          ws.close();
          return;
        }
        attemptRef.current = 0;
        setReconnectAttempt(0);
        setStatus('replaying');
      };

      ws.onmessage = (event) => {
        if (unmountedRef.current || wsRef.current !== ws) return;
        let msg;
        try {
          msg = JSON.parse(event.data);
        } catch {
          return;
        }

        const cb = handlersRef.current;

        if (msg.type === 'snapshot') {
          cb.onSnapshot?.(msg);
          return;
        }

        if (msg.type === 'ball') {
          // Strict client-side duplicate protection
          if (!markSeqSeen(msg.seq)) return;
          if (msg.replayed) {
            setReplayedCount((c) => c + 1);
          }
          cb.onBall?.(msg);
          return;
        }

        if (msg.type === 'replay_complete') {
          if (Number.isInteger(msg.lastSeq) && msg.lastSeq > lastSeqRef.current) {
            lastSeqRef.current = msg.lastSeq;
            setLastSeq(msg.lastSeq);
          }
          setStatus('live');
          cb.onReplayComplete?.(msg);
          return;
        }

        if (msg.type === 'commentary') {
          cb.onCommentary?.(msg);
          return;
        }

        if (msg.type === 'chat') {
          cb.onChat?.(msg);
          return;
        }

        if (msg.type === 'prediction_scored') {
          cb.onPredictionScored?.(msg);
          return;
        }

        if (msg.type === 'leaderboard') {
          cb.onLeaderboard?.(msg);
          return;
        }

        if (msg.type === 'match_update') {
          cb.onMatchUpdate?.(msg);
        }
      };

      ws.onerror = () => {
        // Close handler manages reconnect
      };

      ws.onclose = () => {
        if (unmountedRef.current || wsRef.current !== ws) return;
        wsRef.current = null;
        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
          setStatus('offline');
          return;
        }
        attemptRef.current += 1;
        setReconnectAttempt(attemptRef.current);
        setStatus('reconnecting');
        const delayMs = Math.min(15000, 1000 * Math.pow(2, Math.min(attemptRef.current - 1, 4)));
        reconnectTimerRef.current = setTimeout(() => connect(true), delayMs);
      };
    };

    const handleOnline = () => {
      if (!unmountedRef.current && !wsRef.current) {
        connect(true);
      }
    };
    const handleOffline = () => {
      clearReconnectTimer();
      setStatus('offline');
      if (wsRef.current) {
        const current = wsRef.current;
        wsRef.current = null;
        current.close();
      }
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    connect(false);

    return () => {
      unmountedRef.current = true;
      clearReconnectTimer();
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      if (wsRef.current) {
        const current = wsRef.current;
        wsRef.current = null;
        current.close();
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [matchId, ready, markSeqSeen]);

  const manualReconnect = useCallback(() => {
    if (wsRef.current) {
      wsRef.current.close();
    }
  }, []);

  return {
    status,
    lastSeq,
    replayedCount,
    reconnectAttempt,
    markSeqSeen,
    manualReconnect,
  };
}
