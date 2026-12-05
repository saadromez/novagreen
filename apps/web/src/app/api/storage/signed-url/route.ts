import { NextResponse } from 'next/server';
import { authenticateApiRequest } from '@/lib/supabase';
import { getB2SignedDownloadUrl } from '@/lib/backblaze';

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

    const url = await getB2SignedDownloadUrl(fileName, 3600);
    return NextResponse.json({ ok: true, url });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to sign URL';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
