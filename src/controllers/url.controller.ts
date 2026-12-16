// URL controllers - handle create, resolve, stats, delete
import { Request, Response, NextFunction } from 'express';
import Url from '../models/Url';
import { decode as decodeShortCode, generateShortCode } from '../lib/base62';
import {
  getRedis,
  getNextShortCodeId,
  incrementClickCounter,
  cacheNegativeLookup,
  isNegativeCached,
  getNegativeCacheReason,
  pushClickEvent,
} from '../services/redis.service';
import { env } from '../config/env';
import logger from '../lib/logger';
import { createUrlSchema, type CreateUrlInput } from '../validations/url.validation';

const CACHE_URL_PREFIX = 'url-shortner:url:';
const NEGATIVE_TTL_SECONDS = 300;
const DEFAULT_CACHE_TTL_SECONDS = 86400;
const MAX_SHORT_CODE_COLLISION_RETRIES = 5;

const isShortCodeDuplicateError = (error: unknown): boolean => {
  if (typeof error !== 'object' || error === null) {
    return false;
  }

  const mongoError = error as { code?: unknown; keyPattern?: unknown };
  return mongoError.code === 11000
    && typeof mongoError.keyPattern === 'object'
    && mongoError.keyPattern !== null
    && 'shortCode' in mongoError.keyPattern;
};

// ============================================================
// Create new short URL
// ============================================================

