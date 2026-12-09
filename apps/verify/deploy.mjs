/**
 * Zero-dependency Cloudflare Pages Direct Upload deployer for apps/verify.
 * Usage:
 *   CLOUDFLARE_API_TOKEN=... CLOUDFLARE_ACCOUNT_ID=... node apps/verify/deploy.mjs
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUB = path.join(__dirname, 'public');

const ACCOUNT_ID = process.env.CLOUDFLARE_ACCOUNT_ID;
const API_TOKEN = process.env.CLOUDFLARE_API_TOKEN;
const PROJECT = process.env.CLOUDFLARE_PAGES_PROJECT || 'ngz-verify';

if (!ACCOUNT_ID || !API_TOKEN) {
  console.error('Missing CLOUDFLARE_ACCOUNT_ID or CLOUDFLARE_API_TOKEN environment variable.');
  process.exit(1);
}

async function main() {
  // 1. Get upload JWT
  const tokRes = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT_ID}/pages/projects/${PROJECT}/upload-token`,
    { headers: { Authorization: `Bearer ${API_TOKEN}` } }
  );
  const tokJson = await tokRes.json();
  if (!tokJson.success) throw new Error(`upload-token failed: ${JSON.stringify(tokJson)}`);
  const jwt = tokJson.result.jwt;
  console.log('1/4 Acquired Cloudflare Pages upload token');

  // 2. Prepare static assets
  const files = [
    { rel: '/index.html', file: 'index.html', mime: 'text/html' },
    { rel: '/ngz-logo.png', file: 'ngz-logo.png', mime: 'image/png' },
  ];
  const manifest = {};
  const payload = [];
  for (const f of files) {
    const buf = fs.readFileSync(path.join(PUB, f.file));
    const b64 = buf.toString('base64');
    const ext = path.extname(f.file).slice(1);
    const hash = crypto.createHash('sha256').update(b64 + ext).digest('hex').slice(0, 32);
    manifest[f.rel] = hash;
    payload.push({ key: hash, value: b64, metadata: { contentType: f.mime }, base64: true });
  }

  // 3. Upload assets & upsert hashes
  const upRes = await fetch('https://api.cloudflare.com/client/v4/pages/assets/upload', {
    method: 'POST',
    headers: { Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const upJson = await upRes.json();
  if (!upJson.success) throw new Error(`assets/upload failed: ${JSON.stringify(upJson)}`);
  console.log('2/4 Uploaded static assets');

  const uhRes = await fetch('https://api.cloudflare.com/client/v4/pages/assets/upsert-hashes', {
    method: 'POST',
    headers: { Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ hashes: Object.values(manifest) }),
  });
  const uhJson = await uhRes.json();
  if (!uhJson.success) throw new Error(`upsert-hashes failed: ${JSON.stringify(uhJson)}`);
  console.log('3/4 Registered asset hashes');

  // 4. Create production deployment with _worker.js
  const workerCode = fs.readFileSync(path.join(PUB, '_worker.js'), 'utf8');
  const form = new FormData();
  form.append('manifest', JSON.stringify(manifest));
  form.append('branch', 'main');
  form.append(
    '_worker.js',
    new Blob([workerCode], { type: 'application/javascript+module' }),
    '_worker.js'
  );

  const depRes = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT_ID}/pages/projects/${PROJECT}/deployments`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${API_TOKEN}` },
      body: form,
    }
  );
  const depJson = await depRes.json();
  if (!depJson.success) throw new Error(`deployment failed: ${JSON.stringify(depJson)}`);
  console.log('4/4 DEPLOYED_OK:', depJson.result.url, 'id=' + depJson.result.id);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
