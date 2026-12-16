// Rate Limiting Middleware Tests
// Each limiter is a module-level singleton with an in-memory store, so counters
// persist across tests in this file. Every hammer test therefore only asserts the
// FINAL response (guaranteed past the limit), never intermediate statuses.

import request from 'supertest';
import express from 'express';
import {
  defaultRateLimiter,
  apiRateLimiter,
  createUrlRateLimiter,
  redirectRateLimiter,
  combinedRateLimiter,
} from '../rate-limit.middleware';

describe('Rate Limiting Middleware', () => {
  const makeApp = (handler: express.RequestHandler) => {
    const app = express();
    app.use(handler);
    app.get('/test', (_req, res) => res.json({ success: true }));
    return app;
  };

  // Runs FIRST so its limiters still have fresh counters.
  describe('combinedRateLimiter', () => {
    it('calls next() when the limiter allows the request', async () => {
      const app = makeApp(combinedRateLimiter([{ limiter: createUrlRateLimiter }]));
      const response = await request(app).get('/test');
      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
    });

    it('returns the limiter 429 body when a limiter rejects', async () => {
      const app = makeApp(combinedRateLimiter([{ limiter: apiRateLimiter }]));
      let last = await request(app).get('/test');
      for (let i = 0; i < 31; i++) {
        last = await request(app).get('/test');
      }
      expect(last.status).toBe(429);
      expect(last.body).toEqual({
        success: false,
        error: 'API rate limit exceeded. Maximum 30 requests per minute.',
        statusCode: 429,
      });
    });
  });

  describe('createUrlRateLimiter', () => {
    it('returns 429 once more than 5 requests arrive in a minute', async () => {
      const app = makeApp(createUrlRateLimiter);
      let last = await request(app).get('/test');
      for (let i = 0; i < 8; i++) {
        last = await request(app).get('/test');
      }
      expect(last.status).toBe(429);
      expect(last.body).toEqual({
        success: false,
        error: 'URL creation rate limit exceeded. Maximum 5 short URLs per minute per IP.',
        statusCode: 429,
      });
    });
  });

  describe('apiRateLimiter', () => {
    it('returns 429 once more than 30 requests arrive in a minute', async () => {
      const app = makeApp(apiRateLimiter);
      let last = await request(app).get('/test');
      for (let i = 0; i < 33; i++) {
        last = await request(app).get('/test');
      }
      expect(last.status).toBe(429);
      expect(last.body).toEqual({
        success: false,
        error: 'API rate limit exceeded. Maximum 30 requests per minute.',
        statusCode: 429,
      });
    });
  });

  describe('redirectRateLimiter', () => {
    it('allows requests under the 200-per-minute limit', async () => {
      const app = makeApp(redirectRateLimiter);
      const first = await request(app).get('/test');
      expect(first.status).toBe(200);
      expect(first.body.success).toBe(true);
    });

    it('returns 429 once more than 200 requests arrive in a minute', async () => {
      const app = makeApp(redirectRateLimiter);
      let last = await request(app).get('/test');
      for (let i = 0; i < 202; i++) {
        last = await request(app).get('/test');
      }
      expect(last.status).toBe(429);
      expect(last.body).toEqual({
        success: false,
        error: 'Too many redirects, please slow down.',
        statusCode: 429,
      });
    });
  });

  describe('defaultRateLimiter', () => {
    it('returns 429 once more than 100 requests arrive in 15 minutes', async () => {
      const app = makeApp(defaultRateLimiter);
      let last = await request(app).get('/test');
      for (let i = 0; i < 102; i++) {
        last = await request(app).get('/test');
      }
      expect(last.status).toBe(429);
      expect(last.body).toEqual({
        success: false,
        error: 'Too many requests, please try again later.',
        statusCode: 429,
      });
    });
  });
});