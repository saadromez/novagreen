import { NextResponse } from 'next/server';
import { authenticateApiRequest } from '@/lib/supabase';
import { canPerform } from '@novagreen/shared';

export async function POST(req: Request) {
  try {
    const auth = await authenticateApiRequest(req);
    if (!auth) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const canSave =
      auth.profile.role === 'super_admin' ||
      canPerform(auth.permissions, 'salary_sheets', 'edit') ||
      canPerform(auth.permissions, 'salary_sheets', 'approve');
    if (!canSave) {
      return NextResponse.json({ error: 'Permission denied: cannot edit salary sheets.' }, { status: 403 });
    }

    const body = await req.json();
    const { month, payload, finalStatus, staffCount, netPayrollLkr } = body || {};
    if (!month || !payload) {
      return NextResponse.json({ error: 'month and payload are required' }, { status: 400 });
    }

    const key = `salary_sheet_${String(month)}`;
    const { error } = await auth.supabaseAdmin.from('system_settings').upsert({
      key,
      value: payload,
      updated_at: new Date().toISOString(),
      updated_by: auth.userId,
    });
    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    await auth.supabaseAdmin.from('audit_logs').insert({
      actor_id: auth.userId,
      actor_name: auth.profile.full_name,
      actor_role: auth.profile.role,
      action: 'SAVE_SALARY_SHEET',
      entity_type: 'system_settings',
      details: {
        month,
        status: finalStatus || payload.status || 'draft',
        staffCount: Number(staffCount || 0),
        netPayrollLkr: Number(netPayrollLkr || 0),
      },
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Unable to save salary sheet' },
      { status: 500 }
    );
  }
}

export async function DELETE(req: Request) {
  try {
    const auth = await authenticateApiRequest(req);
    if (!auth) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const canDelete =
      auth.profile.role === 'super_admin' ||
      canPerform(auth.permissions, 'salary_sheets', 'edit') ||
      canPerform(auth.permissions, 'salary_sheets', 'approve');
    if (!canDelete) {
      return NextResponse.json({ error: 'Permission denied: cannot delete salary sheets.' }, { status: 403 });
    }

    const body = await req.json().catch(() => ({}));
    const month = String(body?.month || '').trim();
    if (!month) {
      return NextResponse.json({ error: 'month is required' }, { status: 400 });
    }

    const key = `salary_sheet_${month}`;
    const { error } = await auth.supabaseAdmin.from('system_settings').delete().eq('key', key);
    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    await auth.supabaseAdmin.from('audit_logs').insert({
      actor_id: auth.userId,
      actor_name: auth.profile.full_name,
      actor_role: auth.profile.role,
      action: 'DELETE_SALARY_SHEET',
      entity_type: 'system_settings',
      details: { month },
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Unable to delete salary sheet' },
      { status: 500 }
    );
  }
}
