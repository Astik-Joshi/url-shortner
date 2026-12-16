'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  Calendar,
  Check,
  Copy,
  ExternalLink,
  Globe,
  Monitor,
  MousePointerClick,
} from 'lucide-react';
import { getShortRedirectUrl, getStats, UrlStats } from '@/lib/api';

function BreakdownCard({
  title,
  entries,
  emptyText,
}: {
  title: string;
  entries: Record<string, number>;
  emptyText: string;
}) {
  const items = Object.entries(entries || {}).sort((a, b) => b[1] - a[1]);

  return (
    <div className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-6">
      <h2 className="text-base font-semibold text-white mb-4">{title}</h2>
      {items.length > 0 ? (
        <div className="space-y-2.5">
          {items.map(([label, count]) => (
            <div
              key={label}
              className="flex items-center justify-between rounded-lg bg-[var(--bg-subtle)] px-3.5 py-2.5 text-sm"
            >
              <span className="text-[var(--fg)] truncate pr-3">{label}</span>
              <span className="font-mono font-semibold text-[var(--accent)]">
                {count.toLocaleString()}
              </span>
            </div>
          ))}
        </div>
      ) : (
        <p className="text-sm text-[var(--muted)]">{emptyText}</p>
      )}
    </div>
  );
}

export default function StatsPage({
  params,
}: {
  params: { shortCode: string };
}) {
  const [data, setData] = useState<UrlStats | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const shortCode = decodeURIComponent(params.shortCode);
  const shortUrl = getShortRedirectUrl(shortCode);

  useEffect(() => {
    let cancelled = false;

    const load = async () => {
      setIsLoading(true);
      setError(null);
      try {
        const res = await getStats(shortCode);
        if (cancelled) return;
        if (res.status === 410) {
          setError('expired');
        } else if (res.error || !res.data) {
          setError(res.error || 'Short URL not found');
        } else {
          setData(res.data);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Failed to load stats');
        }
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };

    load();
    return () => {
      cancelled = true;
    };
  }, [shortCode]);

  if (isLoading) {
    return (
      <main className="min-h-screen bg-[var(--bg)] text-[var(--fg)]">
        <div className="mx-auto max-w-5xl px-6 py-10">
          <Link
            href="/"
            className="inline-flex items-center gap-2 text-sm text-[var(--muted)] hover:text-white transition-colors"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Back to Dashboard</span>
          </Link>
          <div className="py-24 text-center">
            <div className="mx-auto mb-4 h-10 w-10 animate-spin rounded-full border-2 border-[var(--accent)] border-t-transparent" />
            <p className="text-sm text-[var(--muted)]">Loading analytics...</p>
          </div>
        </div>
      </main>
    );
  }

  if (error || !data) {
    return (
      <main className="min-h-screen bg-[var(--bg)] text-[var(--fg)]">
        <div className="mx-auto max-w-5xl px-6 py-10">
          <Link
            href="/"
            className="inline-flex items-center gap-2 text-sm text-[var(--muted)] hover:text-white transition-colors"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Back to Dashboard</span>
          </Link>

          <div className="mt-16 rounded-xl border border-[var(--border)] bg-[var(--card)] p-10 text-center">
            <h1 className="text-2xl font-bold text-white mb-2">
              {error === 'expired' ? 'Short URL Expired' : 'Unable to Load Stats'}
            </h1>
            <p className="text-sm text-[var(--muted)] mb-6">
              {error === 'expired'
                ? 'This short URL has expired and is no longer active.'
                : error || 'No statistics found for this short code.'}
            </p>
            <Link
              href="/"
              className="inline-flex items-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-white hover:bg-[var(--accent-hover)] transition-colors"
            >
              Return Home
            </Link>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-[var(--bg)] text-[var(--fg)]">
      <div className="mx-auto max-w-5xl px-6 py-10 space-y-8">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <Link
            href="/"
            className="inline-flex items-center gap-2 text-sm text-[var(--muted)] hover:text-white transition-colors"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Back to Dashboard</span>
          </Link>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={async () => {
                await navigator.clipboard.writeText(shortUrl);
                setCopied(true);
                setTimeout(() => setCopied(false), 1800);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--card)] px-3 py-1.5 text-xs font-medium text-white hover:border-[var(--accent)] transition-colors"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-400" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  <span>Copy Short URL</span>
                </>
              )}
            </button>
            <a
              href={shortUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[var(--accent-hover)] transition-colors"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              <span>Visit</span>
            </a>
          </div>
        </div>

        {/* Header */}
        <div className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-6">
          <div className="flex flex-wrap items-center gap-3 mb-2">
            <h1 className="font-mono text-2xl font-bold text-white">
              /{data.shortCode}
            </h1>
            <span
              className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
                data.isActive
                  ? 'bg-emerald-500/15 text-emerald-400'
                  : 'bg-red-500/15 text-red-400'
              }`}
            >
              {data.isActive ? 'Active' : 'Expired'}
            </span>
          </div>
          <p className="text-sm text-[var(--muted)] break-all">
            Redirects to:{' '}
            <a
              href={data.originalUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="text-[var(--fg)] hover:text-[var(--accent)] underline"
            >
              {data.originalUrl}
            </a>
          </p>
        </div>

        {/* Summary KPIs */}
        <div className="grid gap-5 sm:grid-cols-3">
          <div className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-5">
            <div className="flex items-center justify-between text-xs text-[var(--muted)] mb-2">
              <span>Total Clicks</span>
              <MousePointerClick className="h-4 w-4 text-[var(--accent)]" />
            </div>
            <p className="text-3xl font-bold text-white">
              {(data.clickCount || 0).toLocaleString()}
            </p>
          </div>

          <div className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-5">
            <div className="flex items-center justify-between text-xs text-[var(--muted)] mb-2">
              <span>Created</span>
              <Calendar className="h-4 w-4 text-[var(--accent)]" />
            </div>
            <p className="text-lg font-semibold text-white">
              {new Date(data.createdAt).toLocaleDateString('en-US', {
                year: 'numeric',
                month: 'short',
                day: 'numeric',
              })}
            </p>
          </div>

          <div className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-5">
            <div className="flex items-center justify-between text-xs text-[var(--muted)] mb-2">
              <span>Top Device / Country</span>
              <div className="flex gap-1.5 text-[var(--accent)]">
                <Monitor className="h-4 w-4" />
                <Globe className="h-4 w-4" />
              </div>
            </div>
            <p className="text-lg font-semibold text-white capitalize">
              {Object.entries(data.devices || {}).sort((a, b) => b[1] - a[1])[0]?.[0] ||
                'No data yet'}
            </p>
          </div>
        </div>

        {/* Breakdown grids */}
        <div className="grid gap-5 md:grid-cols-2">
          <BreakdownCard
            title="Clicks by Day"
            entries={data.clicksByDay}
            emptyText="No daily click data recorded yet."
          />
          <BreakdownCard
            title="Top Referrers"
            entries={data.referrers}
            emptyText="No referrer data recorded yet."
          />
          <BreakdownCard
            title="Devices"
            entries={data.devices}
            emptyText="No device data recorded yet."
          />
          <BreakdownCard
            title="Browsers"
            entries={data.browsers}
            emptyText="No browser data recorded yet."
          />
          <BreakdownCard
            title="Countries"
            entries={data.countries}
            emptyText="No country data recorded yet."
          />
        </div>
      </div>
    </main>
  );
}
