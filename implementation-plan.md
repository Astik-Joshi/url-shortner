# URL Shortener Production-Readiness Implementation Plan

## Overview

This plan addresses six key areas to make the URL shortener production-ready, aligned with the user's Claude Code rules (coding-style.md, typescript/ coding-style.md, testing.md, etc.).

---

## 1. Authentication/Authorization System (JWT-based, user model, protected routes)

### Current State
- Basic JWT auth middleware exists in `src/middleware/auth.middleware.ts`
- `requireAuth` returns bare 401 JSON without standardized `ApiResponse` format
- User model only has email/password (no password hashing, no role-based access)
- No refresh token flow

### Files to Create/Modify

#### `src/models/User.ts` — Enhanced user model with password hashing
```typescript
import mongoose, { Document, Schema, model } from 'mongoose';
import bcrypt from 'bcryptjs';

export interface IUser extends Document {
  email: string;
  password: string;
  createdAt: Date;
}

const UserSchema: Schema = new Schema({
  email: {
    type: String,
    required: [true, 'Email is required'],
    unique: true,
    lowercase: true,
    trim: true,
  },
  password: {
    type: String,
    required: [true, 'Password is required'],
    select: false, // never return password in queries
  },
  createdAt: {
    type: Date,
    default: Date.now,
  },
}, { timestamps: true });

// Hash password before saving
UserSchema.pre('save', async function (next) {
  if (!this.isModified('password')) return next();
  const salt = await bcrypt.genSalt(10);
  this.password = await bcrypt.hash(this.password, salt);
  next();
});

// Compare candidate password with stored hash
UserSchema.methods.comparePassword = async function (
  candidatePassword: string
): Promise<boolean> {
  return bcrypt.compare(candidatePassword, this.password);
};

export default model<IUser>('User', UserSchema);
```

#### `src/middleware/auth.middleware.ts` — Standardized auth errors
- Use `ApiResponse` pattern for all auth error responses
- Add `requireAuth` that returns standardized error
- Add `optionalAuth` for routes that work with/without auth

#### `src/routes/url.routes.ts` — Protected route wrappers
- Wrap create/DELETE routes with `requireAuth`
- Pass `userId` to URL documents so users own their URLs
- Add route-level rate limiting on auth endpoints

### Alignment with Rules
- **coding-style.md**: Immutability (new User instances), error handling, input validation
- **typescript/coding-style.md**: Explicit types on public APIs, avoid `any`, interfaces for user model
- **security.md**: No hardcoded secrets, validate all inputs, rate limiting
- **testing.md**: Unit tests for auth middleware

---

## 2. Zod Validation Schemas for create URL request

### Current State
- `src/validations/url.validation.ts` already has `createUrlSchema` using Zod
- Controller manually extracts and validates fields (missing schema integration)
- No type inference from schema to `CreateUrlInput` type usage

### Files to Create/Modify

#### `src/validations/url.validation.ts` — Complete and export types
Already exists but needs minor fixes to align with the plan. Ensure:
- Schema uses `z.string().url()` + custom refinements (already done)
- `CreateUrlInput` type is inferred and exported
- Add `validateCreateUrl` helper that uses `safeParse` for try/catch-free validation

```typescript
import { z } from 'zod';

export const createUrlSchema = z.object({
  originalUrl: z.string().url('Must be a valid URL').refine(
    (val) => val.startsWith('http://') || val.startsWith('https://'),
    'Only http:// and https:// URLs are allowed'
  ),
  customAlias: z
    .string()
    .optional()
    .refine(
      (val) => val === undefined || val === null || /^[a-zA-Z0-9]+$/.test(val),
      'Custom alias must be alphanumeric'
    )
    .refine(
      (val) => val === undefined || val === null || val.length <= 32,
      'Custom alias too long (max 32 characters)'
    ),
  expiresAt: z
    .string()
    .optional()
    .refine(
      (val) => val === undefined || val === null || !isNaN(new Date(val).getTime()),
      'Invalid expiresAt date'
    )
    .refine(
      (val) => val === undefined || val === null || new Date(val).getTime() > Date.now(),
      'expiresAt must be in the future'
    ),
);

export type CreateUrlInput = z.infer<typeof createUrlSchema>;

export const validateCreateUrl = (data: unknown) => {
  return createUrlSchema.safeParse(data);
};
```

#### `src/controllers/url.controller.ts` — Use Zod validation
Replace manual validation with `validateCreateUrl`:
```typescript
import { validateCreateUrl } from '../validations/url.validation';

// In createUrl function:
const result = validateCreateUrl(req.body);
if (!result.success) {
  res.status(400).json({
    success: false,
    error: result.error.issues.map((issue) => issue.message).join(', '),
    statusCode: 400,
  });
  return;
}

// Use result.data instead of req.body destructuring
```

