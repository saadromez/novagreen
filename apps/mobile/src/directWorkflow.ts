import {
  resolveProposalCommissionTiers,
  resolveProposalSmsPref,
  type Branch,
  type CommissionTierAllocation,
  type CommissionTierKey,
  type Proposal,
  type ProposalSmsPrefValue,
  type ProposalStatus,
  type Region,
  type UserProfile,
  type Zone,
} from '@novagreen/shared';
import { supabaseMobile } from './supabase';
import { getConfiguredPortalUrl } from './vaultStorage';
import { sendMobileAdminSmsAlert, sendMobileDirectEmail, sendMobileDirectSms } from './mobileNotifications';

async function postApiIfReachable(
  path: string,
  sessionToken: string,
  body: Record<string, unknown>
): Promise<{ reachable: true; ok: boolean; data: Record<string, unknown> } | { reachable: false }> {
  const base = await getConfiguredPortalUrl();
  if (!base || /localhost|127\.0\.0\.1/i.test(base)) return { reachable: false };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2500);
  try {
    const res = await fetch(`${base}${path}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${sessionToken}`,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (res.status >= 500 || res.status === 404) {
      return { reachable: false };
    }
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    return { reachable: true, ok: res.ok, data };
  } catch {
    return { reachable: false };
  } finally {
    clearTimeout(timer);
  }
}

async function runProposalUpdateWithRetry(
  proposalId: string,
  patch: Record<string, unknown>
): Promise<{ error: { message: string } | null }> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await supabaseMobile.from('proposals').update(patch).eq('id', proposalId);
      if (!res.error) return { error: null };
      if (!/network request failed/i.test(res.error.message || '') || attempt === 1) {
        return { error: res.error };
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Network request failed';
      if (attempt === 1) return { error: { message: msg } };
    }
    await new Promise((r) => setTimeout(r, 700));
  }
  return { error: { message: 'Unable to save update right now. Please check your internet connection.' } };
}

