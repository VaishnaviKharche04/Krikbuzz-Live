const path = require('path');
const crypto = require('crypto');
const dotenv = require('dotenv');

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const NODE_ENV = process.env.NODE_ENV || 'development';
const isProduction = NODE_ENV === 'production';

let jwtSecret = process.env.JWT_SECRET;
if (!jwtSecret) {
  if (isProduction) {
    throw new Error('FATAL: JWT_SECRET environment variable is required in production.');
  }
  jwtSecret = crypto.randomBytes(48).toString('hex');
  console.warn('[config] JWT_SECRET not set — generated ephemeral secret for non-production runtime.');
}

function parseOrigins(raw) {
  const defaults = ['http://localhost:5173', 'http://127.0.0.1:5173', 'http://localhost:4173'];
  if (!raw || !raw.trim()) {
    return isProduction ? [] : defaults;
  }
  return raw
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean);
}

const config = {
  nodeEnv: NODE_ENV,
  isProduction,
  port: Number.parseInt(process.env.PORT, 10) || 5000,
  mongoUri: process.env.MONGODB_URI || '',
  jwtSecret,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
  clientOrigins: parseOrigins(process.env.CLIENT_ORIGINS),
  geminiApiKey: (process.env.GEMINI_API_KEY || '').trim(),
  geminiModel: (process.env.GEMINI_MODEL || 'gemini-2.5-flash').trim(),
  groqApiKey: (process.env.GROQ_API_KEY || '').trim(),
  groqModel: (process.env.GROQ_MODEL || 'openai/gpt-oss-20b').trim(),
  adminName: (process.env.ADMIN_NAME || 'Match Admin').trim(),
  adminEmail: (process.env.ADMIN_EMAIL || '').trim().toLowerCase(),
  adminPassword: process.env.ADMIN_PASSWORD || '',
  demoSimulatorEnabled: process.env.DEMO_SIMULATOR_ENABLED !== 'false',
  demoSimulatorIntervalMs: Math.max(
    500,
    Number.parseInt(process.env.DEMO_SIMULATOR_INTERVAL_MS, 10) || 3000
  ),
  redisUrl: (process.env.REDIS_URL || '').trim(),
  chatRateLimitMax: Math.max(1, Number.parseInt(process.env.CHAT_RATE_LIMIT_MAX, 10) || 5),
  chatRateLimitWindowMs: Math.max(
    1000,
    Number.parseInt(process.env.CHAT_RATE_LIMIT_WINDOW_MS, 10) || 10000
  ),
  authRateLimitMax: Math.max(10, Number.parseInt(process.env.AUTH_RATE_LIMIT_MAX, 10) || 100),
};

module.exports = config;
