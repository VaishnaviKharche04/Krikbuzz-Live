const { WebSocketServer, WebSocket } = require('ws');
const Ball = require('../models/Ball');
const Match = require('../models/Match');
const pubsub = require('../services/pubsub');
const { buildScoreSummary } = require('../utils/cricket');
const { normalizeMatchId, isValidMatchId } = require('../utils/sanitize');

function formatBallMessage(ball, { replayed = false, match = null } = {}) {
  return {
    type: 'ball',
    seq: ball.seq,
    matchId: ball.matchId,
    cycle: ball.cycle,
    innings: ball.innings,
    over: ball.over,
    ballInOver: ball.ballInOver,
    overLabel: ball.overLabel,
    batter: ball.batter,
    nonStriker: ball.nonStriker,
    bowler: ball.bowler,
    runs: ball.runs,
    extras: ball.extras,
    totalRuns: ball.totalRuns,
    isLegal: ball.isLegal,
    isBoundary: ball.isBoundary,
    isSix: ball.isSix,
    isWicket: ball.isWicket,
    wicket: ball.wicket,
    badge: ball.badge,
    shotType: ball.shotType,
    commentary: ball.commentary,
    commentarySource: ball.commentarySource,
    scoreAfter: ball.scoreAfter,
    timestamp: ball.timestamp,
    replayed,
    ball,
    ...(match ? { match } : {}),
  };
}

class MatchWebSocketHub {
  constructor() {
    this.wss = null;
    this.rooms = new Map(); // matchId -> Set<ClientState>
    this.heartbeatTimer = null;
    this.boundOnMatchEvent = (matchId, payload) => this._deliverToRoom(matchId, payload);
  }

  attach(httpServer) {
    this.wss = new WebSocketServer({
      noServer: true,
      maxPayload: 64 * 1024,
    });

    httpServer.on('upgrade', (request, socket, head) => {
      let url;
      try {
        url = new URL(request.url, `http://${request.headers.host || 'localhost'}`);
      } catch {
        socket.write('HTTP/1.1 400 Bad Request\r\n\r\n');
        socket.destroy();
        return;
      }

      if (url.pathname !== '/ws') {
        socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
        socket.destroy();
        return;
      }

      const matchId = normalizeMatchId(url.searchParams.get('matchId') || 'demo');
      if (!isValidMatchId(matchId)) {
        socket.write('HTTP/1.1 400 Bad Request\r\n\r\n');
        socket.destroy();
        return;
      }

      const rawSince = url.searchParams.get('since');
      let hasSince = false;
      let sinceSeq = 0;
      if (rawSince !== null && rawSince !== '') {
        const parsed = Number.parseInt(rawSince, 10);
        if (Number.isInteger(parsed) && parsed >= 0) {
          hasSince = true;
          sinceSeq = parsed;
        }
      }

      this.wss.handleUpgrade(request, socket, head, (ws) => {
        this._handleConnection(ws, { matchId, hasSince, sinceSeq });
      });
    });

    pubsub.on('match_event', this.boundOnMatchEvent);

    // Heartbeat keeps proxy/Render connections alive and prunes dead sockets
    this.heartbeatTimer = setInterval(() => {
      if (!this.wss) return;
      for (const clientSet of this.rooms.values()) {
        for (const client of clientSet) {
          if (!client.isAlive) {
            client.ws.terminate();
            this._removeClient(client);
            continue;
          }
          client.isAlive = false;
          if (client.ws.readyState === WebSocket.OPEN) {
            client.ws.ping();
          }
        }
      }
    }, 25000);
    if (this.heartbeatTimer.unref) this.heartbeatTimer.unref();
  }

  _send(client, payload) {
    if (client.ws.readyState !== WebSocket.OPEN) return false;
    try {
      client.ws.send(JSON.stringify(payload));
      return true;
    } catch {
      return false;
    }
  }

  _addClient(client) {
    if (!this.rooms.has(client.matchId)) {
      this.rooms.set(client.matchId, new Set());
    }
    this.rooms.get(client.matchId).add(client);
  }

  _removeClient(client) {
    const room = this.rooms.get(client.matchId);
    if (!room) return;
    room.delete(client);
    if (room.size === 0) {
      this.rooms.delete(client.matchId);
    }
  }

