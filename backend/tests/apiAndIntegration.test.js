const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const bcrypt = require('bcryptjs');
const request = require('supertest');
const WebSocket = require('ws');
const { MongoMemoryServer } = require('mongodb-memory-server');

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-only-jwt-secret-key-for-krikbuzz-live-suite';
process.env.DEMO_SIMULATOR_ENABLED = 'false';
process.env.CHAT_RATE_LIMIT_MAX = '5';
process.env.CHAT_RATE_LIMIT_WINDOW_MS = '10000';
process.env.ADMIN_EMAIL = 'admin-test@example.com';
process.env.ADMIN_PASSWORD = 'StrongAdminPassword!123';
process.env.ADMIN_NAME = 'Test Admin';

const { connectDB, disconnectDB } = require('../src/config/db');
const { createApp } = require('../src/app');
const { seedAdmin, seedMatches } = require('../src/services/seedService');
const { wsHub } = require('../src/websocket/wsHub');
const { simulator } = require('../src/simulator/cricketSimulator');
const geminiService = require('../src/services/geminiService');
const pubsub = require('../src/services/pubsub');
const { chatLimiter } = require('../src/middleware/rateLimit');
const User = require('../src/models/User');
const Match = require('../src/models/Match');
const Ball = require('../src/models/Ball');
const Prediction = require('../src/models/Prediction');
const ChatMessage = require('../src/models/ChatMessage');
const { scoreOverPredictions } = require('../src/services/predictionService');

let mongod;
let server;
let baseUrl;
let wsBaseUrl;
let fanToken;
let fan2Token;
let adminToken;

async function openWsClient(matchId, since = null) {
  const params = new URLSearchParams({ matchId });
  if (since !== null) params.set('since', String(since));
  const url = `${wsBaseUrl}/ws?${params.toString()}`;
  const ws = new WebSocket(url);
  const messages = [];

  ws.on('message', (raw) => {
    try {
      messages.push(JSON.parse(raw.toString()));
    } catch {
      // ignore
    }
  });

  await new Promise((resolve, reject) => {
    ws.once('open', resolve);
    ws.once('error', reject);
  });

  return { ws, messages };
}

async function waitFor(predicate, timeoutMs = 4000, intervalMs = 25) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (predicate()) return true;
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  return false;
}

test.before(async () => {
  if (process.env.TEST_MONGODB_URI) {
    await connectDB(process.env.TEST_MONGODB_URI);
  } else {
    mongod = await MongoMemoryServer.create();
    await connectDB(mongod.getUri());
  }
  await pubsub.init();
  await seedAdmin();
  await seedMatches();

  const app = createApp();
  server = http.createServer(app);
  wsHub.attach(server);

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  baseUrl = `http://127.0.0.1:${port}`;
  wsBaseUrl = `ws://127.0.0.1:${port}`;
});

test.after(async () => {
  await simulator.stop();
  wsHub.close();
  await pubsub.close();
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  await disconnectDB();
  if (mongod) {
    await mongod.stop();
  }
  geminiService.setCustomProvider(null);
});

test('1. Health endpoint strictly returns { status: "ok" }', async () => {
  const res = await request(baseUrl).get('/api/health').expect(200);
  assert.equal(res.body.status, 'ok');
  assert.equal(res.body.db, 'connected');
});