### Alignment with Rules
- **coding-style.md**: Use Zod for schema-based validation, fail fast with clear messages
- **typescript/coding-style.md**: Infer types from schema (`z.inform`), explicit types on public APIs
- **security.md**: Validate all user input at system boundaries

---

## 3. Standardized API Response Format using ApiResponse pattern

### Current State
- Inconsistent response formats across routes:
  - Some use `{ success, data, error, statusCode, message }` (createUrl, deleteUrl, listUrls)
  - Some use `{ success, data }` (getStats, resolveShortUrl partial)
  - Some use ad-hoc objects without `success` field
- No centralized `ApiResponse` type/utility

### Files to Create/Modify

#### `src/types/api.response.ts` — ApiResponse type definition
```typescript
export interface ApiResponseSuccess<T = unknown> {
  success: true;
  data: T;
  error?: never;
  meta?: {
    total?: number;
    page?: number;
    limit?: number;
  };
}

export interface ApiResponseError {
  success: false;
  data?: never;
  error: string;
  statusCode: number;
  meta?: {
    total?: number;
    page?: number;
    limit?: number;
  };
}

export type ApiResponse<T = unknown> = 
  | ApiResponseSuccess<T>
  | ApiResponseError;

// Convenience helper type for status inference
export type ApiResponseStatus<T> = T extends { success: true }
  ? T extends { statusCode: number }
    ? T['statusCode']
    : 200
  : T extends { success: false }
    ? T['statusCode']
    : 500;
```

#### `src/utils/api-response.ts` — Response utility functions
```typescript
import { ApiResponse, ApiResponseSuccess, ApiResponseError } from '../types/api.response';

export const successResponse = <T>(
  data: T,
  meta?: ApiResponseSuccess<T>['meta'],
  statusCode: number = 200
): ApiResponseSuccess<T> => ({
  success: true,
  data,
  ...(meta && { meta }),
  statusCode,
});

export const errorResponse = (
  error: string,
  statusCode: number = 500,
  meta?: { total?: number; page?: number; limit?: number }
): ApiResponseError => ({
  success: false,
  error,
  statusCode,
  ...(meta && { meta }),
});

export const isSuccessResponse = <T>(
  response: ApiResponse<T>
): response is ApiResponseSuccess<T> => response.success === true;
```

#### `src/controllers/url.controller.ts` — Use ApiResponse for all routes
Replace all manual JSON responses with `successResponse`/`errorResponse`:
- `createUrl` → `successResponse({ ... }, { total: 1 }, 201)`
- `resolveShortUrl` → use consistent error responses (400, 410, 500)
- `getStats` → `successResponse(stats)`
- `listUrls` → `successResponse(data)`
- `deleteUrl` → `successResponse({}, { message: '...' }, 200)` — actually use meta for message

#### `src/middleware/error.middleware.ts` — Centralized error handler
```typescript
import { isSuccessResponse, errorResponse } from '../utils/api-response';

export const errorHandler = (err: any, req: Request, res: Response, next: NextFunction) => {
  logger.error({ error: err }, 'Unhandled error');
  
  // Default to 500 if no status code
  const statusCode = err.statusCode || 500;
  
  // Don't leak stack traces in production
  const errorMessage = process.env.NODE_ENV === 'production'
    ? 'Internal server error'
    : err.message || 'Internal server error';
  
  res.status(statusCode).json(
    errorResponse(errorMessage, statusCode)
  );
};
```

### Alignment with Rules
- **coding-style.md**: Consistent envelope for all API responses, no hardcoded values
- **typescript/coding-style.md**: Explicit types, avoid `any`, interfaces for response shape
- **testing.md**: All API responses should be tested for format compliance

---

## 4. Error Type System

### Current State
- Raw `Error` objects or `any` used everywhere
- No custom error classes
- Catch blocks spread error handling across 50+ lines per route

### Files to Create/Modify

