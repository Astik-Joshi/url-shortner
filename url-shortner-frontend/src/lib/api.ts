/*
 * API client for the URL shortener backend.
 * Requests to /api/* are proxied to the backend via Next.js rewrites.
 */

export interface UrlItem {
  shortCode: string;
  originalUrl: string;
  customAlias: string | null;
  clickCount: number;
  createdAt: string;
  expiresAt: string | null;
  isActive: boolean;
}

export interface UrlStats extends UrlItem {
  clicksByDay: Record<string, number>;
  referrers: Record<string, number>;
  devices: Record<string, number>;
  browsers: Record<string, number>;
  countries: Record<string, number>;
}

export interface CreateUrlRequest {
  originalUrl: string;
  customAlias?: string;
  expiresAt?: string;
}

const SHORT_BASE_URL = process.env.NEXT_PUBLIC_BASE_URL || '';
const STORAGE_KEY = 'shorty_my_urls';

export function getShortRedirectUrl(shortCode: string): string {
  if (SHORT_BASE_URL) {
    return `${SHORT_BASE_URL}/${shortCode}`;
  }
  if (typeof window !== 'undefined') {
    return `${window.location.origin}/${shortCode}`;
  }
  return `/${shortCode}`;
}

export function loadSavedUrls(): UrlItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveSavedUrls(items: UrlItem[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
  } catch {
    // Ignore storage quota errors
  }
}

export async function listUrls(): Promise<UrlItem[]> {
  const res = await fetch('/api/v1/urls', { cache: 'no-store' });
  const json = await res.json().catch(() => ({}));

  if (!res.ok) {
    throw new Error(json.error || 'Failed to load URLs');
  }

  return json.data || [];
}

export async function createUrl(data: CreateUrlRequest): Promise<UrlItem> {
  const res = await fetch('/api/v1/urls', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  const json = await res.json().catch(() => ({}));

  if (!res.ok) {
    throw new Error(json.error || 'Failed to create short URL');
  }

  const created = json.data;
  return {
    ...created,
    isActive:
      typeof created.isActive === 'boolean'
        ? created.isActive
        : !created.expiresAt || new Date() <= new Date(created.expiresAt),
  };
}

export async function getStats(
  shortCode: string
): Promise<{ data?: UrlStats; status: number; error?: string }> {
  const res = await fetch(`/api/v1/urls/${encodeURIComponent(shortCode)}/stats`, {
    cache: 'no-store',
  });
  const json = await res.json().catch(() => ({}));

  if (!res.ok) {
    return {
      status: res.status,
      error: json.error || 'Failed to load stats',
    };
  }

  return { status: res.status, data: json.data };
}

export async function deleteUrl(shortCode: string): Promise<void> {
  const res = await fetch(`/api/v1/urls/${encodeURIComponent(shortCode)}`, {
    method: 'DELETE',
  });
  const json = await res.json().catch(() => ({}));

  if (!res.ok) {
    throw new Error(json.error || 'Failed to delete URL');
  }
}