test('2-4. Signup hashes password, forces fan role, blocks duplicates, and Login works', async () => {
  const signupRes = await request(baseUrl)
    .post('/api/auth/signup')
    .send({
      name: 'Priya Fan',
      email: 'priya@example.com',
      password: 'FanPassword123',
      role: 'admin', // attempted privilege escalation must be ignored
    })
    .expect(201);

  assert.ok(signupRes.body.token);
  assert.equal(signupRes.body.user.role, 'fan');
  assert.equal(signupRes.body.user.email, 'priya@example.com');
  assert.equal(signupRes.body.user.passwordHash, undefined);
  fanToken = signupRes.body.token;

  // Verify password is bcrypt hashed in MongoDB (never plaintext)
  const stored = await User.findOne({ email: 'priya@example.com' }).select('+passwordHash').lean();
  assert.ok(stored.passwordHash);
  assert.notEqual(stored.passwordHash, 'FanPassword123');
  assert.ok(await bcrypt.compare('FanPassword123', stored.passwordHash));

  // Duplicate signup rejected with 409
  await request(baseUrl)
    .post('/api/auth/signup')
    .send({ name: 'Priya Dup', email: 'priya@example.com', password: 'FanPassword123' })
    .expect(409);

  // Second fan for leaderboard test
  const fan2Res = await request(baseUrl)
    .post('/api/auth/signup')
    .send({ name: 'Rohan Fan', email: 'rohan@example.com', password: 'FanPassword456' })
    .expect(201);
  fan2Token = fan2Res.body.token;

  // Invalid login -> 401
  await request(baseUrl)
    .post('/api/auth/login')
    .send({ email: 'priya@example.com', password: 'WrongPassword' })
    .expect(401);

  // Valid login -> 200 { token, user }
  const loginRes = await request(baseUrl)
    .post('/api/auth/login')
    .send({ email: 'priya@example.com', password: 'FanPassword123' })
    .expect(200);
  assert.ok(loginRes.body.token);
  assert.equal(loginRes.body.user.name, 'Priya Fan');

  // Seeded admin login
  const adminRes = await request(baseUrl)
    .post('/api/auth/login')
    .send({ email: 'admin-test@example.com', password: 'StrongAdminPassword!123' })
    .expect(200);
  assert.equal(adminRes.body.user.role, 'admin');
  adminToken = adminRes.body.token;
});

test('5-6. JWT auth and RBAC block unauthorized and fan access to admin routes', async () => {
  await request(baseUrl).post('/api/matches/demo/simulate').send({ count: 1 }).expect(401);
  await request(baseUrl)
    .post('/api/matches/demo/simulate')
    .set('Authorization', `Bearer ${fanToken}`)
    .send({ count: 1 })
    .expect(403);
  await request(baseUrl)
    .get('/api/admin/overview')
    .set('Authorization', `Bearer ${fanToken}`)
    .expect(403);

  await request(baseUrl)
    .get('/api/admin/overview')
    .set('Authorization', `Bearer ${adminToken}`)
    .expect(200);
});

