# URL Shortener Project Summary

## Overview
A production-grade URL shortener for system design interviews, built with Node.js, TypeScript, Express.js, MongoDB (Mongoose), Redis, and ioredis. The project follows test-driven development with 80%+ test coverage requirement and adheres to strict coding standards around immutability, error handling, and security.

## Project Structure

```
src/
├── app.ts                          # Main application entry point
├── config/                         # Environment configuration
│   └── env/                        # Env variable validation with Zod
├── controllers/                    # Route handlers
│   └── url.controller.ts           # URL create/resolve/stats/delete
├── middleware/                     # Express middleware
│   ├── auth.middleware.ts          # JWT authentication
│   └── rate-limit.middleware.ts    # Rate limiting (sliding window)
├── models/                         # MongoDB data models
│   └── Url.ts                      # URL schema with Mongoose
├── routes/                         # Route definitions
│   └── index.ts                    # API route mounting
├── services/                       # Service layer
│   └── redis.service.ts            # Redis operations (range allocation, click counters, negative caching)
├── lib/                            # Utilities
│   ├── base62.ts                   # Base62 encoding/decoding
│   └── logger.ts                   # pino-structured logging
└── __tests__/                      # Test files (controllers, services, routes, middleware, models)
```

## Core Architecture

### Layered Architecture
- **Routes** → **Controllers** → **Services** → **Redis** → **MongoDB**
- Route handlers follow REST patterns with middleware chain (auth + rate limiting)
- Service layer abstracts Redis operations
- Model layer defines URL data structure with Mongoose schema

### Repository Pattern
URL data access encapsulated behind Mongoose model (`src/models/Url.ts`), providing standard operations (findAll, findById, create, update, delete) while business logic depends on the abstract interface, not the storage mechanism.

### Cache-Aside Pattern with Negative Caching
- **Redis** is checked first for URL resolution
- **Cache miss** → fall back to MongoDB via Mongoose
- **Negative caching** → `url-shortner:negative:{shortCode}` with 5-minute TTL prevents cache-penetration attacks
- On **cache hit** → log click analytics and 301 redirect
- On **MongoDB hit** → cache URL in Redis with TTL matching `expiresAt` or default 24h

### Range-Based ID Allocation (Redis)
- Per-instance ID blocks via Redis INCR atomic operations
- `BLOCK_SIZE = 1000` IDs per allocation
- Instance reserves block, uses IDs locally to prevent collisions across instances
- Metadata stored with 1-hour TTL so stale instances don't hoard IDs

## Key Technical Concepts

### Base62 Encoding
- `src/lib/base62.ts` provides `encode`, `decode`, `generateShortCode`, `decodeShortCode`
- Maps numeric IDs to base62 strings (0-9, a-z, A-Z) for compact short URLs
- Enables round-trip encode/decode of short codes

### JWT Authentication
- `src/middleware/auth.middleware.ts` parses Bearer tokens, verifies with `JWT_SECRET`
- `req.user` set to payload or `null` (distinguishes authenticated vs unauthenticated)
- `optionalAuth` variant for routes that work both ways

### Rate Limiting (Sliding Window)
- `src/middleware/rate-limit.middleware.ts` configures multiple limiters:
  - `defaultRateLimiter`: 100 req/15min per IP
  - `apiRateLimiter`: 30 req/min per IP
  - `createUrlRateLimiter`: 5 URL creations/min per IP
  - `redirectRateLimiter`: 200 redirects/min per IP
  - `combinedRateLimiter`: applies multiple limits in sequence

### URL Validation & Security
- Only `http://` and `https://` schemes allowed
- Self-referencing URL rejection (cannot short to own domain)
- Custom alias validation (alphanumeric, max 32 chars, uniqueness check)
- Self-referencing URL check using `req.hostname` vs parsed URL hostname

### Analytics Tracking
On each redirect, the following click data is tracked:
- `clickCount`: total cumulative clicks
- `clicksByDay`: per-day breakdown
- `referrers`: referral source URLs
- `devices`: user agent device info
- `browsers`: browser identification
- `countries`: geolocation from IP