  /**
   * Race-free connection lifecycle:
   * 1. Synchronously register the client in phase='replaying' BEFORE any await.
   * 2. While MongoDB replay runs, every live event is queued in client.buffer.
   * 3. Replay DB balls strictly ascending by seq, tracking client.lastSentSeq.
   * 4. Synchronously drain buffered balls (sorted by seq, skipping <= lastSentSeq),
   *    flush non-ball events, and flip phase='live' with zero awaits in between.
   */
  async _handleConnection(ws, { matchId, hasSince, sinceSeq }) {
    const client = {
      ws,
      matchId,
      phase: 'replaying',
      buffer: [],
      lastSentSeq: hasSince ? sinceSeq : -1,
      isAlive: true,
    };

    // Step 1: Register synchronously before any async I/O
    this._addClient(client);

    ws.on('pong', () => {
      client.isAlive = true;
    });

    ws.on('close', () => {
      this._removeClient(client);
    });

    ws.on('error', () => {
      this._removeClient(client);
    });

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString());
        if (msg && msg.type === 'ping') {
          this._send(client, { type: 'pong', ts: Date.now() });
        }
      } catch {
        // Ignore non-JSON control frames
      }
    });

    try {
      const match = await Match.findOne({ matchId }).lean();
      if (!match) {
        this._send(client, { type: 'error', message: `Match "${matchId}" not found.` });
        ws.close(1008, 'Match not found');
        this._removeClient(client);
        return;
      }

      if (ws.readyState !== WebSocket.OPEN) {
        this._removeClient(client);
        return;
      }

      // Send match snapshot metadata
      this._send(client, {
        type: 'snapshot',
        matchId,
        lastSeq: match.lastSeq,
        match: buildScoreSummary(match),
      });

      if (hasSince) {
        // Step 3: Fetch missed balls strictly in ascending seq order
        const missedBalls = await Ball.find({
          matchId,
          seq: { $gt: sinceSeq },
        })
          .sort({ seq: 1 })
          .lean();

        if (ws.readyState !== WebSocket.OPEN) {
          this._removeClient(client);
          return;
        }

        for (const ball of missedBalls) {
          if (ball.seq > client.lastSentSeq) {
            this._send(client, formatBallMessage(ball, { replayed: true }));
            client.lastSentSeq = ball.seq;
          }
        }
      } else {
        // No explicit `since`: align watermark with snapshot so live starts cleanly
        client.lastSentSeq = Math.max(client.lastSentSeq, match.lastSeq);
      }

      // Step 4: Synchronously drain buffered live events and switch to live phase
      // (no `await` between buffer drain and `phase = 'live'` guarantees strict ordering)
      const bufferedBalls = [];
      const bufferedOthers = [];
      for (const evt of client.buffer) {
        if (evt && evt.type === 'ball') bufferedBalls.push(evt);
        else bufferedOthers.push(evt);
      }
      bufferedBalls.sort((a, b) => a.seq - b.seq);

      for (const ballEvt of bufferedBalls) {
        if (ballEvt.seq > client.lastSentSeq) {
          this._send(client, ballEvt);
          client.lastSentSeq = ballEvt.seq;
        }
      }
      for (const otherEvt of bufferedOthers) {
        this._send(client, otherEvt);
      }

      client.buffer = [];
      client.phase = 'live';

      if (hasSince) {
        this._send(client, {
          type: 'replay_complete',
          matchId,
          lastSeq: client.lastSentSeq,
        });
      }
    } catch (err) {
      console.error('[ws] Replay error:', err.message);
      this._send(client, { type: 'error', message: 'Failed to synchronize match stream.' });
      client.phase = 'live';
      client.buffer = [];
    }
  }

  _deliverToRoom(matchId, payload) {
    const room = this.rooms.get(matchId);
    if (!room || room.size === 0) return;

    for (const client of room) {
      if (client.ws.readyState !== WebSocket.OPEN) {
        this._removeClient(client);
        continue;
      }

      if (client.phase === 'replaying') {
        // Bounded safety cap to prevent unbounded memory on stalled sockets
        if (client.buffer.length < 2000) {
          client.buffer.push(payload);
        }
        continue;
      }

      if (payload && payload.type === 'ball') {
        if (payload.seq <= client.lastSentSeq) {
          continue; // Never emit duplicate or out-of-order ball
        }
        if (this._send(client, payload)) {
          client.lastSentSeq = payload.seq;
        }
      } else {
        this._send(client, payload);
      }
    }
  }

  broadcastBall(matchId, ball, matchSummary = null) {
    const payload = formatBallMessage(ball, { replayed: false, match: matchSummary });
    pubsub.publish(matchId, payload);
  }

  broadcastEvent(matchId, payload) {
    pubsub.publish(matchId, payload);
  }

  getConnectedStats() {
    let totalClients = 0;
    const byMatch = {};
    for (const [matchId, set] of this.rooms.entries()) {
      byMatch[matchId] = set.size;
      totalClients += set.size;
    }
    return { totalClients, byMatch };
  }

  close() {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    pubsub.off('match_event', this.boundOnMatchEvent);
    if (this.wss) {
      for (const clientSet of this.rooms.values()) {
        for (const client of clientSet) {
          client.ws.terminate();
        }
      }
      this.rooms.clear();
      this.wss.close();
      this.wss = null;
    }
  }
}

module.exports = { MatchWebSocketHub, formatBallMessage, wsHub: new MatchWebSocketHub() };
