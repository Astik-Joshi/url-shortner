import request from 'supertest';
import express from 'express';
import mongoose from 'mongoose';
import { Request, Response } from 'express';
import { createUrl, resolveShortUrl, getStats, deleteUrl } from '../url.controller';
import Url from '../../models/Url';
import { getRedis, resetRange } from '../../services/redis.service';
import { isNegativeCached } from '../../services/redis.service';

// Create a test Express app
const createTestApp = () => {
  const app = express();
  app.use(express.json());

  // Mock authentication middleware - set req.user
  app.use((req, res, next) => {
    req.user = null; // Unauthenticated by default
    next();
  });

  // Routes
  app.post('/api/v1/urls', createUrl);
  app.get('/:shortCode', resolveShortUrl);
  app.get('/api/v1/urls/:shortCode/stats', getStats);
  app.delete('/api/v1/urls/:shortCode', deleteUrl);

  return app;
};

describe('URL Controller', () => {
  let app: express.Express;

  beforeAll(async () => {
    app = createTestApp();

    // Connect to test MongoDB
    await mongoose.connect(process.env.MONGODB_URI || 'mongodb://localhost:27017/url-shortner-test', {
      serverSelectionTimeoutMS: 5000,
    });
  });

  afterAll(async () => {
    // Clean up test database
    await Url.deleteMany({});
    await mongoose.connection.close();

    // Reset Redis range and close the connection so Jest can exit
    try {
      await resetRange('default');
      const redis = getRedis();
      if (redis.status === 'ready') {
        await redis.quit();
      } else {
        redis.disconnect();
      }
    } catch (e) {
      // Redis might not be available
    }
  });

  beforeEach(async () => {
    // Clear URLs before each test
    await Url.deleteMany({});
    try {
      await resetRange('default');
    } catch (e) {
      // Ignore
    }
    // Clear negative cache in Redis
    try {
      const redis = getRedis();
      const keys = await redis.keys('url-shortner:negative:*');
      if (keys.length > 0) {
        await redis.del(...keys);
      }
    } catch (e) {
      // Ignore if Redis not available
    }
  });

  describe('POST /api/v1/urls - Create URL', () => {
    it('should create a short URL with valid input', async () => {
      const response = await request(app)
        .post('/api/v1/urls')
        .send({ originalUrl: 'https://example.com/test' })
        .expect(201);

      expect(response.body.success).toBe(true);
      expect(response.body.data).toHaveProperty('shortCode');
      expect(response.body.data.originalUrl).toBe('https://example.com/test');
      expect(response.body.data.clickCount).toBe(0);
      expect(response.body.message).toBe('Short URL created successfully');
    });

    it('should seed the ID counter above existing generated short codes', async () => {
      const counterKey = 'url-shortner:shortCode:counter';
      await getRedis().del(counterKey);
      await new Url({
        originalUrl: 'https://example.com/already-exists',
        shortCode: '1',
      }).save();

      try {
        const response = await request(app)
          .post('/api/v1/urls')
          .send({ originalUrl: 'https://example.com/new' })
          .expect(201);

        expect(response.body.data.shortCode).toBe('2');
      } finally {
        await getRedis().del(counterKey);
      }
    });

    it('should recover from an out-of-sync ID counter collision', async () => {
      const counterKey = 'url-shortner:shortCode:counter';
      await getRedis().set(counterKey, '0');
      await new Url({
        originalUrl: 'https://example.com/already-exists',
        shortCode: '1',
      }).save();

      try {
        const response = await request(app)
          .post('/api/v1/urls')
          .send({ originalUrl: 'https://example.com/new' })
          .expect(201);

        expect(response.body.data.shortCode).toBe('2');
      } finally {
        await getRedis().del(counterKey);
      }
    });

    it('should create URL with custom alias', async () => {
      const response = await request(app)
        .post('/api/v1/urls')
        .send({
          originalUrl: 'https://example.com/custom',
          customAlias: 'myalias123',
        })
        .expect(201);

      expect(response.body.success).toBe(true);
      expect(response.body.data.shortCode).toBe('myalias123');
      expect(response.body.data.customAlias).toBe('myalias123');
    });

    it('should reject missing originalUrl', async () => {
      const response = await request(app)
        .post('/api/v1/urls')
        .send({})
        .expect(400);

      expect(response.body.success).toBe(false);
      expect(response.body.error).toBe('Original URL is required');
    });

    it('should reject invalid URL format', async () => {
      const response = await request(app)
        .post('/api/v1/urls')
        .send({ originalUrl: 'not-a-url' })
        .expect(400);

      expect(response.body.success).toBe(false);
      expect(response.body.error).toBe('Invalid URL format');
    });

    it('should reject non-http/https URLs', async () => {
      const response = await request(app)
        .post('/api/v1/urls')
        .send({ originalUrl: 'ftp://example.com/file' })
        .expect(400);

      expect(response.body.success).toBe(false);
      expect(response.body.error).toBe('Only http:// and https:// URLs are allowed');
    });

    it('should reject custom alias with invalid characters', async () => {
      const response = await request(app)
        .post('/api/v1/urls')
        .send({
          originalUrl: 'https://example.com/test',
          customAlias: 'my-alias!',
        })
        .expect(400);

      expect(response.body.success).toBe(false);
      expect(response.body.error).toBe('Custom alias must be alphanumeric');
    });

    it('should reject custom alias too long', async () => {
      const longAlias = 'a'.repeat(33);
      const response = await request(app)
        .post('/api/v1/urls')
        .send({
          originalUrl: 'https://example.com/test',
          customAlias: longAlias,
        })
        .expect(400);

      expect(response.body.success).toBe(false);
      expect(response.body.error).toBe('Custom alias too long (max 32 characters)');
    });

    it('should reject duplicate custom alias', async () => {
      // Create first URL
      await request(app)
        .post('/api/v1/urls')
        .send({
          originalUrl: 'https://example.com/first',
          customAlias: 'duplicate',
        })
        .expect(201);

      // Try to create second with same alias
      const response = await request(app)
        .post('/api/v1/urls')
        .send({
          originalUrl: 'https://example.com/second',
          customAlias: 'duplicate',
        })
        .expect(409);

      expect(response.body.success).toBe(false);
      expect(response.body.error).toBe('Custom alias already taken');
    });
  });

  describe('GET /:shortCode - Redirect', () => {
    let createdShortCode: string;

    beforeEach(async () => {
      // Create a test URL
      const createRes = await request(app)
        .post('/api/v1/urls')
        .send({ originalUrl: 'https://example.com/redirect-test' })
        .expect(201);

      createdShortCode = createRes.body.data.shortCode;
    });

    it('should redirect to original URL', async () => {
      const response = await request(app)
        .get(`/${createdShortCode}`)
        .redirects(0)
        .expect(302);

      expect(response.headers.location).toBe('https://example.com/redirect-test');
    });

    it('should return 404 for non-existent short code (negative-cache hit)', async () => {
      const response = await request(app)
        .get('/nonexistent123')
        .expect(404);

      expect(response.body.success).toBe(false);
      expect(response.body.error).toBe('This short URL no longer exists');
    });

    it('should return 404 for DB miss (no negative cache)', async () => {
      // Ensure negative cache is cleared before test
      const redis = getRedis();
      await redis.del('url-shortner:negative:testdbmiss');

      const response = await request(app)
        .get('/testdbmiss123')
        .expect(404);

      expect(response.body.success).toBe(false);
      expect(response.body.error).toBe('This short URL no longer exists');
    });

    it('should return 410 for expired URL', async () => {
      // Create an expired URL directly in DB
      const expiredUrl = new Url({
        originalUrl: 'https://example.com/expired',
        shortCode: 'expired123',
        expiresAt: new Date(Date.now() - 1000), // 1 second ago
        clickCount: 0,
        clicksByDay: {},
        referrers: {},
        devices: {},
        browsers: {},
        countries: {},
      });
      await expiredUrl.save();

      const response = await request(app)
        .get('/expired123')
        .expect(410);

      expect(response.body.error).toBe('This short URL has expired');
      expect(response.body.statusCode).toBe(410);
    });

    it('should reject self-referencing URL (same domain as request host)', async () => {
      // Create a URL with localhost domain and send request with Host: localhost
      const createRes = await request(app)
        .post('/api/v1/urls')
        .set('Host', 'localhost')
        .send({ originalUrl: 'https://localhost:3000/test' })
        .expect(400);

      expect(createRes.body.success).toBe(false);
      expect(createRes.body.error).toBe('Cannot create short URL for the same domain');
    });
  });

  // Test A: Create URL with customAlias "promo" - assert redis del was called
  it('should create URL with custom alias promo and assert negative cache del', async () => {
    const response = await request(app)
      .post('/api/v1/urls')
      .send({ originalUrl: 'https://example.com/promo', customAlias: 'promo' })
      .expect(201);

    expect(response.body.success).toBe(true);
    expect(response.body.data.shortCode).toBe('promo');
    expect(response.body.data.customAlias).toBe('promo');
    // Assert that redis.del was called with "url-shortner:negative:promo"
    expect(del).toHaveBeenCalledWith('url-shortner:negative:promo');
  });

  // Test B: Lookup with negative cache - 404 with no retry-after
  it('should return 404 for alias promo when not found and no retry-after header', async () => {
    // Reset all mocks so state doesn't leak between tests
    jest.clearAllMocks();

    // Configure mocks for this test scenario
    // Cache get returns null (code not in Redis cache)
    (getRedis().get as jest.Mock).mockResolvedValue(null);
    // getNegativeCacheReason returns "notfound"
    (getNegativeCacheReason as jest.Mock).mockResolvedValue('notfound');
    // Url.findOne returns null (no DB record)
    Url.findOne.mockResolvedValueOnce(null);

    // First lookup: should return 404 due to negative cache
    const response = await request(app).get('/promo').expect(404);

    expect(response.body.success).toBe(false);
    expect(response.body.error).toBe('This short URL no longer exists');
    // Assert no retry-after header
    expect(response.headers['retry-after']).toBeUndefined();
  });
});

  describe('GET /api/v1/urls/:shortCode/stats - Get Stats', () => {
    let createdShortCode: string;

    beforeEach(async () => {
      const createRes = await request(app)
        .post('/api/v1/urls')
        .send({ originalUrl: 'https://example.com/stats-test' })
        .expect(201);

      createdShortCode = createRes.body.data.shortCode;
    });

    it('should return stats for existing URL', async () => {
      const response = await request(app)
        .get(`/api/v1/urls/${createdShortCode}/stats`)
        .expect(200);

      expect(response.body.success).toBe(true);
      expect(response.body.data.shortCode).toBe(createdShortCode);
      expect(response.body.data.originalUrl).toBe('https://example.com/stats-test');
      expect(response.body.data.clickCount).toBe(0);
      expect(response.body.data).toHaveProperty('clicksByDay');
      expect(response.body.data).toHaveProperty('referrers');
      expect(response.body.data).toHaveProperty('devices');
      expect(response.body.data).toHaveProperty('browsers');
      expect(response.body.data).toHaveProperty('countries');
      expect(response.body.data).toHaveProperty('isActive');
    });

    it('should return 404 for non-existent URL', async () => {
      const response = await request(app)
        .get('/api/v1/urls/nonexistent/stats')
        .expect(404);

      expect(response.body.success).toBe(false);
      expect(response.body.error).toBe('Short URL not found');
    });
  });

  describe('DELETE /api/v1/urls/:shortCode - Delete URL', () => {
    let createdShortCode: string;

    beforeEach(async () => {
      const createRes = await request(app)
        .post('/api/v1/urls')
        .send({ originalUrl: 'https://example.com/delete-test' })
        .expect(201);

      createdShortCode = createRes.body.data.shortCode;
    });

    it('should delete existing URL', async () => {
      const response = await request(app)
        .delete(`/api/v1/urls/${createdShortCode}`)
        .expect(200);

      expect(response.body.success).toBe(true);
      expect(response.body.message).toBe('Short URL deleted successfully');

      // Verify it's deleted
      await request(app)
        .get(`/api/v1/urls/${createdShortCode}/stats`)
        .expect(404);
    });

    it('should return 404 for non-existent URL', async () => {
      const response = await request(app)
        .delete('/api/v1/urls/nonexistent')
        .expect(404);

      expect(response.body.success).toBe(false);
      expect(response.body.error).toBe('Short URL not found');
    });

it('should return 400 for missing short code', async () => {
      // Express routing never matches an empty :shortCode param, so the
      // defensive 400 guard is exercised via a direct controller invocation
      const mockReq = { params: {} } as unknown as Request;
      const mockRes = {
        status: jest.fn().mockReturnThis(),
        json: jest.fn(),
      } as unknown as Response;

      await deleteUrl(mockReq as Request, mockRes as Response, jest.fn());

      expect(mockRes.status).toHaveBeenCalledWith(400);
      expect(mockRes.json).toHaveBeenCalledWith(
        expect.objectContaining({ error: 'Short code is required' })
      );
    });

    it('should return 400 for missing short code in getStats', async () => {
      const mockReq = { params: {} } as unknown as Request;
      const mockRes = {
        status: jest.fn().mockReturnThis(),
        json: jest.fn(),
      } as unknown as Response;

      await getStats(mockReq as Request, mockRes as Response, jest.fn());

      expect(mockRes.status).toHaveBeenCalledWith(400);
      expect(mockRes.json).toHaveBeenCalledWith(
        expect.objectContaining({ error: 'Short code is required' })
      );
    });

    it('should return 500 when database throws during delete', async () => {
      // First create a URL with the short code so findOne succeeds
      // and we proceed to the findOneAndDelete call that's being spied on
      const createRes = await request(app)
        .post('/api/v1/urls')
        .send({ originalUrl: 'https://example.com/test-delete' })
        .expect(201);

      const shortCode = createRes.body.data.shortCode;

      const spy = jest.spyOn(Url, 'findOneAndDelete').mockRejectedValueOnce(new Error('DB down'));

      const mockReq = { params: { shortCode } } as unknown as Request;
      const mockRes = {
        status: jest.fn().mockReturnThis(),
        json: jest.fn(),
      } as unknown as Response;

      await deleteUrl(mockReq as Request, mockRes as Response, jest.fn());

      expect(mockRes.status).toHaveBeenCalledWith(500);
      expect(mockRes.json).toHaveBeenCalledWith(
        expect.objectContaining({ error: 'Internal server error' })
      );

      spy.mockRestore();
    });

    it('should return 500 when database throws during stats', async () => {
      const spy = jest.spyOn(Url, 'findOne').mockRejectedValueOnce(new Error('DB down'));

      const mockReq = { params: { shortCode: 'somecode' } } as unknown as Request;
      const mockRes = {
        status: jest.fn().mockReturnThis(),
        json: jest.fn(),
      } as unknown as Response;

      await getStats(mockReq as Request, mockRes as Response, jest.fn());

      expect(mockRes.status).toHaveBeenCalledWith(500);
      expect(mockRes.json).toHaveBeenCalledWith(
        expect.objectContaining({ error: 'Internal server error' })
      );

      spy.mockRestore();
    });

    it('should return 404 from stats negative cache when recently looked up', async () => {
      // Prime the negative cache via a redirect lookup first
      await request(app).get('/neverexisted999').expect(404);

      const response = await request(app)
        .get('/api/v1/urls/neverexisted999/stats')
        .expect(404);

      expect(response.body.error).toBe('This short URL no longer exists');
    });
  });
});