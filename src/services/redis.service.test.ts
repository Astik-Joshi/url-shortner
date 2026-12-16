// Comprehensive Redis Service Tests
// Test all exported functions from redis.service.ts with fresh mocks per test file

import Redis from 'ioredis';
import {
  getRedis,
  getRedisInstance,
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
} from './redis.service';

// Mock ioredis
jest.mock('ioredis');
jest.mock('../config/env', () => ({
  env: { redisUrl: 'redis://localhost:6379' },
}));

// Create fresh mock factory that returns a new mockRedis object with proper tracking
const createMockRedis = () => {
  const mockRedis = {
    incr: jest.fn(),
    set: jest.fn(),
    expire: jest.fn(),
    get: jest.fn(),
    del: jest.fn(),
    xadd: jest.fn(),
    xrange: jest.fn(),
    xlen: jest.fn(),
    quit: jest.fn(),
    on: jest.fn(),
    decr: jest.fn(),
    exists: jest.fn(),
    eval: jest.fn(),
    status: 'ready' as const,
  };
  // Ensure on() tracks calls for assertions
  mockRedis.on.mockImplementation(() => {});
  return mockRedis;
};

const mockRedis = createMockRedis();

(Redis as unknown as jest.Mock).mockImplementation(() => mockRedis);

describe('Redis Service', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockRedis.status = 'ready';
    mockRedis.incr.mockResolvedValue(1);
    mockRedis.set.mockResolvedValue('OK');
    mockRedis.expire.mockResolvedValue(1);
    mockRedis.get.mockResolvedValue(null);
    mockRedis.del.mockResolvedValue(1);
    mockRedis.eval.mockResolvedValue(5);
    mockRedis.xadd.mockResolvedValue('0-1');
    mockRedis.xrange.mockResolvedValue([]);
    mockRedis.xlen.mockResolvedValue(0);
    mockRedis.quit.mockResolvedValue('OK');
    // Re-establish the on() mock implementation after clearAllMocks
    mockRedis.on.mockImplementation(() => {});
  });

  describe('getRedis', () => {
    it('returns singleton Redis instance', () => {
      const r1 = getRedis();
      const r2 = getRedis();
      expect(r1).toBe(r2);
      expect(Redis).toHaveBeenCalledTimes(1);
    });

    it('configures Redis with lazyConnect and error handlers', () => {
      jest.isolateModules(() => {
        const IsolatedRedis = require('ioredis');
        (IsolatedRedis as unknown as jest.Mock).mockImplementation(() => mockRedis);
        const { getRedis: isolatedGetRedis } = require('./redis.service');
        const r = isolatedGetRedis();
        expect(r.on).toHaveBeenCalledWith('error', expect.any(Function));
        expect(r.on).toHaveBeenCalledWith('connect', expect.any(Function));
      });
    });
  });

  describe('getRedisInstance', () => {
    it('returns same singleton as getRedis', () => {
      const r1 = getRedisInstance();
      const r2 = getRedisInstance();
      expect(r1).toBe(r2);
    });

    it('reuses the existing Redis singleton (no lazyConnect added)', () => {
      jest.isolateModules(() => {
        const IsolatedRedis = require('ioredis');
        (IsolatedRedis as unknown as jest.Mock).mockImplementation(() => mockRedis);
        const {
          getRedis: isolatedGetRedis,
          getRedisInstance: isolatedGetRedisInstance,
        } = require('./redis.service');
        const r1 = isolatedGetRedis(); // first call (lazyConnect:true)
        const r2 = isolatedGetRedisInstance(); // returns same instance
        expect(r1).toBe(r2);
        expect(IsolatedRedis).toHaveBeenCalledTimes(1);
        expect(r1).toEqual(mockRedis);
      });
    });
  });

  describe('allocateIdRange', () => {
    it('allocates a new ID block and stores metadata', async () => {
      mockRedis.incr.mockResolvedValueOnce(1000);
      const result = await allocateIdRange('instance-1');

      expect(result).toEqual({ start: 1000, end: 1999 });
      expect(mockRedis.incr).toHaveBeenCalledWith('url-shortner:range:start:instance-1');
      expect(mockRedis.set).toHaveBeenCalledWith('url-shortner:range:meta:instance-1', '1000-1999');
      expect(mockRedis.expire).toHaveBeenCalledWith('url-shortner:range:meta:instance-1', 3600);
    });

    it('calculates correct end for different block starts', async () => {
      mockRedis.incr.mockResolvedValueOnce(5000);
      const result = await allocateIdRange('instance-2');
      expect(result.end).toBe(5000 + 999);
    });
  });

  describe('getCurrentRange', () => {
    it('returns parsed meta when key exists (branch: meta exists)', async () => {
      mockRedis.get.mockResolvedValueOnce('1000-1999');
      const result = await getCurrentRange('instance-1');
      expect(result).toEqual({ start: 1000, end: 1999 });
      expect(mockRedis.get).toHaveBeenCalledWith('url-shortner:range:meta:instance-1');
    });

    it('allocates new range when meta missing (branch: no meta)', async () => {
      mockRedis.get.mockResolvedValueOnce(null);
      mockRedis.incr.mockResolvedValueOnce(2000);
      const result = await getCurrentRange('instance-1');
      expect(result).toEqual({ start: 2000, end: 2999 });
      expect(mockRedis.incr).toHaveBeenCalled();
    });

    it('allocates new range when meta is malformed (branch: no valid start/end)', async () => {
      mockRedis.get.mockResolvedValueOnce('invalid');
      mockRedis.incr.mockResolvedValueOnce(3000);
      const result = await getCurrentRange('instance-1');
      expect(result).toEqual({ start: 3000, end: 3999 });
    });

    it('handles meta with missing start or end', async () => {
      mockRedis.get.mockResolvedValueOnce('1000-');
      mockRedis.incr.mockResolvedValueOnce(4000);
      const result = await getCurrentRange('instance-1');
      expect(result).toEqual({ start: 4000, end: 4999 });
    });
  });

  describe('getNextId', () => {
    it('returns first ID from fresh range (remaining = BLOCK_SIZE)', async () => {
      mockRedis.get.mockResolvedValueOnce(null); // remaining key missing
      const result = await getNextId('instance-1', 1000);
      expect(result).toBe(1000); // offset = BLOCK_SIZE - BLOCK_SIZE = 0
      expect(mockRedis.decr).toHaveBeenCalledWith('url-shortner:range:remaining:instance-1');
    });

    it('decrements remaining and calculates offset', async () => {
      mockRedis.get.mockResolvedValueOnce('999'); // remaining = 999
      const result = await getNextId('instance-1', 1000);
      expect(result).toBe(1001);
      expect(mockRedis.decr).toHaveBeenCalledWith('url-shortner:range:remaining:instance-1');
    });

    it('allocates new block when range exhausted (branch: remaining <= 0)', async () => {
      mockRedis.get.mockResolvedValueOnce('0'); // remaining = 0
      // Two incr calls: allocateIdRange consumes the first, getNextId consumes the second
      mockRedis.incr.mockResolvedValueOnce(2000).mockResolvedValueOnce(2001);
      const result = await getNextId('instance-1', 1000);
      expect(result).toBe(2001);
      expect(mockRedis.incr).toHaveBeenCalledTimes(2);
      expect(mockRedis.set).toHaveBeenCalledWith('url-shortner:range:remaining:instance-1', 999);
    });
  });

  describe('getNextShortCodeId', () => {
    it('atomically increments the counter above the existing-code high-water mark', async () => {
      const result = await getNextShortCodeId(4);

      expect(mockRedis.eval).toHaveBeenCalledWith(
        expect.stringContaining("redis.call('SET', KEYS[1], current)"),
        1,
        'url-shortner:shortCode:counter',
        '4'
      );
      expect(result).toBe(5);
    });
  });

  describe('resetRange', () => {
    it('deletes remaining and meta keys but NOT the start counter', async () => {
      await resetRange('instance-1');
      expect(mockRedis.del).toHaveBeenCalledWith('url-shortner:range:remaining:instance-1');
      expect(mockRedis.del).toHaveBeenCalledWith('url-shortner:range:meta:instance-1');
      // Should NOT call del on rangeKey (start counter)
      expect(mockRedis.del).not.toHaveBeenCalledWith('url-shortner:range:start:instance-1');
    });
  });

  describe('incrementClickCounter', () => {
    it('increments click counter and sets 24h TTL', async () => {
      await incrementClickCounter('abc123');
      expect(mockRedis.incr).toHaveBeenCalledWith('url-shortner:clicks:abc123');
      expect(mockRedis.expire).toHaveBeenCalledWith('url-shortner:clicks:abc123', 86400);
    });
  });

  describe('getClickCounter', () => {
    it('returns parsed count when key exists', async () => {
      mockRedis.get.mockResolvedValueOnce('42');
      const result = await getClickCounter('abc123');
      expect(result).toBe(42);
    });

    it('returns 0 when key missing', async () => {
      mockRedis.get.mockResolvedValueOnce(null);
      const result = await getClickCounter('abc123');
      expect(result).toBe(0);
    });
  });

  describe('setClickTtl', () => {
    it('sets custom TTL on click counter', async () => {
      await setClickTtl('abc123', 3600);
      expect(mockRedis.expire).toHaveBeenCalledWith('url-shortner:clicks:abc123', 3600);
    });
  });

  describe('cacheNegativeLookup', () => {
    it('sets negative cache with default 5min TTL', async () => {
      await cacheNegativeLookup('nonexistent');
      expect(mockRedis.set).toHaveBeenCalledWith('url-shortner:negative:nonexistent', 'notfound', 'EX', 300);
    });

    it('sets negative cache with custom TTL', async () => {
      await cacheNegativeLookup('nonexistent', 600);
      expect(mockRedis.set).toHaveBeenCalledWith('url-shortner:negative:nonexistent', 'notfound', 'EX', 600);
    });
  });

  describe('isNegativeCached', () => {
    it('returns true when key exists', async () => {
      mockRedis.exists.mockResolvedValueOnce(1);
      const result = await isNegativeCached('abc123');
      expect(result).toBe(true);
    });

    it('returns false when key missing', async () => {
      mockRedis.exists.mockResolvedValueOnce(0);
      const result = await isNegativeCached('abc123');
      expect(result).toBe(false);
    });
  });

  describe('pushClickEvent', () => {
    it('pushes event to Redis stream with all fields', async () => {
      await pushClickEvent('abc123', 'https://referrer.com', 'Mozilla/5.0', '192.168.1.1');
      expect(mockRedis.xadd).toHaveBeenCalledWith(
        'url-shortner:clicks',
        '*',
        'shortCode', 'abc123',
        'timestamp', expect.any(String),
        'referrer', 'https://referrer.com',
        'userAgent', 'Mozilla/5.0',
        'ip', '192.168.1.1'
      );
    });

    it('uses empty strings for optional fields when omitted', async () => {
      await pushClickEvent('abc123');
      expect(mockRedis.xadd).toHaveBeenCalledWith(
        'url-shortner:clicks',
        '*',
        'shortCode', 'abc123',
        'timestamp', expect.any(String),
        'referrer', '',
        'userAgent', '',
        'ip', ''
      );
    });
  });

  describe('generateShortCode (duplicated in redis.service)', () => {
    it('generates base62 code for positive integers', () => {
      expect(generateShortCode(1)).toBe('1');
      expect(generateShortCode(61)).toBe('Z');
      expect(generateShortCode(62)).toBe('10');
      expect(generateShortCode(1000)).toBe('g8');
    });

    it('returns first char for zero', () => {
      expect(generateShortCode(0)).toBe('0');
    });
  });

  describe('decodeShortCode (duplicated in redis.service)', () => {
    it('decodes base62 string to integer', () => {
      expect(decodeShortCode('1')).toBe(1);
      expect(decodeShortCode('Z')).toBe(61);
      expect(decodeShortCode('10')).toBe(62);
      expect(decodeShortCode('g8')).toBe(1000);
    });

    it('throws on empty string', () => {
      expect(() => decodeShortCode('')).toThrow('Cannot decode empty string');
    });

    it('throws on invalid character', () => {
      expect(() => decodeShortCode('!')).toThrow("Invalid base62 character: !");
      expect(() => decodeShortCode('abc!')).toThrow("Invalid base62 character: !");
    });
  });
});