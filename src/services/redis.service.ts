// Redis service for URL shortner
// Provides range-based ID allocation to prevent collisions across instances
// Each instance reserves a block of IDs via INCR, then uses them locally

import Redis from 'ioredis';
import { env } from '../config/env';
import { generateShortCode, decode as decodeShortCode } from '../lib/base62';
import logger from '../lib/logger';

// ============================================================
// Redis Connection
// ============================================================

let redis: Redis | null = null;

export const getRedis = (): Redis => {
  if (!redis) {
    redis = new Redis(env.redisUrl, {
      maxRetriesPerRequest: 3,
      lazyConnect: true,
    });
    redis.on('error', (err) => {
      logger.error({ err }, 'Redis error');
    });
    redis.on('connect', () => {
      logger.info('✅ Redis connected');
    });
  }
  return redis;
};

export const getRedisInstance = (): Redis => {
  if (!redis) {
    redis = new Redis(env.redisUrl, {
      maxRetriesPerRequest: 3,
    });
  }
  return redis;
};

// ============================================================
// Range Allocation: Per-Instance ID Blocks
// ============================================================

const BLOCK_SIZE = 1000;

/**
 * Allocate a block of IDs for this instance
 * Uses Redis INCR atomically to get the next block start number
 * Instance then uses IDs: start, start+1, ..., start+blockSize-1
 *
 * @param instanceId - Unique identifier for this app instance (e.g., hostname)
 * @returns {Promise<{start: number, end: number}>} The allocated range
 */
export const allocateIdRange = async (instanceId: string): Promise<{ start: number; end: number }> => {
  const r = getRedis();
  const rangeKey = `url-shortner:range:start:${instanceId}`;

  // INCR atomically increments and returns the new value
  // This gives us the starting ID for this instance's next block
  const blockStart = await r.incr(rangeKey);

  const blockEnd = blockStart + BLOCK_SIZE - 1;

  // Store the range metadata with TTL so stale instances don't hoard IDs
  // Key format: "url-shortner:range:meta:{instanceId}" -> "start-end"
  const metaKey = `url-shortner:range:meta:${instanceId}`;
  await r.set(metaKey, `${blockStart}-${blockEnd}`);
  await r.expire(metaKey, 3600); // 1 hour TTL

  return { start: blockStart, end: blockEnd };
};

/**
 * Get the currently allocated range for this instance
 * If no range allocated yet, allocate a new one
 *
 * @param instanceId - Unique identifier for this app instance
 * @returns {Promise<{start: number, end: number}>} The allocated range
 */
export const getCurrentRange = async (instanceId: string): Promise<{ start: number; end: number }> => {
  const r = getRedis();
  const metaKey = `url-shortner:range:meta:${instanceId}`;

  const meta = await r.get(metaKey);

  if (meta) {
    const [start, end] = meta.split('-').map(Number);
    if (start && end) {
      return { start, end };
    }
  }

  // No range allocated yet, allocate a new one
  return allocateIdRange(instanceId);
};

/**
 * Get the next available ID from the current instance's range
 * Must be called after getCurrentRange(), decrements the remaining counter
 *
 * @param instanceId - Unique identifier for this app instance
 * @param start - The start of the allocated range (from getCurrentRange)
 * @returns {Promise<number>} The next available ID
 */
export const getNextId = async (instanceId: string, start: number): Promise<number> => {
  const r = getRedis();
  const rangeKey = `url-shortner:range:start:${instanceId}`;

  // We need to track how many IDs remain in the current block
  // Use a decrementing counter: "url-shortner:range:remaining:{instanceId}"
  const remainingKey = `url-shortner:range:remaining:${instanceId}`;

  // Get current remaining count, default to BLOCK_SIZE if not set
  let remainingStr = await r.get(remainingKey);
  const remaining = remainingStr ? parseInt(remainingStr, 10) : BLOCK_SIZE;

  if (remaining <= 0) {
    // Range exhausted, allocate a new block
    await allocateIdRange(instanceId);
    // Reset the remaining counter for the new block
    await r.set(remainingKey, BLOCK_SIZE - 1);
    // Increment the start counter and get the new ID
    const newStart = await r.incr(rangeKey);
    return newStart;
  }

  // Decrement the remaining counter
  await r.decr(remainingKey);

  // Calculate the ID: start + (BLOCK_SIZE - remaining - 1)
  // When remaining = BLOCK_SIZE, we want start + 0 (first ID)
  // When remaining = 1, we want start + (BLOCK_SIZE - 1) (last ID)
  const offset = BLOCK_SIZE - remaining;
  const id = start + offset;

  return id;
};

