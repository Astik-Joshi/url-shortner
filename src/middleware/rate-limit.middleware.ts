// Rate limiting middleware - sliding window algorithm
import { Request, Response, NextFunction } from 'express';
import { rateLimit } from 'express-rate-limit';

// Default rate limiter: 100 requests per 15 minutes per IP
export const defaultRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 100, // limit each IP to 100 requests per windowMs
  standardHeaders: true, // Return rate limit info in `RateLimit-*` headers
  legacyHeaders: false, // Disable the `X-RateLimit-*` headers
  message: {
    success: false,
    error: 'Too many requests, please try again later.',
    statusCode: 429,
  },
  handler: (req: Request, res: Response, next: NextFunction) => {
    res.status(429).json({
      success: false,
      error: 'Too many requests, please try again later.',
      statusCode: 429,
    });
  },
});

// Stricter rate limiter for API endpoints (authenticated or create operations)
export const apiRateLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 30, // limit each IP to 30 requests per minute
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: 'API rate limit exceeded. Maximum 30 requests per minute.',
    statusCode: 429,
  },
  handler: (req: Request, res: Response, next: NextFunction) => {
    res.status(429).json({
      success: false,
      error: 'API rate limit exceeded. Maximum 30 requests per minute.',
      statusCode: 429,
    });
  },
});

// Very strict rate limiter for URL creation (prevent abuse)
export const createUrlRateLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 5, // limit each IP to 5 URL creations per minute
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: 'URL creation rate limit exceeded. Maximum 5 short URLs per minute per IP.',
    statusCode: 429,
  },
  handler: (req: Request, res: Response, next: NextFunction) => {
    res.status(429).json({
      success: false,
      error: 'URL creation rate limit exceeded. Maximum 5 short URLs per minute per IP.',
      statusCode: 429,
    });
  },
});

// Rate limiter for redirect endpoints (more generous, but still protected)
export const redirectRateLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 200, // 200 redirects per minute per IP
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: 'Too many redirects, please slow down.',
    statusCode: 429,
  },
  handler: (req: Request, res: Response, next: NextFunction) => {
    res.status(429).json({
      success: false,
      error: 'Too many redirects, please slow down.',
      statusCode: 429,
    });
  },
});

// Combined rate limiter middleware that applies multiple limits
export const combinedRateLimiter = (
  // first: strict limiter for creation,
  // second: general limiter for all endpoints
  limiters: Array<{ limiter: ReturnType<typeof rateLimit>; key?: string }>
) => {
  return async (req: Request, res: Response, next: NextFunction) => {
    // Apply each limiter in sequence
    // If any limiter triggers, it will send the response and stop
    for (const { limiter } of limiters) {
      try {
        // We need to manually call rateLimit's internal check
        // express-rate-limiter stores info in req.rateLimit
        // but since we're using it programmatically, let's just use the built-in express-rate-limit
        await new Promise<void>((resolve, reject) => {
          limiter!.call(null, req, res, (err: any) => {
            if (err) reject(err);
            else resolve();
          });
        });
      } catch (error) {
        // Limiter already sent response, don't continue
        return;
      }
    }
    next();
  };
};

export default {
  defaultRateLimiter,
  apiRateLimiter,
  createUrlRateLimiter,
  redirectRateLimiter,
  combinedRateLimiter,
};