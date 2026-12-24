# Krikbuzz Live — System Architecture

## 1. High-Level System Architecture

```mermaid
flowchart LR
  Browser["React + Vite Client (Vercel)"]
  REST["Express REST API (Render)"]
  WS["WebSocket Hub /ws (Render)"]
  Sim["Demo Match Simulator (Lease-locked)"]
  DB[("MongoDB Atlas")]
  Bus["Pub/Sub Bus (In-Memory / optional Redis)"]
  AI["Google Gemini API"]

  Browser -->|HTTPS /api/*| REST
  Browser <-->|WSS /ws?matchId=demo&since=seq| WS
  REST --> DB
  Sim -->|Persist Ball & Score| DB
  Sim -->|Publish Ball Event| Bus
  Bus --> WS
  Sim -.->|Async Commentary| AI
  REST -->|Moderation & Ask-the-Match| AI
```

The backend runs as a **single persistent Node.js web service** (never a serverless function) so it can maintain long-lived WebSocket connections and run the continuous demo cricket simulator independent of connected browsers.

---

## 2. Database Design & Indexes

All durable application state lives in MongoDB via Mongoose:

| Collection | Key Fields | Indexes |
| --- | --- | --- |
| `users` | `name`, `email`, `passwordHash` (`select: false`), `role` (`fan` / `admin`) | `email` (unique) |
| `matches` | `matchId`, `status`, `currentCycle`, `currentInnings`, `innings[]`, `lastSeq`, `recentBalls[]`, `lockOwner`, `lockUntil` | `matchId` (unique), `(isDemo, status)` |
| `balls` | `matchId`, `cycle`, `seq`, `innings`, `over`, `ballInOver`, `legalBallsAfter`, `overLabel`, `runs`, `extras`, `totalRuns`, `isLegal`, `isWicket`, `commentary`, `commentarySource`, `scoreAfter`, `timestamp` | `(matchId, seq)` (unique), `(matchId, cycle, innings, over)`, `(matchId, timestamp desc)` |
| `predictions` | `matchId`, `cycle`, `userId`, `userName`, `innings`, `over`, `bucket`, `scored`, `actualRuns`, `actualBucket`, `points`, `scoredAt` | `(matchId, cycle, userId, innings, over)` (unique), `(matchId, cycle, innings, over, scored)`, `(matchId, scored)`, `(userId, createdAt desc)` |
| `chatmessages` | `matchId`, `userId`, `userName`, `userRole`, `text`, `moderationSource`, `createdAt` | `(matchId, createdAt desc)`, `(userId, createdAt desc)` |

### Monotonic Sequence Integrity

- Every delivery persists its `Ball` document **before** WebSocket broadcast.
- `Ball` enforces a unique compound index `{ matchId: 1, seq: 1 }`.
- On server startup (and new cycle resets), `simulator.reconcileLastSeq(matchId)` reconciles `Match.lastSeq` against `max(Ball.seq)` so a crash between `Ball.create` and `Match.save` can never reset or collide sequences.
- When a `demo` match finishes innings 2, it starts `currentCycle + 1` while continuing `lastSeq` monotonically (`245 → 246 → ...`).

---

## 3. Cricket Scoring Logic

All scoring lives in pure functions inside `backend/src/utils/cricket.js`:

- `legalBalls` increments **only** on legal deliveries (dot, 1–6, wicket, bye, leg-bye).
- Wides and no-balls do **not** increment `legalBalls` (and wides do not increment batter `balls` faced).
- Overs are formatted strictly via `formatOvers(legalBalls) = "${Math.floor(legalBalls / 6)}.${legalBalls % 6}"`, preventing floating-point artifacts like `4.6`.
- `runRate = (runs * 6) / legalBalls` (returns `0` when `legalBalls === 0`).
- Human-facing `over` numbers are 1-indexed (`1..20`), aligning directly with prediction submissions (`{ innings: 1, over: 5, bucket: "6-10" }`), while `overLabel` displays standard cricket notation (`0.1..0.6`, `1.1..1.6`).

---

## 4. Race-Free WebSocket Reconnect & Replay

```mermaid
sequenceDiagram
  participant C as Client
  participant H as wsHub
  participant DB as MongoDB
  participant S as Simulator / PubSub

  C->>H: Connect /ws?matchId=demo&since=42
  Note over H: Sync register client (phase='replaying', buffer=[], lastSentSeq=42)
  H->>DB: Query Ball where matchId='demo' and seq > 42 sort seq asc
  S-->>H: Live ball seq=45 arrives during DB query
  H->>H: Client is 'replaying' -> append seq=45 to client.buffer
  DB-->>H: Returns seq 43, 44
  H-->>C: Send seq=43 (replayed), seq=44 (replayed), lastSentSeq=44
  Note over H: Synchronous drain (no await): sort buffer, skip <= lastSentSeq
  H-->>C: Send seq=45 (live), lastSentSeq=45
  H-->>C: Send replay_complete (lastSeq=45)
  Note over H: Flip phase='live', clear buffer
  S-->>H: Live ball seq=46
  H-->>C: Send seq=46 (live)
```