test('7-15. Predictions lock/duplicate/scoring, ball persistence, increasing seq, and leaderboard', async () => {
  // Both fans predict Over 1 BEFORE any ball is bowled (allowed!)
  // Over 1 will be 1+4+2+0+0+0 = 7 runs -> actual bucket "6-10"
  await request(baseUrl)
    .post('/api/matches/demo/predictions')
    .set('Authorization', `Bearer ${fanToken}`)
    .send({ innings: 1, over: 1, bucket: '6-10' }) // exact -> 10 pts
    .expect(201);

  await request(baseUrl)
    .post('/api/matches/demo/predictions')
    .set('Authorization', `Bearer ${fan2Token}`)
    .send({ innings: 1, over: 1, bucket: '0-5' }) // adjacent -> 3 pts
    .expect(201);

  // Duplicate prediction rejected -> 409
  await request(baseUrl)
    .post('/api/matches/demo/predictions')
    .set('Authorization', `Bearer ${fanToken}`)
    .send({ innings: 1, over: 1, bucket: '11+' })
    .expect(409);

  // Admin cannot submit fan prediction -> 403
  await request(baseUrl)
    .post('/api/matches/demo/predictions')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ innings: 1, over: 2, bucket: '6-10' })
    .expect(403);

  // Bowl ball 1 of Over 1 (1 run) -> Over 1 locks immediately!
  const sim1 = await request(baseUrl)
    .post('/api/matches/demo/simulate')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ count: 1, outcome: '1' })
    .expect(200);
  assert.equal(sim1.body.balls[0].seq, 1);

  // Late prediction for Over 1 must be locked -> 409
  await request(baseUrl)
    .post('/api/matches/demo/predictions')
    .set('Authorization', `Bearer ${fanToken}`)
    .send({ innings: 1, over: 1, bucket: '6-10' })
    .expect(409);

  // Bowl a wide (NOT legal) and remaining 5 legal deliveries of Over 1
  const outcomes = ['wide', '4', '1', '0', '0', '0']; // wide(1)+4+1 = +6 -> total 7 runs!
  for (const outcome of outcomes) {
    await request(baseUrl)
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ count: 1, outcome })
      .expect(200);
  }

  // Verify balls API & strictly increasing seq
  const ballsRes = await request(baseUrl).get('/api/matches/demo/balls?since=0').expect(200);
  assert.equal(ballsRes.body.balls.length, 7);
  for (let i = 0; i < ballsRes.body.balls.length; i += 1) {
    assert.equal(ballsRes.body.balls[i].seq, i + 1);
  }

  const partialBalls = await request(baseUrl).get('/api/matches/demo/balls?since=3').expect(200);
  assert.deepEqual(
    partialBalls.body.balls.map((b) => b.seq),
    [4, 5, 6, 7]
  );

  // Scoreboard overs after 6 legal balls + 1 wide must be "1.0" with 7 runs
  const matchRes = await request(baseUrl).get('/api/matches/demo').expect(200);
  assert.equal(matchRes.body.match.score.overs, '1.0');
  assert.equal(matchRes.body.match.score.runs, 7);

  // Wait for async prediction scoring after Over 1 completion
  const scoredOk = await waitFor(async () => {
    const c = await Prediction.countDocuments({ matchId: 'demo', over: 1, scored: true });
    return c === 2;
  }, 3000);
  assert.ok(scoredOk, 'Both predictions should be scored after over completion');

  // Trying to score Over 1 again must NOT double-score
  const dupScore = await scoreOverPredictions({ matchId: 'demo', cycle: 1, innings: 1, over: 1 });
  assert.equal(dupScore.scored, 0);

  // Verify Leaderboard
  const lbRes = await request(baseUrl).get('/api/matches/demo/leaderboard').expect(200);
  assert.equal(lbRes.body.leaderboard.length, 2);
  assert.equal(lbRes.body.leaderboard[0].username, 'Priya Fan');
  assert.equal(lbRes.body.leaderboard[0].totalPoints, 10);
  assert.equal(lbRes.body.leaderboard[0].correctPredictions, 1);
  assert.equal(lbRes.body.leaderboard[1].username, 'Rohan Fan');
  assert.equal(lbRes.body.leaderboard[1].totalPoints, 3);
  assert.equal(lbRes.body.leaderboard[1].correctPredictions, 0);
});

test('16-17. Chat rate limiting, AI moderation (422), and fail-safe provider failure (503)', async () => {
  chatLimiter.reset();

  // Unauthenticated rejected -> 401
  await request(baseUrl).post('/api/matches/demo/chat').send({ text: 'Hello!' }).expect(401);

  // Empty & oversized rejected -> 400
  await request(baseUrl)
    .post('/api/matches/demo/chat')
    .set('Authorization', `Bearer ${fanToken}`)
    .send({ text: '   ' })
    .expect(400);
  await request(baseUrl)
    .post('/api/matches/demo/chat')
    .set('Authorization', `Bearer ${fanToken}`)
    .send({ text: 'a'.repeat(301) })
    .expect(400);

  // 1) Provider missing/error -> MUST fail safely with HTTP 503 (never silently allow!)
  geminiService.setCustomProvider(null);
  await request(baseUrl)
    .post('/api/matches/demo/chat')
    .set('Authorization', `Bearer ${fanToken}`)
    .send({ text: 'Great shot!' })
    .expect(503);
  assert.equal(await ChatMessage.countDocuments({ matchId: 'demo' }), 0);

  // 2) Provider throws error -> HTTP 503
  geminiService.setCustomProvider(() => ({
    async generateContent() {
      throw new Error('Upstream Gemini timeout');
    },
  }));
  await request(baseUrl)
    .post('/api/matches/demo/chat')
    .set('Authorization', `Bearer ${fanToken}`)
    .send({ text: 'What a match!' })
    .expect(503);
  assert.equal(await ChatMessage.countDocuments({ matchId: 'demo' }), 0);

  // 3) Provider blocks abusive content -> HTTP 422
  geminiService.setCustomProvider(() => ({
    async generateContent(prompt) {
      if (prompt.includes('terrible loser')) {
        return { response: { text: () => '{"allowed":false,"reason":"Harassment"}' } };
      }
      return { response: { text: () => '{"allowed":true,"reason":""}' } };
    },
  }));

  chatLimiter.reset();
  const blocked = await request(baseUrl)
    .post('/api/matches/demo/chat')
    .set('Authorization', `Bearer ${fanToken}`)
    .send({ text: 'You are a terrible loser!' })
    .expect(422);
  assert.match(blocked.body.error, /blocked/i);

  // Also policy fast-block for severe slurs -> 422
  await request(baseUrl)
    .post('/api/matches/demo/chat')
    .set('Authorization', `Bearer ${fanToken}`)
    .send({ text: 'go fuck yourself' })
    .expect(422);

  // 4) Safe messages pass and persist; 6th message within 10s hits rate limit (429)
  chatLimiter.reset();
  for (let i = 1; i <= 5; i += 1) {
    await request(baseUrl)
      .post('/api/matches/demo/chat')
      .set('Authorization', `Bearer ${fanToken}`)
      .send({ text: `Cheer #${i} for Mumbai!` })
      .expect(201);
  }
  await request(baseUrl)
    .post('/api/matches/demo/chat')
    .set('Authorization', `Bearer ${fanToken}`)
    .send({ text: 'Cheer #6 should be throttled' })
    .expect(429);

  assert.equal(await ChatMessage.countDocuments({ matchId: 'demo' }), 5);
  geminiService.setCustomProvider(null);
});

