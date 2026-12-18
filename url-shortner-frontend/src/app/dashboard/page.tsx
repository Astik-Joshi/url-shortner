'use client';

import { useCallback, useEffect, useState } from 'react';
import { RefreshCw, Search } from 'lucide-react';
import {
  createUrl,
  getStats,
  loadSavedUrls,
  saveSavedUrls,
  UrlItem,
} from '../../lib/api';
import { CreateForm, EmptyState, UrlCard } from '../../components/urls/urls';

export default function DashboardPage() {
  const [urls, setUrls] = useState<UrlItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');

  const fetchUrls = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const saved = loadSavedUrls();
      if (saved.length === 0) {
        setUrls([]);
        return;
      }

      // Refresh live click counts and active status only for this browser's saved links
      const refreshed = await Promise.all(
        saved.map(async (item) => {
          const res = await getStats(item.shortCode);
          if (res.data) {
            return {
              ...item,
              clickCount: res.data.clickCount,
              isActive: res.data.isActive,
              expiresAt: res.data.expiresAt,
            };
          }
          if (res.status === 404 || res.status === 410) {
            return null;
          }
          return item;
        })
      );

      const activeItems = refreshed.filter((item): item is UrlItem => item !== null);
      saveSavedUrls(activeItems);
      setUrls(activeItems);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load URLs');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchUrls();
  }, [fetchUrls]);

  const handleCreate = async (
    originalUrl: string,
    customAlias?: string,
    expiresAt?: string
  ) => {
    const created = await createUrl({ originalUrl, customAlias, expiresAt });
    setUrls((prev) => {
      const next = [created, ...prev.filter((u) => u.shortCode !== created.shortCode)];
      saveSavedUrls(next);
      return next;
    });
    return created;
  };

  const handleDeleted = (shortCode: string) => {
    setUrls((prev) => {
      const next = prev.filter((u) => u.shortCode !== shortCode);
      saveSavedUrls(next);
      return next;
    });
  };

  const filtered = urls.filter((u) => {
    if (!query.trim()) return true;
    const q = query.toLowerCase();
    return (
      u.shortCode.toLowerCase().includes(q) ||
      u.originalUrl.toLowerCase().includes(q)
    );
  });

  const totalClicks = urls.reduce((sum, u) => sum + (u.clickCount || 0), 0);

  return (
    <main className="min-h-screen bg-[var(--bg)] text-[var(--fg)]">
      <header className="sticky top-0 z-10 border-b border-[var(--border)] bg-[var(--bg-elevated)]/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-bold tracking-tight text-white">
              <span className="text-[var(--accent)]">Shorty</span> Links
            </h1>
            <span className="hidden sm:inline-block rounded-full border border-[var(--border)] bg-[var(--bg-subtle)] px-2.5 py-0.5 text-xs text-[var(--muted)]">
              {urls.length} {urls.length === 1 ? 'link' : 'links'} ·{' '}
              {totalClicks.toLocaleString()} total clicks
            </span>
          </div>

          <button
            type="button"
            onClick={fetchUrls}
            disabled={isLoading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--bg-subtle)] px-3 py-1.5 text-xs font-medium text-[var(--fg)] hover:border-[var(--accent)] transition-colors disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </header>

      <section className="mx-auto max-w-6xl px-6 py-8 space-y-8">
        <CreateForm onCreate={handleCreate} />

        {/* Filter bar */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <h2 className="text-lg font-semibold text-white">Your Short URLs</h2>
          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--muted)]" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter by code or URL..."
              className="w-full rounded-lg border border-[var(--border)] bg-[var(--card)] pl-9 pr-3 py-2 text-sm text-[var(--fg)] placeholder:text-[var(--muted)]/60 focus:border-[var(--accent)] focus:outline-none"
            />
          </div>
        </div>

        {error && (
          <div className="flex items-center justify-between rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-400">
            <span>Error loading URLs: {error}</span>
            <button
              type="button"
              onClick={fetchUrls}
              className="rounded-md bg-[var(--accent)] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[var(--accent-hover)]"
            >
              Retry
            </button>
          </div>
        )}

        {isLoading && urls.length === 0 ? (
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {[0, 1, 2].map((idx) => (
              <div
                key={idx}
                className="h-56 animate-pulse rounded-xl border border-[var(--border)] bg-[var(--card)]/60"
              />
            ))}
          </div>
        ) : (
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {filtered.length === 0 ? (
              <EmptyState />
            ) : (
              filtered.map((url) => (
                <UrlCard
                  key={url.shortCode}
                  stats={url}
                  onDeleted={handleDeleted}
                />
              ))
            )}
          </div>
        )}
      </section>
    </main>
  );
}