Key guarantees:
1. **No lost deliveries:** Client enters `phase = 'replaying'` synchronously before any `await`.
2. **No overtaken replay:** Live events arriving mid-replay sit inside `client.buffer`.
3. **No duplicates:** Server deduplicates via `seq > client.lastSentSeq`; React client also maintains a `seenSeqsRef` `Set` and `lastSeqRef`.
4. **Auto-recovery:** Client retries with exponential backoff (`1s → 2s → 4s → 8s → 15s cap`) and listens to browser `online`/`offline` events.
5. **Proxy keep-alive:** Server sends WebSocket `ping` frames every 25 seconds and terminates unresponsive sockets.

---

## 5. Always-Live Demo Simulator & Multi-Instance Safety

- Runs inside `backend/src/simulator/cricketSimulator.js` via a serialized per-match async queue (`_withMatchQueue`) so `persist → broadcast` always executes in exact ascending sequence order.
- Uses a MongoDB distributed lease (`lockOwner`, `lockUntil` on `Match`) with automatic expiration (`max(10s, interval * 3)`). If multiple backend instances share MongoDB Atlas, only the lease holder generates deliveries.

---

## 6. Predictions & Leaderboard Scoring

1. Only authenticated `fan` accounts can submit predictions (`POST /api/matches/:id/predictions`).
2. Predictions lock the instant **any** delivery (including a wide or no-ball) is recorded for `(cycle, innings, over)` or when `over <= startedOver`.
3. Unique compound index `{ matchId, cycle, userId, innings, over }` prevents duplicate picks (`HTTP 409`).
4. When the 6th legal ball of an over finishes (or innings ends early), `scoreOverPredictions` scores each pending prediction atomically via `findOneAndUpdate({ _id, scored: false }, ...)`, guaranteeing duplicate scoring cannot happen.
5. Scoring rule:
   - Exact bucket match: **10 points**
   - Adjacent bucket match (`0-5 ↔ 6-10` or `6-10 ↔ 11+`): **3 points**
   - Opposite bucket (`0-5 ↔ 11+`): **0 points**
6. Leaderboard (`GET /api/matches/:id/leaderboard`) aggregates directly from stored `Prediction` documents and broadcasts updates over WebSocket.

---

## 7. AI Architecture & Safety

### A. Async Ball Commentary
- **Pipeline:** Persist `Ball` → Persist `Match` → Broadcast WS `ball` event → *Fire-and-forget* Gemini commentary call (concurrency capped at 3) → Update `Ball.commentary` → Broadcast WS `commentary` patch.
- Commentary receives only that single ball's factual JSON and cannot block delivery latency. If Gemini is unavailable, a deterministic factual template fills the gap (`commentarySource: "template"`).

### B. Fail-Safe Chat Moderation
- Per-user sliding window limiter (`5 messages / 10 seconds`, HTTP `429`).
- Severe policy regex pre-filter immediately rejects blatant threats/slurs (`HTTP 422`).
- Primary classification via Gemini returns JSON `{ allowed, reason }`. Unsafe messages return **HTTP `422`** and are never stored or broadcast.
- **Fail-closed:** If `GEMINI_API_KEY` is missing or the Gemini request fails/times out, chat returns **HTTP `503`** rather than silently letting potentially abusive content through.

### C. Ask the Match Grounding
1. `matchStatsService.computeVerifiedMatchStats(match)` queries MongoDB `Ball` documents and computes exact totals, strike rates, bowling economy, extras, boundaries, fall of wickets, and per-over summaries.
2. `analyzeQuestion` rejects unanswerable/out-of-scope questions immediately with `"I don't have enough match data to answer that question."`.
3. Supported questions supply **only** the verified facts JSON to Gemini for concise natural-language phrasing, with deterministic verified formatting as fallback if Gemini is unreachable.

---

## 8. Scaling Considerations & Trade-Offs

- **Horizontal WebSocket Fan-Out:** `backend/src/services/pubsub.js` abstracts event publishing. Single-instance runs in-memory; setting `REDIS_URL` (and installing optional `ioredis`) bridges rooms across multiple backend replicas automatically.
- **Native `ws` vs Socket.IO:** Chosen because the required contract explicitly specifies `/ws?matchId=<id>&since=<seq>` with plain JSON events. Native `ws` avoids protocol lock-in and keeps frame overhead minimal for 50+ concurrent clients.
- **Cycle Rollover vs Infinite Overs:** Rolling `demo` over after 20-over T20 innings keeps scoreboards realistic and readable while preserving monotonic `seq` forever in MongoDB.
- **Render Free Tier Sleep Trade-Off:** Render free services spin down after 15 minutes of inactivity. For uninterrupted evaluator access through 31 January 2027, use a paid always-on instance or configure an external uptime ping to `/api/health` (note: cold starts temporarily pause auto-ticks until woken).