test('18. Ask the Match answers strictly from stored DB stats and refuses unsupported questions', async () => {
  // Bowl a six in Over 2 so sixes count > 0
  await request(baseUrl)
    .post('/api/matches/demo/simulate')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ count: 1, outcome: '6' })
    .expect(200);

  const sixesRes = await request(baseUrl)
    .post('/api/matches/demo/ask')
    .send({ question: 'How many sixes have been hit?' })
    .expect(200);
  assert.match(sixesRes.body.answer, /1 six/i);

  const rrRes = await request(baseUrl)
    .post('/api/matches/demo/ask')
    .send({ question: 'What is the current run rate?' })
    .expect(200);
  assert.match(rrRes.body.answer, /run rate/i);

  const topRes = await request(baseUrl)
    .post('/api/matches/demo/ask')
    .send({ question: 'Who is the top scorer?' })
    .expect(200);
  assert.match(topRes.body.answer, /top scorer/i);

  const lastOverRes = await request(baseUrl)
    .post('/api/matches/demo/ask')
    .send({ question: 'What happened in the last over?' })
    .expect(200);
  assert.match(lastOverRes.body.answer, /over 2/i);

  // Unsupported external trivia -> exact refusal message
  const unsupportedRes = await request(baseUrl)
    .post('/api/matches/demo/ask')
    .send({ question: 'What is the weather forecast tomorrow?' })
    .expect(200);
  assert.equal(unsupportedRes.body.answer, "I don't have enough match data to answer that question.");
});

test('19-20. Sequence continuity across cycle reset & reconcileLastSeq, plus distributed lease guard', async () => {
  const beforeMatch = await Match.findOne({ matchId: 'demo' }).lean();
  const prevSeq = beforeMatch.lastSeq;
  assert.ok(prevSeq >= 8);

  // Simulate crash where Match.lastSeq lagged behind Ball collection
  await Match.updateOne({ matchId: 'demo' }, { $set: { lastSeq: prevSeq - 2 } });
  const reconciled = await simulator.reconcileLastSeq('demo');
  assert.equal(reconciled, prevSeq);

  // Start a fresh cycle: seq MUST NOT restart at 0
  await request(baseUrl)
    .post('/api/matches/demo/simulate')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ action: 'new_cycle' })
    .expect(200);

  const afterCycle = await request(baseUrl)
    .post('/api/matches/demo/simulate')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ count: 1, outcome: '4' })
    .expect(200);
  assert.equal(afterCycle.body.balls[0].seq, prevSeq + 1);

  // Verify distributed lease blocks a competing simulator instance
  const now = new Date();
  await Match.updateOne(
    { matchId: 'demo' },
    { $set: { lockOwner: 'other-instance-1', lockUntil: new Date(now.getTime() + 60000) } }
  );
  const acquired = await simulator._acquireDemoLease('demo');
  assert.equal(acquired, false);
  await Match.updateOne({ matchId: 'demo' }, { $set: { lockOwner: null, lockUntil: null } });
});