export async function executeMobileProposalWorkflow(params: {
  proposal: Proposal;
  action: 'submit' | 'approve' | 'return' | 'reject';
  remarks: string;
  currentUser: UserProfile;
  sessionToken: string;
  isAdminApprove: boolean;
  commissionAllocations: CommissionTierAllocation[];
  staffUsers: UserProfile[];
  branches: Branch[];
  regions: Region[];
  zones: Zone[];
  sendSms?: boolean;
}): Promise<{ ok: true; status: string } | { ok: false; error: string }> {
  const {
    proposal,
    action,
    remarks,
    currentUser,
    sessionToken,
    isAdminApprove,
    commissionAllocations,
    staffUsers,
    branches,
    regions,
    zones,
    sendSms,
  } = params;

  // 1. Try optional Web/Desktop backend first (when configured on LAN or server so SMS/Email can fire)
  const apiRes = await postApiIfReachable('/api/proposals/action', sessionToken, {
    proposalId: proposal.id,
    action,
    remarks,
    ...(typeof sendSms === 'boolean' ? { sendSms } : {}),
    ...(isAdminApprove && commissionAllocations.length > 0
      ? {
          commissionAllocations: commissionAllocations.map((c) => ({
            tier: c.tier,
            include: c.include,
            staffId: c.staffId,
            ratePct: Number(c.ratePct || 0),
          })),
        }
      : {}),
  });

  if (apiRes.reachable) {
    if (!apiRes.ok) {
      return { ok: false, error: String(apiRes.data.error || 'Workflow action failed') };
    }
    return { ok: true, status: String(apiRes.data.status || action) };
  }

  // 2. Direct cloud fallback (works anywhere on 4G/Wi-Fi without a separate Web server)
  let smsAllowed = true;
  if (typeof sendSms === 'boolean') {
    smsAllowed = sendSms;
  } else {
    try {
      const { data: prefRow } = await supabaseMobile
        .from('system_settings')
        .select('value')
        .eq('key', 'proposal_sms_prefs_map')
        .maybeSingle();
      if (prefRow?.value && typeof prefRow.value === 'object') {
        const pref = (prefRow.value as Record<string, ProposalSmsPrefValue>)[proposal.id];
        smsAllowed = resolveProposalSmsPref(pref, action === 'submit' ? 'onCreate' : 'onApproval');
      }
    } catch {}
  }

  const currentStatus = proposal.status;
  const nowIso = new Date().toISOString();

  if (action === 'submit') {
    const nextStatus: ProposalStatus = 'pending_admin';
    const { error } = await runProposalUpdateWithRetry(proposal.id, {
      status: nextStatus,
      return_remarks: null,
      updated_at: nowIso,
    });
    if (error) return { ok: false, error: error.message };

    try {
      await supabaseMobile.from('proposal_approvals').insert({
        proposal_id: proposal.id,
        stage: currentStatus,
        action: 'submitted',
        actor_id: currentUser.id,
        actor_role: currentUser.role,
        remarks: remarks || 'Submitted for approval',
      });
    } catch {}

    let invName = 'Investor';
    try {
      const { data: inv } = await supabaseMobile
        .from('investors')
        .select('full_name')
        .eq('id', proposal.investor_id)
        .maybeSingle();
      if (inv?.full_name) invName = inv.full_name;
    } catch {}

    void sendMobileDirectEmail({
      sessionToken,
      eventType: 'proposal_submitted',
      title: `Investment Proposal ${proposal.proposal_no}`,
      submittedByName: currentUser.full_name,
      submittedByRole: currentUser.role,
      referenceNo: proposal.proposal_no,
      investorOrVendor: invName,
      amount: proposal.principal_amount,
      notes: remarks || 'Submitted for Admin Approval',
      sendSms: smsAllowed,
    });

    return { ok: true, status: nextStatus };
  }

  if (action === 'return' || action === 'reject') {
    const nextStatus: ProposalStatus = action === 'return' ? 'returned' : 'rejected';
    const { error } = await runProposalUpdateWithRetry(proposal.id, {
      status: nextStatus,
      return_remarks: remarks,
      updated_at: nowIso,
    });
    if (error) return { ok: false, error: error.message };

    try {
      await supabaseMobile.from('proposal_approvals').insert({
        proposal_id: proposal.id,
        stage: currentStatus,
        action: action === 'return' ? 'returned' : 'rejected',
        actor_id: currentUser.id,
        actor_role: currentUser.role,
        remarks,
      });
    } catch {}
    try {
      await supabaseMobile.from('audit_logs').insert({
        actor_id: currentUser.id,
        actor_name: currentUser.full_name,
        actor_role: currentUser.role,
        action: `PROPOSAL_${action.toUpperCase()}`,
        entity_type: 'proposals',
        entity_id: proposal.id,
        details: { proposal_no: proposal.proposal_no, remarks },
      });
    } catch {}

    const bdoUser = staffUsers.find((u) => u.id === (proposal.bdo_id || proposal.submitted_by));
    let inv: { full_name?: string } | null = null;
    try {
      const resInv = await supabaseMobile
        .from('investors')
        .select('full_name')
        .eq('id', proposal.investor_id)
        .maybeSingle();
      inv = resInv.data;
    } catch {}

    if (bdoUser?.email) {
      void sendMobileDirectEmail({
        sessionToken,
        eventType: action === 'return' ? 'proposal_returned' : 'proposal_rejected',
        title: `Proposal ${proposal.proposal_no} ${action === 'return' ? 'Returned for Re-do' : 'Rejected'}`,
        submittedByName: currentUser.full_name,
        submittedByRole: currentUser.role,
        referenceNo: proposal.proposal_no,
        investorOrVendor: inv?.full_name || 'Investor',
        amount: proposal.principal_amount,
        notes: remarks || `Actioned from ${currentStatus}`,
        overrideRecipients: [bdoUser.email],
      });
    }

    if (smsAllowed && bdoUser?.phone) {
      const msg =
        action === 'return'
          ? `Nova Green Zest: Proposal ${proposal.proposal_no} (${inv?.full_name || 'Investor'}) was RETURNED for correction. Reason: ${remarks}. Open Proposal Details to resubmit.`
          : `Nova Green Zest: Proposal ${proposal.proposal_no} (${inv?.full_name || 'Investor'}) was REJECTED. Reason: ${remarks}.`;
      void sendMobileDirectSms({
        sessionToken,
        triggerEvent: 'custom_broadcast',
        templateId: 'custom',
        recipients: [{ phone: bdoUser.phone, name: bdoUser.full_name }],
        customText: msg,
        messageType: 0,
        triggeredBy: currentUser.full_name,
        actorId: currentUser.id,
        actorRole: currentUser.role,
        entityId: proposal.id,
        isAutoTrigger: true,
      });
    }

    return { ok: true, status: nextStatus };
  }

  // Approve action
  if (currentStatus === 'pending_admin' || isAdminApprove) {
    if (!isAdminApprove) {
      return { ok: false, error: 'Admin permission required for final approval.' };
    }
    const { error: rpcErr } = await supabaseMobile.rpc('finalize_proposal_approval', {
      p_proposal_id: proposal.id,
      p_actor_id: currentUser.id,
      p_remarks: remarks || 'Approved by Head Office',
    });
    if (rpcErr) return { ok: false, error: rpcErr.message };

    const resolved = resolveProposalCommissionTiers({
      proposal,
      users: staffUsers,
      branches,
      regions,
      zones,
    });

    const finalTiers: Array<{
      tier: CommissionTierKey;
      tierLabel?: string;
      include: boolean;
      staffId: string | null;
      ratePct: number;
    }> =
      commissionAllocations.length > 0
        ? commissionAllocations.map((c) => ({
            tier: c.tier,
            tierLabel: c.tierLabel,
            include: c.include,
            staffId: c.staffId,
            ratePct: Number(c.ratePct || 0),
          }))
        : resolved.tiers.map((t) => ({
            tier: t.tier,
            tierLabel: t.tierLabel,
            include: t.include,
            staffId: t.staffId,
            ratePct: Number(t.ratePct || 0),
          }));

    const tierDefaultLabels: Record<CommissionTierKey, string> = {
      bdo: 'BDO Direct Commission',
      bm: 'Branch Manager Override',
      rm: 'Regional Manager Override',
      zm: 'Zonal Manager Override',
    };

    await supabaseMobile.from('commissions').delete().eq('proposal_id', proposal.id);

    const principalNum = Number(proposal.principal_amount || 0);
    const approvedRows = finalTiers
      .filter((t) => t.include && t.staffId && Number(t.ratePct) > 0)
      .map((t) => {
        const staff = staffUsers.find((u) => u.id === t.staffId);
        const rateNum = Math.max(0, Number(t.ratePct || 0));
        return {
          proposal_id: proposal.id,
          staff_id: t.staffId!,
          staff_role:
            staff?.role ||
            (t.tier === 'bdo'
              ? 'bdo'
              : t.tier === 'bm'
              ? 'branch_manager'
              : t.tier === 'rm'
              ? 'regional_manager'
              : 'zonal_manager'),
          tier_label: t.tierLabel || tierDefaultLabels[t.tier],
          base_amount: principalNum,
          rate_pct: rateNum,
          commission_amount: Math.round(principalNum * (rateNum / 100) * 100) / 100,
          status: 'pending' as const,
        };
      });

    if (approvedRows.length > 0) {
      await supabaseMobile.from('commissions').insert(approvedRows);
    }

    const rateFor = (tierKey: CommissionTierKey) => {
      const match = finalTiers.find((t) => t.tier === tierKey);
      if (!match || !match.include || !match.staffId) return 0;
      return Math.max(0, Number(match.ratePct || 0));
    };

    await supabaseMobile
      .from('proposals')
      .update({
        branch_id: proposal.branch_id || resolved.branch?.id || null,
        region_id: proposal.region_id || resolved.region?.id || null,
        zone_id: proposal.zone_id || resolved.zone?.id || null,
        bdo_commission_pct: rateFor('bdo'),
        bm_commission_pct: rateFor('bm'),
        rm_commission_pct: rateFor('rm'),
        zm_commission_pct: rateFor('zm'),
      })
      .eq('id', proposal.id);

    const { data: inv } = await supabaseMobile
      .from('investors')
      .select('full_name, phone')
      .eq('id', proposal.investor_id)
      .maybeSingle();

    if (smsAllowed && inv?.phone) {
      void sendMobileDirectSms({
        sessionToken,
        triggerEvent: 'investment_approved',
        templateId: 'investment_approved',
        recipients: [{ phone: inv.phone, name: inv.full_name }],
        vars: {
          fullName: inv.full_name,
          amount: principalNum,
          proposalNo: proposal.proposal_no,
        },
        triggeredBy: currentUser.full_name,
        actorId: currentUser.id,
        actorRole: currentUser.role,
        entityId: proposal.id,
        isAutoTrigger: true,
      });
    }

    if (smsAllowed) {
      void sendMobileAdminSmsAlert({
        eventType: 'proposal_approved',
        referenceNo: proposal.proposal_no,
        investorOrVendor: inv?.full_name || 'Investor',
        amount: principalNum,
        submittedByName: currentUser.full_name,
        entityId: proposal.id,
      });
    }

    return { ok: true, status: 'approved' };
  }

  let nextStatus: ProposalStatus = 'pending_admin';
  if (currentStatus === 'pending_branch') nextStatus = 'pending_region';
  else if (currentStatus === 'pending_region') nextStatus = 'pending_zone';
  else if (currentStatus === 'pending_zone') nextStatus = 'pending_admin';

  const { error: stepErr } = await supabaseMobile
    .from('proposals')
    .update({ status: nextStatus, updated_at: nowIso })
    .eq('id', proposal.id);
  if (stepErr) return { ok: false, error: stepErr.message };

  await supabaseMobile.from('proposal_approvals').insert({
    proposal_id: proposal.id,
    stage: currentStatus,
    action: 'approved',
    actor_id: currentUser.id,
    actor_role: currentUser.role,
    remarks: remarks || `Verified at ${currentStatus}`,
  });

  if (nextStatus === 'pending_admin' && smsAllowed) {
    const { data: inv } = await supabaseMobile
      .from('investors')
      .select('full_name')
      .eq('id', proposal.investor_id)
      .maybeSingle();

    void sendMobileAdminSmsAlert({
      eventType: 'stage_advanced',
      referenceNo: proposal.proposal_no,
      investorOrVendor: inv?.full_name || 'Investor',
      amount: proposal.principal_amount,
      submittedByName: currentUser.full_name,
      entityId: proposal.id,
    });
  }

  return { ok: true, status: nextStatus };
}

