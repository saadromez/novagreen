import { NextResponse } from 'next/server';
import { authenticateApiRequest } from '@/lib/supabase';
import { getB2SignedDownloadUrl } from '@/lib/backblaze';

async function isUrlReachable(url: string): Promise<boolean> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const res = await fetch(url, { method: 'HEAD', signal: controller.signal, cache: 'no-store' });
    clearTimeout(timer);
    return res.ok;
  } catch {
    return false;
  }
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

    let b2Url: string | null = null;
    try {
      b2Url = await getB2SignedDownloadUrl(cleanName, 3600);
      if (await isUrlReachable(b2Url)) {
        return NextResponse.json({ ok: true, url: b2Url });
      }
    } catch {
      b2Url = null;
    }

    const { data: sbSigned, error: sbErr } = await auth.supabaseAdmin.storage
      .from('novagreen-vault')
      .createSignedUrl(cleanName, 3600);

    if (sbSigned?.signedUrl && (await isUrlReachable(sbSigned.signedUrl))) {
      return NextResponse.json({ ok: true, url: sbSigned.signedUrl });
    }

    if (b2Url) {
      return NextResponse.json({ ok: true, url: b2Url });
    }
    if (sbSigned?.signedUrl) {
      return NextResponse.json({ ok: true, url: sbSigned.signedUrl });
    }

    return NextResponse.json({ error: sbErr?.message || 'Document not found in vault' }, { status: 404 });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to sign URL';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