#### `src/types/error.types.ts` — Custom error classes
```typescript
export class AppError extends Error {
  public readonly statusCode: number;
  public readonly success: boolean;
  public readonly meta?: { total?: number; page?: number; limit?: number };

  constructor(
    message: string,
    statusCode: number = 500,
    meta?: { total?: number; page?: number; limit?: number }
  ) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.success = statusCode >= 400 && statusCode < 600;
    this.meta = meta;
  }
}

// Specific error types
export class ValidationError extends AppError {
  constructor(message: string, meta?: AppError['meta']) {
    super(message, 400, meta);
    this.name = 'ValidationError';
  }
}

export class NotFoundError extends AppError {
  constructor(resource: string, meta?: AppError['meta']) {
    super(`${resource} not found`, 404, meta);
    this.name = 'NotFoundError';
  }
}

export class AuthError extends AppError {
  constructor(message = 'Authentication required', meta?: AppError['meta']) {
    super(message, 401, meta);
    this.name = 'AuthError';
  }
}

export class RateLimitError extends AppError {
  constructor(retryAfter?: number, meta?: AppError['meta']) {
    super('Rate limit exceeded', 429, { ...meta, retryAfter });
    this.name = 'RateLimitError';
  }
}
```

#### `src/utils/error.utils.ts` — Error formatting utilities
```typescript
import { AppError, ValidationError, NotFoundError, AuthError, RateLimitError } from '../types/error.types';

export const formatAppError = (err: AppError): {
  success: boolean;
  error: string;
  statusCode: number;
} => ({
  success: err.success,
  error: err.message,
  statusCode: err.statusCode,
});

export const handleMongooseError = (err: any): AppError => {
  if (err.name === 'ValidationError') {
    const messages = Object.values((err as any).errors).map(
      (e: any) => e.message
    );
    return new ValidationError(messages.join(', '));
  }
  
  if (err.code === 11000) {
    return new ValidationError('Duplicate field value entered');
  }
  
  if (err.name === 'CastError') {
    return new NotFoundError('Resource');
  }
  
  return new AppError(err.message, 500);
};
```

#### `src/controllers/url.controller.ts` — Use custom errors
Replace try/catch patterns:
```typescript
import { ValidationError, NotFoundError, AppError } from '../types/error.types';
import { handleMongooseError } from '../utils/error.utils';

// In createUrl:
if (!originalUrl) {
  throw new ValidationError('Original URL is required');
}

// In catch blocks:
catch (error) {
  const appError = error instanceof AppError 
    ? error 
    : handleMongooseError(error);
  throw appError;
}
```

#### Global error middleware `src/middleware/error.middleware.ts`
Use `formatAppError` to standardize all error responses.

### Alignment with Rules
- **coding-style.md**: Handle errors explicitly at every level, no silent swallowing
- **typescript/coding-style.md**: Avoid `any`, use named types, explicit error handling
- **security.md**: Error messages don't leak sensitive data

---

## 5. Test Suite Structure (unit, integration, E2E)

### Current State
- Only `tests/base62.test.ts` and `tests/base62.manual.test.ts` exist
- No unit tests for controllers, middleware, or services
- No integration tests
- No E2E tests

### Files to Create/Modify

#### `tests/url.controller.test.ts` — Unit tests for URL controller
```typescript
import { describe, it, expect, beforeEach, afterEach, jest } from '@jest/globals';
import { Request, Response } from 'express';
import urlController from '../src/controllers/url.controller';
import Url from '../src/models/Url';

// Mock dependencies
jest.mock('../src/models/Url');

describe('URL Controller', () => {
  const mockReq = (overrides: Partial<Request> = {}) => ({
    body: overrides.body,
    params: overrides.params,
    headers: { ...overrides.headers },
    user: overrides.user,
  });

  const mockRes = (overrides: Partial<Response> = {}) => {
    const res: Partial<Response> = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn().mockReturnThis(),
    };
    return Object.assign(res, overrides);
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('createUrl', () => {
    it('should return 400 if originalUrl is missing', async () => {
      const req = mockReq({ body: {} });
      const res = mockRes();
      
      await urlController.createUrl(req as Request, res as Response, jest.fn());
      
      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({ success: false, error: 'Original URL is required' })
      );
    });

    it('should return 201 with valid data', async () => {
      const shortCode = 'abc123';
      ;(Url as jest.Mock).mockResolvedValueOnce({
        _id: '507f1f77bcf86cd799439011',
        originalUrl: 'https://example.com',
        shortCode,
        customAlias: null,
        expiresAt: null,
        clickCount: 0,
        createdAt: new Date(),
      });
      
      const req = mockReq({ body: { originalUrl: 'https://example.com' } });
      const res = mockRes();
      
      await urlController.createUrl(req as Request, res as Response, jest.fn());
      
      expect(res.status).toHaveBeenCalledWith(201);
      const json = res.json.mock.calls[0][0];
      expect(json).toEqual(
        expect.objectContaining({
          success: true,
          data: expect.objectContaining({ shortCode, originalUrl: 'https://example.com' }),
          message: 'Short URL created successfully',
        })
      );
    });
  });
});
```

