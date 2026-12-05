import { NextResponse } from 'next/server';
import JSZip from 'jszip';
import { canPerform } from '@novagreen/shared';
import { authenticateApiRequest } from '@/lib/supabase';
import { getB2SignedDownloadUrl } from '@/lib/backblaze';

const BACKUP_TABLES = [
  'system_settings',
  'role_templates',
  'zones',
  'regions',
  'branches',
  'user_profiles',
  'investment_plans',
  'investors',
  'investor_documents',
  'proposals',
  'proposal_approvals',
  'investor_payouts',
  'commissions',
  'projects',
  'project_allocations',
  'project_revenues',
  'expenses',
  'audit_logs',
] as const;

export async function GET(req: Request) {
  try {
    const auth = await authenticateApiRequest(req);
    if (!auth) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    if (
      auth.profile.role !== 'super_admin' &&
      !canPerform(auth.permissions, 'admin', 'manage_hierarchy') &&
      !canPerform(auth.permissions, 'admin', 'manage_users')
    ) {
      return NextResponse.json({ error: 'Administrator permission required for backups.' }, { status: 403 });
    }

    const { searchParams } = new URL(req.url);
    const mode = searchParams.get('mode') || 'db'; // 'db' | 'media' | 'full'
    const stamp = new Date().toISOString().slice(0, 10);

    const tables: Record<string, unknown[]> = {};
    const counts: Record<string, number> = {};

    if (mode === 'db' || mode === 'full') {
      for (const table of BACKUP_TABLES) {
        const { data, error } = await auth.supabaseAdmin.from(table).select('*');
        if (error) {
          return NextResponse.json({ error: `Failed reading ${table}: ${error.message}` }, { status: 500 });
        }
        tables[table] = data || [];
        counts[table] = (data || []).length;
      }
    }

    const dbPayload = {
      format: 'novagreen-full-backup-v1',
      exportedAt: new Date().toISOString(),
      exportedBy: auth.profile.email,
      counts,
      tables,
    };

    if (mode === 'db') {
      await auth.supabaseAdmin.from('system_settings').upsert({
        key: 'last_backup_meta',
        value: {
          mode: 'database_json',
          exportedAt: dbPayload.exportedAt,
          exportedBy: auth.profile.full_name,
          counts,
        },
        updated_by: auth.userId,
      });

      await auth.supabaseAdmin.from('audit_logs').insert({
        actor_id: auth.userId,
        actor_name: auth.profile.full_name,
        actor_role: auth.profile.role,
        action: 'EXPORT_DATABASE_BACKUP',
        entity_type: 'backup',
        details: { counts },
      });

      return new NextResponse(JSON.stringify(dbPayload, null, 2), {
        status: 200,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Content-Disposition': `attachment; filename="novagreen-db-backup-${stamp}.json"`,
        },
      });
    }

    // Build Media or Full Archive ZIP
    const zip = new JSZip();
    if (mode === 'full') {
      zip.file('database-backup.json', JSON.stringify(dbPayload, null, 2));
    }

    const docsRes = await auth.supabaseAdmin
      .from('investor_documents')
      .select('id, investor_id, doc_type, file_name, b2_file_name, b2_bucket, mime_type, created_at');
    const expsRes = await auth.supabaseAdmin
      .from('expenses')
      .select('id, expense_code, title, expense_date, receipt_b2_file_name')
      .not('receipt_b2_file_name', 'is', null);

    const kycDocs = docsRes.data || [];
    const expDocs = expsRes.data || [];
    const mediaManifest: Array<Record<string, unknown>> = [];
    let downloadedCount = 0;
    let skippedCount = 0;

    for (const d of kycDocs) {
      if (!d.b2_file_name) continue;
      try {
        const signedUrl = await getB2SignedDownloadUrl(d.b2_file_name, 900);
        const fileRes = await fetch(signedUrl, { cache: 'no-store' });
        if (fileRes.ok) {
          const buf = Buffer.from(await fileRes.arrayBuffer());
          const archivePath = `media/kyc/${d.investor_id}/${d.doc_type}_${d.file_name}`;
          zip.file(archivePath, buf);
          mediaManifest.push({
            kind: 'kyc',
            archivePath,
            storagePath: d.b2_file_name,
            fileName: d.file_name,
            mimeType: d.mime_type || 'application/octet-stream',
            investorId: d.investor_id,
          });
          downloadedCount++;
        } else {
          skippedCount++;
        }
      } catch {
        skippedCount++;
      }
    }

    for (const ex of expDocs) {
      if (!ex.receipt_b2_file_name) continue;
      try {
        const signedUrl = await getB2SignedDownloadUrl(ex.receipt_b2_file_name, 900);
        const fileRes = await fetch(signedUrl, { cache: 'no-store' });
        if (fileRes.ok) {
          const buf = Buffer.from(await fileRes.arrayBuffer());
          const base = ex.receipt_b2_file_name.split('/').pop() || `${ex.expense_code}.bin`;
          const archivePath = `media/receipts/${ex.expense_code}_${base}`;
          zip.file(archivePath, buf);
          mediaManifest.push({
            kind: 'expense_receipt',
            archivePath,
            storagePath: ex.receipt_b2_file_name,
            expenseCode: ex.expense_code,
          });
          downloadedCount++;
        } else {
          skippedCount++;
        }
      } catch {
        skippedCount++;
      }
    }

    zip.file(
      'media-manifest.json',
      JSON.stringify(
        {
          exportedAt: new Date().toISOString(),
          downloadedCount,
          skippedCount,
          files: mediaManifest,
        },
        null,
        2
      )
    );

    const zipBuffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });

    await auth.supabaseAdmin.from('system_settings').upsert({
      key: 'last_backup_meta',
      value: {
        mode: mode === 'full' ? 'complete_archive_zip' : 'media_vault_zip',
        exportedAt: new Date().toISOString(),
        exportedBy: auth.profile.full_name,
        mediaFiles: downloadedCount,
        skippedMedia: skippedCount,
        counts,
      },
      updated_by: auth.userId,
    });

    await auth.supabaseAdmin.from('audit_logs').insert({
      actor_id: auth.userId,
      actor_name: auth.profile.full_name,
      actor_role: auth.profile.role,
      action: mode === 'full' ? 'EXPORT_COMPLETE_ARCHIVE' : 'EXPORT_MEDIA_BACKUP',
      entity_type: 'backup',
      details: { downloadedCount, skippedCount, counts },
    });

    const filename =
      mode === 'full'
        ? `novagreen-complete-backup-${stamp}.zip`
        : `novagreen-image-vault-backup-${stamp}.zip`;

    return new NextResponse(new Uint8Array(zipBuffer), {
      status: 200,
      headers: {
        'Content-Type': 'application/zip',
        'Content-Disposition': `attachment; filename="${filename}"`,
      },
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Backup export failed' },
      { status: 500 }
    );
  }
}
