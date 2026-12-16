import 'dotenv/config';
import express, { Request, Response, NextFunction } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import mongoose from 'mongoose';
import pino from 'pino';
import routes from './routes';
import { resolveShortUrl } from './controllers/url.controller';
import { redirectRateLimiter } from './middleware/rate-limit.middleware';
import { authenticate, optionalAuth } from './middleware/auth.middleware';
import { env } from './config/env';
import { getRedis, resetRange } from './services/redis.service';

const app = express();

// Middleware
app.use(helmet());
const allowedOrigins = env.corsOrigin
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

app.use(cors({
  origin: allowedOrigins.length === 1 ? allowedOrigins[0] : allowedOrigins,
  credentials: true,
}));

// Parse JSON bodies
app.use(express.json({ limit: '10kb' }));

// Request ID middleware for structured logging
app.use((req: Request, res: Response, next: NextFunction) => {
  (req as any).id = (req.headers['x-request-id'] as string) || `req-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  next();
});

// Structured logging with pino
const logger = pino({
  level: 'info',
  base: { name: 'url-shortner' },
});

// Log requests using the standard 'finish' event
app.use((req: Request, res: Response, next: NextFunction) => {
  const start = Date.now();
  res.on('finish', () => {
    const duration = Date.now() - start;
    logger.info({
      type: 'request',
      reqId: (req as any).id,
      method: req.method,
      path: req.path,
      status: res.statusCode,
      responseTime: `${duration}ms`,
    });
  });
  next();
});

// API routes (mounted at /api/v1 with optional JWT parsing)
app.use('/api/v1', optionalAuth, routes);

// Health check endpoint
app.get('/health', (req: Request, res: Response) => {
  res.json({
    success: true,
    data: {
      status: 'ok',
      timestamp: new Date().toISOString(),
      uptime: process.uptime(),
      version: '0.1.0',
    },
  });
});

// Root redirect endpoint (GET /:shortCode)
app.get('/:shortCode', redirectRateLimiter, resolveShortUrl);

// 404 handler
app.use((req: Request, res: Response) => {
  res.status(404).json({
    success: false,
    error: 'Not found',
    statusCode: 404,
  });
});

// Error handling middleware
app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
  const message = err instanceof Error ? err.message : 'Unknown error';
  logger.error({ err, message }, 'Unhandled error');
  res.status(500).json({
    success: false,
    error: 'Internal server error',
    statusCode: 500,
  });
});

const PORT = env.port;

let server: ReturnType<typeof app.listen> | null = null;

const start = async (): Promise<void> => {
  // Connect to MongoDB first
  try {
    await mongoose.connect(env.mongodbUri, {
      serverSelectionTimeoutMS: 5000,
    });
    logger.info('✅ Connected to MongoDB');
  } catch (error) {
    logger.error({ error }, '❌ MongoDB connection error');
    process.exit(1);
  }

  // Connect to Redis (non-fatal if unavailable)
  try {
    const redis = getRedis();
    redis.on('error', (err) => logger.error({ err }, '❌ Redis error'));
    redis.on('connect', () => logger.info('✅ Connected to Redis'));
    await redis.connect();
  } catch (error) {
    logger.error({ error }, '❌ Redis connection error (continuing without Redis)');
  }

  server = app.listen(PORT, () => {
    logger.info({ port: PORT, env: env.nodeEnv }, '🚀 URL Shortner running');
  });
};

// Graceful shutdown
const shutdown = async (): Promise<void> => {
  logger.info('🛑 Shutting down gracefully...');

  if (server) {
    server.close(() => logger.info('✅ HTTP server closed'));
  }

  try {
    await mongoose.connection.close();
    logger.info('✅ MongoDB connection closed');
  } catch (err) {
    logger.error({ err }, '❌ Error closing MongoDB');
  }

  try {
    const redis = getRedis();
    await resetRange('default');
    await redis.quit();
    logger.info('✅ Redis connection closed');
  } catch (err) {
    logger.error({ err }, '❌ Error closing Redis');
  }

  process.exit(0);
};

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

void start();

export default app;