export const createUrl = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    // Validate request body using Zod
    console.error('DEBUG: req.body =', JSON.stringify(req.body));
    const result = createUrlSchema.safeParse(req.body);

    if (!result.success) {
      console.error('DEBUG: Zod error =', JSON.stringify(result.error.issues));
      // Map Zod error messages to user-friendly messages
      // Find the primary issue for each field and return a single message
      const errorMessages: string[] = [];

      for (const issue of result.error.issues) {
        const path = issue.path.join('.');

        if (path.includes('originalUrl')) {
          // Only add one message per field; prioritize in order:
          // 1. Type/size issues → "Original URL is required"
          // 2. Format validation → "Invalid URL format"
          // 3. Scheme validation → "Only http:// and https:// URLs are allowed"
          // Skip if we already added a message for this field
          if (errorMessages.some((m) => m.startsWith('Original URL') || m.startsWith('Invalid URL') || m.startsWith('Only http'))) {
            continue;
          }

          if (issue.code === 'invalid_type' || issue.code === 'too_small' || issue.code === 'too_big') {
            errorMessages.push('Original URL is required');
          } else if (issue.message === 'Must be a valid URL') {
            errorMessages.push('Invalid URL format');
          } else if (issue.message.includes('Only http')) {
            errorMessages.push('Only http:// and https:// URLs are allowed');
          } else {
            // Only add if we haven't added a message for this field yet
            if (!errorMessages.some((m) => path.includes('originalUrl'))) {
              errorMessages.push(issue.message);
            }
          }
        } else if (path.includes('customAlias')) {
          // Only add one message per field
          if (errorMessages.some((m) => m.startsWith('Custom alias'))) {
            continue;
          }

          if (issue.message.includes('alphanumeric')) {
            errorMessages.push('Custom alias must be alphanumeric');
          } else if (issue.message.includes('too long')) {
            errorMessages.push('Custom alias too long (max 32 characters)');
          } else {
            errorMessages.push(issue.message);
          }
        } else {
          errorMessages.push(issue.message);
        }
      }

      res.status(400).json({
        success: false,
        error: errorMessages.join(', '),
        statusCode: 400,
      });
      return;
    }

    const originalUrl = result.data.originalUrl;
    const customAlias = result.data.customAlias;
    const expiresAt = result.data.expiresAt;

    console.error('DEBUG: originalUrl =', JSON.stringify(originalUrl));
    console.error('DEBUG: !originalUrl check =', !originalUrl, 'type:', typeof originalUrl);

    console.error('DEBUG: About to send 400, originalUrl =', originalUrl, 'type:', typeof originalUrl, 'falsy:', !originalUrl);

    if (!originalUrl) {
      res.status(400).json({
        success: false,
        error: 'Original URL is required',
        statusCode: 400,
      });
      return;
    }

    // Validate URL scheme - only http/https allowed
    // Only check scheme if the URL is syntactically valid; invalid URLs get "Invalid URL format"
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(originalUrl);
    } catch {
      res.status(400).json({
        success: false,
        error: 'Invalid URL format',
        statusCode: 400,
      });
      return;
    }

    // If we get here, the URL is syntactically valid; now check the scheme
    if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
      res.status(400).json({
        success: false,
        error: 'Only http:// and https:// URLs are allowed',
        statusCode: 400,
      });
      return;
    }

    // Reject self-referencing URLs (cannot short to own domain)
    const reqHost = (req.hostname || '').toLowerCase();
    const urlHost = new URL(originalUrl).hostname;
    if (reqHost && reqHost === urlHost) {
      res.status(400).json({
        success: false,
        error: 'Cannot create short URL for the same domain',
        statusCode: 400,
      });
      return;
    }

    let parsedExpiresAt: Date | null = null;
    if (expiresAt !== undefined && expiresAt !== null && expiresAt !== '') {
      const candidate = new Date(expiresAt);
      if (Number.isNaN(candidate.getTime())) {
        res.status(400).json({
          success: false,
          error: 'Invalid expiresAt date',
          statusCode: 400,
        });
        return;
      }
      if (candidate.getTime() <= Date.now()) {
        res.status(400).json({
          success: false,
          error: 'expiresAt must be in the future',
          statusCode: 400,
        });
        return;
      }
      parsedExpiresAt = candidate;
    }

    let shortCode: string;

    if (customAlias) {
      // Validate custom alias format (alphanumeric, reasonable length)
      if (!/^[a-zA-Z0-9]+$/.test(customAlias)) {
        res.status(400).json({
          success: false,
          error: 'Custom alias must be alphanumeric',
          statusCode: 400,
        });
        return;
      }
      if (customAlias.length > 32) {
        res.status(400).json({
          success: false,
          error: 'Custom alias too long (max 32 characters)',
          statusCode: 400,
        });
        return;
      }

      // Check if custom alias already exists
      const existing = await Url.findOne({ $or: [{ shortCode: customAlias }, { customAlias }] });
      if (existing) {
        res.status(409).json({
          success: false,
          error: 'Custom alias already taken',
          statusCode: 409,
        });
        return;
      }
      shortCode = customAlias;
    } else {
      const counterKey = 'url-shortner:shortCode:counter';
      let highestExistingId = 0;
      if (!(await getRedis().exists(counterKey))) {
        const existingShortCodes = await Url.distinct('shortCode');
        highestExistingId = existingShortCodes.reduce((highest, code) => {
          try {
            const id = decodeShortCode(code);
            return Number.isSafeInteger(id) && generateShortCode(id) === code
              ? Math.max(highest, id)
              : highest;
          } catch {
            return highest;
          }
        }, 0);
      }

      const nextId = await getNextShortCodeId(highestExistingId);
      shortCode = generateShortCode(nextId);
    }

    // Determine userId from auth middleware (req.user set to payload or null)
    const userId = (req as any).user?.id || null;

    const urlDoc = new Url({
      originalUrl,
      shortCode,
      userId,
      ...(customAlias ? { customAlias } : {}),
      ...(parsedExpiresAt ? { expiresAt: parsedExpiresAt } : {}),
      clickCount: 0,
      clicksByDay: {},
      referrers: {},
      devices: {},
      browsers: {},
      countries: {},
    });

    let saveAttempts = 0;
    while (true) {
      try {
        await urlDoc.save();

        // Clear any negative cache key for this shortCode since URL now exists
        try {
          const redisClient = getRedis();
          await redisClient.del(`url-shortner:negative:${shortCode}`);
        } catch {
          // Non-fatal
        }

        break;
      } catch (error) {
        if (
          customAlias
          || !isShortCodeDuplicateError(error)
          || saveAttempts >= MAX_SHORT_CODE_COLLISION_RETRIES
        ) {
          throw error;
        }

        saveAttempts += 1;
        const nextId = await getNextShortCodeId(decodeShortCode(shortCode));
        shortCode = generateShortCode(nextId);
        urlDoc.shortCode = shortCode;
      }
    }

    res.status(201).json({
      success: true,
      data: {
        id: urlDoc._id,
        originalUrl: urlDoc.originalUrl,
        shortCode: urlDoc.shortCode,
        customAlias: urlDoc.customAlias,
        expiresAt: urlDoc.expiresAt,
        clickCount: urlDoc.clickCount,
        createdAt: urlDoc.createdAt,
      },
      message: 'Short URL created successfully',
    });
  } catch (error: any) {
    logger.error({ error }, 'Error creating URL');
    console.error('CATCH ERROR:', error.message, error.stack);
    res.status(500).json({
      success: false,
      error: 'Internal server error',
      statusCode: 500,
    });
  }
};

