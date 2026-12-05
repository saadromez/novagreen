import { NextResponse } from 'next/server';
import JSZip from 'jszip';
import { canPerform } from '@novagreen/shared';
import { authenticateApiRequest } from '@/lib/supabase';
import { uploadFileToB2 } from '@/lib/backblaze';

const RESTORE_ORDER: Array<{ table: string; conflictCol: string }> = [
  { table: 'system_settings', conflictCol: 'key' },
  { table: 'role_templates', conflictCol: 'role' },
  { table: 'zones', conflictCol: 'id' },
  { table: 'regions', conflictCol: 'id' },
  { table: 'branches', conflictCol: 'id' },
  { table: 'user_profiles', conflictCol: 'id' },
  { table: 'investment_plans', conflictCol: 'id' },
  { table: 'investors', conflictCol: 'id' },
  { table: 'proposals', conflictCol: 'id' },
  { table: 'investor_documents', conflictCol: 'id' },
  { table: 'proposal_approvals', conflictCol: 'id' },
  { table: 'investor_payouts', conflictCol: 'id' },
  { table: 'commissions', conflictCol: 'id' },
  { table: 'projects', conflictCol: 'id' },
  { table: 'project_allocations', conflictCol: 'id' },
  { table: 'project_revenues', conflictCol: 'id' },
  { table: 'expenses', conflictCol: 'id' },
];

export async function POST(req: Request) {
  try {
    const auth = await authenticateApiRequest(req);
    if (!auth) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    if (
      auth.profile.role !== 'super_admin' &&
      !canPerform(auth.permissions, 'admin', 'manage_hierarchy')
    ) {
      return NextResponse.json({ error: 'Super Admin permission required to restore backups.' }, { status: 403 });
    }

    const contentType = req.headers.get('content-type') || '';
    let tablesPayload: Record<string, unknown[]> | null = null;
    let mediaRestored = 0;
    const warnings: string[] = [];

    if (contentType.includes('multipart/form-data')) {
      const fd = await req.formData();
      const file = fd.get('file') as File | null;
      if (!file) {
        return NextResponse.json({ error: 'Missing backup file.' }, { status: 400 });
      }
      const buf = Buffer.from(await file.arrayBuffer());
      const lower = file.name.toLowerCase();

      if (lower.endsWith('.zip')) {
        const zip = await JSZip.loadAsync(buf);
        const dbEntry = zip.file('database-backup.json');
        if (dbEntry) {
          const parsed = JSON.parse(await dbEntry.async('string'));
          if (parsed?.tables && typeof parsed.tables === 'object') {
            tablesPayload = parsed.tables;
          }
        }

        const manifestEntry = zip.file('media-manifest.json');
        if (manifestEntry) {
          const manifest = JSON.parse(await manifestEntry.async('string'));
          const files: Array<{ archivePath: string; storagePath: string; mimeType?: string }> =
            manifest.files || [];
          for (const item of files) {
            const entry = zip.file(item.archivePath);
            if (!entry || !item.storagePath) continue;
            try {
              const fileBuf = await entry.async('nodebuffer');
              await uploadFileToB2({
                fileName: item.storagePath,
                buffer: fileBuf,
                contentType: item.mimeType || 'application/octet-stream',
              });
              mediaRestored++;
            } catch (e) {
              warnings.push(
                `Media skipped (${item.archivePath}): ${e instanceof Error ? e.message : 'upload error'}`
              );
            }
          }
        }
      } else {
        const parsed = JSON.parse(buf.toString('utf8'));
        if (parsed?.format !== 'novagreen-full-backup-v1' || !parsed?.tables) {
          return NextResponse.json({ error: 'Invalid backup JSON format.' }, { status: 400 });
        }
        tablesPayload = parsed.tables;
      }
    } else {
      const parsed = await req.json();
      if (!parsed?.tables || typeof parsed.tables !== 'object') {
        return NextResponse.json({ error: 'Invalid restore payload.' }, { status: 400 });
      }
      tablesPayload = parsed.tables;
    }

    const restoredCounts: Record<string, number> = {};

    if (tablesPayload) {
      for (const { table, conflictCol } of RESTORE_ORDER) {
        const rows = tablesPayload[table];
        if (!Array.isArray(rows) || rows.length === 0) {
          restoredCounts[table] = 0;
          continue;
        }

        // Upsert in chunks of 200 rows cleanly
        let okCount = 0;
        for (let i = 0; i < rows.length; i += 200) {
          const chunk = rows.slice(i, i + 200);
          const { error } = await auth.supabaseAdmin
            .from(table)
            .upsert(chunk as Record<string, unknown>[], { onConflict: conflictCol });
          if (error) {
            warnings.push(`${table}: ${error.message}`);
          } else {
            okCount += chunk.length;
          }
        }
        restoredCounts[table] = okCount;
      }
    }

    await auth.supabaseAdmin.from('audit_logs').insert({
      actor_id: auth.userId,
      actor_name: auth.profile.full_name,
      actor_role: auth.profile.role,
      action: 'RESTORE_SYSTEM_BACKUP',
      entity_type: 'backup',
      details: { restoredCounts, mediaRestored, warningsCount: warnings.length },
    });

    return NextResponse.json({
      ok: true,
      restoredCounts,
      mediaRestored,
      warnings,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Restore failed' },
      { status: 500 }
    );
  }
}
