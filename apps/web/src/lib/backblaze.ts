import crypto from 'crypto';

interface B2AuthSession {
  authorizationToken: string;
  apiUrl: string;
  downloadUrl: string;
  accountId: string;
  expiresAt: number;
}

let cachedSession: B2AuthSession | null = null;
let cachedBucketId: string | null = null;

function getB2Config() {
  const keyId = process.env.B2_KEY_ID || '';
  const appKey = process.env.B2_APP_KEY || '';
  const bucketName = process.env.B2_BUCKET_NAME || 'novagreen-kyc-vault';
  if (!keyId || !appKey) {
    throw new Error('Backblaze B2 credentials (B2_KEY_ID / B2_APP_KEY) are missing.');
  }
  return { keyId, appKey, bucketName };
}

export async function authorizeB2(): Promise<B2AuthSession> {
  if (cachedSession && Date.now() < cachedSession.expiresAt) {
    return cachedSession;
  }

  const { keyId, appKey } = getB2Config();
  const basic = Buffer.from(`${keyId}:${appKey}`).toString('base64');

  const res = await fetch('https://api.backblazeb2.com/b2api/v2/b2_authorize_account', {
    method: 'GET',
    headers: {
      Authorization: `Basic ${basic}`,
    },
    cache: 'no-store',
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`B2 authorize failed (${res.status}): ${errText}`);
  }

  const data = await res.json();
  cachedSession = {
    authorizationToken: data.authorizationToken,
    apiUrl: data.apiUrl,
    downloadUrl: data.downloadUrl,
    accountId: data.accountId,
    expiresAt: Date.now() + 18 * 60 * 60 * 1000, // 18h cache
  };
  return cachedSession;
}

export async function ensureB2Bucket(): Promise<{ bucketId: string; bucketName: string; session: B2AuthSession }> {
  const session = await authorizeB2();
  const { bucketName } = getB2Config();

  if (cachedBucketId) {
    return { bucketId: cachedBucketId, bucketName, session };
  }

  const listRes = await fetch(`${session.apiUrl}/b2api/v2/b2_list_buckets`, {
    method: 'POST',
    headers: {
      Authorization: session.authorizationToken,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      accountId: session.accountId,
      bucketName,
    }),
    cache: 'no-store',
  });

  if (listRes.ok) {
    const listData = await listRes.json();
    const found = (listData.buckets || []).find((b: { bucketName: string }) => b.bucketName === bucketName);
    if (found) {
      cachedBucketId = found.bucketId;
      return { bucketId: found.bucketId, bucketName, session };
    }
  }

  // Create private bucket automatically (must start with namePrefix "novagreen")
  const createRes = await fetch(`${session.apiUrl}/b2api/v2/b2_create_bucket`, {
    method: 'POST',
    headers: {
      Authorization: session.authorizationToken,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      accountId: session.accountId,
      bucketName,
      bucketType: 'allPrivate',
    }),
    cache: 'no-store',
  });

  if (!createRes.ok) {
    const errText = await createRes.text();
    throw new Error(`B2 bucket lookup/create failed (${createRes.status}): ${errText}`);
  }

  const created = await createRes.json();
  cachedBucketId = created.bucketId;
  return { bucketId: created.bucketId, bucketName, session };
}

export async function uploadFileToB2(params: {
  fileName: string;
  buffer: Buffer;
  contentType: string;
}): Promise<{ fileId: string; fileName: string; bucketName: string; contentLength: number }> {
  const { bucketId, bucketName, session } = await ensureB2Bucket();

  const uploadUrlRes = await fetch(`${session.apiUrl}/b2api/v2/b2_get_upload_url`, {
    method: 'POST',
    headers: {
      Authorization: session.authorizationToken,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ bucketId }),
    cache: 'no-store',
  });

  if (!uploadUrlRes.ok) {
    const errText = await uploadUrlRes.text();
    throw new Error(`B2 get_upload_url failed: ${errText}`);
  }

  const { uploadUrl, authorizationToken } = await uploadUrlRes.json();
  const sha1 = crypto.createHash('sha1').update(params.buffer).digest('hex');

  const safePath = params.fileName.replace(/^\/+/, '');
  const encodedPath = safePath
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');

  const uploadRes = await fetch(uploadUrl, {
    method: 'POST',
    headers: {
      Authorization: authorizationToken,
      'X-Bz-File-Name': encodedPath,
      'Content-Type': params.contentType || 'application/octet-stream',
      'Content-Length': String(params.buffer.byteLength),
      'X-Bz-Content-Sha1': sha1,
    },
    body: new Uint8Array(params.buffer),
  });

  if (!uploadRes.ok) {
    const errText = await uploadRes.text();
    throw new Error(`B2 file upload failed (${uploadRes.status}): ${errText}`);
  }

  const uploaded = await uploadRes.json();
  return {
    fileId: uploaded.fileId,
    fileName: uploaded.fileName,
    bucketName,
    contentLength: uploaded.contentLength,
  };
}

export async function getB2SignedDownloadUrl(fileName: string, validDurationSeconds = 3600): Promise<string> {
  const { bucketId, bucketName, session } = await ensureB2Bucket();
  const cleanName = fileName.replace(/^\/+/, '');

  const res = await fetch(`${session.apiUrl}/b2api/v2/b2_get_download_authorization`, {
    method: 'POST',
    headers: {
      Authorization: session.authorizationToken,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      bucketId,
      fileNamePrefix: cleanName,
      validDurationInSeconds: validDurationSeconds,
    }),
    cache: 'no-store',
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`B2 download authorization failed: ${errText}`);
  }

  const data = await res.json();
  const encodedPath = cleanName
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');

  return `${session.downloadUrl}/file/${bucketName}/${encodedPath}?Authorization=${encodeURIComponent(
    data.authorizationToken
  )}`;
}