// ============================================================
// Redirect short URL (cache-aside with negative caching)
// ============================================================

export const resolveShortUrl = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    // Normalize shortCode from req.params (may be string | string[] in Express 5)
    const shortCode = req.params.shortCode as string || String(req.params.shortCode);

    if (!shortCode) {
      res.status(400).json({
        success: false,
        error: 'Short code is required',
        statusCode: 400,
      });
      return;
    }

    // Cache-aside: Check Redis first, then fall back to MongoDB
    let redisClient: ReturnType<typeof getRedis> | null = null;
    try {
      redisClient = getRedis();
      // Verify connectivity before trusting cache reads; a down Redis would
      // otherwise throw inside the hot path
      if (redisClient.status !== 'ready' && redisClient.status !== 'connecting') {
        redisClient = null;
      }
    } catch {
      // Redis non-fatal - continue with MongoDB only
      redisClient = null;
    }

    let urlDoc = null;

    if (redisClient) {
      // Try Redis cache first
      const redisUrl = await redisClient.get(`${CACHE_URL_PREFIX}${shortCode}`);

      if (redisUrl) {
        // Cache hit - log the click and redirect
        // Use 302 (Found) instead of 301 (Moved Permanently) so browsers
        // don't cache the redirect and bypass click analytics on every request
        const referrer = req.get('referrer') as string | string[] | undefined;
        const userAgent = req.get('user-agent') as string | string[] | undefined;
        // Handle string[] from req.get() by extracting first element
        const referrerStr = typeof referrer === 'string' ? referrer : referrer?.[0];
        const uaStr = typeof userAgent === 'string' ? userAgent : userAgent?.[0];
        await incrementClickCounter(shortCode);
        await pushClickEvent(shortCode, referrerStr, uaStr, req.ip || undefined);

        // Redirect
        res.redirect(302, redisUrl);
        return;
      }

      // Codes that were never in the system or were deleted return 404 by design;
      // 410 (Gone) is only for expired links with retry-after: 300.
      const negReason = await getNegativeCacheReason(shortCode);
      if (negReason === 'notfound') {
        // Negative cache hit with "notfound" reason → 404, no retry-after
        res.status(404).json({
          success: false,
          error: 'This short URL no longer exists',
          statusCode: 404,
        });
        return;
      }
      // If negReason is null or something else, continue to MongoDB fallback
    }

    // MongoDB fallback
    urlDoc = await Url.findOne({ shortCode });

    if (!urlDoc) {
      // Code doesn't exist in MongoDB - cache negative lookup with "notfound" reason
      await cacheNegativeLookup(shortCode);

      // MongoDB miss → 404, no retry-after
      res.status(404).json({
        success: false,
        error: 'This short URL no longer exists',
        statusCode: 404,
      });
      return;
    }

    // Check if URL has expired (TTL index should handle this, but double-check)
    if (urlDoc.expiresAt && new Date() > urlDoc.expiresAt) {
      // URL expired - remove negative cache if it was set and return 410
      try {
        await redisClient?.del(`url-shortner:negative:${shortCode}`);
      } catch {
        // Non-fatal
      }

      // Optionally delete the expired document
      await Url.findOneAndDelete({ shortCode });

      // Expired → 410 with retry-after
      res.status(410).json({
        success: false,
        error: 'This short URL has expired',
        statusCode: 410,
        'retry-after': 300,
      });
      return;
    }

    // URL exists and is not expired - cache it in Redis for future requests
    if (redisClient) {
      await redisClient.set(`${CACHE_URL_PREFIX}${shortCode}`, urlDoc.originalUrl);
      // Set TTL matching the MongoDB expiresAt or a reasonable default
      if (urlDoc.expiresAt) {
        const ttlSeconds = Math.max(60, Math.floor((urlDoc.expiresAt.getTime() - Date.now()) / 1000));
        await redisClient.expire(`${CACHE_URL_PREFIX}${shortCode}`, ttlSeconds);
      } else {
        // No expiry set - use 24 hours
        await redisClient.expire(`${CACHE_URL_PREFIX}${shortCode}`, DEFAULT_CACHE_TTL_SECONDS);
      }
    }

    // Increment click counter and push to analytics stream
    // Handle string[] from req.get() by extracting first element
    const referrer = req.get('referrer') as string | string[] | undefined;
    const userAgent = req.get('user-agent') as string | string[] | undefined;
    const referrerStr = typeof referrer === 'string' ? referrer : referrer?.[0];
    const uaStr = typeof userAgent === 'string' ? userAgent : userAgent?.[0];
    await incrementClickCounter(shortCode);
    await pushClickEvent(shortCode, referrerStr, uaStr, req.ip || undefined);

    // Redirect
    res.redirect(302, urlDoc.originalUrl);
    return;
  } catch (error: any) {
    logger.error({ error }, 'Error resolving short URL');
    res.status(500).json({
      success: false,
      error: 'Internal server error',
      statusCode: 500,
    });
  }
};