### URL Expiry
- `expiresAt` field on URL document (MongoDB TTL index)
- Expired URLs return 410 with "This short URL has expired"
- Negative cache cleaned up on expiry
- Expired documents optionally deleted from MongoDB

### API Response Format
Consistent envelope structure:
```typescript
{ success: boolean, data: T | null, error?: string, statusCode: number }
```
Used consistently across all controllers, services, and middleware.

## Code Quality & Standards

### Immutability (CRITICAL)
- Never mutate existing objects; always create new copies using spread operator
- Example: `return { ...user, name }` instead of `user.name = newName`

### Error Handling
- All errors handled explicitly at every level
- User-friendly error messages in UI-facing code
- Detailed error context logged server-side via pino
- Never silently swallow errors
- Async/await with try-catch, narrow `unknown` errors safely

### Input Validation
- Schema-based validation using Zod (referenced in typescript/coding-style.md)
- Fail fast with clear error messages
- Never trust external data (API responses, user input, file content)
- Validate at system boundaries

### File Organization
- Many small files > few large ones
- 200-400 lines typical, 800 max
- Organize by feature/domain, not by type
- High cohesion, low coupling

### Naming Conventions
- Variables and functions: `camelCase` with descriptive names
- Booleans: `is`, `has`, `should`, `can` prefixes
- Interfaces, types, components: `PascalCase`
- Constants: `UPPER_SNAKE_CASE`
- Custom hooks: `camelCase` with `use` prefix

### Test-Driven Development
- **Mandatory workflow**: Write test first (RED) → implement (GREEN) → refactor → verify 80%+ coverage
- Test types required: Unit, Integration, E2E
- AAA pattern: Arrange → Act → Assert
- Descriptive test names explaining behavior under test

### Security Guidelines (Mandatory Before Any Commit)
- No hardcoded secrets (API keys, passwords, tokens)
- All user inputs validated
- SQL injection prevention (parameterized queries - though MongoDB used here, principle applies)
- XSS prevention (sanitized HTML)
- CSRF protection enabled
- Authentication/authorization verified
- Rate limiting on all endpoints
- Error messages don't leak sensitive data
- Secrets via environment variables, never hardcoded
- Validate required secrets at startup
- Rotate exposed secrets immediately

### Console.log Ban
- No `console.log` statements in production code
- Use proper logging libraries (pino) instead
- Hooks detect `console.log` in edited files before session end

## Files and Their Purposes

### `src/app.ts`
Main application entry point with:
- Express setup with helmet, CORS, JSON body parsing
- Request ID middleware for structured logging
- pino structured logging with request timing
- MongoDB connection (with error exit)
- Redis connection (non-fatal if unavailable)
- Health check endpoint `/health`
- Root redirect `GET /:shortCode` with redirectRateLimiter
- 404 handler
- Error handling middleware
- Graceful shutdown on SIGTERM/SIGINT with range reset

### `src/routes/index.ts`
Route definitions mounted at `/api/v1`:
- `POST /urls` — create short URL (createUrlRateLimiter)
- `GET /urls/:shortCode/stats` — click analytics (apiRateLimiter)
- `DELETE /urls/:shortCode` — delete URL (apiRateLimiter)
- `GET /:shortCode` — redirect (redirectRateLimiter), registered last to avoid shadowing

### `src/controllers/url.controller.ts`
URL handlers:
- `createUrl` — validate URL, handle custom alias or generate short code, save to MongoDB + Redis cache
- `resolveShortUrl` — cache-aside Redis → MongoDB fallback, click tracking, expiry check, redirect
- `getStats` — retrieve analytics (clickCount, clicksByDay, referrers, devices, browsers, countries, isActive)
- `deleteUrl` — remove from MongoDB + cleanup Redis cache and negative cache

### `src/models/Url.ts`
Mongoose schema defining:
- `originalUrl` (required, unique index)
- `shortCode` (required, unique, indexed)
- `userId` (optional, from JWT)
- `customAlias` (sparse, unique, indexed)
- `expiresAt` (for TTL)
- `clickCount`, `clicksByDay`, `referrers`, `devices`, `browsers`, `countries` (analytics)
- Compound index on `createdAt + userId`

