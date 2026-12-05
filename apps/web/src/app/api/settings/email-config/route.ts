import { NextResponse } from 'next/server';
import { authenticateApiRequest } from '@/lib/supabase';
import { canPerform } from '@novagreen/shared';
import {
  DEFAULT_ADMIN_EMAIL_CONFIG,
  loadAdminEmailConfig,
  normalizeRecipientEmailList,
  sanitizeSenderEmail,
  type AdminEmailNotificationConfig,
} from '@/lib/emailServer';

function isEmailAdmin(auth: NonNullable<Awaited<ReturnType<typeof authenticateApiRequest>>>) {
  return (
    auth.profile.role === 'super_admin' ||
    canPerform(auth.permissions, 'admin', 'manage_users') ||
    canPerform(auth.permissions, 'admin', 'manage_permissions')
  );
}

export async function GET(req: Request) {
  const auth = await authenticateApiRequest(req);
  if (!auth) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!isEmailAdmin(auth)) {
    return NextResponse.json({ error: 'Admin permission required' }, { status: 403 });
  }

  const cfg = await loadAdminEmailConfig(auth.supabaseAdmin);
  return NextResponse.json({
    ok: true,
    config: {
      ...cfg,
      brevoApiKey: '',
      smtpPass: '',
    },
  });
}

export async function POST(req: Request) {
  const auth = await authenticateApiRequest(req);
  if (!auth) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!isEmailAdmin(auth)) {
    return NextResponse.json({ error: 'Admin permission required' }, { status: 403 });
  }

  try {
    const body = (await req.json()) as Partial<AdminEmailNotificationConfig>;
    const existing = await auth.supabaseAdmin
      .from('system_settings')
      .select('value')
      .eq('key', 'email_notification_config')
      .maybeSingle();

    const prev = (existing.data?.value || {}) as Partial<AdminEmailNotificationConfig>;

    const nextConfig: AdminEmailNotificationConfig = {
      enabled: body.enabled ?? prev.enabled ?? DEFAULT_ADMIN_EMAIL_CONFIG.enabled,
      brevoApiKey: body.brevoApiKey?.trim() || prev.brevoApiKey || '',
      smtpHost: body.smtpHost?.trim() || prev.smtpHost || DEFAULT_ADMIN_EMAIL_CONFIG.smtpHost,
      smtpPort: Number(body.smtpPort || prev.smtpPort || DEFAULT_ADMIN_EMAIL_CONFIG.smtpPort),
      smtpUser: body.smtpUser?.trim() || prev.smtpUser || DEFAULT_ADMIN_EMAIL_CONFIG.smtpUser,
      smtpPass: body.smtpPass?.trim() || prev.smtpPass || '',
      senderName: body.senderName?.trim() || prev.senderName || DEFAULT_ADMIN_EMAIL_CONFIG.senderName,
      senderEmail: sanitizeSenderEmail(body.senderEmail ?? prev.senderEmail),
      recipientEmails: normalizeRecipientEmailList(body.recipientEmails ?? prev.recipientEmails),
      notifyOnProposal: body.notifyOnProposal ?? prev.notifyOnProposal ?? true,
      notifyOnExpense: body.notifyOnExpense ?? prev.notifyOnExpense ?? true,
      notifyOnDocument: body.notifyOnDocument ?? prev.notifyOnDocument ?? true,
      notifyOnTermination: body.notifyOnTermination ?? prev.notifyOnTermination ?? true,
    };

    const { error } = await auth.supabaseAdmin.from('system_settings').upsert({
      key: 'email_notification_config',
      value: nextConfig,
      updated_by: auth.userId,
      updated_at: new Date().toISOString(),
    });

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({
      ok: true,
      config: {
        ...nextConfig,
        brevoApiKey: '',
        smtpPass: '',
      },
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Unable to save email configuration' },
      { status: 500 }
    );
  }
}
