const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const config = require('./config/env');
const { getDBStatus } = require('./config/db');
const { wsHub } = require('./websocket/wsHub');
const { sanitizeRequest, notFoundHandler, errorHandler } = require('./middleware/validate');
const authRoutes = require('./routes/authRoutes');
const matchRoutes = require('./routes/matchRoutes');
const adminRoutes = require('./routes/adminRoutes');

function createApp() {
  const app = express();
  app.set('trust proxy', 1);

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    })
  );

  app.use(
    cors({
      origin(origin, callback) {
        // Allow requests with no Origin (curl, mobile apps, automated tests, health probes)
        if (!origin) return callback(null, true);
        const normalized = origin.replace(/\/+$/, '');
        if (config.clientOrigins.includes(normalized)) {
          return callback(null, true);
        }
        if (!config.isProduction && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(normalized)) {
          return callback(null, true);
        }
        const corsErr = new Error(`Origin ${origin} is not allowed by CORS policy.`);
        corsErr.status = 403;
        return callback(corsErr);
      },
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization'],
    })
  );

  app.use(express.json({ limit: '50kb' }));
  app.use(sanitizeRequest);

  // Strict health check contract
  app.get('/api/health', (_req, res) => {
    res.status(200).json({
      status: 'ok',
      db: getDBStatus(),
      wsClients: wsHub.getConnectedStats().totalClients,
      uptime: Math.floor(process.uptime()),
      timestamp: new Date().toISOString(),
    });
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/matches', matchRoutes);
  app.use('/api/admin', adminRoutes);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

module.exports = { createApp };
