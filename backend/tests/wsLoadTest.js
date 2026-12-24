/**
 * Standalone WebSocket load test script for Krikbuzz Live.
 * Usage:
 *   node tests/wsLoadTest.js [wsBaseUrl] [matchId] [clientCount] [durationSec]
 * Example:
 *   node tests/wsLoadTest.js ws://localhost:5000 demo 50 15
 */
const WebSocket = require('ws');

const wsBaseUrl = (process.argv[2] || 'ws://localhost:5000').replace(/\/+$/, '');
const matchId = process.argv[3] || 'demo';
const clientCount = Number.parseInt(process.argv[4] || '50', 10);
const durationSec = Number.parseInt(process.argv[5] || '12', 10);

async function run() {
  console.log(
    `[load-test] Connecting ${clientCount} WebSocket clients to ${wsBaseUrl}/ws?matchId=${matchId}`
  );

  const clients = [];
  const start = Date.now();
  let totalErrors = 0;

  await Promise.all(
    Array.from({ length: clientCount }, (_, idx) => {
      return new Promise((resolve) => {
        const ws = new WebSocket(`${wsBaseUrl}/ws?matchId=${matchId}`);
        const state = {
          idx,
          ws,
          open: false,
          seqs: [],
          latenciesMs: [],
          duplicates: 0,
          outOfOrder: 0,
          seen: new Set(),
        };
        clients.push(state);

        ws.on('open', () => {
          state.open = true;
          resolve();
        });
        ws.on('message', (raw) => {
          try {
            const msg = JSON.parse(raw.toString());
            if (msg.type === 'ball') {
              if (state.seen.has(msg.seq)) {
                state.duplicates += 1;
                return;
              }
              const last = state.seqs[state.seqs.length - 1];
              if (last !== undefined && msg.seq <= last) {
                state.outOfOrder += 1;
              }
              state.seen.add(msg.seq);
              state.seqs.push(msg.seq);
              if (msg.timestamp) {
                state.latenciesMs.push(Math.max(0, Date.now() - new Date(msg.timestamp).getTime()));
              }
            }
          } catch {
            // ignore
          }
        });
        ws.on('error', () => {
          totalErrors += 1;
          resolve();
        });
      });
    })
  );

  const openCount = clients.filter((c) => c.open).length;
  console.log(
    `[load-test] Connected ${openCount}/${clientCount} clients in ${Date.now() - start}ms. Listening for ${durationSec}s...`
  );

  await new Promise((r) => setTimeout(r, durationSec * 1000));

  for (const c of clients) c.ws.close();

  const receivedCounts = clients.map((c) => c.seqs.length);
  const allLatencies = clients.flatMap((c) => c.latenciesMs).sort((a, b) => a - b);
  const duplicates = clients.reduce((s, c) => s + c.duplicates, 0);
  const outOfOrder = clients.reduce((s, c) => s + c.outOfOrder, 0);
  const minReceived = Math.min(...receivedCounts);
  const maxReceived = Math.max(...receivedCounts);
  const p95 = allLatencies.length
    ? allLatencies[Math.floor(allLatencies.length * 0.95)]
    : 0;

  console.log('--- Load Test Summary ---');
  console.log(`Connected: ${openCount}/${clientCount}`);
  console.log(`Errors: ${totalErrors}`);
  console.log(`Balls received per client: min=${minReceived}, max=${maxReceived}`);
  console.log(`Duplicates: ${duplicates}`);
  console.log(`Out-of-order: ${outOfOrder}`);
  console.log(`P95 delivery latency: ${p95}ms`);
  console.log('-------------------------');
}

run().catch((err) => {
  console.error('[load-test] Failed:', err);
  process.exit(1);
});
