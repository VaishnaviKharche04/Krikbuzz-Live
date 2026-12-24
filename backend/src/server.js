const http = require('http');
const config = require('./config/env');
const { connectDB, disconnectDB } = require('./config/db');
const { createApp } = require('./app');
const { seedAdmin, seedMatches } = require('./services/seedService');
const pubsub = require('./services/pubsub');
const { wsHub } = require('./websocket/wsHub');
const { simulator } = require('./simulator/cricketSimulator');

async function startServer() {
  await connectDB(config.mongoUri);
  await pubsub.init();
  await seedAdmin();
  await seedMatches();

  const app = createApp();
  const server = http.createServer(app);
  wsHub.attach(server);

  await new Promise((resolve) => {
    server.listen(config.port, '0.0.0.0', resolve);
  });

  console.log(`[server] Krikbuzz Live backend listening on http://localhost:${config.port}`);
  console.log(`[server] WebSocket endpoint ready at ws://localhost:${config.port}/ws?matchId=demo&since=0`);

  await simulator.start();

  const shutdown = async (signal) => {
    console.log(`\n[server] Received ${signal}. Shutting down gracefully...`);
    await simulator.stop();
    wsHub.close();
    await pubsub.close();
    await new Promise((resolve) => server.close(resolve));
    await disconnectDB();
    process.exit(0);
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

startServer().catch((err) => {
  console.error('[server] Fatal startup error:', err.message);
  process.exit(1);
});