export async function executeMobileDirectDelete(params: {
  entityType: 'employee' | 'investor' | 'proposal' | 'plan' | 'project' | 'investor_document';
  id: string;
  sessionToken: string;
}): Promise<{ ok: true; deletedLabel?: string } | { ok: false; error: string }> {
  const apiRes = await postApiIfReachable('/api/admin/delete', params.sessionToken, {
    entityType: params.entityType,
    id: params.id,
  });

  if (apiRes.reachable) {
    if (!apiRes.ok) {
      return { ok: false, error: String(apiRes.data.error || 'Delete failed') };
    }
    return {
      ok: true,
      deletedLabel: typeof apiRes.data.deletedLabel === 'string' ? apiRes.data.deletedLabel : undefined,
    };
  }

  // Direct Supabase fallback when running without a hosted Web/Vercel API server
  try {
    if (params.entityType === 'investor_document') {
      const { data, error } = await supabaseMobile
        .from('investor_documents')
        .delete()
        .eq('id', params.id)
        .select('id');
      if (error) return { ok: false, error: error.message };
      if (!data || data.length === 0) {
        return { ok: false, error: 'Delete blocked by database permissions. Please run the Admin Delete RLS SQL migration.' };
      }
      return { ok: true };
    }
    if (params.entityType === 'proposal') {
      await supabaseMobile.from('investor_payouts').delete().eq('proposal_id', params.id);
      await supabaseMobile.from('commissions').delete().eq('proposal_id', params.id);
      await supabaseMobile.from('proposal_approvals').delete().eq('proposal_id', params.id);
      await supabaseMobile.from('investor_documents').delete().eq('proposal_id', params.id);
      const { data, error } = await supabaseMobile
        .from('proposals')
        .delete()
        .eq('id', params.id)
        .select('id');
      if (error) return { ok: false, error: error.message };
      if (!data || data.length === 0) {
        return { ok: false, error: 'Delete blocked by database permissions. Please run the Admin Delete RLS SQL migration.' };
      }
      return { ok: true };
    }
    if (params.entityType === 'investor') {
      await supabaseMobile.from('investor_payouts').delete().eq('investor_id', params.id);
      const { data: props } = await supabaseMobile
        .from('proposals')
        .select('id')
        .eq('investor_id', params.id);
      for (const p of props || []) {
        await supabaseMobile.from('commissions').delete().eq('proposal_id', p.id);
        await supabaseMobile.from('proposal_approvals').delete().eq('proposal_id', p.id);
      }
      await supabaseMobile.from('investor_nominees').delete().eq('investor_id', params.id);
      await supabaseMobile.from('investor_documents').delete().eq('investor_id', params.id);
      await supabaseMobile.from('proposals').delete().eq('investor_id', params.id);
      const { data, error } = await supabaseMobile
        .from('investors')
        .delete()
        .eq('id', params.id)
        .select('id');
      if (error) return { ok: false, error: error.message };
      if (!data || data.length === 0) {
        return { ok: false, error: 'Delete blocked by database permissions. Please run the Admin Delete RLS SQL migration.' };
      }
      return { ok: true };
    }
    if (params.entityType === 'plan') {
      await supabaseMobile.from('proposals').update({ plan_id: null }).eq('plan_id', params.id);
      const { data, error } = await supabaseMobile
        .from('investment_plans')
        .delete()
        .eq('id', params.id)
        .select('id');
      if (error) return { ok: false, error: error.message };
      if (!data || data.length === 0) {
        return { ok: false, error: 'Delete blocked by database permissions. Please run the Admin Delete RLS SQL migration.' };
      }
      return { ok: true };
    }
    if (params.entityType === 'project') {
      await supabaseMobile.from('project_allocations').delete().eq('project_id', params.id);
      await supabaseMobile.from('project_revenues').delete().eq('project_id', params.id);
      const { data, error } = await supabaseMobile
        .from('projects')
        .delete()
        .eq('id', params.id)
        .select('id');
      if (error) return { ok: false, error: error.message };
      if (!data || data.length === 0) {
        return { ok: false, error: 'Delete blocked by database permissions. Please run the Admin Delete RLS SQL migration.' };
      }
      return { ok: true };
    }
    if (params.entityType === 'employee') {
      const { error } = await supabaseMobile
        .from('user_profiles')
        .update({ is_active: false })
        .eq('id', params.id);
      if (error) return { ok: false, error: error.message };
      return { ok: true };
    }
    return { ok: false, error: 'Unsupported delete target' };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Delete failed' };
  }
}
