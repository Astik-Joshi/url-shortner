'use client';

import { useState } from 'react';
import Link from 'next/link';
import {
  BarChart2,
  Check,
  Copy,
  ExternalLink,
  Link2,
  Loader2,
  Plus,
  Trash2,
} from 'lucide-react';
import { deleteUrl, getShortRedirectUrl, UrlItem } from '../../lib/api';

interface UrlCardProps {
  stats: UrlItem;
  onDeleted: (_shortCode: string) => void;
}

export function UrlCard({ stats, onDeleted }: UrlCardProps) {
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const shortUrl = getShortRedirectUrl(stats.shortCode);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(shortUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  const handleDelete = async () => {
    setDeleting(true);
    setDeleteError(null);
    try {
      await deleteUrl(stats.shortCode);
      setShowDeleteModal(false);
      onDeleted(stats.shortCode);
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'Delete failed');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <article className="group relative flex flex-col justify-between overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--card)] p-5 transition-colors hover:border-[var(--accent)]/60">
      <div className="space-y-4">
        {/* Top row: Short code + status + click count */}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span className="font-mono text-base font-semibold text-white truncate">
                /{stats.shortCode}
              </span>
              <span
                className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium ${
                  stats.isActive
                    ? 'bg-emerald-500/15 text-emerald-400'
                    : 'bg-red-500/15 text-red-400'
                }`}
              >
                {stats.isActive ? 'Active' : 'Expired'}
              </span>
            </div>
            <p className="mt-1 font-mono text-xs text-[var(--muted)] truncate">
              {shortUrl}
            </p>
          </div>

          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--bg-subtle)] px-2.5 py-1.5 text-xs font-medium text-[var(--fg)] hover:border-[var(--accent)] hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
            title="Copy short URL"
          >
            {copied ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-400" />
                <span>Copied</span>
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5 text-[var(--muted)]" />
                <span>Copy</span>
              </>
            )}
          </button>
        </div>

        {/* Original URL */}
        <div className="rounded-lg border border-[var(--border)]/70 bg-[var(--bg-subtle)] px-3 py-2.5">
          <p className="text-[11px] uppercase tracking-wider text-[var(--muted)] mb-0.5">
            Destination
          </p>
          <p
            className="text-xs text-[var(--fg)]/90 truncate"
            title={stats.originalUrl}
          >
            {stats.originalUrl}
          </p>
        </div>

        {/* Meta row */}
        <div className="flex items-center justify-between text-xs text-[var(--muted)]">
          <span>
            <strong className="font-semibold text-[var(--fg)]">
              {(stats.clickCount || 0).toLocaleString()}
            </strong>{' '}
            {stats.clickCount === 1 ? 'click' : 'clicks'}
          </span>
          <span>
            {new Date(stats.createdAt).toLocaleDateString('en-US', {
              month: 'short',
              day: 'numeric',
              year: 'numeric',
            })}
          </span>
        </div>
      </div>

      {/* Action Buttons */}
      <div className="mt-5 pt-4 border-t border-[var(--border)] flex items-center gap-2">
        <a
          href={shortUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-[var(--accent)] px-3 py-2 text-xs font-semibold text-white hover:bg-[var(--accent-hover)] transition-colors"
        >
          <ExternalLink className="h-3.5 w-3.5" />
          <span>Visit</span>
        </a>
        <Link
          href={`/stats/${encodeURIComponent(stats.shortCode)}`}
          className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--bg-subtle)] px-3 py-2 text-xs font-medium text-[var(--fg)] hover:border-[var(--fg)]/30 transition-colors"
        >
          <BarChart2 className="h-3.5 w-3.5" />
          <span>Stats</span>
        </Link>
        <button
          type="button"
          onClick={() => setShowDeleteModal(true)}
          className="inline-flex items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--bg-subtle)] p-2 text-[var(--muted)] hover:border-red-500/50 hover:text-red-400 transition-colors"
          title="Delete short URL"
          aria-label={`Delete ${stats.shortCode}`}
        >
          <Trash2 className="h-4 w-4" />
        </button>
      </div>

      {/* Delete Modal */}
      {showDeleteModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
          onClick={() => !deleting && setShowDeleteModal(false)}
        >
          <div
            className="w-full max-w-sm rounded-xl border border-[var(--border)] bg-[var(--card)] p-6 text-center shadow-2xl animate-scale-in"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-lg font-semibold text-white mb-2">
              Delete short URL?
            </h3>
            <p className="text-sm text-[var(--muted)] mb-5">
              This will permanently delete{' '}
              <code className="font-mono text-[var(--fg)]">/{stats.shortCode}</code>{' '}
              and all its analytics data.
            </p>
            {deleteError && (
              <p className="mb-4 rounded-md bg-red-500/15 px-3 py-2 text-xs text-red-400">
                {deleteError}
              </p>
            )}
            <div className="flex gap-3">
              <button
                type="button"
                onClick={() => setShowDeleteModal(false)}
                disabled={deleting}
                className="flex-1 rounded-lg border border-[var(--border)] py-2 text-sm font-medium text-[var(--fg)] hover:bg-[var(--bg-subtle)] transition-colors disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleDelete}
                disabled={deleting}
                className="flex-1 rounded-lg bg-[var(--accent)] py-2 text-sm font-semibold text-white hover:bg-[var(--accent-hover)] transition-colors disabled:opacity-60"
              >
                {deleting ? 'Deleting...' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </article>
  );
}

interface CreateFormProps {
  onCreate: (
    _originalUrl: string,
    _customAlias?: string,
    _expiresAt?: string
  ) => Promise<UrlItem>;
}

export function CreateForm({ onCreate }: CreateFormProps) {
  const [url, setUrl] = useState('');
  const [alias, setAlias] = useState('');
  const [expiryPreset, setExpiryPreset] = useState('never');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<UrlItem | null>(null);
  const [copiedCreated, setCopiedCreated] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setCreated(null);

    const trimmedUrl = url.trim();
    const trimmedAlias = alias.trim();

    if (!trimmedUrl) {
      setError('Please enter a destination URL.');
      return;
    }

    try {
      const parsed = new URL(trimmedUrl);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        setError('Only http:// and https:// URLs are allowed.');
        return;
      }
    } catch {
      setError('Please enter a valid URL (including https:// or http://).');
      return;
    }

    if (trimmedAlias && !/^[a-zA-Z0-9]+$/.test(trimmedAlias)) {
      setError('Custom alias must contain only letters and numbers.');
      return;
    }

    if (trimmedAlias.length > 32) {
      setError('Custom alias must be 32 characters or fewer.');
      return;
    }

    setIsSubmitting(true);
    try {
      let expiresAt: string | undefined;
      if (expiryPreset !== 'never') {
        const hours = Number(expiryPreset);
        expiresAt = new Date(Date.now() + hours * 3600 * 1000).toISOString();
      }
      const newItem = await onCreate(
        trimmedUrl,
        trimmedAlias || undefined,
        expiresAt
      );
      setCreated(newItem);
      setUrl('');
      setAlias('');
      setExpiryPreset('never');
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to create short URL'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const createdShortUrl = created
    ? getShortRedirectUrl(created.shortCode)
    : null;

  return (
    <div className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-6 shadow-xl">
      <div className="flex items-center gap-2.5 mb-5">
        <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[var(--accent)]/15 text-[var(--accent)]">
          <Link2 className="h-5 w-5" />
        </div>
        <div>
          <h2 className="text-lg font-bold text-white">Shorten a URL</h2>
          <p className="text-xs text-[var(--muted)]">
            Fast base62 links with optional custom alias and click tracking
          </p>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="mb-4 rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-400"
        >
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} className="grid gap-4 md:grid-cols-[1fr_180px_140px_auto] md:items-end">
        <div>
          <label
            htmlFor="originalUrl"
            className="block text-xs font-medium text-[var(--muted)] mb-1.5"
          >
            Original URL
          </label>
          <input
            id="originalUrl"
            type="url"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://example.com/very/long/destination"
            required
            disabled={isSubmitting}
            className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg-subtle)] px-3.5 py-2.5 text-sm text-[var(--fg)] placeholder:text-[var(--muted)]/60 focus:border-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]/30 disabled:opacity-60"
          />
        </div>

        <div>
          <label
            htmlFor="customAlias"
            className="block text-xs font-medium text-[var(--muted)] mb-1.5"
          >
            Custom alias (optional)
          </label>
          <input
            id="customAlias"
            type="text"
            value={alias}
            onChange={(e) => setAlias(e.target.value)}
            placeholder="e.g. mylink2026"
            maxLength={32}
            disabled={isSubmitting}
            className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg-subtle)] px-3.5 py-2.5 text-sm text-[var(--fg)] placeholder:text-[var(--muted)]/60 focus:border-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]/30 disabled:opacity-60"
          />
        </div>

        <div>
          <label
            htmlFor="expiryPreset"
            className="block text-xs font-medium text-[var(--muted)] mb-1.5"
          >
            Expires
          </label>
          <select
            id="expiryPreset"
            value={expiryPreset}
            onChange={(e) => setExpiryPreset(e.target.value)}
            disabled={isSubmitting}
            className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg-subtle)] px-3 py-2.5 text-sm text-[var(--fg)] focus:border-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]/30 disabled:opacity-60"
          >
            <option value="never">Never</option>
            <option value="1">1 hour</option>
            <option value="24">24 hours</option>
            <option value="168">7 days</option>
            <option value="720">30 days</option>
          </select>
        </div>

        <button
          type="submit"
          disabled={isSubmitting}
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-[var(--accent)] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[var(--accent-hover)] transition-colors disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isSubmitting ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>Creating...</span>
            </>
          ) : (
            <>
              <Plus className="h-4 w-4" />
              <span>Shorten</span>
            </>
          )}
        </button>
      </form>

      {created && createdShortUrl && (
        <div className="mt-5 flex flex-col gap-3 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <p className="text-xs font-medium text-emerald-400">
              Short URL created
            </p>
            <a
              href={createdShortUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-0.5 block font-mono text-sm font-semibold text-white hover:underline truncate"
            >
              {createdShortUrl}
            </a>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={async () => {
                await navigator.clipboard.writeText(createdShortUrl);
                setCopiedCreated(true);
                setTimeout(() => setCopiedCreated(false), 1800);
              }}
              className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--card)] px-3 py-1.5 text-xs font-medium text-white hover:border-emerald-400/50 transition-colors"
            >
              {copiedCreated ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-400" />
                  <span>Copied!</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  <span>Copy Link</span>
                </>
              )}
            </button>
            <Link
              href={`/stats/${encodeURIComponent(created.shortCode)}`}
              className="inline-flex items-center gap-1.5 rounded-md bg-[var(--card)] border border-[var(--border)] px-3 py-1.5 text-xs font-medium text-white hover:border-[var(--accent)] transition-colors"
            >
              <BarChart2 className="h-3.5 w-3.5" />
              <span>Stats</span>
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}

export function EmptyState() {
  return (
    <div className="col-span-full rounded-xl border border-dashed border-[var(--border)] bg-[var(--card)]/50 p-12 text-center">
      <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-[var(--accent)]/10 text-[var(--accent)]">
        <Link2 className="h-7 w-7" />
      </div>
      <h3 className="text-lg font-bold text-white mb-1">No short URLs yet</h3>
      <p className="text-sm text-[var(--muted)]">
        Paste a long URL in the form above to generate your first short link.
      </p>
    </div>
  );
}
