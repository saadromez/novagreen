import { NextResponse } from 'next/server';
import { authenticateApiRequest } from '@/lib/supabase';
import { canPerform, parsePhoneList, type SmsGatewayConfig } from '@novagreen/shared';
import { loadSmsGatewayConfig } from '@/lib/smsServer';

function isSmsConfigAdmin(auth: NonNullable<Awaited<ReturnType<typeof authenticateApiRequest>>>) {
  return (
    auth.profile.role === 'super_admin' ||
    canPerform(auth.permissions, 'admin', 'manage_users') ||
    canPerform(auth.permissions, 'admin', 'manage_hierarchy') ||
    canPerform(auth.permissions, 'admin', 'manage_permissions')
  );
}

export async function GET(req: Request) {
  const auth = await authenticateApiRequest(req);
  if (!auth) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!isSmsConfigAdmin(auth)) {
    return NextResponse.json({ error: 'Admin permission required' }, { status: 403 });
  }

  const cfg = await loadSmsGatewayConfig(auth.supabaseAdmin);
  return NextResponse.json({
    ok: true,
    config: {
      ...cfg,
      password: '',
      hasPassword: Boolean(cfg.password),
    },
  });
}

export async function POST(req: Request) {
  const auth = await authenticateApiRequest(req);
  if (!auth) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!isSmsConfigAdmin(auth)) {
    return NextResponse.json({ error: 'Admin permission required' }, { status: 403 });
  }

  try {
    const body = (await req.json()) as Partial<SmsGatewayConfig>;
    const existing = await loadSmsGatewayConfig(auth.supabaseAdmin);

    const nextPhones =
      body.adminAlertPhones !== undefined
        ? parsePhoneList(
            Array.isArray(body.adminAlertPhones)
              ? body.adminAlertPhones.join(',')
              : String(body.adminAlertPhones || '')
          )
        : existing.adminAlertPhones || [];

    const nextConfig: SmsGatewayConfig = {
      ...existing,
      enabled: body.enabled ?? existing.enabled,
      username: body.username !== undefined ? body.username.trim() : existing.username,
      password: body.password && body.password.trim() ? body.password.trim() : existing.password,
      senderAlias: (
        body.senderAlias !== undefined ? body.senderAlias.trim() || 'NovaGreen' : existing.senderAlias
      ).slice(0, 11),
      apiUrl: body.apiUrl?.trim() || existing.apiUrl,
      multilangApiUrl: body.multilangApiUrl?.trim() || existing.multilangApiUrl,
      autoOnClientCreate: body.autoOnClientCreate ?? existing.autoOnClientCreate,
      autoOnInvestmentCreate: body.autoOnInvestmentCreate ?? existing.autoOnInvestmentCreate,
      autoOnInvestmentApprove: body.autoOnInvestmentApprove ?? existing.autoOnInvestmentApprove,
      autoOnBenefitPaid: body.autoOnBenefitPaid ?? existing.autoOnBenefitPaid,
      adminAlertPhones: nextPhones,
      autoAdminOnApprovalNeeded:
        body.autoAdminOnApprovalNeeded ?? existing.autoAdminOnApprovalNeeded ?? true,
      autoAdminOnApproved: body.autoAdminOnApproved ?? existing.autoAdminOnApproved ?? true,
      autoAdminOnReminders: body.autoAdminOnReminders ?? existing.autoAdminOnReminders ?? true,
      forceNonPromotional:
        body.forceNonPromotional ?? existing.forceNonPromotional ?? true,
    };

    const { error } = await auth.supabaseAdmin.from('system_settings').upsert({
      key: 'sms_gateway_config',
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
        password: '',
        hasPassword: Boolean(nextConfig.password),
      },
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Unable to save SMS configuration' },
      { status: 500 }
    );
  }
}
