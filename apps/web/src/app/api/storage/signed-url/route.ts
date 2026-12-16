import { NextResponse } from 'next/server';
import { authenticateApiRequest } from '@/lib/supabase';
import { getB2SignedDownloadUrl } from '@/lib/backblaze';

interface CachedSignedEntry {
  url: string;
  fallbackUrl?: string;
  expiresAt: number;
}

const SERVER_SIGN_TTL_MS = 40 * 60 * 1000;
const MAX_CACHE_SIZE = 500;
const REACHABILITY_TIMEOUT_MS = 1600;
const serverSignedUrlCache = new Map<string, CachedSignedEntry>();

function getServerCached(cleanName: string): CachedSignedEntry | null {
  const hit = serverSignedUrlCache.get(cleanName);
  if (!hit) return null;
  if (Date.now() > hit.expiresAt) {
    serverSignedUrlCache.delete(cleanName);
    return null;
  }
  return hit;
}

function setServerCached(cleanName: string, entry: CachedSignedEntry) {
  if (serverSignedUrlCache.size >= MAX_CACHE_SIZE) {
    const oldestKey = serverSignedUrlCache.keys().next().value;
    if (oldestKey) serverSignedUrlCache.delete(oldestKey);
  }
  serverSignedUrlCache.set(cleanName, entry);
}

async function isUrlReachable(url: string): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REACHABILITY_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method: 'HEAD',
      signal: controller.signal,
      cache: 'no-store',
    });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