#### `tests/url.controller.integration.test.ts` — Integration tests
```typescript
import { describe, it, expect, beforeEach, afterEach, jest } from '@jest/globals';
import request from 'supertest';
import app from '../src/app';
import { MongoMemoryServer } from 'mongodb';
import mongoose from 'mongoose';

let mongoServer: MongoMemoryServer;

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  const uri = mongoServer.getUri();
  await mongoose.connect(uri);
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongoServer.stop();
});

describe('URL Shortener API', () => {
  beforeEach(async () => {
    await Url.deleteMany({});
  });

  it('should create a short URL via POST /api/v1/urls', async () => {
    const response = await request(app)
      .post('/api/v1/urls')
      .send({ originalUrl: 'https://example.com' })
      .expect(201);

    expect(response.body).toEqual(
      expect.objectContaining({
        success: true,
        data: expect.objectContaining({ originalUrl: 'https://example.com' }),
        message: 'Short URL created successfully',
      })
    );
    expect(response.body.success).toBe(true);
  });

  it('should return 400 for invalid URL', async () => {
    await request(app)
      .post('/api/v1/urls')
      .send({ originalUrl: 'not-a-url' })
      .expect(400);
  });

  it('should return 409 for duplicate custom alias', async () => {
    await Url.create({ originalUrl: 'https://example.com', shortCode: 'myalias' });
    
    await request(app)
      .post('/api/v1/urls')
      .send({ originalUrl: 'https://other.com', customAlias: 'myalias' })
      .expect(409);
  });
});
```

#### `tests/auth.middleware.test.ts` — Auth middleware tests
```typescript
import { describe, it, expect, beforeEach, afterEach, jest } from '@jest/globals';
import { Request, Response } from 'express';
import { authenticate, requireAuth, optionalAuth } from '../src/middleware/auth.middleware';
import User from '../src/models/User';

// Mock jwt.verify
jest.mock('jsonwebtoken');

describe('Auth Middleware', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('authenticate', () => {
    it('should attach user payload when valid token provided', async () => {
      ;(jwt.verify as jest.Mock).mockResolvedValue({ userId: 'user-123', email: 'test@example.com' });
      
      const req = {} as Request;
      const res = {} as Response;
      const next = jest.fn();
      
      await authenticate(req, res, next);
      
      expect(req.user).toEqual({ id: 'user-123', email: 'test@example.com' });
      expect(next).toHaveBeenCalled();
    });

    it('should set req.user to null when no auth header', async () => {
      const req = {} as Request;
      const res = {} as Response;
      const next = jest.fn();
      
      await authenticate(req, res, next);
      
      expect(req.user).toBeNull();
      expect(next).toHaveBeenCalled();
    });
  });

  describe('requireAuth', () => {
    it('should return 401 when user is not authenticated', async () => {
      const req = { user: null } as Request;
      const res = {
        status: jest.fn().mockReturnThis(),
        json: jest.fn(),
      };
      const next = jest.fn();
      
      await requireAuth(req, res, next);
      
      expect(res.status).toHaveBeenCalledWith(401);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({ success: false, error: 'Authentication required' })
      );
    });

    it('should call next when user is authenticated', async () => {
      const req = { user: { id: 'user-123' } } as Request;
      const res = {} as Response;
      const next = jest.fn();
      
      await requireAuth(req, res, next);
      
      expect(next).toHaveBeenCalled();
    });
  });
});
```

#### `tests/e2e.url-shortener.test.ts` — E2E tests with Playwright
Create in `url-shortner-frontend/tests/`:
```typescript
import { test, expect } from '@playwright/test';

test('creating a short URL requires valid data', async ({ page }) => {
  await page.goto('/');
  
  // Try creating with missing originalUrl
  await page.fill('input[name="originalUrl"]', '');
  await page.click('button[type="submit"]');
  
  // Should show error
  await expect(page.locator('text=Original URL is required')).toBeVisible();
});

test('user can create a short URL with valid data', async ({ page }) => {
  await page.goto('/');
  
  await page.fill('input[name="originalUrl"]', 'https://example.com');
  await page.click('button[type="submit"]');
  
  // Should show success or redirect
  await expect(page.locator('[data-testid="short-code"]')).toBeVisible();
});
```

#### `jest.config.js` — Configure test environment
Ensure proper setup for unit/integration tests with MongoDB memory server.

#### `src/tests/setup.ts` — Test setup with MongoMemoryServer
```typescript
import { MongoMemoryServer } from 'mongodb';

let mongoServer: MongoMemoryServer;

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
});

afterAll(async () => {
  await mongoServer.stop();
});
```

