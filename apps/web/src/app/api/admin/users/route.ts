import { NextResponse } from 'next/server';
import { authenticateApiRequest } from '@/lib/supabase';
import {
  canPerform,
  DEFAULT_ROLE_PERMISSIONS,
  ROLE_HIERARCHY_LEVEL,
  ROLE_LABELS,
  type PermissionMatrix,
  type RoleType,
} from '@novagreen/shared';

function sanitizeCustomPermissionsForRole(
  _role: RoleType,
  customPermissions: Partial<PermissionMatrix> | null | undefined
): Partial<PermissionMatrix> | null {
  if (!customPermissions) return null;
  // Super Admin / manage_permissions explicitly assigns granular overrides for HR, Finance, Management, or Field staff
  return JSON.parse(JSON.stringify(customPermissions)) as Partial<PermissionMatrix>;
}

async function ensureRoleTemplateExists(
  supabaseAdmin: NonNullable<Awaited<ReturnType<typeof authenticateApiRequest>>>['supabaseAdmin'],
  role: RoleType
) {
  if (!DEFAULT_ROLE_PERMISSIONS[role]) return;
  const { data: existing } = await supabaseAdmin
    .from('role_templates')
    .select('role')
    .eq('role', role)
    .maybeSingle();
  if (!existing) {
    await supabaseAdmin.from('role_templates').insert({
      role,
      label: ROLE_LABELS[role] || role,
      hierarchy_level: ROLE_HIERARCHY_LEVEL[role] ?? 3,
      default_commission_pct: 0,
      permissions: DEFAULT_ROLE_PERMISSIONS[role],
    });
  }
}

export async function POST(req: Request) {
  try {
    const auth = await authenticateApiRequest(req);
    if (!auth) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    if (
      auth.profile.role !== 'super_admin' &&
      !canPerform(auth.permissions, 'admin', 'manage_users')
    ) {
      return NextResponse.json(
        { error: 'Forbidden: Admin user management permission required.' },
        { status: 403 }
      );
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

    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanName = String(full_name || '').trim();
    const cleanPassword = String(password || '');

    if (!cleanEmail || !cleanPassword || !cleanName || !role) {
      return NextResponse.json({ error: 'email, password, full_name, and role are required' }, { status: 400 });
    }
    if (cleanPassword.length < 6) {
      return NextResponse.json({ error: 'Temporary password must be at least 6 characters.' }, { status: 400 });
    }

    await ensureRoleTemplateExists(auth.supabaseAdmin, role as RoleType);

    const { data: createdUser, error: createErr } = await auth.supabaseAdmin.auth.admin.createUser({
      email: cleanEmail,
      password: cleanPassword,
      email_confirm: true,
      user_metadata: { full_name: cleanName, role },
    });

    if (createErr || !createdUser.user) {
      return NextResponse.json({ error: createErr?.message || 'Failed to create auth user' }, { status: 400 });
    }

    const userId = createdUser.user.id;
    const sanitizedPerms = sanitizeCustomPermissionsForRole(role as RoleType, custom_permissions);

    const { error: profErr } = await auth.supabaseAdmin
      .from('user_profiles')
      .upsert({
        id: userId,
        email: cleanEmail,
        full_name: cleanName,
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
        custom_permissions: sanitizedPerms,
        is_active: true,
      });

    if (profErr) {
      await auth.supabaseAdmin.auth.admin.deleteUser(userId).catch(() => {});
      return NextResponse.json({ error: profErr.message }, { status: 400 });
    }

    const sideTasks: Array<PromiseLike<unknown>> = [
      auth.supabaseAdmin.from('audit_logs').insert({
        actor_id: auth.userId,
        actor_name: auth.profile.full_name,
        actor_role: auth.profile.role,
        action: 'CREATE_USER',
        entity_type: 'user_profiles',
        entity_id: userId,
        details: { email: cleanEmail, role, full_name: cleanName },
      }),
    ];

    if (role === 'zonal_manager' && zone_id) {
      sideTasks.push(auth.supabaseAdmin.from('zones').update({ manager_id: userId }).eq('id', zone_id));
    } else if (role === 'regional_manager' && region_id) {
      sideTasks.push(auth.supabaseAdmin.from('regions').update({ manager_id: userId }).eq('id', region_id));
    } else if (role === 'branch_manager' && branch_id) {
      sideTasks.push(auth.supabaseAdmin.from('branches').update({ manager_id: userId }).eq('id', branch_id));
    }

    await Promise.all(sideTasks);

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
      auth.profile.role !== 'super_admin' &&
      !canPerform(auth.permissions, 'admin', 'manage_users') &&
      !canPerform(auth.permissions, 'admin', 'manage_permissions')
    ) {
      return NextResponse.json(
        { error: 'Forbidden: Admin user management permission required.' },
        { status: 403 }
      );
    }

    const body = await req.json();
    const { id, new_password, ...updates } = body;
    if (!id) {
      return NextResponse.json({ error: 'User id is required' }, { status: 400 });
    }

    if (typeof new_password === 'string' && new_password.trim().length > 0) {
      if (new_password.trim().length < 6) {
        return NextResponse.json({ error: 'New password must be at least 6 characters.' }, { status: 400 });
      }
      const { error: pwErr } = await auth.supabaseAdmin.auth.admin.updateUserById(id, {
        password: new_password.trim(),
      });
      if (pwErr) return NextResponse.json({ error: pwErr.message }, { status: 400 });
    }

    let targetRole = updates.role as RoleType | undefined;
    if (!targetRole) {
      const { data: existingProf } = await auth.supabaseAdmin
        .from('user_profiles')
        .select('role')
        .eq('id', id)
        .single();
      targetRole = (existingProf?.role as RoleType) || 'bdo';
    }
    await ensureRoleTemplateExists(auth.supabaseAdmin, targetRole);

    const allowedFields: Record<string, unknown> = {};
    const keys = [
      'full_name',
      'employee_code',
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
        allowedFields[k] =
          k === 'custom_permissions'
            ? sanitizeCustomPermissionsForRole(targetRole, updates[k])
            : updates[k];
      }
    }
    allowedFields.updated_at = new Date().toISOString();

    const { error } = await auth.supabaseAdmin.from('user_profiles').update(allowedFields).eq('id', id);
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });

    const sideTasks: Array<PromiseLike<unknown>> = [
      auth.supabaseAdmin.from('audit_logs').insert({
        actor_id: auth.userId,
        actor_name: auth.profile.full_name,
        actor_role: auth.profile.role,
        action: 'UPDATE_USER_PERMISSIONS_OR_PROFILE',
        entity_type: 'user_profiles',
        entity_id: id,
        details: allowedFields,
      }),
    ];

    if (updates.role === 'zonal_manager' && updates.zone_id) {
      sideTasks.push(auth.supabaseAdmin.from('zones').update({ manager_id: id }).eq('id', updates.zone_id));
    } else if (updates.role === 'regional_manager' && updates.region_id) {
      sideTasks.push(auth.supabaseAdmin.from('regions').update({ manager_id: id }).eq('id', updates.region_id));
    } else if (updates.role === 'branch_manager' && updates.branch_id) {
      sideTasks.push(auth.supabaseAdmin.from('branches').update({ manager_id: id }).eq('id', updates.branch_id));
    }

    await Promise.all(sideTasks);

    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Server error' },
      { status: 500 }
    );
  }
}
