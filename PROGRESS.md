# Progress Tracker - URL Shortener

## Phases
- [x] **Phase 1**: Research & reuse - Found existing patterns, validated approaches
- [x] **Phase 2**: Make all tests pass - 120 tests pass, build succeeds. COMPLETED
- [x] **Phase 3**: Small correctness fixes - All complete
  - [x] Fix 1: 301→302 redirect changes (2 places in url.controller.ts)
  - [x] Fix 2: rate-limit comment (sliding→fixed window)
  - [x] Fix 3: Negative cache status codes (404 for never-existed, 410 only for expired/deleted)
    - Added comment: "Codes that were never in the system or were deleted return 404 by design;
      410 (Gone) is only for expired links with retry-after: 300."
  - [x] Fix 4: Negative-cache invalidation on create (customAlias) - Code at lines 253-259 of url.controller.ts clears `url-shortner:negative:${shortCode}` after save; shortCode is set to customAlias on line 209, so handled automatically
  - [x] Fix 5: Port clash (3001→3005, update CORS_ORIGIN and README)
- [ ] **Phase 4**: Shared rate limiting - install rate-limit-redis, fail open when Redis down
- [ ] **Phase 5**: Reliable worker with consumer groups - replace XREAD+XDEL
- [ ] **Phase 6**: Nginx load balancer - add nginx service to docker-compose
- [ ] **Phase 7**: Real load test numbers - install k6, run load tests
- [ ] **Phase 8**: README and documentation - comprehensive updates

## Open 400-on-valid-create Bug
Status: Fixed via two changes:
1. Changed `!parsedUrl.protocol.startsWith('http:')` to `parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:'` (protocol check now accepts both http and https)
2. Added `const customAlias = result.data.customAlias;` and `const expiresAt = result.data.expiresAt;` after Zod safeParse success (variable extraction from parsed data)

## Current Test Results
- npm test: Run to verify after each item
- npm run build: Run to verify after each item

## Items Remaining
1. Negative-cache invalidation on create - confirmed: code at lines 253-259 of url.controller.ts clears `url-shortner:negative:${shortCode}` after save, and shortCode is set to customAlias on line 209, so customAlias is handled automatically. No additional test needed.
2. (Complete) Port clash - move frontend dev port 3001→3005, update CORS_ORIGIN examples and README (done)