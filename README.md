# Krikbuzz Live

**A Real-Time Cricket Match Centre with Grounded AI.**

Krikbuzz Live is a production-ready full-stack cricket platform featuring an always-live simulated match (`matchId: demo`), sub-second native WebSocket streaming with race-free reconnect replay, over-run predictions with an automated leaderboard, rate-limited fan chat with fail-safe Gemini AI moderation, async AI ball commentary, and a database-backed **Ask the Match** assistant.

---

## Features

- **Always-Live Demo Match (`demo`)** — Runs continuously on the backend (1 delivery every 3 seconds by default), independent of open browser tabs, with monotonically increasing sequence numbers and a MongoDB distributed lease lock for multi-instance safety.
- **Correct Cricket Scoring Engine** — Uses integer legal-ball counts internally (never floating-point `.6` overs). Properly distinguishes legal balls, wides, no-balls, byes, leg-byes, wickets, strike rotation, bowler rotation, target/RRR, and innings transitions.
- **Race-Free WebSocket Streaming (`/ws?matchId=<id>&since=<seq>`)** — Buffers incoming live deliveries while MongoDB replays missed balls, then flushes strictly ordered unique balls so zero deliveries are lost, duplicated, or out of order across disconnects.
- **Authentication & RBAC** — JWT Bearer authentication, bcryptjs password hashing, `fan` and `admin` roles enforced server-side. Public signup always creates `fan` accounts.
- **Predictions & Leaderboard** — Fans predict runs per over (`0-5`, `6-10`, `11+`) before the over starts. Predictions lock on the first ball (including extras), prevent duplicates via a compound unique index, score atomically (`10` exact / `3` adjacent / `0` miss), and update the leaderboard in real time.
- **Real-Time Fan Chat** — Persisted in MongoDB, broadcast live via WebSocket, rate-limited to `5 messages / 10 seconds / user`, and gated by **fail-safe Gemini AI moderation** (HTTP `422` for abusive content; HTTP `503` if the moderation provider is unavailable so unsafe content is never silently allowed).
- **Grounded AI Features (Google Gemini)** —
  - *Async Ball Commentary*: Generated strictly from the delivery JSON after persistence & broadcast (never delays the live stream). Gracefully falls back to factual delivery templates if Gemini is unavailable.
  - *Ask the Match*: Computes exact verified statistics from MongoDB before invoking Gemini, refusing unanswerable questions with `"I don't have enough match data to answer that question."`.
- **Admin Dashboard** — Protected backend & UI controls to simulate deliveries, force specific outcomes, pause/resume the demo simulator, start new match cycles without resetting `seq`, create matches, and monitor connected WebSocket clients.

---

## Tech Stack

| Layer | Technology |
| --- | --- |
| Frontend | React 18, Vite 6, JavaScript, Tailwind CSS 3, React Router 6, Axios, Lucide React |
| Backend | Node.js, Express 4, Native WebSockets (`ws`), Mongoose 8, JWT, `bcryptjs`, Helmet |
| Database | MongoDB Atlas (MongoDB 7+) |
| AI | Google Gemini API (`@google/generative-ai`, default `gemini-2.5-flash`) |
| Testing | Node Test Runner (`node --test`), Supertest, `mongodb-memory-server`, WS 50-client load test |
| Deployment | Frontend: Vercel • Backend: Render (persistent Node Web Service) • DB: MongoDB Atlas |

---

## Screenshots

> Add screenshots after deploying or running locally:
> - `docs/screenshots/home.png` — Live Matches & Featured Demo Hero
> - `docs/screenshots/match-centre.png` — Real-Time Match Centre (Scoreboard, Commentary, Predict, Chat, Ask AI)
> - `docs/screenshots/leaderboard.png` — Predictions Leaderboard
> - `docs/screenshots/admin.png` — Admin Simulator Control Centre

---

## Project Structure

```text
Krikbuzz-Live/
├── backend/
│   ├── src/
│   │   ├── config/          # env.js, db.js
│   │   ├── controllers/     # authController, matchController, predictionController, chatController, aiController
│   │   ├── middleware/      # auth.js, rateLimit.js, validate.js
│   │   ├── models/          # User, Match, Ball, Prediction, ChatMessage
│   │   ├── routes/          # authRoutes, matchRoutes, adminRoutes
│   │   ├── services/        # geminiService, matchStatsService, predictionService, pubsub, seedService
│   │   ├── simulator/       # cricketSimulator.js (always-live demo + distributed lease)
│   │   ├── utils/           # cricket.js, sanitize.js
│   │   ├── websocket/       # wsHub.js (race-free replay + heartbeat)
│   │   ├── app.js
│   │   └── server.js
│   ├── tests/
│   │   ├── cricketScoring.test.js
│   │   ├── apiAndIntegration.test.js
│   │   └── wsLoadTest.js
│   └── package.json
├── frontend/
│   ├── src/
│   │   ├── components/      # Navbar, Footer, BallBadge, MatchCard, Scorecard, Predictions, Leaderboard, Chat, AskAI
│   │   ├── context/         # AuthContext.jsx
│   │   ├── hooks/           # useMatchSocket.js
│   │   ├── lib/             # api.js
│   │   ├── pages/           # Home, MatchCentre, Login, Signup, Leaderboard, Profile, AdminDashboard
│   │   ├── App.jsx
│   │   └── main.jsx
│   ├── vercel.json
│   └── package.json
├── .env.example
├── render.yaml
├── ARCHITECTURE.md
├── DEPLOYMENT.md
└── README.md
```

---

## Local Setup

### 1. Clone & install dependencies

