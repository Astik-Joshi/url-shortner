// Jest setup file - runs before all tests

import 'dotenv/config';

// Set test environment variables
process.env.NODE_ENV = 'test';
process.env.PORT = '3001'; // Different port for tests
process.env.MONGODB_URI = 'mongodb://localhost:27017/url-shortner-test';
process.env.REDIS_URL = 'redis://localhost:6379';
process.env.JWT_SECRET = 'test-secret-key';
process.env.CORS_ORIGIN = 'http://localhost:3000';

// Suppress console.error during tests (we still see console.log)
const originalConsoleError = console.error;
console.error = (...args) => {
  // Only show if it's an actual error, not expected test failures
  if (args[0]?.includes?.('Unhandled') || args[0]?.includes?.('rejection')) {
    originalConsoleError.apply(console, args);
  }
};

// Global test timeout
jest.setTimeout(10000);

// Clean up after all tests
afterAll(async () => {
  // Close any open connections
  console.log('Test cleanup complete');
});