import AsyncStorage from '@react-native-async-storage/async-storage';
import { API_BASE_URL, supabaseMobile } from './supabase';

export const PORTAL_URL_STORAGE_KEY = 'ng_portal_server_url';

export async function getConfiguredPortalUrl(): Promise<string> {
  try {
    const saved = await AsyncStorage.getItem(PORTAL_URL_STORAGE_KEY);
    if (saved && saved.trim().startsWith('http')) {
      return saved.trim().replace(/\/+$/, '');
    }
  } catch {}
  const fallback = API_BASE_URL.replace(/\/+$/, '');
  if (!__DEV__ && /^https?:\/\/(10\.0\.2\.2|localhost|127\.0\.0\.1)(:\d+)?$/i.test(fallback)) {
    return '';
  }
  return fallback;
}

export async function saveConfiguredPortalUrl(url: string): Promise<void> {
  const clean = url.trim().replace(/\/+$/, '');
  if (!clean) {
    await AsyncStorage.removeItem(PORTAL_URL_STORAGE_KEY);
  } else {
    await AsyncStorage.setItem(PORTAL_URL_STORAGE_KEY, clean);
  }
}

async function fetchWithTimeout(input: string, init: RequestInit, timeoutMs = 4500): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export interface MobileUploadedFileResult {
  fileId: string;
  fileName: string;
  bucketName: string;
  originalName: string;
  mimeType: string;
  contentLength: number;
}

export async function uploadMobileVaultFile(params: {
  uri: string;
  name: string;
  mimeType?: string;
  category: 'kyc' | 'expense' | 'payout';
  entityId: string;
  docType: string;
  sessionToken: string | null;
}): Promise<MobileUploadedFileResult> {
  const cleanName = (params.name || `doc_${Date.now()}.jpg`).replace(/[^a-zA-Z0-9._-]/g, '_');
  const mime = params.mimeType || (/\.pdf$/i.test(cleanName) ? 'application/pdf' : 'image/jpeg');
  const storagePath = `novagreen/${params.category}/${params.entityId}/${params.docType}-${Date.now()}-${cleanName}`;

  // Attempt 1: Server WebP/PDF optimization pipeline when a portal endpoint is reachable
  const portalUrl = await getConfiguredPortalUrl();
  if (params.sessionToken && portalUrl) {
    try {
      const fd = new FormData();
      fd.append('file', { uri: params.uri, name: cleanName, type: mime } as unknown as Blob);
      fd.append('category', params.category);
      fd.append('entityId', params.entityId);
      fd.append('docType', params.docType);
      const res = await fetchWithTimeout(
        `${portalUrl}/api/storage/upload`,
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${params.sessionToken}` },
          body: fd,
        },
        6000
      );
      if (res.ok) {
        const j = await res.json();
        if (j?.fileName) {
          return {
            fileId: j.fileId || storagePath,
            fileName: j.fileName,
            bucketName: j.bucketName || 'novagreen-vault',
            originalName: j.originalName || cleanName,
            mimeType: j.mimeType || mime,
            contentLength: Number(j.contentLength || 0),
          };
        }
      }
    } catch {
      // Fall through cleanly to direct encrypted cloud vault upload
    }
  }

  // Attempt 2: Direct authenticated upload into Nova Green Zest encrypted cloud vault
  const fileRes = await fetch(params.uri);
  const arrayBuffer = await fileRes.arrayBuffer();
  const { error } = await supabaseMobile.storage
    .from('novagreen-vault')
    .upload(storagePath, arrayBuffer, { contentType: mime, upsert: true });

  if (error) {
    throw new Error(
      'Unable to upload file to Document Vault. Verify Cloud Vault access policy or Portal Server URL in App Preferences.'
    );
  }

  return {
    fileId: storagePath,
    fileName: storagePath,
    bucketName: 'novagreen-vault',
    originalName: cleanName,
    mimeType: mime,
    contentLength: arrayBuffer.byteLength,
  };
}

const MOBILE_URL_CACHE_TTL_MS = 35 * 60 * 1000;
const mobileSignedCache = new Map<string, { url: string; expiresAt: number }>();
const mobileSignInFlight = new Map<string, Promise<string | null>>();

export function getCachedMobileSignedUrl(vaultFileName: string): string | null {
  if (!vaultFileName) return null;
  const hit = mobileSignedCache.get(vaultFileName);
  if (!hit) return null;
  if (Date.now() > hit.expiresAt) {
    mobileSignedCache.delete(vaultFileName);
    return null;
  }
  return hit.url;
}

export async function resolveMobileDocumentSignedUrl(
  vaultFileName: string,
  sessionToken: string | null
): Promise<string | null> {
  if (!vaultFileName) return null;

  const cached = getCachedMobileSignedUrl(vaultFileName);
  if (cached) return cached;

  const existing = mobileSignInFlight.get(vaultFileName);
  if (existing) return existing;

  const promise = (async () => {
    try {
      // Attempt 1: Encrypted cloud vault signed URL (works on any Wi-Fi / 4G phone without local PC)
      try {
        const { data, error } = await supabaseMobile.storage
          .from('novagreen-vault')
          .createSignedUrl(vaultFileName, 3600);
        if (!error && data?.signedUrl) {
          mobileSignedCache.set(vaultFileName, {
            url: data.signedUrl,
            expiresAt: Date.now() + MOBILE_URL_CACHE_TTL_MS,
          });
          return data.signedUrl;
        }
      } catch {}

      // Attempt 2: Configured Portal Server signed URL endpoint
      const portalUrl = await getConfiguredPortalUrl();
      if (sessionToken && portalUrl) {
        try {
          const res = await fetchWithTimeout(
            `${portalUrl}/api/storage/signed-url?fileName=${encodeURIComponent(vaultFileName)}`,
            { headers: { Authorization: `Bearer ${sessionToken}` } },
            5000
          );
          const j = await res.json().catch(() => ({}));
          if (res.ok && j?.url) {
            mobileSignedCache.set(vaultFileName, {
              url: j.url,
              expiresAt: Date.now() + MOBILE_URL_CACHE_TTL_MS,
            });
            return j.url as string;
          }
        } catch {}
      }

      return null;
    } finally {
      mobileSignInFlight.delete(vaultFileName);
    }
  })();

  mobileSignInFlight.set(vaultFileName, promise);
  return promise;
}
