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

const router = Router();

// NOTE: this router is mounted at /api/v1 in app.ts, so paths are relative
// GET /urls - list recent short URLs (rate limited)
router.get('/urls', apiRateLimiter, listUrls);

// POST /urls - create a short URL (rate limited)
router.post('/urls', createUrlRateLimiter, createUrl);

// GET /urls/:shortCode/stats - click analytics (rate limited)
router.get('/urls/:shortCode/stats', apiRateLimiter, getStats);

// DELETE /urls/:shortCode - delete a URL (rate limited)
router.delete('/urls/:shortCode', apiRateLimiter, deleteUrl);

// GET /:shortCode - redirect to original URL (rate limited)
// Must be registered last so it doesn't shadow /urls/* routes
router.get('/:shortCode', redirectRateLimiter, resolveShortUrl);

export default router;