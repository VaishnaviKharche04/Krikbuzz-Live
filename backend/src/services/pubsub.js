const crypto = require('crypto');
const EventEmitter = require('events');
const config = require('../config/env');

const CHANNEL = 'krikbuzz:events';

/**
 * Pub/Sub abstraction for WebSocket fan-out.
 * - Uses in-process EventEmitter by default (zero extra infra required).
 * - Automatically bridges across instances via Redis Pub/Sub when REDIS_URL
 *   is set AND the optional `ioredis` package is installed.
 */
class PubSubBus extends EventEmitter {
  constructor() {
    super();
    this.setMaxListeners(50);
    this.instanceId = crypto.randomUUID();
    this.publisher = null;
    this.subscriber = null;
    this.redisActive = false;
  }

  async init() {
    if (!config.redisUrl) {
      return;
    }

    let Redis;
    try {
      // Optional dependency for horizontal scaling
      Redis = require('ioredis');
    } catch {
      console.warn(
        '[pubsub] REDIS_URL is set, but `ioredis` is not installed. Falling back to in-memory bus.'
      );
      return;
    }

    try {
      this.publisher = new Redis(config.redisUrl, { maxRetriesPerRequest: 3 });
      this.subscriber = new Redis(config.redisUrl, { maxRetriesPerRequest: 3 });

      await this.subscriber.subscribe(CHANNEL);
      this.subscriber.on('message', (channel, raw) => {
        if (channel !== CHANNEL) return;
        try {
          const envelope = JSON.parse(raw);
          // Skip echoes from our own instance (already delivered locally)
          if (envelope.origin === this.instanceId) return;
          this.emit('match_event', envelope.matchId, envelope.payload);
        } catch (err) {
          console.error('[pubsub] Failed to parse Redis message:', err.message);
        }
      });

      this.redisActive = true;
      console.log('[pubsub] Redis Pub/Sub connected for horizontal WebSocket fan-out.');
    } catch (err) {
      console.error('[pubsub] Redis connection failed; continuing in-memory:', err.message);
      await this.close();
    }
  }

  publish(matchId, payload) {
    // Immediate local delivery for sub-millisecond latency
    this.emit('match_event', matchId, payload);

    if (this.redisActive && this.publisher) {
      const envelope = JSON.stringify({
        origin: this.instanceId,
        matchId,
        payload,
      });
      this.publisher.publish(CHANNEL, envelope).catch((err) => {
        console.error('[pubsub] Redis publish failed:', err.message);
      });
    }
  }

  async close() {
    this.redisActive = false;
    try {
      if (this.subscriber) await this.subscriber.quit();
    } catch {
      // ignore close errors
    }
    try {
      if (this.publisher) await this.publisher.quit();
    } catch {
      // ignore close errors
    }
    this.subscriber = null;
    this.publisher = null;
  }
}

module.exports = new PubSubBus();
