# URL Shortener & Analytics Service

A production-oriented URL shortener built with **Node.js, Express 5, TypeScript, MongoDB, Redis, Docker Compose, and a Next.js 14 frontend**. Designed around system design best practices: Base62 ID generation with Redis counter & range allocation, cache-aside redirects with negative caching, sliding-window rate limiting, and asynchronous click analytics via Redis Streams.

---

## Architecture

```mermaid
flowchart LR
  Client["Client / Browser"] --> FE["Next.js 14 Frontend (:3001)\n/api/* rewrite proxy"]
  Client -->|GET /:shortCode| API["Express 5 API (:3000)\napp-1 / app-2 / app-3"]
  FE --> API
  API -->|Cache-aside / Neg-cache / IDs / Stream| Redis["Redis 7\n(256MB allkeys-lru)"]
  API -->|URLs & Stats| Mongo["MongoDB 7.0\nUrl collection"]
  Redis -->|Stream: url-shortner:clicks| Worker["Analytics Worker\ndist/workers/index.js"]
  Worker -->|Batch $inc every 5s / 100 events| Mongo
```

### Request Flows

- **Write (`POST /api/v1/urls`)**: Validates `http://`/`https://` URLs, blocks self-referencing domains, validates optional alphanumeric `customAlias` (max 32 chars) and optional future `expiresAt`, generates a Base62 `shortCode` from an atomic Redis counter (seeded from MongoDB if empty), and persists the document with collision retry.
- **Read / Redirect (`GET /:shortCode`)**:
  1. Checks Redis cache (`url-shortner:url:<shortCode>`). On hit, records a click event to Redis Stream (`url-shortner:clicks`) and redirects.
  2. Checks Redis negative cache (`url-shortner:negative:<shortCode>`) to block cache-penetration attacks (`410`).
  3. Falls back to MongoDB, checks `expiresAt` (`410` if expired), caches active URLs in Redis (24h default TTL or remaining `expiresAt` TTL), and records the click asynchronously.
- **Async Analytics (`src/workers/index.ts`)**: Polls `url-shortner:clicks` every 5 seconds (up to 100 events per batch), extracts device & browser from `userAgent`, aggregates increments per `shortCode`, batch-updates MongoDB, and deletes processed stream entries (`XDEL`).

---

## Features

- **Base62 Short Code Generation** with Redis atomic `INCR` and per-instance range allocation (`BLOCK_SIZE = 1000`).
- **Custom Aliases & Expiring Links** (`customAlias` with sparse unique index, `expiresAt` validation).
- **Cache-Aside + Negative Caching** in Redis to keep redirects fast and protect MongoDB.
- **Rate Limiting** (`express-rate-limit`):
  - `createUrlRateLimiter`: 5 requests / minute per IP
  - `apiRateLimiter`: 30 requests / minute per IP
  - `redirectRateLimiter`: 200 requests / minute per IP
  - `defaultRateLimiter`: 100 requests / 15 minutes per IP
- **Optional JWT Auth** (`authenticate` / `optionalAuth` middleware) for user-scoped URL ownership.
- **Structured Logging & Operations**: `pino` logging with `x-request-id` correlation, `helmet` security headers, `/health` endpoint, and graceful `SIGTERM`/`SIGINT` shutdown.
- **Next.js 14 Dashboard (`url-shortner-frontend`)**:
  - `/` & `/dashboard`: Create short URLs (with optional custom alias & expiry presets), live search/filter, copy-to-clipboard, visit link, and delete confirmation modal.
  - `/stats/[shortCode]`: Detailed analytics view (total clicks, active/expired status, clicks by day, referrers, devices, browsers, and countries).

---

## Tech Stack

| Layer | Technology |
| --- | --- |
| Backend API | Node.js 20+, Express 5, TypeScript |
| Primary Database | MongoDB 7.0 (Mongoose) |
| Cache & Queue | Redis 7 (`ioredis`, Streams) |
| Frontend | Next.js 14 (App Router), React 18, Tailwind CSS |
| Testing | Jest, Supertest, k6 (`loadtest/url-shortner.js`) |
| Containers | Docker, Docker Compose |

---

## Project Structure

