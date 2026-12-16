import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import User from '../models/User';

// Extend Request type to include user property
declare global {
  namespace Express {
    interface User {
      id: string;
      email?: string;
    }
    interface Request {
      user?: User | null;
    }
  }
}

const JWT_SECRET = process.env.JWT_SECRET || 'url-shortner-dev-secret';

export const authenticate = (req: Request, res: Response, next: NextFunction) => {
  try {
    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      // No auth header - continue without authentication (for public URLs)
      // Attach null user so we can distinguish between authenticated and unauthenticated
      req.user = null;
      return next();
    }

    const token = authHeader.split(' ')[1];

    if (!token) {
      req.user = null;
      return next();
    }

    // Verify JWT token
    const payload = jwt.verify(token, JWT_SECRET) as { userId?: string; id?: string; email?: string };

    // Attach user to request — prefer userId, fall back to id
    const userId = payload.userId || payload.id || undefined;

    // Attach user to request
    req.user = userId
      ? {
          id: String(userId),
          email: payload.email,
        }
      : null;

    next();
  } catch (error: any) {
    // Invalid token - continue without authentication
    req.user = null;
    next();
  }
};

export const optionalAuth = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      req.user = null;
      return next();
    }

    const token = authHeader.split(' ')[1];
    if (!token) {
      req.user = null;
      return next();
    }

    const payload = jwt.verify(token, JWT_SECRET) as { userId: string; email?: string };

    // Attach full user info
    req.user = {
      id: payload.userId,
      email: payload.email,
    };

    next();
  } catch (error: any) {
    req.user = null;
    next();
  }
};

// Middleware to require authentication for specific routes
export const requireAuth = (req: Request, res: Response, next: NextFunction) => {
  if (!req.user || !req.user.id) {
    res.status(401).json({
      success: false,
      error: 'Authentication required',
      statusCode: 401,
    });
    return;
  }
  next();
};

// Middleware to require optional authentication (route works with or without auth)
export const optionalAuthMiddleware = (req: Request, res: Response, next: NextFunction) => {
  optionalAuth(req, res, next);
};