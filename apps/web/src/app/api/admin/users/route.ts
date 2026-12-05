import { NextResponse } from 'next/server';
import { authenticateApiRequest } from '@/lib/supabase';
import { canPerform } from '@novagreen/shared';

export async function POST(req: Request) {
  try {
    const auth = await authenticateApiRequest(req);
    if (!auth) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    if (!canPerform(auth.permissions, 'admin', 'manage_users')) {
      return NextResponse.json({ error: 'Forbidden: manage_users permission required' }, { status: 403 });
    }

    const body = await req.json();
    const {
      email,
      password,
      full_name,
      employee_code,
      phone,
      nic,
      role,
      zone_id,
      region_id,
      branch_id,
      reports_to_id,
      commission_rate_override,
      monthly_target,
      custom_permissions,
    } = body;

    if (!email || !password || !full_name || !role) {
      return NextResponse.json({ error: 'email, password, full_name, and role are required' }, { status: 400 });
    }

    const { data: createdUser, error: createErr } = await auth.supabaseAdmin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { full_name, role },
    });

    if (createErr || !createdUser.user) {
      return NextResponse.json({ error: createErr?.message || 'Failed to create auth user' }, { status: 400 });
    }

    const userId = createdUser.user.id;
    const { error: profErr } = await auth.supabaseAdmin
      .from('user_profiles')
      .upsert({
        id: userId,
        email,
        full_name,
        employee_code: employee_code || `EMP-${userId.slice(0, 6).toUpperCase()}`,
        phone: phone || null,
        nic: nic || null,
        role,
        zone_id: zone_id || null,
        region_id: region_id || null,
        branch_id: branch_id || null,
        reports_to_id: reports_to_id || null,
        commission_rate_override:
          commission_rate_override !== '' && commission_rate_override !== undefined && commission_rate_override !== null
            ? Number(commission_rate_override)
            : null,
        monthly_target: Number(monthly_target || 500000),
        custom_permissions: custom_permissions || null,
        is_active: true,
      });

    if (profErr) {
      return NextResponse.json({ error: profErr.message }, { status: 400 });
    }

    // Sync manager pointers if role is a territory manager
    if (role === 'zonal_manager' && zone_id) {
      await auth.supabaseAdmin.from('zones').update({ manager_id: userId }).eq('id', zone_id);
    } else if (role === 'regional_manager' && region_id) {
      await auth.supabaseAdmin.from('regions').update({ manager_id: userId }).eq('id', region_id);
    } else if (role === 'branch_manager' && branch_id) {
      await auth.supabaseAdmin.from('branches').update({ manager_id: userId }).eq('id', branch_id);
    }

    await auth.supabaseAdmin.from('audit_logs').insert({
      actor_id: auth.userId,
      actor_name: auth.profile.full_name,
      actor_role: auth.profile.role,
      action: 'CREATE_USER',
      entity_type: 'user_profiles',
      entity_id: userId,
      details: { email, role, full_name },
    });

    return NextResponse.json({ ok: true, userId });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Server error' },
      { status: 500 }
    );
  }
}

export async function PATCH(req: Request) {
  try {
    const auth = await authenticateApiRequest(req);
    if (!auth) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    if (
      !canPerform(auth.permissions, 'admin', 'manage_users') &&
      !canPerform(auth.permissions, 'admin', 'manage_permissions')
    ) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const body = await req.json();
    const { id, ...updates } = body;
    if (!id) {
      return NextResponse.json({ error: 'User id is required' }, { status: 400 });
    }

    const allowedFields: Record<string, unknown> = {};
    const keys = [
      'full_name',
      'phone',
      'nic',
      'role',
      'zone_id',
      'region_id',
      'branch_id',
      'reports_to_id',
      'commission_rate_override',
      'custom_permissions',
      'monthly_target',
      'is_active',
    ];
    for (const k of keys) {
      if (k in updates) {
        allowedFields[k] = updates[k];
      }
    }
    allowedFields.updated_at = new Date().toISOString();

    const { error } = await auth.supabaseAdmin.from('user_profiles').update(allowedFields).eq('id', id);
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });

    if (updates.role === 'zonal_manager' && updates.zone_id) {
      await auth.supabaseAdmin.from('zones').update({ manager_id: id }).eq('id', updates.zone_id);
    } else if (updates.role === 'regional_manager' && updates.region_id) {
      await auth.supabaseAdmin.from('regions').update({ manager_id: id }).eq('id', updates.region_id);
    } else if (updates.role === 'branch_manager' && updates.branch_id) {
      await auth.supabaseAdmin.from('branches').update({ manager_id: id }).eq('id', updates.branch_id);
    }

    await auth.supabaseAdmin.from('audit_logs').insert({
      actor_id: auth.userId,
      actor_name: auth.profile.full_name,
      actor_role: auth.profile.role,
      action: 'UPDATE_USER_PERMISSIONS_OR_PROFILE',
      entity_type: 'user_profiles',
      entity_id: id,
      details: allowedFields,
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Server error' },
      { status: 500 }
    );
  }
}
