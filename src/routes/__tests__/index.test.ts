// Routes Integration Tests
// Verifies the router wires each HTTP method/path to its controller. Controllers are
// mocked with minimal responding implementations so we test routing only, not logic.

import request from 'supertest';
import express from 'express';
import jwt from 'jsonwebtoken';
import {
  createUrl,
  listUrls,
  getStats,
  deleteUrl,
  resolveShortUrl,
} from '../../controllers/url.controller';
import routes from '../index';
import { optionalAuth } from '../../middleware/auth.middleware';

// Test JWT secret (matches the dev fallback in auth.middleware.ts)
const JWT_SECRET = 'url-shortner-dev-secret';

// Helper to generate a valid JWT token for testing
const generateAuthToken = (userId: string) => {
  return jwt.sign({ userId }, JWT_SECRET);
};

// Mock controllers with response-sending implementations (routes test wiring, not logic)
jest.mock('../../controllers/url.controller', () => ({
  createUrl: jest.fn((_req, res) =>
    res.status(201).json({ success: true, data: { shortCode: 'testcode' } })
  ),
  listUrls: jest.fn((_req, res) =>
    res.status(200).json({ success: true, data: [] })
  ),
  getStats: jest.fn((_req, res) =>
    res.status(200).json({ success: true, data: { shortCode: 'testcode', clicks: 5 } })
  ),
  deleteUrl: jest.fn((_req, res) => res.status(204).send()),
  resolveShortUrl: jest.fn((_req, res) => res.redirect(301, 'https://example.com')),
}));

describe('Routes', () => {
  let app: express.Application;
  let authToken: string;

  beforeEach(() => {
    jest.clearAllMocks();
    app = express();
    // Apply optionalAuth middleware before routes so req.user gets set from JWT (or null for anonymous)
    app.use('/api/v1', optionalAuth);
    app.use('/api/v1', routes);
    // Generate a test auth token for protected routes
    authToken = generateAuthToken('test-user-id');
  });

  describe('GET /api/v1/urls', () => {
    it('routes to listUrls', async () => {
      const response = await request(app)
        .get('/api/v1/urls')
        .set('Authorization', `Bearer ${authToken}`);
      expect(response.status).toBe(200);
      expect(Array.isArray(response.body.data)).toBe(true);
      expect(listUrls).toHaveBeenCalledTimes(1);
    });
  });

  describe('POST /api/v1/urls', () => {
    it('routes to createUrl', async () => {
      const response = await request(app)
        .post('/api/v1/urls')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ url: 'https://example.com' });
      expect(response.status).toBe(201);
      expect(response.body.data).toHaveProperty('shortCode', 'testcode');
      expect(createUrl).toHaveBeenCalledTimes(1);
    });
  });

  describe('GET /api/v1/urls/:shortCode/stats', () => {
    it('routes to getStats', async () => {
      const response = await request(app)
        .get('/api/v1/urls/testcode/stats')
        .set('Authorization', `Bearer ${authToken}`);
      expect(response.status).toBe(200);
      expect(response.body.data).toHaveProperty('clicks', 5);
      expect(getStats).toHaveBeenCalledTimes(1);
    });
  });

  describe('DELETE /api/v1/urls/:shortCode', () => {
    it('routes to deleteUrl', async () => {
      const response = await request(app)
        .delete('/api/v1/urls/testcode')
        .set('Authorization', `Bearer ${authToken}`);
      expect(response.status).toBe(204);
      expect(deleteUrl).toHaveBeenCalledTimes(1);
    });
  });

  describe('GET /api/v1/:shortCode (redirect)', () => {
    it('routes to resolveShortUrl', async () => {
      // Optional auth - no token should still work
      const response = await request(app).get('/api/v1/testcode');
      expect(response.status).toBe(301);
      expect(response.header.location).toBe('https://example.com');
      expect(resolveShortUrl).toHaveBeenCalledTimes(1);
    });
  });
});