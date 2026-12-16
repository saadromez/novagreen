import AsyncStorage from '@react-native-async-storage/async-storage';
import { NativeModules } from 'react-native';
import type { InvestorDocument } from '@novagreen/shared';
import { API_BASE_URL, supabaseMobile } from './supabase';

export type MobileSignatureRole = 'investorSvg' | 'bdoSvg' | 'managerSvg';

export const MOBILE_SIG_PREFIX: Record<MobileSignatureRole, string> = {
  investorSvg: '[SIGNATURE_INVESTOR]',
  bdoSvg: '[SIGNATURE_BDO]',
  managerSvg: '[SIGNATURE_MANAGER]',
};

const MOBILE_SIG_LABEL: Record<MobileSignatureRole, string> = {
  investorSvg: 'Investor_Signature',
  bdoSvg: 'BDO_Signature',
  managerSvg: 'Manager_Signature',
};

export const PORTAL_URL_STORAGE_KEY = 'ng_portal_server_url';

// Remember temporary portal unreachability so batch uploads don't stall waiting for dead LAN IPs
let portalUnreachableUntil = 0;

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
  portalUnreachableUntil = 0;
  const clean = url.trim().replace(/\/+$/, '');
  if (!clean) {
    await AsyncStorage.removeItem(PORTAL_URL_STORAGE_KEY);
  } else {
    await AsyncStorage.setItem(PORTAL_URL_STORAGE_KEY, clean);
  }
}

async function fetchWithTimeout(input: string, init: RequestInit, timeoutMs = 2000): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function encodeUtf8Bytes(str: string): Uint8Array {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(str);
  }
  const encoded = unescape(encodeURIComponent(str));
  const out = new Uint8Array(encoded.length);
  for (let i = 0; i < encoded.length; i++) {
    out[i] = encoded.charCodeAt(i);
  }
  return out;
}

