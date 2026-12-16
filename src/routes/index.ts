import { Router, Request, Response, NextFunction } from 'express';
import {
  createUrl,
  listUrls,
  resolveShortUrl,
  getStats,
  deleteUrl,
} from '../controllers/url.controller';
import {
  defaultRateLimiter,
  apiRateLimiter,
  createUrlRateLimiter,
  redirectRateLimiter,
} from '../middleware/rate-limit.middleware';
import {
  authenticate,
  optionalAuth,
  requireAuth,
} from '../middleware/auth.middleware';

const router = Router();

// NOTE: this router is mounted at /api/v1 in app.ts, so paths are relative

// GET /urls - list recent short URLs (rate limited, optional auth)
router.get('/urls', apiRateLimiter, authenticate, listUrls);

// POST /urls - create a short URL (rate limited, optional auth)
router.post('/urls', createUrlRateLimiter, authenticate, createUrl);

// GET /urls/:shortCode/stats - click analytics (rate limited, optional auth)
router.get('/urls/:shortCode/stats', apiRateLimiter, authenticate, getStats);

// DELETE /urls/:shortCode - delete a URL (rate limited, optional auth)
router.delete('/urls/:shortCode', apiRateLimiter, authenticate, deleteUrl);

// GET /:shortCode - redirect to original URL (rate limited, optional auth)
// Must be registered last so it doesn't shadow /urls/* routes
router.get('/:shortCode', redirectRateLimiter, authenticate, resolveShortUrl);

export default router;