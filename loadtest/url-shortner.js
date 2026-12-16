// k6 load test script for URL shortener
// Tests 95% reads (redirects) / 5% writes (create URL) pattern
// Usage: k6 run --vus 50 --duration 30s loadtest/url-shortner.js

import http from 'k6/http';
import { check, sleep, group } from 'k6';
import { Rate, Trend } from 'k6/metrics';

// Custom metrics
const redirectSuccessRate = new Rate('redirect_success_rate');
const createSuccessRate = new Rate('create_success_rate');
const redirectLatency = new Trend('redirect_latency');
const createLatency = new Trend('create_latency');

// Test configuration
export const options = {
  // Ramp-up: 30s to 50 VUs, then steady state, then ramp-down
  stages: [
    { duration: '30s', target: 50 },  // Ramp up to 50 VUs
    { duration: '1m', target: 50 },   // Stay at 50 VUs
    { duration: '30s', target: 100 }, // Spike to 100 VUs
    { duration: '1m', target: 100 },  // Stay at 100 VUs
    { duration: '30s', target: 0 },   // Ramp down
  ],

  // Thresholds
  thresholds: {
    // 95th percentile latency thresholds
    'redirect_latency': ['p(95)<200'],     // Redirects < 200ms at p95
    'create_latency': ['p(95)<500'],       // Creates < 500ms at p95
    'http_req_duration': ['p(95)<500'],    // Overall < 500ms at p95

    // Error rate thresholds
    'redirect_success_rate': ['rate>0.99'], // 99% redirect success
    'create_success_rate': ['rate>0.99'],   // 99% create success
    'http_req_failed': ['rate<0.01'],       // < 1% failed requests

    // RPS thresholds
    'http_reqs': ['rate>100'],              // At least 100 req/s
  },

  // Summary output
  summaryTrendStats: ['avg', 'min', 'med', 'max', 'p(90)', 'p(95)', 'p(99)'],
};

// Base URL - can be overridden via K6_BASE_URL env var
const BASE_URL = __ENV.K6_BASE_URL || 'http://localhost:3000';

// Generate random test URLs for creating short URLs
const testUrls = [
  'https://example.com/page1',
  'https://example.com/page2',
  'https://example.com/page3',
  'https://google.com/search?q=test',
  'https://github.com/user/repo',
  'https://stackoverflow.com/questions/12345',
  'https://medium.com/@user/article',
  'https://dev.to/user/post',
  'https://npmjs.com/package/test',
  'https://docs.docker.com/reference/',
];

// Store created short codes for redirect testing
let shortCodes = [];

// Setup - create initial URLs for redirect testing
export function setup() {
  const responses = http.batch(
    testUrls.map((url, i) => ({
      method: 'POST',
      url: `${BASE_URL}/api/v1/urls`,
      body: JSON.stringify({ originalUrl: url }),
      params: {
        headers: { 'Content-Type': 'application/json' },
        tags: { name: 'setup_create' },
      },
    }))
  );

  const createdCodes = [];
  responses.forEach((res, i) => {
    if (res.status === 201) {
      try {
        const data = JSON.parse(res.body);
        createdCodes.push(data.data.shortCode);
      } catch (e) {
        console.log(`Failed to parse response ${i}:`, res.body);
      }
    }
  });

  console.log(`Setup: Created ${createdCodes.length} short URLs for testing`);
  return { shortCodes: createdCodes };
}

// Main test function
export default function (data) {
  // 95% reads (redirects), 5% writes (create URL)
  const isWrite = Math.random() < 0.05;

  if (isWrite) {
    // Write path: Create new short URL
    group('Create URL', () => {
      const testUrl = testUrls[Math.floor(Math.random() * testUrls.length)];
      const startTime = new Date();

      const res = http.post(
        `${BASE_URL}/api/v1/urls`,
        JSON.stringify({ originalUrl: testUrl }),
        {
          headers: { 'Content-Type': 'application/json' },
          tags: { name: 'create_url' },
        }
      );

      createLatency.add(new Date() - startTime);
      createSuccessRate.add(res.status === 201);

      check(res, {
        'create status 201': (r) => r.status === 201,
        'create has shortCode': (r) => {
          try {
            return !!JSON.parse(r.body).data.shortCode;
          } catch {
            return false;
          }
        },
      });

      // Store new short code for potential redirect
      if (res.status === 201) {
        try {
          const data = JSON.parse(res.body);
          shortCodes.push(data.data.shortCode);
        } catch (e) {
          // Ignore parse errors
        }
      }

      sleep(0.1); // Small delay between creates
    });
  } else {
    // Read path: Redirect short URL
    group('Redirect URL', () => {
      // Use setup-created codes or dynamically created ones
      const availableCodes = data?.shortCodes?.length > 0
        ? data.shortCodes
        : shortCodes;

      if (availableCodes.length === 0) {
        console.log('No short codes available for redirect test');
        return;
      }

      const shortCode = availableCodes[Math.floor(Math.random() * availableCodes.length)];
      const startTime = new Date();

      const res = http.get(
        `${BASE_URL}/${shortCode}`,
        {
          redirects: 0, // Don't follow redirect, just check status
          tags: { name: 'redirect_url' },
        }
      );

      redirectLatency.add(new Date() - startTime);
      redirectSuccessRate.add(res.status === 301 || res.status === 302);

      check(res, {
        'redirect status 301/302': (r) => r.status === 301 || r.status === 302,
        'redirect has Location header': (r) => !!r.headers.Location,
      });

      sleep(0.05); // Small delay between redirects
    });
  }

  // Small random sleep to simulate real user behavior
  sleep(Math.random() * 0.1);
}

// Teardown - report summary
export function teardown(data) {
  console.log('Load test completed');
  console.log(`Total short codes tested: ${(data?.shortCodes?.length || 0) + shortCodes.length}`);
}