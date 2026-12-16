import request from 'supertest';
import express from 'express';
import jwt from 'jsonwebtoken';
import { authenticate, optionalAuth } from '../auth.middleware';

// Suppress TypeScript error about missing jsonwebtoken types at runtime
// The jwt module is available at runtime via the package

describe('Auth Middleware', () => {
  const JWT_SECRET = 'test-secret-key';

  // Test app with authenticate middleware
  const createAuthApp = () => {
    const app = express();
    app.use(authenticate);
    app.get('/test', (req, res) => {
      res.json({
        success: true,
        user: (req as any).user,
      });
    });
    return app;
  };

  // Test app with optionalAuth middleware
  const createOptionalAuthApp = () => {
    const app = express();
    app.use(optionalAuth);
    app.get('/test', (req, res) => {
      res.json({
        success: true,
        user: (req as any).user,
      });
    });
    return app;
  };

  describe('authenticate', () => {
    let app: express.Express;

    beforeAll(() => {
      process.env.JWT_SECRET = JWT_SECRET;
      app = createAuthApp();
    });

    it('should set req.user to null when no auth header', async () => {
      const response = await request(app)
        .get('/test')
        .expect(200);

      expect(response.body.success).toBe(true);
      expect(response.body.user).toBeNull();
    });

    it('should set req.user to null when auth header is missing Bearer', async () => {
      const response = await request(app)
        .get('/test')
        .set('Authorization', 'Basic dXNlcjpwYXNz')
        .expect(200);

      expect(response.body.user).toBeNull();
    });

    it('should set req.user to null when token is empty', async () => {
      const response = await request(app)
        .get('/test')
        .set('Authorization', 'Bearer ')
        .expect(200);

      expect(response.body.user).toBeNull();
    });

    it('should set req.user to null when token is invalid', async () => {
      const response = await request(app)
        .get('/test')
        .set('Authorization', 'Bearer invalid.token.here')
        .expect(200);

      expect(response.body.user).toBeNull();
    });

    it('should set req.user to null when token is expired', async () => {
      const expiredToken = jwt.sign(
        { userId: 'user123', exp: Math.floor(Date.now() / 1000) - 3600 },
        JWT_SECRET
      );

      const response = await request(app)
        .get('/test')
        .set('Authorization', `Bearer ${expiredToken}`)
        .expect(200);

      expect(response.body.user).toBeNull();
    });

    it('should set req.user with userId when token is valid with userId', async () => {
      const validToken = jwt.sign(
        { userId: 'user123' },
        JWT_SECRET,
        { expiresIn: '1h' }
      );

      const response = await request(app)
        .get('/test')
        .set('Authorization', `Bearer ${validToken}`)
        .expect(200);

      expect(response.body.success).toBe(true);
      expect(response.body.user).toEqual({ id: 'user123' });
    });

    it('should set req.user with id when token has id field', async () => {
      const validToken = jwt.sign(
        { id: 'user456' },
        JWT_SECRET,
        { expiresIn: '1h' }
      );

      const response = await request(app)
        .get('/test')
        .set('Authorization', `Bearer ${validToken}`)
        .expect(200);

      expect(response.body.user).toEqual({ id: 'user456' });
    });
  });

  describe('optionalAuth', () => {
    let app: express.Express;

    beforeAll(() => {
      process.env.JWT_SECRET = JWT_SECRET;
      app = createOptionalAuthApp();
    });

    it('should set req.user to null when no auth header', async () => {
      const response = await request(app)
        .get('/test')
        .expect(200);

      expect(response.body.user).toBeNull();
    });

    it('should set req.user with full info when token is valid', async () => {
      const validToken = jwt.sign(
        { userId: 'user123', email: 'test@example.com' },
        JWT_SECRET,
        { expiresIn: '1h' }
      );

      const response = await request(app)
        .get('/test')
        .set('Authorization', `Bearer ${validToken}`)
        .expect(200);

      expect(response.body.success).toBe(true);
      expect(response.body.user).toEqual({
        id: 'user123',
        email: 'test@example.com',
      });
    });

    it('should set req.user to null when token is invalid', async () => {
      const response = await request(app)
        .get('/test')
        .set('Authorization', 'Bearer invalid')
        .expect(200);

      expect(response.body.user).toBeNull();
    });
  });
});