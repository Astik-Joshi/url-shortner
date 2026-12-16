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
});

export type CreateUrlInput = z.infer<typeof createUrlSchema>;

export const shortCodeSchema = z.string().min(1, 'Short code is required');

export type ShortCodeInput = z.infer<typeof shortCodeSchema>;