// ============================================================
// Get URL stats
// ============================================================

export const getStats = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    // Normalize shortCode from req.params (may be string | string[] in Express 5)
    const shortCode = req.params.shortCode as string;

    if (!shortCode) {
      res.status(400).json({
        success: false,
        error: 'Short code is required',
        statusCode: 400,
      });
      return;
    }

    const urlDoc = await Url.findOne({ shortCode });

    if (!urlDoc) {
      // Check negative cache - differentiate between negative-cache hit (404) and other states
      const negReason = await getNegativeCacheReason(shortCode);

      if (negReason === 'notfound') {
        // Negative cache hit → 404, no retry-after
        res.status(404).json({
          success: false,
          error: 'This short URL no longer exists',
          statusCode: 404,
        });
        return;
      }

      // No negative cache entry and not in DB → 404
      res.status(404).json({
        success: false,
        error: 'Short URL not found',
        statusCode: 404,
      });
      return;
    }

    // Check user ownership.
    // Known limitation: anonymous URLs (userId === null) are accessible to anyone who knows the shortCode.
    const requestUserId = (req as any).user?.id;
    if (urlDoc.userId && urlDoc.userId !== requestUserId) {
      res.status(403).json({
        success: false,
        error: 'Not authorized to access this URL',
        statusCode: 403,
      });
      return;
    }

    if (!urlDoc) {
      // Check negative cache - differentiate between negative-cache hit (404) and other states
      const negReason = await getNegativeCacheReason(shortCode);

      if (negReason === 'notfound') {
        // Negative cache hit → 404, no retry-after
        res.status(404).json({
          success: false,
          error: 'This short URL no longer exists',
          statusCode: 404,
        });
        return;
      }

      // No negative cache entry and not in DB → 404
      res.status(404).json({
        success: false,
        error: 'Short URL not found',
        statusCode: 404,
      });
      return;
    }

    // Build analytics response
    const stats = {
      shortCode: urlDoc.shortCode,
      originalUrl: urlDoc.originalUrl,
      clickCount: urlDoc.clickCount,
      createdAt: urlDoc.createdAt,
      expiresAt: urlDoc.expiresAt,

      // Daily breakdown (last 7 days or available data)
      clicksByDay: urlDoc.clicksByDay || {},
      referrers: urlDoc.referrers || {},
      devices: urlDoc.devices || {},
      browsers: urlDoc.browsers || {},
      countries: urlDoc.countries || {},

      // Availability info
      isActive: !urlDoc.expiresAt || new Date() <= urlDoc.expiresAt,
    };

    res.json({
      success: true,
      data: stats,
    });
  } catch (error: any) {
    logger.error({ error }, 'Error getting stats');
    res.status(500).json({
      success: false,
      error: 'Internal server error',
      statusCode: 500,
    });
  }
};

