import { NextResponse } from 'next/server';
import { authenticateApiRequest } from '@/lib/supabase';
import { canPerform } from '@novagreen/shared';

type DeleteEntityType = 'employee' | 'investor' | 'proposal' | 'plan' | 'project' | 'investor_document' | 'expense';

async function pruneAgreementSettingsForProposals(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  admin: any,
  proposalIds: string[]
) {
  if (proposalIds.length === 0) return;
  const keys = [
    'agreement_numbers',
    'agreement_number_map',
    'agreement_custom_fields',
    'terminated_agreements',
    'terminated_agreements_map',
    'proposal_payments_map',
    'on_hold_deals_map',
  ];
  const { data: rows } = await admin.from('system_settings').select('key, value').in('key', keys);
  if (!rows) return;
  for (const row of rows as Array<{ key: string; value: Record<string, unknown> }>) {
    if (!row.value || typeof row.value !== 'object') continue;
    let changed = false;
    const nextVal: Record<string, unknown> = { ...row.value };
    for (const pid of proposalIds) {
      if (pid in nextVal) {
        delete nextVal[pid];
        changed = true;
      }
    }
    if (changed) {
      await admin
        .from('system_settings')
        .update({ value: nextVal, updated_at: new Date().toISOString() })
        .eq('key', row.key);
    }
  }
}

