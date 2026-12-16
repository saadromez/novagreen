export interface SignedDocUrlEntry {
  url: string;
  fallbackUrl?: string;
  expiresAt: number;
}

type ApiFetchFn = (path: string, init?: RequestInit) => Promise<Response>;

const CLIENT_CACHE_TTL_MS = 35 * 60 * 1000;
const clientUrlCache = new Map<string, SignedDocUrlEntry>();
const inFlightRequests = new Map<string, Promise<SignedDocUrlEntry | null>>();
const preloadedImages = new Set<string>();

function normalizeKey(fileName: string): string {
  return fileName.replace(/^\/+/, '');
}

export function getCachedSignedDocUrl(fileName: string): SignedDocUrlEntry | null {
  if (!fileName) return null;
  const key = normalizeKey(fileName);
  const entry = clientUrlCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    clientUrlCache.delete(key);
    return null;
  }
  return entry;
}

export function preloadDocumentMedia(url: string, isPdfHint?: boolean): void {
  if (typeof window === 'undefined' || !url || url.startsWith('data:') || preloadedImages.has(url)) return;
  const looksPdf = isPdfHint ?? /\.pdf(\?|$)/i.test(url);
  if (looksPdf) return;
  preloadedImages.add(url);
  const img = new window.Image();
  img.decoding = 'async';
  img.src = url;
}

export async function resolveSignedDocUrl(
  apiFetch: ApiFetchFn,
  fileName: string
): Promise<{ ok: true; entry: SignedDocUrlEntry } | { ok: false; error: string }> {
  const key = normalizeKey(fileName);
  const cached = getCachedSignedDocUrl(key);
  if (cached) {
    return { ok: true, entry: cached };
  }

  let existing = inFlightRequests.get(key);
  let lastError = 'Unable to load document';

  if (!existing) {
    existing = (async () => {
      try {
        const res = await apiFetch(`/api/storage/signed-url?fileName=${encodeURIComponent(key)}`);
        const json = await res.json().catch(() => ({}));
        if (res.ok && json?.url) {
          const entry: SignedDocUrlEntry = {
            url: json.url,
            fallbackUrl: json.fallbackUrl,
            expiresAt: Date.now() + CLIENT_CACHE_TTL_MS,
          };
          clientUrlCache.set(key, entry);
          return entry;
        }
        lastError = json?.error || `Failed to load document (${res.status})`;
        return null;
      } catch (err) {
        lastError = err instanceof Error ? err.message : 'Network error loading document';
        return null;
      } finally {
        inFlightRequests.delete(key);
      }
    })();
    inFlightRequests.set(key, existing);
  }

  const resolved = await existing;
  if (resolved) {
    return { ok: true, entry: resolved };
  }
  return { ok: false, error: lastError };
}

export async function prefetchSignedDocUrls(
  apiFetch: ApiFetchFn,
  fileNames: Array<{ fileName: string; isPdf?: boolean }>,
  preloadImages = true
): Promise<Record<string, SignedDocUrlEntry>> {
  const result: Record<string, SignedDocUrlEntry> = {};
  const missing: Array<{ key: string; isPdf?: boolean }> = [];

  for (const item of fileNames) {
    if (!item.fileName) continue;
    const key = normalizeKey(item.fileName);
    const cached = getCachedSignedDocUrl(key);
    if (cached) {
      result[item.fileName] = cached;
      if (preloadImages) preloadDocumentMedia(cached.url, item.isPdf);
    } else if (!inFlightRequests.has(key)) {
      missing.push({ key, isPdf: item.isPdf });
    }
  }

  if (missing.length === 0) return result;

  try {
    const res = await apiFetch('/api/storage/signed-url', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fileNames: missing.map((m) => m.key) }),
    });
    const json = await res.json().catch(() => ({}));
    if (res.ok && json?.urls && typeof json.urls === 'object') {
      const expiresAt = Date.now() + CLIENT_CACHE_TTL_MS;
      for (const item of missing) {
        const pair = json.urls[item.key] as { url?: string; fallbackUrl?: string } | undefined;
        if (pair?.url) {
          const entry: SignedDocUrlEntry = {
            url: pair.url,
            fallbackUrl: pair.fallbackUrl,
            expiresAt,
          };
          clientUrlCache.set(item.key, entry);
          result[item.key] = entry;
          if (preloadImages) {
            preloadDocumentMedia(entry.url, item.isPdf ?? /\.pdf(\?|$)/i.test(item.key));
          }
        }
      }
    }
  } catch {
    // Silent background prefetch failure — click handler retries directly
  }

  return result;
}
