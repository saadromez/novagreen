import crypto from 'crypto';
import { NextResponse } from 'next/server';
import JSZip from 'jszip';
import { canPerform } from '@novagreen/shared';
import { authenticateApiRequest } from '@/lib/supabase';
import { uploadFileToB2 } from '@/lib/backblaze';

export interface DeltaUpdateFileEntry {
  path: string;
  sha256: string;
  size: number;
  storagePath: string;
}

export interface PlatformReleaseManifest {
  platform: 'desktop' | 'mobile';
  version: string;
  releaseNotes: string;
  mandatory: boolean;
  publishedAt: string;
  publishedBy: string;
  feedUrl?: string;
  totalPackageBytes: number;
  files: DeltaUpdateFileEntry[];
}

export async function POST(req: Request) {
  try {
    const auth = await authenticateApiRequest(req);
    if (!auth) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    if (
      auth.profile.role !== 'super_admin' &&
      !canPerform(auth.permissions, 'admin', 'manage_hierarchy')
    ) {
      return NextResponse.json({ error: 'Administrator privileges required to publish updates.' }, { status: 403 });
    }

    const fd = await req.formData();
    const platform = ((fd.get('platform') as string) || 'desktop') as 'desktop' | 'mobile';
    const version = ((fd.get('version') as string) || '').trim();
    const releaseNotes = ((fd.get('releaseNotes') as string) || 'Incremental performance & feature patch').trim();
    const mandatory = String(fd.get('mandatory') || 'false') === 'true';
    const feedUrl = ((fd.get('feedUrl') as string) || '').trim();
    const patchFile = fd.get('patchFile') as File | null;

    if (!version) {
      return NextResponse.json({ error: 'Release version (e.g. 1.0.1) is required.' }, { status: 400 });
    }

    // Load previous manifest so unchanged file hashes are preserved cleanly if uploading a partial delta zip
    const settingKey = platform === 'mobile' ? 'release_manifest_mobile' : 'release_manifest_desktop';
    const { data: prevSetting } = await auth.supabaseAdmin
      .from('system_settings')
      .select('value')
      .eq('key', settingKey)
      .maybeSingle();

    const prevManifest = prevSetting?.value as PlatformReleaseManifest | undefined;
    const filesMap: Record<string, DeltaUpdateFileEntry> = {};
    if (prevManifest?.files) {
      for (const f of prevManifest.files) {
        filesMap[f.path] = f;
      }
    }

    let uploadedChangedCount = 0;

    if (patchFile) {
      const buf = Buffer.from(await patchFile.arrayBuffer());
      const lower = patchFile.name.toLowerCase();

      if (lower.endsWith('.zip')) {
        const zip = await JSZip.loadAsync(buf);
        const entries = Object.values(zip.files).filter((entry) => !entry.dir);

        for (const entry of entries) {
          const fileBuf = await entry.async('nodebuffer');
          const sha256 = crypto.createHash('sha256').update(fileBuf).digest('hex');
          const cleanPath = entry.name.replace(/^\/+/, '');
          const existing = filesMap[cleanPath];

          // Skip re-uploading identical unchanged files!
          if (existing && existing.sha256 === sha256) {
            continue;
          }

          const storagePath = `updates/${platform}/${version}/${cleanPath}`;
          await uploadFileToB2({
            fileName: storagePath,
            buffer: fileBuf,
            contentType: 'application/octet-stream',
          });

          filesMap[cleanPath] = {
            path: cleanPath,
            sha256,
            size: fileBuf.byteLength,
            storagePath,
          };
          uploadedChangedCount++;
        }
      } else {
        // Single changed asset, JS bundle, APK/EXE, .blockmap, or latest.yml
        const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
        const cleanPath = patchFile.name.replace(/^\/+/, '');
        const storagePath = `updates/${platform}/${version}/${cleanPath}`;

        await uploadFileToB2({
          fileName: storagePath,
          buffer: buf,
          contentType: patchFile.type || 'application/octet-stream',
        });

        filesMap[cleanPath] = {
          path: cleanPath,
          sha256,
          size: buf.byteLength,
          storagePath,
        };
        uploadedChangedCount++;
      }
    }

    const fileList = Object.values(filesMap);
    const totalPackageBytes = fileList.reduce((s, f) => s + f.size, 0);

    const manifest: PlatformReleaseManifest = {
      platform,
      version,
      releaseNotes,
      mandatory,
      publishedAt: new Date().toISOString(),
      publishedBy: auth.profile.full_name,
      feedUrl: feedUrl || prevManifest?.feedUrl || undefined,
      totalPackageBytes,
      files: fileList,
    };

    await auth.supabaseAdmin.from('system_settings').upsert({
      key: settingKey,
      value: manifest,
      updated_by: auth.userId,
    });

    await auth.supabaseAdmin.from('audit_logs').insert({
      actor_id: auth.userId,
      actor_name: auth.profile.full_name,
      actor_role: auth.profile.role,
      action: 'PUBLISH_DELTA_UPDATE',
      entity_type: 'updates',
      details: {
        platform,
        version,
        uploadedChangedCount,
        totalTrackedFiles: fileList.length,
        totalPackageBytes,
      },
    });

    return NextResponse.json({
      ok: true,
      uploadedChangedCount,
      manifest,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to publish delta release' },
      { status: 500 }
    );
  }
}