### `src/middleware/auth.middleware.ts`
JWT authentication:
- Parses `Authorization: Bearer <token>` header
- Verifies token with `JWT_SECRET` env var
- Attaches `req.user` as `{ id: string }` or `null`
- `optionalAuth` variant attaches full user info (id + email)

### `src/middleware/rate-limit.middleware.ts`
Rate limit configuration using `express-rate-limit`:
- 5 named limiters with different windows and thresholds
- All return consistent error format with `success: false`, `error`, `statusCode: 429`
- `combinedRateLimiter` applies multiple limits in sequence

### `src/services/redis.service.ts`
Redis operations:
- `getRedis` — lazy-connected ioredis instance
- `allocateIdRange` — per-instance block allocation via INCR
- `getCurrentRange` / `getNextId` — range management
- `incrementClickCounter` — click counter with 24h TTL
- `cacheNegativeLookup` / `isNegativeCached` — 5min negative cache
- `pushClickEvent` — Redis Stream for async analytics
- `generateShortCode` / `decodeShortCode` — base62 utilities

### `src/lib/base62.ts`
Base62 encoding/decoding:
- `encode(num)` → base62 string
- `decode(str)` → number
- `generateShortCode(id)` → base62 short code
- `decodeShortCode(shortCode)` → number

### `src/lib/logger.ts`
Pino logger configured with:
- `level: 'info'`, `base: { name: 'url-shortner' }`
- Request timing via `finish` event middleware

### Test Files (comprehensive coverage)
- `src/controllers/__tests__/url.controller.test.ts` — URL create/redirect/stats/delete
- `src/services/redis.service.test.ts` — range allocation, click counters, negative caching, short code gen/decode
- `src/services/redis.service.simple.test.ts` — simple exports test
- `src/models/__tests__/Url.test.ts` — schema validation, TTL indexes, compound indexes, analytics fields
- `src/middleware/__tests__/auth.middleware.test.ts` — JWT auth
- `src/middleware/__tests__/rate-limit.middleware.test.ts` — rate limit middleware
- `src/routes/__tests__/index.test.ts` — route definitions
- `src/lib/__tests__/base62.test.ts` — base62 round-trip tests

## Dependencies
```json
{
  "dependencies": {
    "cors": "^2.8.6",
    "dotenv": "^18.0.10",
    "express": "^5.3.0",
    "express-rate-limit": "^8.7.6",
    "helmet": "^8.3.1",
    "ioredis": "^6.1.1",
    "mongoose": "^8.24.13",
    "pino": "^10.4.0",
    "redis": "^6.4.0",
    "zod": "^4.6.7"
  },
  "devDependencies": {
    "@types/cors": "^2.8.19",
    "@types/express": "^5.0.6",
    "@types/jest": "^30.0.0",
    "@types/jsonwebtoken": "^9.0.10",
    "@types/node": "^26.6.12",
    "@types/supertest": "^7.2.1",
    "jest": "^30.5.2",
    "jsonwebtoken": "^9.0.3",
    "pino-pretty": "^13.2.0",
    "supertest": "^7.3.2",
    "ts-jest": "^29.4.15",
    "tsx": "^4.23.16",
    "typescript": "^5.9.3"
  }
}
```

## Development Workflow
1. **Plan** — Use planner agent, identify dependencies and risks, break into phases
2. **TDD** — Use tdd-guide agent, write tests first, implement, refactor, verify 80%+ coverage
3. **Review** — Use code-reviewer agent immediately, address CRITICAL/HIGH issues
4. **Capture knowledge** — Personal notes → auto memory; team knowledge → project docs
5. **Commit** — Conventional commits format, comprehensive PR summaries

## Git Commit Format
```
<type>: <description>
Types: feat, fix, refactor, docs, test, chore, perf, ci
```

## Pre-Review Checks (mandatory before requesting review)
- All automated checks (CI/CD) passing
- Merge conflicts resolved
- Branch up to date with target branch
- 80%+ test coverage verified

## Optional Next Steps
- Add E2E tests with Playwright for critical user flows
- Implement CSRF protection on state-changing forms
- Add request validation middleware using Zod schemas
- Implement proper environment variable validation at startup
- Add OpenAPI/swagger documentation