async function compressMobileImageIfNeeded(
  uri: string,
  name: string,
  mime: string
): Promise<{ uri: string; mime: string; name: string }> {
  const isPdf = mime === 'application/pdf' || /\.pdf$/i.test(name);
  const isSvg = mime === 'image/svg+xml' || /\.svg$/i.test(name);
  if (isPdf || isSvg) return { uri, mime, name };

  const printer = NativeModules?.DocumentPrinter;
  if (printer && typeof printer.compressImageToJpeg === 'function') {
    try {
      const res = await printer.compressImageToJpeg(uri, 1280, 78);
      if (res?.uri) {
        const cleanBase = name.replace(/\.[^/.]+$/, '') || `doc_${Date.now()}`;
        return { uri: String(res.uri), mime: 'image/jpeg', name: `${cleanBase}.jpg` };
      }
    } catch {
      // Fallback safely to original URI if native decode fails
    }
  }
  return { uri, mime, name };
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
  const rawName = (params.name || `doc_${Date.now()}.jpg`).replace(/[^a-zA-Z0-9._-]/g, '_');
  const rawMime = params.mimeType || (/\.pdf$/i.test(rawName) ? 'application/pdf' : 'image/jpeg');
  const optimized = await compressMobileImageIfNeeded(params.uri, rawName, rawMime);

  const cleanName = optimized.name.replace(/[^a-zA-Z0-9._-]/g, '_');
  const mime = optimized.mime;
  const storagePath = `novagreen/${params.category}/${params.entityId}/${params.docType}-${Date.now()}-${cleanName}`;

  // Attempt 1: Server WebP/PDF pipeline only if portal is configured & wasn't recently unreachable
  const portalUrl = await getConfiguredPortalUrl();
  if (params.sessionToken && portalUrl && Date.now() > portalUnreachableUntil) {
    try {
      const fd = new FormData();
      fd.append('file', { uri: optimized.uri, name: cleanName, type: mime } as unknown as Blob);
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
        2200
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
      } else if (res.status >= 500) {
        portalUnreachableUntil = Date.now() + 180_000;
      }
    } catch {
      portalUnreachableUntil = Date.now() + 180_000;
    }
  }

  // Attempt 2: Direct authenticated upload into Nova Green Zest encrypted cloud vault
  const fileRes = await fetch(optimized.uri);
  const arrayBuffer = await fileRes.arrayBuffer();
  if (!arrayBuffer || arrayBuffer.byteLength === 0) {
    throw new Error('Selected photo or document file is empty or unreadable.');
  }

  const { error } = await supabaseMobile.storage
    .from('novagreen-vault')
    .upload(storagePath, arrayBuffer, { contentType: mime, upsert: true });

  if (error) {
    throw new Error(
      `Unable to upload file to Document Vault (${error.message}). Check internet connection or re-login.`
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

export async function uploadMobileTextDocument(params: {
  content: string;
  name: string;
  mimeType: string;
  category: 'kyc' | 'expense' | 'payout';
  entityId: string;
  docType: string;
}): Promise<MobileUploadedFileResult> {
  const cleanName = params.name.replace(/[^a-zA-Z0-9._-]/g, '_');
  const storagePath = `novagreen/${params.category}/${params.entityId}/${params.docType}-${Date.now()}-${cleanName}`;
  const bytes = encodeUtf8Bytes(params.content);

  const { error } = await supabaseMobile.storage
    .from('novagreen-vault')
    .upload(storagePath, bytes, { contentType: params.mimeType, upsert: true });

  if (error) {
    throw new Error(`Unable to upload ${cleanName}: ${error.message}`);
  }

  return {
    fileId: storagePath,
    fileName: storagePath,
    bucketName: 'novagreen-vault',
    originalName: cleanName,
    mimeType: params.mimeType,
    contentLength: bytes.byteLength,
  };
}

export async function saveMobileProposalSignatureToCloud(params: {
  proposalId: string;
  proposalNo: string;
  investorId: string;
  role: MobileSignatureRole;
  svgMarkup: string;
  uploadedBy: string;
  existingDocs?: InvestorDocument[];
}): Promise<InvestorDocument> {
  const prefix = MOBILE_SIG_PREFIX[params.role];
  const fileBase = `${MOBILE_SIG_LABEL[params.role]}_${params.proposalNo}.svg`;
  const up = await uploadMobileTextDocument({
    content: params.svgMarkup,
    name: fileBase,
    mimeType: 'image/svg+xml',
    category: 'kyc',
    entityId: params.investorId,
    docType: 'signature',
  });

  // Remove older signature rows created by this user for the exact same role on this proposal
  if (params.existingDocs?.length) {
    const stale = params.existingDocs.filter(
      (d) =>
        d.proposal_id === params.proposalId &&
        d.file_name.startsWith(prefix) &&
        d.uploaded_by === params.uploadedBy
    );
    for (const oldDoc of stale) {
      await supabaseMobile.from('investor_documents').delete().eq('id', oldDoc.id);
    }
  }

  const storedName = `${prefix} ${up.originalName}`;
  const { data: inserted, error } = await supabaseMobile
    .from('investor_documents')
    .insert({
      investor_id: params.investorId,
      proposal_id: params.proposalId,
      doc_type: 'other',
      file_name: storedName,
      b2_file_id: up.fileId,
      b2_file_name: up.fileName,
      b2_bucket: up.bucketName,
      mime_type: up.mimeType,
      file_size: up.contentLength,
      uploaded_by: params.uploadedBy,
    })
    .select()
    .single();

  if (error || !inserted) {
    throw new Error(error?.message || 'Unable to save digital signature record to Admin Vault.');
  }

  return inserted as InvestorDocument;
}

export function normalizeSvgForNativePreview(rawSvg: string): string {
  const idx = rawSvg.indexOf('<svg');
  if (idx === -1) return rawSvg;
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
  return svg;
}

const mobileSvgTextCache = new Map<string, string>();

export async function fetchMobileSvgXml(
  vaultFileName: string,
  sessionToken: string | null,
  signedUrlHint?: string | null
): Promise<string | null> {
  if (!vaultFileName) return null;
  const cached = mobileSvgTextCache.get(vaultFileName);
  if (cached) return cached;

  try {
    const url = signedUrlHint || (await resolveMobileDocumentSignedUrl(vaultFileName, sessionToken));
    if (!url) return null;
    const res = await fetchWithTimeout(url, {}, 5000);
    if (!res.ok) return null;
    const txt = await res.text();
    if (txt.includes('<svg')) {
      const normalized = normalizeSvgForNativePreview(txt);
      mobileSvgTextCache.set(vaultFileName, normalized);
      return normalized;
    }
  } catch {
    // Non-fatal
  }
  return null;
}

export async function hydrateMobileSignaturesFromDocs(
  docs: InvestorDocument[],
  sessionToken: string | null
): Promise<Record<string, Partial<Record<MobileSignatureRole, string>>>> {
  const sigDocs = docs.filter(
    (d) =>
      d.proposal_id &&
      (d.file_name.startsWith(MOBILE_SIG_PREFIX.investorSvg) ||
        d.file_name.startsWith(MOBILE_SIG_PREFIX.bdoSvg) ||
        d.file_name.startsWith(MOBILE_SIG_PREFIX.managerSvg))
  );

  const out: Record<string, Partial<Record<MobileSignatureRole, string>>> = {};
  if (sigDocs.length === 0) return out;

  // docs are sorted newest-first; keep only newest per proposal+role
  const latestPairs = new Map<string, { proposalId: string; role: MobileSignatureRole; b2FileName: string }>();
  for (const d of sigDocs) {
    const propId = d.proposal_id!;
    const role: MobileSignatureRole = d.file_name.startsWith(MOBILE_SIG_PREFIX.investorSvg)
      ? 'investorSvg'
      : d.file_name.startsWith(MOBILE_SIG_PREFIX.bdoSvg)
      ? 'bdoSvg'
      : 'managerSvg';
    const key = `${propId}:${role}`;
    if (!latestPairs.has(key)) {
      latestPairs.set(key, { proposalId: propId, role, b2FileName: d.b2_file_name });
    }
  }

  await Promise.all(
    Array.from(latestPairs.values()).map(async (item) => {
      const txt = await fetchMobileSvgXml(item.b2FileName, sessionToken);
      if (txt) {
        out[item.proposalId] = { ...(out[item.proposalId] || {}), [item.role]: txt };
      }
    })
  );

  return out;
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
      if (sessionToken && portalUrl && Date.now() > portalUnreachableUntil) {
        try {
          const res = await fetchWithTimeout(
            `${portalUrl}/api/storage/signed-url?fileName=${encodeURIComponent(vaultFileName)}`,
            { headers: { Authorization: `Bearer ${sessionToken}` } },
            2500
          );
          const j = await res.json().catch(() => ({}));
          if (res.ok && j?.url) {
            mobileSignedCache.set(vaultFileName, {
              url: j.url,
              expiresAt: Date.now() + MOBILE_URL_CACHE_TTL_MS,
            });
            return j.url as string;
          }
        } catch {
          portalUnreachableUntil = Date.now() + 180_000;
        }
      }

      return null;
    } finally {
      mobileSignInFlight.delete(vaultFileName);
    }
  })();

  mobileSignInFlight.set(vaultFileName, promise);
  return promise;
}