export async function POST(req: Request) {
  try {
    const auth = await authenticateApiRequest(req);
    if (!auth) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const body = await req.json();
    const entityType = body?.entityType as DeleteEntityType | undefined;
    const id = typeof body?.id === 'string' ? body.id.trim() : '';

    if (!entityType || !id) {
      return NextResponse.json({ error: 'entityType and id are required' }, { status: 400 });
    }

    const isSuperAdmin = auth.profile.role === 'super_admin';
    const isAllowed =
      isSuperAdmin ||
      (entityType === 'employee' && canPerform(auth.permissions, 'admin', 'manage_users')) ||
      (entityType === 'investor' &&
        (canPerform(auth.permissions, 'proposals', 'approve_admin') ||
          canPerform(auth.permissions, 'admin', 'manage_users'))) ||
      (entityType === 'proposal' && canPerform(auth.permissions, 'proposals', 'approve_admin')) ||
      (entityType === 'plan' && canPerform(auth.permissions, 'admin', 'manage_plans')) ||
      (entityType === 'project' &&
        canPerform(auth.permissions, 'proposals', 'approve_admin') &&
        canPerform(auth.permissions, 'projects', 'create')) ||
      (entityType === 'investor_document' && canPerform(auth.permissions, 'investors', 'upload_kyc')) ||
      (entityType === 'expense' && canPerform(auth.permissions, 'expenses', 'approve'));

    if (!isAllowed) {
      return NextResponse.json(
        { error: 'Forbidden: Only Admin can delete system records.' },
        { status: 403 }
      );
    }

    const admin = auth.supabaseAdmin;
    let deletedLabel = id;
    let extraDetails: Record<string, unknown> = {};

    if (entityType === 'employee') {
      if (id === auth.userId) {
        return NextResponse.json(
          { error: 'You cannot delete your own active Admin account.' },
          { status: 400 }
        );
      }

      const { data: targetUser } = await admin
        .from('user_profiles')
        .select('id, full_name, email, role, employee_code')
        .eq('id', id)
        .maybeSingle();

      if (!targetUser) {
        return NextResponse.json({ error: 'Employee profile not found' }, { status: 404 });
      }

      deletedLabel = `${targetUser.full_name} (${targetUser.email})`;
      extraDetails = { role: targetUser.role, employee_code: targetUser.employee_code };

      // Clear ON DELETE RESTRICT & manager foreign keys safely before deleting auth/profile user
      await Promise.all([
        admin.from('proposals').update({ submitted_by: auth.userId }).eq('submitted_by', id),
        admin.from('proposal_approvals').update({ actor_id: auth.userId }).eq('actor_id', id),
        admin.from('proposals').update({ bdo_id: null }).eq('bdo_id', id),
        admin.from('proposals').update({ approved_by: null }).eq('approved_by', id),
        admin.from('investors').update({ assigned_bdo_id: null }).eq('assigned_bdo_id', id),
        admin.from('investors').update({ created_by: null }).eq('created_by', id),
        admin.from('zones').update({ manager_id: null }).eq('manager_id', id),
        admin.from('regions').update({ manager_id: null }).eq('manager_id', id),
        admin.from('branches').update({ manager_id: null }).eq('manager_id', id),
        admin.from('projects').update({ manager_id: null }).eq('manager_id', id),
        admin.from('projects').update({ created_by: null }).eq('created_by', id),
        admin.from('user_profiles').update({ reports_to_id: null }).eq('reports_to_id', id),
      ]);

      const { error: commDelErr } = await admin.from('commissions').delete().eq('staff_id', id);
      if (commDelErr) {
        return NextResponse.json({ error: commDelErr.message }, { status: 400 });
      }

      // Delete auth user (cascades user_profiles) and explicitly clear user_profiles if needed
      const { error: authDelErr } = await admin.auth.admin.deleteUser(id);
      if (authDelErr && !/not found/i.test(authDelErr.message)) {
        return NextResponse.json({ error: authDelErr.message }, { status: 400 });
      }
      await admin.from('user_profiles').delete().eq('id', id);
    } else if (entityType === 'investor') {
      const { data: inv } = await admin
        .from('investors')
        .select('id, full_name, investor_code, nic_or_passport')
        .eq('id', id)
        .maybeSingle();

      if (!inv) {
        return NextResponse.json({ error: 'Investor not found' }, { status: 404 });
      }

      deletedLabel = `${inv.full_name} (${inv.investor_code})`;

      // Fetch any proposals linked to this investor (proposals.investor_id is ON DELETE RESTRICT)
      const { data: invProps } = await admin
        .from('proposals')
        .select('id')
        .eq('investor_id', id);
      const propIds = ((invProps || []) as Array<{ id: string }>).map((p) => p.id);
      extraDetails = { cascadeProposalsCount: propIds.length, nic: inv.nic_or_passport };

      if (propIds.length > 0) {
        await pruneAgreementSettingsForProposals(admin, propIds);
        const { error: propDelErr } = await admin.from('proposals').delete().in('id', propIds);
        if (propDelErr) {
          return NextResponse.json({ error: propDelErr.message }, { status: 400 });
        }
      }

      await admin.from('investor_documents').delete().eq('investor_id', id);
      const { error: invDelErr } = await admin.from('investors').delete().eq('id', id);
      if (invDelErr) {
        return NextResponse.json({ error: invDelErr.message }, { status: 400 });
      }
    } else if (entityType === 'proposal') {
      const { data: prop } = await admin
        .from('proposals')
        .select('id, proposal_no, principal_amount')
        .eq('id', id)
        .maybeSingle();

      if (!prop) {
        return NextResponse.json({ error: 'Deal / Proposal not found' }, { status: 404 });
      }

      deletedLabel = prop.proposal_no;
      extraDetails = { principal_amount: prop.principal_amount };

      await pruneAgreementSettingsForProposals(admin, [id]);
      const { error: propDelErr } = await admin.from('proposals').delete().eq('id', id);
      if (propDelErr) {
        return NextResponse.json({ error: propDelErr.message }, { status: 400 });
      }
    } else if (entityType === 'plan') {
      const { data: plan } = await admin
        .from('investment_plans')
        .select('id, name, code')
        .eq('id', id)
        .maybeSingle();

      if (!plan) {
        return NextResponse.json({ error: 'Investment plan not found' }, { status: 404 });
      }

      deletedLabel = `${plan.name} (${plan.code})`;
      await admin.from('proposals').update({ plan_id: null }).eq('plan_id', id);

      const { error: planDelErr } = await admin.from('investment_plans').delete().eq('id', id);
      if (planDelErr) {
        return NextResponse.json({ error: planDelErr.message }, { status: 400 });
      }
    } else if (entityType === 'project') {
      const { data: proj } = await admin
        .from('projects')
        .select('id, name, project_code')
        .eq('id', id)
        .maybeSingle();

      if (!proj) {
        return NextResponse.json({ error: 'Project not found' }, { status: 404 });
      }

      deletedLabel = `${proj.name} (${proj.project_code})`;
      await admin.from('expenses').update({ project_id: null }).eq('project_id', id);

      const { error: projDelErr } = await admin.from('projects').delete().eq('id', id);
      if (projDelErr) {
        return NextResponse.json({ error: projDelErr.message }, { status: 400 });
      }
    } else if (entityType === 'investor_document') {
      const { data: doc } = await admin
        .from('investor_documents')
        .select('id, investor_id, doc_type, file_name')
        .eq('id', id)
        .maybeSingle();

      if (!doc) {
        return NextResponse.json({ error: 'Document not found' }, { status: 404 });
      }

      deletedLabel = `${doc.doc_type}: ${doc.file_name}`;
      extraDetails = { investor_id: doc.investor_id };

      const { error: docDelErr } = await admin.from('investor_documents').delete().eq('id', id);
      if (docDelErr) {
        return NextResponse.json({ error: docDelErr.message }, { status: 400 });
      }
    } else if (entityType === 'expense') {
      const { data: exp } = await admin
        .from('expenses')
        .select('id, expense_code, title, amount')
        .eq('id', id)
        .maybeSingle();

      if (!exp) {
        return NextResponse.json({ error: 'Expense record not found' }, { status: 404 });
      }

      deletedLabel = `${exp.expense_code}: ${exp.title}`;
      extraDetails = { amount: exp.amount };

      const { error: expDelErr } = await admin.from('expenses').delete().eq('id', id);
      if (expDelErr) {
        return NextResponse.json({ error: expDelErr.message }, { status: 400 });
      }
    } else {
      return NextResponse.json({ error: `Unsupported entityType: ${entityType}` }, { status: 400 });
    }

    await admin.from('audit_logs').insert({
      actor_id: auth.userId,
      actor_name: auth.profile.full_name,
      actor_role: auth.profile.role,
      action: `DELETE_${entityType.toUpperCase()}`,
      entity_type: entityType,
      entity_id: id,
      details: { deletedLabel, ...extraDetails },
    });

    return NextResponse.json({ ok: true, entityType, id, deletedLabel });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Server error' },
      { status: 500 }
    );
  }
}
