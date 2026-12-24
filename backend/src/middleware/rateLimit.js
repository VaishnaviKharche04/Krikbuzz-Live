const rateLimit = require('express-rate-limit');
const config = require('../config/env');

const authRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: config.authRateLimitMax,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many authentication attempts. Please try again later.' },
});

/**
 * Per-user sliding-window chat rate limiter:
 * max N messages per windowMs per authenticated user (default: 5 per 10s).
 */
class UserChatRateLimiter {
  constructor(maxMessages = config.chatRateLimitMax, windowMs = config.chatRateLimitWindowMs) {
    this.maxMessages = maxMessages;
    this.windowMs = windowMs;
    this.buckets = new Map();
  }

  check(userId, now = Date.now()) {
    const key = String(userId);
    const cutoff = now - this.windowMs;
    const recent = (this.buckets.get(key) || []).filter((ts) => ts > cutoff);

    if (recent.length >= this.maxMessages) {
      const oldest = recent[0];
      const retryAfterSec = Math.max(1, Math.ceil((oldest + this.windowMs - now) / 1000));
      this.buckets.set(key, recent);
      return { allowed: false, retryAfterSec, remaining: 0 };
    }

    recent.push(now);
    this.buckets.set(key, recent);

    // Opportunistic cleanup so the map stays small
    if (this.buckets.size > 5000) {
      for (const [k, timestamps] of this.buckets.entries()) {
        const alive = timestamps.filter((ts) => ts > cutoff);
        if (alive.length === 0) this.buckets.delete(k);
        else this.buckets.set(k, alive);
      }
    }

    return {
      allowed: true,
      retryAfterSec: 0,
      remaining: Math.max(0, this.maxMessages - recent.length),
    };
  }

  reset(userId) {
    if (userId) {
      this.buckets.delete(String(userId));
    } else {
      this.buckets.clear();
    }
  }
}

const chatLimiter = new UserChatRateLimiter();

function chatRateLimitMiddleware(req, res, next) {
  if (!req.user) {
    return res.status(401).json({ error: 'Authentication required.' });
  }
  const result = chatLimiter.check(req.user._id);
  if (!result.allowed) {
    res.set('Retry-After', String(result.retryAfterSec));
    return res.status(429).json({
      error: `Rate limit exceeded. Maximum ${chatLimiter.maxMessages} messages per ${Math.round(chatLimiter.windowMs / 1000)} seconds.`,
      retryAfterSec: result.retryAfterSec,
    });
  }
  next();
}

module.exports = {
  authRateLimiter,
  UserChatRateLimiter,
  chatLimiter,
  chatRateLimitMiddleware,
};
