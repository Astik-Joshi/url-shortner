import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';

// Extend Request type to include user property
declare global {
  namespace Express {
    interface User {
      id?: string;
      email?: string;
    }
    // Make user optional on Request
    interface Request {
      user?: User | null;
    }
  }
}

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
    const payload = jwt.verify(token, process.env.JWT_SECRET || 'url-shortner-dev-secret');

    // Attach user to request
    req.user = (payload as any).userId
      ? { id: (payload as any).userId as string }
      : { id: (payload as any).id as string };

    next();
  } catch (error: any) {
    // Invalid token - continue without authentication
    req.user = null;
    next();
  }
};

// Optional: stricter auth middleware for user-specific routes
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

    const payload = jwt.verify(token, process.env.JWT_SECRET || 'url-shortner-dev-secret');

    // Attach full user info
    req.user = {
      id: (payload as any).userId as string,
      email: (payload as any).email as string,
    };

    next();
  } catch (error: any) {
    req.user = null;
    next();
  }
};