import { NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase';
import { getB2SignedDownloadUrl } from '@/lib/backblaze';
import type { PlatformReleaseManifest } from '@/app/api/updates/publish/route';

function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map((n) => parseInt(n, 10) || 0);
  const pb = b.split('.').map((n) => parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const va = pa[i] || 0;
    const vb = pb[i] || 0;
    if (va > vb) return 1;
    if (va < vb) return -1;
  }
  return 0;
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const platform = body.platform === 'mobile' ? 'mobile' : 'desktop';
    const currentVersion = String(body.currentVersion || '1.0.0');
    const knownHashes: Record<string, string> =
      body.knownHashes && typeof body.knownHashes === 'object' ? body.knownHashes : {};

    const sbAdmin = getSupabaseAdmin();
    const settingKey = platform === 'mobile' ? 'release_manifest_mobile' : 'release_manifest_desktop';
    const { data, error } = await sbAdmin
      .from('system_settings')
      .select('value')
      .eq('key', settingKey)
      .maybeSingle();

    if (error || !data?.value) {
      return NextResponse.json({
        updateAvailable: false,
        latestVersion: currentVersion,
        deltaFiles: [],
        skippedUnchangedCount: 0,
        deltaBytes: 0,
        fullPackageBytes: 0,
      });
    }

    const manifest = data.value as PlatformReleaseManifest;
    const isNewer = compareVersions(manifest.version, currentVersion) > 0;

    // Differential filter: return ONLY files whose SHA-256 differs from client's installed hashes
    const changedEntries = (manifest.files || []).filter(
      (f) => knownHashes[f.path] !== f.sha256
    );
    const skippedUnchangedCount = Math.max(0, (manifest.files || []).length - changedEntries.length);

    const deltaFiles = await Promise.all(
      changedEntries.map(async (f) => {
        const downloadUrl = await getB2SignedDownloadUrl(f.storagePath, 1800);
        return {
          path: f.path,
          sha256: f.sha256,
          size: f.size,
          downloadUrl,
        };
      })
    );

    const deltaBytes = deltaFiles.reduce((s, f) => s + f.size, 0);

    return NextResponse.json({
      updateAvailable: isNewer || deltaFiles.length > 0,
      platform,
      currentVersion,
      latestVersion: manifest.version,
      releaseNotes: manifest.releaseNotes,
      mandatory: manifest.mandatory,
      publishedAt: manifest.publishedAt,
      feedUrl: manifest.feedUrl || null,
      fullPackageBytes: manifest.totalPackageBytes || deltaBytes,
      deltaBytes,
      skippedUnchangedCount,
      deltaFiles,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Update check failed' },
      { status: 500 }
    );
  }
}

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const platform = searchParams.get('platform') === 'mobile' ? 'mobile' : 'desktop';
  const currentVersion = searchParams.get('currentVersion') || '1.0.0';
  const sbAdmin = getSupabaseAdmin();
  const settingKey = platform === 'mobile' ? 'release_manifest_mobile' : 'release_manifest_desktop';
  const { data } = await sbAdmin
    .from('system_settings')
    .select('value')
    .eq('key', settingKey)
    .maybeSingle();

  const manifest = (data?.value as PlatformReleaseManifest | undefined) || null;
  if (!manifest) {
    return NextResponse.json({
      updateAvailable: false,
      latestVersion: currentVersion,
      platform,
      manifest: null,
    });
  }

  return NextResponse.json({
    updateAvailable: compareVersions(manifest.version, currentVersion) > 0,
    latestVersion: manifest.version,
    platform,
    manifest: {
      ...manifest,
      fileCount: manifest.files?.length || 0,
    },
  });
}
