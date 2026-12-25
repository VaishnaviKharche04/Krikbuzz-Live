/**
 * Full-stack HTTP + Native WebSocket contract verification test suite.
 * Exercises unmodified production Express routes, controllers, middleware,
 * cricketSimulator, wsHub race-free replay buffer, auth/RBAC, chat rate limit,
 * fail-safe AI moderation, Ask-the-Match grounding, and 50 concurrent WS clients.
 *
 * Uses an in-memory Mongoose store stub ONLY when no live mongod binary is present.
 * For full MongoDB engine verification, run tests/apiAndIntegration.test.js
 * with TEST_MONGODB_URI or cached mongodb-memory-server binary.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const bcrypt = require('bcryptjs');
const request = require('supertest');
const WebSocket = require('ws');

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'contract-test-secret-key-krikbuzz-live';
process.env.DEMO_SIMULATOR_ENABLED = 'false';
process.env.ADMIN_EMAIL = 'admin-contract@example.com';
process.env.ADMIN_PASSWORD = 'StrongAdminPassword!123';
process.env.ADMIN_NAME = 'Contract Admin';

const { attachInMemoryStore } = require('./inMemoryMongooseMock');
const User = require('../src/models/User');
const Match = require('../src/models/Match');
const Ball = require('../src/models/Ball');
const Prediction = require('../src/models/Prediction');
const ChatMessage = require('../src/models/ChatMessage');

let ballFindHook = null;

attachInMemoryStore(User, {
  uniqueKeys: [['email']],
  extraMethods: {
    toSafeJSON() {
      return {
        id: this._id.toString(),
        _id: this._id.toString(),
        name: this.name,
        email: this.email,
        role: this.role,
        createdAt: this.createdAt,
      };
    },
  },
});
attachInMemoryStore(Match, {
  uniqueKeys: [['matchId']],
  defaultsFn: () => ({
    currentCycle: 1,
    currentInnings: 1,
    innings: [],
    lastSeq: 0,
    recentBalls: [],
    resultText: '',
    cooldownTicks: 0,
    lockOwner: null,
    lockUntil: null,
  }),
});
attachInMemoryStore(Ball, {
  uniqueKeys: [['matchId', 'seq']],
  defaultsFn: () => ({ commentary: '', commentarySource: 'pending' }),
  hooks: {
    async beforeFind(filter) {
      if (ballFindHook) await ballFindHook(filter);
    },
  },
});
attachInMemoryStore(Prediction, {
  uniqueKeys: [['matchId', 'cycle', 'userId', 'innings', 'over']],
  defaultsFn: () => ({ scored: false, actualRuns: null, actualBucket: null, points: 0, scoredAt: null }),
});
attachInMemoryStore(ChatMessage, {
  defaultsFn: () => ({ moderationSource: 'gemini', createdAt: new Date() }),
});

const { createApp } = require('../src/app');
const { seedAdmin, seedMatches } = require('../src/services/seedService');
const { wsHub } = require('../src/websocket/wsHub');
const { simulator } = require('../src/simulator/cricketSimulator');
const geminiService = require('../src/services/geminiService');
const { chatLimiter } = require('../src/middleware/rateLimit');
const { scoreOverPredictions } = require('../src/services/predictionService');

let server;
let baseUrl;
let wsBaseUrl;
let fanToken;
let fan2Token;
let adminToken;

async function openWsClient(matchId, since = null) {
  const params = new URLSearchParams({ matchId });
  if (since !== null) params.set('since', String(since));
  const ws = new WebSocket(`${wsBaseUrl}/ws?${params.toString()}`);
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

async function waitFor(predicate, timeoutMs = 4000, intervalMs = 15) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await predicate()) return true;
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  return false;
}

test.before(async () => {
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
  if (server) await new Promise((resolve) => server.close(resolve));
  geminiService.setCustomProvider(null);
});

test('Schema indexes match production design requirements', () => {
  assert.ok(User.schema.path('email').options.unique);
  assert.ok(Match.schema.path('matchId').options.unique);
  const ballIdx = Ball.schema.indexes();
  assert.ok(ballIdx.some(([keys, opts]) => keys.matchId === 1 && keys.seq === 1 && opts.unique));
  const predIdx = Prediction.schema.indexes();
  assert.ok(
    predIdx.some(
      ([keys, opts]) =>
        keys.matchId === 1 && keys.userId === 1 && keys.innings === 1 && keys.over === 1 && opts.unique
    )
  );
  const chatIdx = ChatMessage.schema.indexes();
  assert.ok(chatIdx.some(([keys]) => keys.matchId === 1 && keys.createdAt === -1));
});

test('Health, auth, bcrypt hashing, role safety, and RBAC', async () => {
  const health = await request(baseUrl).get('/api/health').expect(200);
  assert.equal(health.body.status, 'ok');

  const s1 = await request(baseUrl)
    .post('/api/auth/signup')
    .send({ name: 'Priya', email: 'priya@example.com', password: 'Password123', role: 'admin' })
    .expect(201);
  assert.equal(s1.body.user.role, 'fan');
  fanToken = s1.body.token;

  const stored = await User.findOne({ email: 'priya@example.com' }).select('+passwordHash').lean();
  assert.notEqual(stored.passwordHash, 'Password123');
  assert.ok(await bcrypt.compare('Password123', stored.passwordHash));

  await request(baseUrl)
    .post('/api/auth/signup')
    .send({ name: 'Dup', email: 'priya@example.com', password: 'Password123' })
    .expect(409);

  const s2 = await request(baseUrl)
    .post('/api/auth/signup')
    .send({ name: 'Rohan', email: 'rohan@example.com', password: 'Password456' })
    .expect(201);
  fan2Token = s2.body.token;

  await request(baseUrl)
    .post('/api/auth/login')
    .send({ email: 'priya@example.com', password: 'bad' })
    .expect(401);

  const adm = await request(baseUrl)
    .post('/api/auth/login')
    .send({ email: 'admin-contract@example.com', password: 'StrongAdminPassword!123' })
    .expect(200);
  assert.equal(adm.body.user.role, 'admin');
  adminToken = adm.body.token;

  await request(baseUrl).post('/api/matches/demo/simulate').send({ count: 1 }).expect(401);
  await request(baseUrl)
    .post('/api/matches/demo/simulate')
    .set('Authorization', `Bearer ${fanToken}`)
    .send({ count: 1 })
    .expect(403);
  await request(baseUrl)
    .get('/api/admin/overview')
    .set('Authorization', `Bearer ${adminToken}`)
    .expect(200);
});

test('Predictions locking, duplicate guard, boolean input guard, scoring, and leaderboard', async () => {
  // Reject boolean coercion
  await request(baseUrl)
    .post('/api/matches/demo/predictions')
    .set('Authorization', `Bearer ${fanToken}`)
    .send({ innings: true, over: 1, bucket: '6-10' })
    .expect(400);

  await request(baseUrl)
    .post('/api/matches/demo/predictions')
    .set('Authorization', `Bearer ${fanToken}`)
    .send({ innings: 1, over: 1, bucket: '6-10' })
    .expect(201);
  await request(baseUrl)
    .post('/api/matches/demo/predictions')
    .set('Authorization', `Bearer ${fan2Token}`)
    .send({ innings: 1, over: 1, bucket: '0-5' })
    .expect(201);
  await request(baseUrl)
    .post('/api/matches/demo/predictions')
    .set('Authorization', `Bearer ${fanToken}`)
    .send({ innings: 1, over: 1, bucket: '11+' })
    .expect(409);

  // Admin blocked from fan predictions
  await request(baseUrl)
    .post('/api/matches/demo/predictions')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ innings: 1, over: 2, bucket: '6-10' })
    .expect(403);

  // First ball of Over 1 locks predictions immediately
  await request(baseUrl)
    .post('/api/matches/demo/simulate')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ count: 1, outcome: '1' })
    .expect(200);
  await request(baseUrl)
    .post('/api/matches/demo/predictions')
    .set('Authorization', `Bearer ${fanToken}`)
    .send({ innings: 1, over: 1, bucket: '6-10' })
    .expect(409);

  // Complete Over 1: 1 + wide(1) + 4 + 1 + 0 + 0 + 0 = 7 runs ("6-10")
  for (const outcome of ['wide', '4', '1', '0', '0', '0']) {
    await request(baseUrl)
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ count: 1, outcome })
      .expect(200);
  }

  const ballsRes = await request(baseUrl).get('/api/matches/demo/balls?since=0').expect(200);
  assert.equal(ballsRes.body.balls.length, 7);
  assert.deepEqual(
    ballsRes.body.balls.map((b) => b.seq),
    [1, 2, 3, 4, 5, 6, 7]
  );

  const matchRes = await request(baseUrl).get('/api/matches/demo').expect(200);
  assert.equal(matchRes.body.match.score.overs, '1.0');
  assert.equal(matchRes.body.match.score.runs, 7);

  const ok = await waitFor(
    async () => (await Prediction.countDocuments({ matchId: 'demo', over: 1, scored: true })) === 2
  );
  assert.ok(ok);

  // Duplicate scoring prevented
  const dup = await scoreOverPredictions({ matchId: 'demo', cycle: 1, innings: 1, over: 1 });
  assert.equal(dup.scored, 0);

  const lb = await request(baseUrl).get('/api/matches/demo/leaderboard').expect(200);
  assert.equal(lb.body.leaderboard[0].username, 'Priya');
  assert.equal(lb.body.leaderboard[0].totalPoints, 10);
  assert.equal(lb.body.leaderboard[1].username, 'Rohan');
  assert.equal(lb.body.leaderboard[1].totalPoints, 3);
});

test('Chat rate limit (5/10s), AI moderation 422, and fail-safe 503', async () => {
  chatLimiter.reset();
  geminiService.setCustomProvider(null);
  await request(baseUrl)
    .post('/api/matches/demo/chat')
    .set('Authorization', `Bearer ${fanToken}`)
    .send({ text: 'Hello' })
    .expect(503);

  geminiService.setCustomProvider(() => ({
    async generateContent(prompt) {
      if (prompt.includes('toxic')) {
        return { response: { text: () => '{"allowed":false,"reason":"Abusive"}' } };
      }
      return { response: { text: () => '{"allowed":true,"reason":""}' } };
    },
  }));

  await request(baseUrl)
    .post('/api/matches/demo/chat')
    .set('Authorization', `Bearer ${fanToken}`)
    .send({ text: 'you are toxic' })
    .expect(422);

  chatLimiter.reset();
  for (let i = 1; i <= 5; i += 1) {
    await request(baseUrl)
      .post('/api/matches/demo/chat')
      .set('Authorization', `Bearer ${fanToken}`)
      .send({ text: `Cheer ${i}` })
      .expect(201);
  }
  await request(baseUrl)
    .post('/api/matches/demo/chat')
    .set('Authorization', `Bearer ${fanToken}`)
    .send({ text: 'Cheer 6' })
    .expect(429);

  assert.equal(await ChatMessage.countDocuments({ matchId: 'demo' }), 5);
  geminiService.setCustomProvider(null);
});

test('Ask the Match grounded stats & exact unsupported refusal + async commentary non-blocking', async () => {
  const t0 = Date.now();
  await request(baseUrl)
    .post('/api/matches/demo/simulate')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ count: 1, outcome: '6' })
    .expect(200);
  const elapsed = Date.now() - t0;
  assert.ok(elapsed < 1000, `Simulation broadcast should finish under 1s, took ${elapsed}ms`);

  const sixes = await request(baseUrl)
    .post('/api/matches/demo/ask')
    .send({ question: 'How many sixes have been hit?' })
    .expect(200);
  assert.match(sixes.body.answer, /1 six/i);

  const weather = await request(baseUrl)
    .post('/api/matches/demo/ask')
    .send({ question: 'What is the weather tomorrow?' })
    .expect(200);
  assert.equal(weather.body.answer, "I don't have enough match data to answer that question.");

  // Verify async commentary attached without blocking broadcast
  const commented = await waitFor(async () => {
    const latest = await Ball.findOne({ matchId: 'demo' }).sort({ seq: -1 }).lean();
    return Boolean(latest && latest.commentary && latest.commentarySource !== 'pending');
  }, 2000);
  assert.ok(commented, 'Commentary should populate asynchronously');
});

test('50 simultaneous WebSocket clients + forced mid-replay race condition test', async () => {
  const match = await Match.findOne({ matchId: 'demo' }).lean();
  const baseSeq = match.lastSeq;

  const clients = await Promise.all(
    Array.from({ length: 50 }, () => openWsClient('demo', baseSeq))
  );
  assert.ok(
    await waitFor(
      () => clients.every((c) => c.messages.some((m) => m.type === 'replay_complete')),
      5000
    )
  );

  for (const outcome of ['1', '4', '6']) {
    await simulator.simulateDelivery('demo', { outcome, skipCommentary: true });
  }
  const expected = [baseSeq + 1, baseSeq + 2, baseSeq + 3];

  assert.ok(
    await waitFor(
      () => clients.every((c) => c.messages.filter((m) => m.type === 'ball').length === 3),
      5000
    )
  );
  for (const c of clients) {
    assert.deepEqual(
      c.messages.filter((m) => m.type === 'ball').map((m) => m.seq),
      expected
    );
    c.ws.close();
  }

  // Generate 2 offline balls while disconnected
  const m1 = await simulator.simulateDelivery('demo', { outcome: '0', skipCommentary: true });
  const m2 = await simulator.simulateDelivery('demo', { outcome: '2', skipCommentary: true });

  // FORCE a real race: pause Ball.find inside wsHub replay for 120ms while 2 LIVE balls arrive!
  let releaseReplay;
  let replayStartedResolve;
  const replayStarted = new Promise((r) => {
    replayStartedResolve = r;
  });
  ballFindHook = async () => {
    ballFindHook = null; // only stall once
    replayStartedResolve();
    await new Promise((r) => {
      releaseReplay = r;
    });
  };

  const reconnecting = await openWsClient('demo', baseSeq + 3);
  await replayStarted;

  // Fire live balls DURING active replay query!
  const l1 = await simulator.simulateDelivery('demo', { outcome: '4', skipCommentary: true });
  const l2 = await simulator.simulateDelivery('demo', { outcome: '6', skipCommentary: true });

  // Now release the DB replay query
  releaseReplay();

  const expectedAll = [m1.ball.seq, m2.ball.seq, l1.ball.seq, l2.ball.seq];
  assert.ok(
    await waitFor(
      () =>
        reconnecting.messages.filter((m) => m.type === 'ball').length === expectedAll.length &&
        reconnecting.messages.some((m) => m.type === 'replay_complete'),
      5000
    )
  );
  const actualAll = reconnecting.messages.filter((m) => m.type === 'ball').map((m) => m.seq);
  assert.equal(actualAll.length, expectedAll.length);
  assert.deepEqual(actualAll, expectedAll);
  reconnecting.ws.close();
});

test('CORS allows configured origins preflight and rejects unauthorized origins with 403', async () => {
  const config = require('../src/config/env');
  const prevOrigins = [...config.clientOrigins];
  const prevProd = config.isProduction;
  try {
    config.clientOrigins = ['https://krikbuzz-live.vercel.app'];
    config.isProduction = true;

    const preflight = await request(baseUrl)
      .options('/api/matches/demo/predictions')
      .set('Origin', 'https://krikbuzz-live.vercel.app')
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'Authorization,Content-Type')
      .expect(204);
    assert.equal(
      preflight.headers['access-control-allow-origin'],
      'https://krikbuzz-live.vercel.app'
    );

    const blocked = await request(baseUrl)
      .get('/api/health')
      .set('Origin', 'https://evil.example.com')
      .expect(403);
    assert.match(blocked.body.error, /CORS/i);
  } finally {
    config.clientOrigins = prevOrigins;
    config.isProduction = prevProd;
  }
});