export const listUrls = async (_req: Request, res: Response): Promise<void> => {
  try {
    const urls = await Url.find({})
      .sort({ createdAt: -1 })
      .limit(50)
      .lean();

    const data = urls.map((urlDoc) => ({
      shortCode: urlDoc.shortCode,
      originalUrl: urlDoc.originalUrl,
      customAlias: urlDoc.customAlias || null,
      clickCount: urlDoc.clickCount || 0,
      createdAt: urlDoc.createdAt,
      expiresAt: urlDoc.expiresAt || null,
      isActive: !urlDoc.expiresAt || new Date() <= new Date(urlDoc.expiresAt),
    }));

    res.json({
      success: true,
      data,
    });
  } catch (error: any) {
    logger.error({ error }, 'Error listing URLs');
    res.status(500).json({
      success: false,
      error: 'Internal server error',
      statusCode: 500,
    });
  }
};

// ============================================================
// Delete URL
// ============================================================

export const deleteUrl = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    // Normalize shortCode from req.params (may be string | string[] in Express 5)
    const shortCode = req.params.shortCode as string;

    if (!shortCode) {
      res.status(400).json({
        success: false,
        error: 'Short code is required',
        statusCode: 400,
      });
      return;
    }

    // Find URL first to check ownership
    const urlDoc = await Url.findOne({ shortCode });
    if (!urlDoc) {
      res.status(404).json({
        success: false,
        error: 'Short URL not found',
        statusCode: 404,
      });
      return;
    }

    // Check user ownership before deleting.
    // Known limitation: anonymous URLs (userId === null) can be deleted by anyone who knows the shortCode.
    const requestUserId = (req as any).user?.id;
    if (urlDoc.userId && urlDoc.userId !== requestUserId) {
      res.status(403).json({
        success: false,
        error: 'Not authorized to delete this URL',
        statusCode: 403,
      });
      return;
    }

    // Delete from MongoDB
    const deleted = await Url.findOneAndDelete({ shortCode });

    if (!deleted) {
      res.status(404).json({
        success: false,
        error: 'Short URL not found',
        statusCode: 404,
      });
      return;
    }

    // Clean up Redis cache
    try {
      const redisClient = getRedis();

      // Remove the cached URL
      await redisClient.del(`${CACHE_URL_PREFIX}${shortCode}`);

      // Remove negative cache if it exists
      await redisClient.del(`url-shortner:negative:${shortCode}`);
    } catch {
      // Redis cleanup non-fatal
    }

    res.json({
      success: true,
      data: {},
      message: 'Short URL deleted successfully',
    });
  } catch (error: any) {
    logger.error({ error }, 'Error deleting URL');
    res.status(500).json({
      success: false,
      error: 'Internal server error',
      statusCode: 500,
    });
  }
};