```text
.
├── src/
│   ├── app.ts                      # Express server, middleware, /health, /:shortCode, graceful shutdown
│   ├── config/env/index.ts         # Environment configuration
│   ├── controllers/url.controller.ts
│   ├── lib/
│   │   ├── base62.ts               # Base62 encode/decode
│   │   └── logger.ts               # Pino logger
│   ├── middleware/
│   │   ├── auth.middleware.ts      # Optional JWT auth
│   │   └── rate-limit.middleware.ts
│   ├── models/Url.ts               # Mongoose schema & indexes
│   ├── routes/index.ts             # /api/v1 routes
│   ├── services/redis.service.ts   # Redis client, range allocation, caching, streams
│   └── workers/index.ts            # Async click analytics batch worker
├── url-shortner-frontend/          # Next.js 14 UI (dashboard & stats pages)
├── loadtest/url-shortner.js        # k6 load test script
├── Dockerfile                      # Production container image
└── docker-compose.yml              # mongo, redis, app-1/2/3, worker
```

---

## Design Decisions & Trade-offs

- **Base62 + Redis Counter vs. Random Hashing**: Sequential numeric IDs encoded in Base62 produce compact, collision-free short codes without needing hash-collision retries on normal writes, while still supporting custom aliases.
- **Cache-Aside + Negative Caching**: Redirects are overwhelmingly read-heavy. Caching resolved URLs in Redis avoids MongoDB hits on hot links, and a 5-minute negative cache prevents repeated misses from hitting MongoDB.
- **Async Click Analytics via Redis Streams**: Pushing click events to `url-shortner:clicks` decouples analytics writes from the redirect hot path; the worker batches MongoDB `$inc` updates every 5 seconds.
- **Application-Side Expiry Check**: Keeping `expiresAt` checked in `resolveShortUrl` (rather than relying solely on MongoDB TTL background sweeps) ensures expired links return `410` immediately and deterministically.

---

## Capacity Estimation (Illustrative)

Assuming **100M new URLs/month** (~38 writes/sec) and a **100:1 read-to-write ratio** (~3,800 redirects/sec):
- **Storage (5 years)**: $100\text{M} \times 12 \times 5 = 6\text{B}$ URLs. At ~500 bytes per document (URL + metadata + analytics maps), raw storage is ~3 TB.
- **Cache (80/20 rule)**: Caching the top 20% of daily active URLs (~6.6M URLs/day at ~200 bytes/entry) requires ~1.3 GB of Redis memory.

---

## API Reference

| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/health` | Service health, uptime, and version |
| `POST` | `/api/v1/urls` | Create short URL (`originalUrl`, optional `customAlias`, `expiresAt`) |
| `GET` | `/api/v1/urls` | List up to 50 most recent short URLs |
| `GET` | `/:shortCode` | Redirect to original URL (`410` if missing/expired) |
| `GET` | `/api/v1/urls/:shortCode/stats` | Click analytics breakdown |
| `DELETE` | `/api/v1/urls/:shortCode` | Delete URL and invalidate Redis caches |

---

## Running Locally

### Option 1: Local Development (Backend + Frontend + Redis/MongoDB)

1. **Configure `.env`** in the repository root:
   ```env
   NODE_ENV=development
   PORT=3000
   MONGODB_URI=mongodb://localhost:27017/url-shortner
   REDIS_URL=redis://localhost:6379
   JWT_SECRET=url-shortner-dev-secret
   CORS_ORIGIN=http://localhost:3001,http://localhost:3000
   ```
2. **Start Redis** (and MongoDB if not running locally):
   ```bash
   docker compose up -d redis
   ```
3. **Start the Backend**:
   ```bash
   npm install
   npm start
   ```
4. **Start the Analytics Worker** (optional, for processing click stats):
   ```bash
   npx tsx src/workers/index.ts
   ```
5. **Start the Frontend**:
   ```bash
   cd url-shortner-frontend
   pnpm install   # or npm install
   npm run dev
   ```
   Open **http://localhost:3001** in your browser.

### Option 2: Full Stack with Docker Compose

```bash
docker compose up --build -d
```

This starts `mongo`, `redis`, 3 backend instances (`3001`, `3002`, `3003` -> container `3000`), and `worker`.

---

## Testing

```bash
# Backend TypeScript check & Jest suite (requires Redis running on localhost:6379)
npm run build
npm test

# Frontend TypeScript check & production build
cd url-shortner-frontend
npx tsc --noEmit
npm run build
```

Load testing with k6:
```bash
k6 run loadtest/url-shortner.js
```

---

## Future Improvements

- Add an **Nginx** reverse proxy service in `docker-compose.yml` in front of `app-1`, `app-2`, and `app-3`.
- Add a **Bloom filter** in front of Redis for ultra-fast negative lookups at scale.
- **Database sharding** by `shortCode` hash and **multi-region** read replicas for low-latency global redirects.