```bash
git clone https://github.com/VaishnaviKharche04/krikbuzz-live.git
cd krikbuzz-live
npm --prefix backend install
npm --prefix frontend install
```

### 2. Configure environment variables

Copy `.env.example` values into `backend/.env` and `frontend/.env`. Never commit `.env` files.

**`backend/.env`**:
```env
NODE_ENV=development
PORT=5000
MONGODB_URI=mongodb+srv://<db_user>:<db_password>@<cluster>.mongodb.net/krikbuzz-live?retryWrites=true&w=majority
JWT_SECRET=<long-random-secret>
JWT_EXPIRES_IN=7d
CLIENT_ORIGINS=http://localhost:5173,http://127.0.0.1:5173
GEMINI_API_KEY=<your-gemini-api-key>
GEMINI_MODEL=gemini-2.5-flash
ADMIN_NAME=Match Admin
ADMIN_EMAIL=<your-admin-email>
ADMIN_PASSWORD=<strong-admin-password>
DEMO_SIMULATOR_ENABLED=true
DEMO_SIMULATOR_INTERVAL_MS=3000
```

**`frontend/.env`** (optional locally because `vite.config.js` proxies `/api` and `/ws` to `localhost:5000`):
```env
VITE_API_URL=http://localhost:5000
```

### 3. Run in development

```bash
# Terminal 1 — Backend API + WebSocket + Demo Simulator
npm --prefix backend run dev

# Terminal 2 — Frontend Vite dev server
npm --prefix frontend run dev
```

Open `http://localhost:5173` — the always-live demo match is available at `/matches/demo`.

---

## API & WebSocket Contract

| Method / Protocol | Path | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/health` | Public | Returns `{ "status": "ok", ... }` |
| `POST` | `/api/auth/signup` | Public | Body: `{ email, password, name }` → `201 { token, user }` (always `role: "fan"`) |
| `POST` | `/api/auth/login` | Public | Body: `{ email, password }` → `200 { token, user }` |
| `GET` | `/api/auth/me` | Bearer JWT | Returns current authenticated user |
| `GET` | `/api/auth/profile` | Bearer JWT | Returns user, stats, and prediction history |
| `GET` | `/api/matches` | Public | Returns `{ matches: [...] }` (always includes `demo`) |
| `GET` | `/api/matches/:id` | Public | Full match detail & innings scorecards |
| `GET` | `/api/matches/:id/balls?since=<seq>` | Public | Returns `{ "balls": [...] }` sorted ascending where `seq > since` |
| `WS` | `/ws?matchId=<id>&since=<seq>` | Public | Streams `{ "type": "ball", "seq": N, ... }` with race-free replay |
| `POST` | `/api/matches/:id/predictions` | Fan JWT | Body: `{ innings, over, bucket }` (`0-5`, `6-10`, `11+`) |
| `GET` | `/api/matches/:id/predictions/me` | Bearer JWT | Current user's predictions for the match |
| `GET` | `/api/matches/:id/leaderboard` | Public | Ranked fan leaderboard from stored prediction results |
| `GET` | `/api/matches/:id/chat` | Public | Last 60 approved chat messages |
| `POST` | `/api/matches/:id/chat` | Bearer JWT | Body: `{ text }`. 5 msgs/10s limit; `422` if moderated; `503` if AI moderator down |
| `POST` | `/api/matches/:id/ask` | Public | Body: `{ question }` → `{ "answer": "..." }` grounded in MongoDB stats |
| `POST` | `/api/matches/:id/simulate` | Admin JWT | Trigger deliveries (`count`, `outcome`), `pause`, `resume`, or `new_cycle` |
| `POST` | `/api/matches` | Admin JWT | Create a new match |
| `GET` | `/api/admin/overview` | Admin JWT | System counts, WS clients, DB & Gemini status |

---

## Testing

Run the full unit & MongoDB integration suite (`mongodb-memory-server`, or set `TEST_MONGODB_URI` to test against Atlas/local MongoDB):

```bash
npm --prefix backend test
```

Run the fast zero-download unit & HTTP/WebSocket contract suite (includes 50-client broadcast & forced mid-replay race-condition verification):

```bash
npm --prefix backend run test:contract
```

Run the standalone 50-client WebSocket load test against a running server:

```bash
node backend/tests/wsLoadTest.js ws://localhost:5000 demo 50 15
```

Build the production frontend:

```bash
npm --prefix frontend run build
```

---

## Demo Match Details

- **Match ID:** `demo`
- **Teams:** Mumbai Strikers (`MST`) vs Bengaluru Warriors (`BWR`)
- **Format:** T20 (20 overs per innings, 2 innings per cycle)
- **Continuity:** When innings 2 finishes, a result summary displays briefly before starting a fresh cycle (`currentCycle + 1`). Ball sequence numbers (`seq`) continue incrementing monotonically forever in MongoDB and never reset to `0`.

---

## Links & Deployment

- **GitHub Repository:** `https://github.com/VaishnaviKharche04/krikbuzz-live` *(pending push confirmation)*
- **Frontend (Vercel):** *Configure after Vercel deployment (see [DEPLOYMENT.md](./DEPLOYMENT.md))*
- **Backend (Render):** *Configure after Render deployment (see [DEPLOYMENT.md](./DEPLOYMENT.md))*

---

## AI Usage Disclosure

1. **In-App AI (Google Gemini):** Used exclusively on the backend (`GEMINI_API_KEY`) for asynchronous single-line ball commentary, fan chat moderation (fail-safe/fail-closed), and natural-language formatting of verified database statistics in *Ask the Match*.
2. **Development Assistance:** AI coding assistance was used to scaffold, implement, and test this repository. All code, API contracts, security guards, and test suites are included in the repository for transparent review.
