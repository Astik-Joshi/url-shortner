// Analytics worker - processes click events from Redis Stream and batch-writes to MongoDB

import Redis from 'ioredis';
import mongoose from 'mongoose';
import { env } from '../config/env';
import Url from '../models/Url';
import logger from '../lib/logger';

const BATCH_SIZE = 100;
const BATCH_INTERVAL = 5000; // 5 seconds

let redis: Redis;
let isProcessing = false;
let batchTimer: NodeJS.Timeout | null = null;

// Connect to Redis
const connectRedis = (): Redis => {
  redis = new Redis(env.redisUrl, {
    maxRetriesPerRequest: 3,
  });

  redis.on('error', (err) => {
    logger.error({ err }, 'Redis worker error');
  });

  return redis;
};

// Connect to MongoDB
const connectMongoDB = async (): Promise<void> => {
  try {
    await mongoose.connect(env.mongodbUri, {
      serverSelectionTimeoutMS: 5000,
    });
    logger.info('✅ Worker connected to MongoDB');
  } catch (error) {
    logger.error({ error }, '❌ Worker MongoDB connection error');
    throw error;
  }
};

// Process a batch of click events
const processBatch = async (events: Array<{ shortCode: string; timestamp: number; referrer?: string; userAgent?: string; ip?: string }>) => {
  try {
    for (const event of events) {
      const { shortCode, timestamp, referrer, userAgent, ip } = event;

      // Find the URL document
      const urlDoc = await Url.findOne({ shortCode });

      if (urlDoc) {
        // Increment click count
        urlDoc.clickCount = (urlDoc.clickCount || 0) + 1;

        // Update clicks by day
        const dayKey = new Date(timestamp).toISOString().split('T')[0];
        urlDoc.clicksByDay = urlDoc.clicksByDay || new Map();
        urlDoc.clicksByDay.set(dayKey, (urlDoc.clicksByDay.get(dayKey) || 0) + 1);

        // Update referrers
        urlDoc.referrers = urlDoc.referrers || new Map();
        if (referrer) {
          urlDoc.referrers.set(referrer, (urlDoc.referrers.get(referrer) || 0) + 1);
        }

        // Update devices (from user agent)
        if (userAgent) {
          urlDoc.devices = urlDoc.devices || new Map();
          const deviceKey = extractDeviceFromUa(userAgent);
          urlDoc.devices.set(deviceKey, (urlDoc.devices.get(deviceKey) || 0) + 1);
        }

        // Update browsers (from user agent)
        if (userAgent) {
          urlDoc.browsers = urlDoc.browsers || new Map();
          const browserName = extractBrowserFromUa(userAgent);
          urlDoc.browsers.set(browserName, (urlDoc.browsers.get(browserName) || 0) + 1);
        }

        // Update countries (if IP provided, could use geoip)
        if (ip) {
          urlDoc.countries = urlDoc.countries || new Map();
          // Simplified - in production would use a geoIP service
          urlDoc.countries.set('unknown', (urlDoc.countries.get('unknown') || 0) + 1);
        }

        await urlDoc.save();
      }
    }
    logger.info(`✅ Processed batch of ${events.length} click events`);
  } catch (error) {
    logger.error({ error }, '❌ Error processing click batch');
  }
};

// Extract device type from user agent
export const extractDeviceFromUa = (userAgent: string): string => {
  const ua = userAgent.toLowerCase();
  // Check for mobile devices (iPhone, Android, Windows Phone, etc.)
  // Note: iPhone UA contains 'iPhone' not 'mobile', Android contains 'Android' not 'mobile'
  if (ua.includes('mobile') || ua.includes('iphone') || ua.includes('android') || ua.includes('windows phone')) return 'mobile';
  if (ua.includes('tablet') || ua.includes('ipad')) return 'tablet';
  if (ua.includes('bot') || ua.includes('spider') || ua.includes('crawler')) return 'bot';
  return 'desktop';
};

// Extract browser name from user agent
export const extractBrowserFromUa = (userAgent: string): string => {
  const ua = userAgent.toLowerCase();
  if (ua.includes('chrome') || ua.includes('edg')) return 'chrome';
  if (ua.includes('firefox')) return 'firefox';
  if (ua.includes('safari') && !ua.includes('chrome')) return 'safari';
  if (ua.includes('opera')) return 'opera';
  if (ua.includes('msie') || ua.includes('trident')) return 'ie';
  return 'unknown';
};

// Process all events in the stream
const processStream = async () => {
  if (isProcessing) return;
  isProcessing = true;

  try {
    // Read from Redis Stream (entries are deleted via XDEL after processing)
    const events = await redis.xread(
      'COUNT', BATCH_SIZE,
      'STREAMS', 'url-shortner:clicks',
      '0-0',
    ) as any;

    if (events && events[0] && events[0][1]) {
      const rawEvents = events![0]![1] as Array<[string, string[]]>;
      const processedEvents = rawEvents.map(([_eventId, fields]) => {
        const record: Record<string, string> = {};
        for (let i = 0; i < fields.length; i += 2) {
          record[fields[i]] = fields[i + 1] ?? '';
        }
        return {
          shortCode: record.shortCode || '',
          timestamp: parseInt(record.timestamp || '', 10) || Date.now(),
          referrer: record.referrer || '',
          userAgent: record.userAgent || '',
          ip: record.ip || '',
        };
      });

      await processBatch(processedEvents);

      // Acknowledge processed events
      if (processedEvents.length > 0) {
        const eventIds = rawEvents.map(([id]) => id);
        await redis.xdel('url-shortner:clicks', ...eventIds);
      }
    }
  } catch (error) {
    logger.error({ error }, '❌ Error processing stream');
  } finally {
    isProcessing = false;
  }
};

// Start the batch processing loop
const startBatchLoop = () => {
  // Initial process
  processStream().catch(console.error);

  // Then set up interval
  batchTimer = setInterval(() => {
    processStream().catch(console.error);
  }, BATCH_INTERVAL);
};

// Handle new click events - push to Redis stream
const pushClickEvent = async (shortCode: string, referrer?: string, userAgent?: string, ip?: string): Promise<void> => {
  try {
    const timestamp = Date.now().toString();
    await redis.xadd(
      'url-shortner:clicks',
      '*',
      'shortCode', shortCode,
      'timestamp', timestamp,
      'referrer', referrer || '',
      'userAgent', userAgent || '',
      'ip', ip || '',
    );
  } catch (error) {
    logger.error({ error }, '❌ Error pushing click event to stream');
  }
};

const startWorker = async (): Promise<void> => {
  connectRedis();
  await connectMongoDB();
  startBatchLoop();
  logger.info('🚀 Analytics worker running');

  const shutdown = async (): Promise<void> => {
    logger.info('🛑 Stopping analytics worker...');
    if (batchTimer) {
      clearInterval(batchTimer);
      batchTimer = null;
    }
    try {
      await mongoose.connection.close();
    } catch (err) {
      logger.error({ err }, 'Error closing worker MongoDB connection');
    }
    try {
      await redis.quit();
    } catch (err) {
      logger.error({ err }, 'Error closing worker Redis connection');
    }
    process.exit(0);
  };

  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
};

if (require.main === module) {
  startWorker().catch((err) => {
    logger.error({ err }, '❌ Failed to start analytics worker');
    process.exit(1);
  });
}

export default {
  connectRedis,
  connectMongoDB,
  processStream,
  startBatchLoop,
  pushClickEvent,
  startWorker,
};