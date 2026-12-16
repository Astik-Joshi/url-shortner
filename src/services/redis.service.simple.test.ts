// Simple Redis Service Tests
import Redis from 'ioredis';

// Mock ioredis
jest.mock('ioredis');

// Mock config
jest.mock('../config/env', () => ({
  env: { redisUrl: 'redis://localhost:6379' },
}));

describe('Redis Service Exports', () => {
  it('exports getRedis and getRedisInstance functions', async () => {
    // Clear modules to reset singleton between tests
    jest.resetModules();

    const redisService = require('./redis.service');

    expect(typeof redisService.getRedis).toBe('function');
    expect(typeof redisService.getRedisInstance).toBe('function');
  });
});