test('WS Replay & 50-client simultaneous broadcast test', async () => {
  const startMatch = await Match.findOne({ matchId: 'demo' }).lean();
  const startSeq = startMatch.lastSeq;

  // 1) Connect 50 simultaneous WebSocket clients at current watermark
  const clients = await Promise.all(
    Array.from({ length: 50 }, () => openWsClient('demo', startSeq))
  );

  // Wait for all 50 clients to finish initial replay handshake
  const allReady = await waitFor(
    () => clients.every((c) => c.messages.some((m) => m.type === 'replay_complete')),
    5000
  );
  assert.ok(allReady, 'All 50 WebSocket clients must finish handshake');

  // 2) Broadcast 3 live deliveries and verify ALL 50 clients receive all 3 in order
  for (const outcome of ['1', '4', '6']) {
    await simulator.simulateDelivery('demo', { outcome, skipCommentary: true });
  }
  const expectedLiveSeqs = [startSeq + 1, startSeq + 2, startSeq + 3];

  const allReceived = await waitFor(
    () =>
      clients.every(
        (c) => c.messages.filter((m) => m.type === 'ball').length === expectedLiveSeqs.length
      ),
    5000
  );
  assert.ok(allReceived, 'All 50 clients must receive every broadcast delivery');

  for (const c of clients) {
    const seqs = c.messages.filter((m) => m.type === 'ball').map((m) => m.seq);
    assert.deepEqual(seqs, expectedLiveSeqs);
    c.ws.close();
  }

  // 3) Reconnect replay test with CONCURRENT live delivery (race-free buffer check)
  const missedBeforeReconnect = [];
  for (const outcome of ['0', '2', '4']) {
    const res = await simulator.simulateDelivery('demo', { outcome, skipCommentary: true });
    missedBeforeReconnect.push(res.ball.seq);
  }

  // Reconnect asking for everything since `startSeq + 3` while immediately firing 2 more live balls
  const reconnectingPromise = openWsClient('demo', startSeq + 3);
  const liveConcurrent1 = simulator.simulateDelivery('demo', { outcome: '6', skipCommentary: true });
  const liveConcurrent2 = simulator.simulateDelivery('demo', { outcome: '1', skipCommentary: true });
  const [reconnected, c1, c2] = await Promise.all([
    reconnectingPromise,
    liveConcurrent1,
    liveConcurrent2,
  ]);

  const expectedReplayAndLive = [
    ...missedBeforeReconnect,
    c1.ball.seq,
    c2.ball.seq,
  ].sort((a, b) => a - b);

  const catchupOk = await waitFor(
    () =>
      reconnected.messages.filter((m) => m.type === 'ball').length >=
        expectedReplayAndLive.length &&
      reconnected.messages.some((m) => m.type === 'replay_complete'),
    5000
  );
  assert.ok(catchupOk, 'Reconnecting client must receive every missed + concurrent live ball');

  const receivedSeqs = reconnected.messages.filter((m) => m.type === 'ball').map((m) => m.seq);
  assert.deepEqual(receivedSeqs, expectedReplayAndLive);
  assert.equal(new Set(receivedSeqs).size, receivedSeqs.length, 'No duplicate balls permitted');

  reconnected.ws.close();

  // Confirm DB contains exact unbroken sequence from 1..final
  const finalCount = await Ball.countDocuments({ matchId: 'demo' });
  const maxBall = await Ball.findOne({ matchId: 'demo' }).sort({ seq: -1 }).lean();
  assert.equal(finalCount, maxBall.seq, 'Zero gaps or duplicates in MongoDB Ball sequences');
});