function normalizeSvgMarkupForImg(rawSvg: string): string | null {
  const idx = rawSvg.indexOf('<svg');
  if (idx === -1) return null;
  let svg = rawSvg.slice(idx).trim();
  const vbMatch = svg.match(/viewBox\s*=\s*["']([^"']+)["']/i);
  let width = 320;
  let height = 180;
  if (vbMatch) {
    const parts = vbMatch[1].trim().split(/[\s,]+/).map(Number);
    if (parts.length === 4 && parts[2] > 0 && parts[3] > 0) {
      width = parts[2];
      height = parts[3];
    }
  }
  svg = svg.replace(/<svg\b([^>]*)>/i, (_full, attrs: string) => {
    const cleaned = attrs
      .replace(/\sstyle\s*=\s*["'][^"']*["']/gi, '')
      .replace(/\swidth\s*=\s*["'][^"']*["']/gi, '')
      .replace(/\sheight\s*=\s*["'][^"']*["']/gi, '')
      .trim();
    const hasXmlns = /\bxmlns\s*=/i.test(cleaned);
    const hasVb = /\bviewBox\s*=/i.test(cleaned);
    return `<svg${hasXmlns ? '' : ' xmlns="http://www.w3.org/2000/svg"'}${hasVb ? '' : ` viewBox="0 0 ${width} ${height}"`} width="${width}" height="${height}"${cleaned ? ` ${cleaned}` : ''}>`;
  });
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

async function resolveFastSignedUrl(
  cleanName: string,
  supabaseAdmin: NonNullable<Awaited<ReturnType<typeof authenticateApiRequest>>>['supabaseAdmin']
): Promise<{ ok: true; url: string; fallbackUrl?: string } | { ok: false; error: string }> {
  const cached = getServerCached(cleanName);
  if (cached) {
    return { ok: true, url: cached.url, fallbackUrl: cached.fallbackUrl };
  }

  const isSvg = /\.svg(\?|$)/i.test(cleanName);

  // Generate B2 and Supabase signed URLs concurrently (and download SVG directly if .svg).
  const [b2Res, sbRes, sbBlobRes] = await Promise.allSettled([
    getB2SignedDownloadUrl(cleanName, 3600),
    supabaseAdmin.storage.from('novagreen-vault').createSignedUrl(cleanName, 3600),
    isSvg ? supabaseAdmin.storage.from('novagreen-vault').download(cleanName) : Promise.resolve(null),
  ]);

  const b2Url = b2Res.status === 'fulfilled' ? b2Res.value : null;
  const sbSigned =
    sbRes.status === 'fulfilled' && !sbRes.value.error ? sbRes.value.data?.signedUrl || null : null;
  const sbErrMsg =
    sbRes.status === 'fulfilled' && sbRes.value.error ? sbRes.value.error.message : undefined;

  if (isSvg) {
    let svgText: string | null = null;
    if (sbBlobRes.status === 'fulfilled' && sbBlobRes.value && !sbBlobRes.value.error && sbBlobRes.value.data) {
      svgText = await sbBlobRes.value.data.text().catch(() => null);
    }
    if (!svgText && sbSigned) {
      try {
        const r = await fetch(sbSigned, { cache: 'no-store' });
        if (r.ok) svgText = await r.text();
      } catch {}
    }
    if (!svgText && b2Url) {
      try {
        const r = await fetch(b2Url, { cache: 'no-store' });
        if (r.ok) svgText = await r.text();
      } catch {}
    }
    const dataUri = svgText ? normalizeSvgMarkupForImg(svgText) : null;
    if (dataUri) {
      const entry = {
        url: dataUri,
        fallbackUrl: sbSigned || b2Url || undefined,
      };
      setServerCached(cleanName, {
        ...entry,
        expiresAt: Date.now() + SERVER_SIGN_TTL_MS,
      });
      return { ok: true, ...entry };
    }
  }

  if (!b2Url && !sbSigned) {
    return { ok: false, error: sbErrMsg || 'Document not found in vault' };
  }

  // Race HEAD checks concurrently so the first reachable URL returns immediately
  // without stalling up to 7 seconds on sequential B2 -> Supabase probes.
  const candidates: Array<{ key: 'b2' | 'sb'; url: string }> = [];
  if (sbSigned) candidates.push({ key: 'sb', url: sbSigned });
  if (b2Url) candidates.push({ key: 'b2', url: b2Url });

  let winner: string | null = null;
  let fallback: string | undefined;

  if (candidates.length === 1) {
    winner = candidates[0].url;
  } else {
    try {
      const firstReachable = await Promise.any(
        candidates.map(async (c) => {
          const ok = await isUrlReachable(c.url);
          if (!ok) throw new Error('unreachable');
          return c;
        })
      );
      winner = firstReachable.url;
      fallback = candidates.find((c) => c.key !== firstReachable.key)?.url;
    } catch {
      // Neither HEAD probe responded within timeout (or storage blocks HEAD): return Supabase/B2 + fallback.
      winner = candidates[0].url;
      fallback = candidates[1]?.url;
    }
  }

  setServerCached(cleanName, {
    url: winner,
    fallbackUrl: fallback,
    expiresAt: Date.now() + SERVER_SIGN_TTL_MS,
  });

  return { ok: true, url: winner, fallbackUrl: fallback };
}

export async function GET(req: Request) {
  try {
    const auth = await authenticateApiRequest(req);
    if (!auth) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const fileName = searchParams.get('fileName');
    if (!fileName) {
      return NextResponse.json({ error: 'fileName parameter is required' }, { status: 400 });
    }

    const cleanName = fileName.replace(/^\/+/, '');
    const result = await resolveFastSignedUrl(cleanName, auth.supabaseAdmin);
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: 404 });
    }

    return NextResponse.json(
      { ok: true, url: result.url, fallbackUrl: result.fallbackUrl },
      {
        headers: {
          'Cache-Control': 'private, max-age=1800',
        },
      }
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to sign URL';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const auth = await authenticateApiRequest(req);
    if (!auth) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = (await req.json().catch(() => ({}))) as { fileNames?: unknown };
    const rawList = Array.isArray(body.fileNames) ? body.fileNames : [];
    const uniqueNames = Array.from(
      new Set(
        rawList
          .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
          .map((x) => x.replace(/^\/+/, ''))
      )
    ).slice(0, 30);

    const urls: Record<string, { url: string; fallbackUrl?: string }> = {};
    await Promise.all(
      uniqueNames.map(async (cleanName) => {
        const res = await resolveFastSignedUrl(cleanName, auth.supabaseAdmin).catch(() => null);
        if (res && res.ok) {
          urls[cleanName] = { url: res.url, fallbackUrl: res.fallbackUrl };
        }
      })
    );

    return NextResponse.json({ ok: true, urls });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to batch sign URLs';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
