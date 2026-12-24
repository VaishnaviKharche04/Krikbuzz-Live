# Krikbuzz Live — Deployment Guide

This guide deploys **Krikbuzz Live** cleanly across:
- **Database:** MongoDB Atlas
- **Backend (Persistent Node.js + WebSockets):** Render
- **Frontend (SPA):** Vercel

> Never commit `.env` files, real MongoDB URIs, JWT secrets, or Gemini API keys to GitHub.

---

## 1. MongoDB Atlas Setup

1. Create a free M0 cluster on [MongoDB Atlas](https://www.mongodb.com/cloud/atlas).
2. Under **Database Access**, create a database user with `readWrite` privileges on `krikbuzz-live`.
3. Under **Network Access**, allow access from Render (`0.0.0.0/0` for Render dynamic egress IPs, paired with a strong generated DB password).
4. Copy the connection string:
   ```text
   mongodb+srv://<db_user>:<db_password>@<cluster>.mongodb.net/krikbuzz-live?retryWrites=true&w=majority
   ```

---

## 2. Backend Deployment on Render

The backend **must** be deployed as a persistent **Web Service** (not a serverless function) so WebSocket connections and the always-live `demo` simulator stay active.

You can use the included [`render.yaml`](./render.yaml) Blueprint or configure manually:

1. Push the repository to GitHub (`VaishnaviKharche04/krikbuzz-live`).
2. In Render, click **New + → Web Service** (or **Blueprint** to detect `render.yaml`).
3. Configure:
   - **Root Directory:** `backend`
   - **Runtime:** `Node`
   - **Build Command:** `npm install`
   - **Start Command:** `npm start`
   - **Health Check Path:** `/api/health`
4. Add Environment Variables:

| Variable | Value / Notes |
| --- | --- |
| `NODE_ENV` | `production` |
| `PORT` | `5000` (Render may override automatically) |
| `MONGODB_URI` | Your MongoDB Atlas URI |
| `JWT_SECRET` | Strong random secret (64+ hex chars) |
| `JWT_EXPIRES_IN` | `7d` |
| `CLIENT_ORIGINS` | Exact Vercel URL, e.g. `https://krikbuzz-live.vercel.app` (comma-separated for multiple domains, no trailing slash) |
| `GEMINI_API_KEY` | Google AI Studio Gemini API key |
| `GEMINI_MODEL` | `gemini-2.5-flash` |
| `ADMIN_NAME` | `Krikbuzz Admin` |
| `ADMIN_EMAIL` | Your chosen admin login email |
| `ADMIN_PASSWORD` | Strong unique password for the seeded admin |
| `DEMO_SIMULATOR_ENABLED` | `true` |
| `DEMO_SIMULATOR_INTERVAL_MS` | `3000` |
| `REDIS_URL` | *(Optional)* Redis Pub/Sub URL if scaling horizontally |

5. Deploy and verify:
   ```bash
   curl https://<your-render-service>.onrender.com/api/health
   # Expected: {"status":"ok","db":"connected",...}
   ```
6. Verify WebSocket streaming:
   ```bash
   node backend/tests/wsLoadTest.js wss://<your-render-service>.onrender.com demo 5 10
   ```

---

## 3. Frontend Deployment on Vercel

1. In Vercel, click **Add New → Project** and import `VaishnaviKharche04/krikbuzz-live`.
2. Configure:
   - **Framework Preset:** `Vite`
   - **Root Directory:** `frontend`
   - **Build Command:** `npm run build`
   - **Output Directory:** `dist`
3. Add Environment Variable:
   - `VITE_API_URL` = `https://<your-render-service>.onrender.com` (no trailing slash)
   - *(Optional)* `VITE_WS_URL` = `wss://<your-render-service>.onrender.com` (automatically derived from `VITE_API_URL` if omitted)
4. Click **Deploy**. `frontend/vercel.json` already handles SPA rewrites (`/(.*) → /index.html`) and security headers.
5. After Vercel assigns the production URL (e.g. `https://krikbuzz-live.vercel.app`), **update `CLIENT_ORIGINS` on Render** to include that exact URL and redeploy/save so CORS permits browser requests.

---

## 4. End-to-End Verification Checklist

1. Open the Vercel live URL → confirm the Home page shows `demo` match LIVE.
2. Open `/matches/demo` → confirm status badge reads **Live**, `Seq #` increments every ~3s **without refreshing**.
3. Disable network briefly or refresh → confirm reconnect indicator appears and missed balls replay cleanly without duplicates.
4. Sign up a new fan account → log out → log back in → verify Profile page persists across reload.
5. Submit an over prediction for an upcoming over → wait for the over to finish → verify points (`10`/`3`/`0`) appear on Leaderboard and Profile.
6. Test Fan Chat: normal message broadcasts in real time; abusive message returns `422`; 6th message in 10s returns `429`.
7. Test Ask the Match: ask `"Who is the top scorer?"` (grounded stats) and `"What is the weather tomorrow?"` (`"I don't have enough match data to answer that question."`).
8. Verify a fan account gets `403` calling `POST /api/matches/demo/simulate`, while the seeded admin can access `/admin`.

---

## 5. Keeping the Live Link Active Through 31 January 2027

- Render Free Web Services sleep after ~15 minutes without traffic. To ensure instant evaluator access with uninterrupted simulator ticks through 31 January 2027, either upgrade the Render service to a Starter always-on instance or configure a legitimate uptime monitor (e.g., UptimeRobot) polling `GET /api/health` every 10 minutes.
- Atlas M0 free clusters remain active with regular traffic; the simulator keeps database activity continuous.

---

## 6. Troubleshooting

| Symptom | Fix |
| --- | --- |
| CORS error in browser | Add exact frontend origin (scheme + domain, no trailing slash) to `CLIENT_ORIGINS` on Render. |
| WebSocket stuck on `Reconnecting` | Ensure `VITE_API_URL` uses `https://` (not `http://`), so `buildWsUrl` upgrades to `wss://`, and confirm Render service is a Web Service. |
| Chat returns `503` | `GEMINI_API_KEY` is missing, invalid, or rate-limited on Render. Chat intentionally fails closed so unsafe messages are never silently allowed. |
| `/api/health` returns `500` or startup fails | Check Render logs for missing `MONGODB_URI` or `JWT_SECRET`, and verify Atlas Network Access allows Render. |
| React Router 404 on refresh | Confirm `Root Directory` in Vercel is `frontend` so `frontend/vercel.json` rewrite rules apply. |