export const getNextShortCodeId = async (minimumId: number): Promise<number> => {
  const counterKey = 'url-shortner:shortCode:counter';
  const r = getRedis();
  const script = `
    local current = tonumber(redis.call('GET', KEYS[1]) or '0')
    local minimum = tonumber(ARGV[1])
    if current < minimum then
      current = minimum
    end
    current = current + 1
    redis.call('SET', KEYS[1], current)
    return current
  `;

  return Number(await r.eval(script, 1, counterKey, String(minimumId)));
};

/**
 * Reset the range counter for an instance (e.g., on shutdown/restart)
 * Should be called gracefully before instance stops
 *
 * @param instanceId - Unique identifier for this app instance
 */
export const resetRange = async (instanceId: string): Promise<void> => {
  const r = getRedis();
  const rangeKey = `url-shortner:range:start:${instanceId}`;
  const remainingKey = `url-shortner:range:remaining:${instanceId}`;
  const metaKey = `url-shortner:range:meta:${instanceId}`;

  // Don't reset the start counter if it would affect other instances
  // Just clean up the remaining counter and metadata
  await r.del(remainingKey);
  await r.del(metaKey);
};

// ============================================================
// Click Counter Analytics
// ============================================================

/**
 * Increment the click counter for a short code
 * Pushes event to Redis Stream for async analytics processing
 *
 * @param shortCode - The short URL code
 */
export const incrementClickCounter = async (shortCode: string): Promise<void> => {
  const r = getRedis();
  // Increment the total click count
  await r.incr(`url-shortner:clicks:${shortCode}`);
  // Set a TTL to prevent unbounded growth (24 hours)
  await r.expire(`url-shortner:clicks:${shortCode}`, 86400);
};

/**
 * Get the current click counter for a short code
 *
 * @param shortCode - The short URL code
 * @returns {Promise<number>} The click count
 */
export const getClickCounter = async (shortCode: string): Promise<number> => {
  const r = getRedis();
  const count = await r.get(`url-shortner:clicks:${shortCode}`);
  return count ? parseInt(count, 10) : 0;
};

/**
 * Set TTL on click counter
 *
 * @param shortCode - The short URL code
 * @param ttlSeconds - TTL in seconds
 */
export const setClickTtl = async (shortCode: string, ttlSeconds: number): Promise<void> => {
  const r = getRedis();
  await r.expire(`url-shortner:clicks:${shortCode}`, ttlSeconds);
};

/**
 * Cache-negative lookup briefly to prevent cache-penetration attacks
 * Stores a brief marker with a reason string that this short code doesn't exist
 *
 * @param shortCode - The short URL code
 * @param ttlSeconds - TTL in seconds (default 300 = 5 minutes)
 */
export const cacheNegativeLookup = async (shortCode: string, ttlSeconds: number = 300): Promise<void> => {
  const r = getRedis();
  await r.set(`url-shortner:negative:${shortCode}`, 'notfound', 'EX', ttlSeconds);
};

/**
 * Check if a short code has been recently looked up negatively
 * Returns the reason string or null if not negatively cached
 *
 * @param shortCode - The short URL code
 * @returns {Promise<string | null>} The reason string ('notfound') or null
 */
export const getNegativeCacheReason = async (shortCode: string): Promise<string | null> => {
  const r = getRedis();
  const reason = await r.get(`url-shortner:negative:${shortCode}`);
  return reason || null;
};

/**
 * Check if a short code has been recently looked up negatively
 *
 * @param shortCode - The short URL code
 * @returns {Promise<boolean>} true if recently negative-cached
 */
export const isNegativeCached = async (shortCode: string): Promise<boolean> => {
  const r = getRedis();
  const exists = await r.exists(`url-shortner:negative:${shortCode}`);
  return exists === 1;
};

// ============================================================
// Push click event to Redis Stream (for analytics worker)
// ============================================================

/**
 * Push a click event to the Redis stream for async processing
 * Called from the redirect path without blocking the response
 *
 * @param shortCode - The short URL code
 * @param referrer - Optional referrer URL
 * @param userAgent - Optional user agent string
 * @param ip - Optional client IP address
 */
export const pushClickEvent = async (shortCode: string, referrer?: string, userAgent?: string, ip?: string): Promise<void> => {
  const r = getRedis();
  const timestamp = Date.now().toString();
  await r.xadd(
    'url-shortner:clicks',
    '*',
    'shortCode', shortCode,
    'timestamp', timestamp,
    'referrer', referrer || '',
    'userAgent', userAgent || '',
    'ip', ip || '',
  );
};

// ============================================================
// Utility Functions Re-export
// ============================================================
// Re-export base62 utilities for external use
export { decodeShortCode, generateShortCode };

export default {
  getRedis,
  allocateIdRange,
  getCurrentRange,
  getNextId,
  getNextShortCodeId,
  resetRange,
  incrementClickCounter,
  getClickCounter,
  setClickTtl,
  cacheNegativeLookup,
  isNegativeCached,
  pushClickEvent,
  generateShortCode,
  decodeShortCode,
};