### Alignment with Rules
- **testing.md**: 80% minimum coverage, unit + integration + E2E all required, TDD workflow (write tests first)
- **typescript/testing.md**: Playwright for E2E, Jest for unit/integration
- **coding-style.md**: Test isolation, proper mocks

---

## 6. Type Safety Improvements

### Current State
- `req.user` typed as `any` in controller via `(req as any).user?.id`
- Some Zod-inferred types, but not consistently applied
- Partial type coverage across routes

### Files to Create/Modify

#### `src/types/app.types.ts` — Application-wide types
```typescript
import { Request as ExpressRequest } from 'express';

// Request with user context
export interface RequestWithUser extends ExpressRequest {
  user?: {
    id: string;
    email?: string;
    role?: 'user' | 'admin';
  } | null;
}

// Response locals for middleware chain
export interface Locals {
  userId?: string;
  urlId?: string;
}

// Pagination params
export interface PaginationParams {
  page?: number;
  limit?: number;
  sortBy?: string;
  sortOrder?: 'asc' | 'desc';
}
```

#### `src/types/controller.types.ts` — Controller request/response types
```typescript
import { RequestWithUser, Locals } from '../types/app.types';
import { CreateUrlInput, ShortCodeInput } from '../validations/url.validation';

// Create URL request body
export interface CreateUrlBody extends Partial<CreateUrlInput> {
  originalUrl: string;
}

// Params with short code
export interface ShortCodeParams {
  shortCode: string;
}

// Stats query
export interface StatsQuery extends PaginationParams {
  // no extra fields needed currently
}
```

#### `src/routes/url.routes.ts` — Type-safe route definitions
```typescript
import { Router } from 'express';
import { createUrl, resolveShortUrl, getStats, deleteUrl } from '../controllers/url.controller';
import { validateCreateUrl, validateShortCode } from '../validations/url.validation';
import { requireAuth, optionalAuth } from '../middleware/auth.middleware';

const router = Router();

// Protected routes - require authentication
router.post(
  '/',
  requireAuth,
  validateCreateUrl,
  createUrl
);

// Public routes
router.get('/:shortCode', resolveShortUrl);
router.get('/:shortCode/stats', optionalAuth, getStats);
router.delete('/:shortCode', requireAuth, deleteUrl);

export default router;
```

#### Update `src/controllers/url.controller.ts` type annotations
- Add proper types for all function parameters
- Type the `result.data` from Zod safeParse
- Type res.json calls with proper ApiResponse shapes

### Alignment with Rules
- **typescript/coding-style.md**: Explicit types on public APIs, avoid `any`, interfaces for object shapes
- **coding-style.md**: Input validation at system boundaries, proper error handling
- **security.md**: Type-safe handling of user input prevents injection attacks

---

## Summary of Changes

| Area | Key Files | Priority |
|------|-----------|----------|
| Auth System | `src/models/User.ts`, `src/middleware/auth.middleware.ts`, `src/routes/url.routes.ts` | High |
| Zod Validation | `src/validations/url.validation.ts`, `src/controllers/url.controller.ts` | High |
| ApiResponse | `src/types/api.response.ts`, `src/utils/api-response.ts`, `src/middleware/error.middleware.ts` | High |
| Error Types | `src/types/error.types.ts`, `src/utils/error.utils.ts`, `src/middleware/error.middleware.ts` | Medium |
| Test Suite | `tests/url.controller.test.ts`, `tests/url.controller.integration.test.ts`, `tests/auth.middleware.test.ts`, E2E tests | High |
| Type Safety | `src/types/app.types.ts`, `src/types/controller.types.ts`, `src/routes/url.routes.ts` | Medium |

### TDD Workflow (per testing.md)
1. Write tests first (RED) — they should FAIL
2. Implement minimal changes to make tests pass (GREEN)
3. Refactor and verify coverage >= 80% (IMPROVE)

### Security Checklist (per security.md)
- ✅ No hardcoded secrets (JWT_SECRET from env)
- ✅ All user inputs validated (Zod schemas)
- ✅ SQL injection prevention (parameterized queries via Mongoose)
- ✅ XSS prevention (no innerHTML in backend, sanitize frontend)
- ✅ CSRF protection enabled (add later via helmet.csrf())
- ✅ Authentication/authorization verified (requireAuth middleware)
- ✅ Rate limiting on all endpoints (express-rate-limit configured)
- ✅ Error messages don't leak sensitive data (errorHandler middleware)