import { NextResponse } from 'next/server';
import { authenticateApiRequest } from '@/lib/supabase';
import { sendAdminSmsAlert, sendAndLogSms } from '@/lib/smsServer';
import { sendAdminApprovalEmail } from '@/lib/emailServer';
import {
  canPerform,
  resolveProposalCommissionTiers,
  resolveProposalSmsPref,
  type Branch,
  type CommissionTierKey,
  type Proposal,
  type ProposalSmsPrefValue,
  type ProposalStatus,
  type Region,
  type UserProfile,
  type Zone,
} from '@novagreen/shared';

interface CustomCommissionAllocationInput {
  tier: CommissionTierKey;
  tierLabel?: string;
  include: boolean;
  staffId: string | null;
  ratePct: number;
}

export async function POST(req: Request) {
  try {
    const auth = await authenticateApiRequest(req);
    if (!auth) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const reqBody = (await req.json()) as {
      proposalId: string;
      action: 'submit' | 'approve' | 'return' | 'reject' | 'terminate';
      remarks?: string;
      settlement?: Record<string, unknown>;
      commissionAllocations?: CustomCommissionAllocationInput[];
      sendSms?: boolean;
    };
    const { proposalId, action, remarks } = reqBody;

    if (!proposalId || !action) {
      return NextResponse.json({ error: 'proposalId and action are required' }, { status: 400 });
    }

    const { data: proposal, error: fetchErr } = await auth.supabaseAdmin
      .from('proposals')
      .select('*')
      .eq('id', proposalId)
      .single();

    if (fetchErr || !proposal) {
      return NextResponse.json({ error: 'Proposal not found' }, { status: 404 });
    }

    let smsAllowed = true;
    if (typeof reqBody.sendSms === 'boolean') {
      smsAllowed = reqBody.sendSms;
    } else {
      const { data: prefRow } = await auth.supabaseAdmin
        .from('system_settings')
        .select('value')
        .eq('key', 'proposal_sms_prefs_map')
        .maybeSingle();
      if (prefRow?.value && typeof prefRow.value === 'object') {
        const pref = (prefRow.value as Record<string, ProposalSmsPrefValue>)[proposalId];
        smsAllowed = resolveProposalSmsPref(pref, action === 'submit' ? 'onCreate' : 'onApproval');
      }
    }

    const currentStatus = proposal.status as ProposalStatus;

    if (action === 'submit') {
      const nextStatus: ProposalStatus = 'pending_admin';

      await auth.supabaseAdmin
        .from('proposals')
        .update({ status: nextStatus, return_remarks: null, updated_at: new Date().toISOString() })
        .eq('id', proposalId);

      await auth.supabaseAdmin.from('proposal_approvals').insert({
        proposal_id: proposalId,
        stage: currentStatus,
        action: 'submitted',
        actor_id: auth.userId,
        actor_role: auth.profile.role,
        remarks: remarks || 'Submitted for approval',
      });

      const { data: inv } = await auth.supabaseAdmin
        .from('investors')
        .select('full_name')
        .eq('id', proposal.investor_id)
        .maybeSingle();

      void sendAdminApprovalEmail({
        supabaseAdmin: auth.supabaseAdmin,
        eventType: 'proposal_submitted',
        title: `Investment Proposal ${proposal.proposal_no}`,
        submittedByName: auth.profile.full_name,
        submittedByRole: auth.profile.role,
        referenceNo: proposal.proposal_no,
        investorOrVendor: inv?.full_name || 'Investor',
        amount: proposal.principal_amount,
        notes: remarks || 'Sent to Admins for Approval',
      });

      if (smsAllowed) {
        void sendAdminSmsAlert({
          supabaseAdmin: auth.supabaseAdmin,
          eventType: 'proposal_submitted',
          referenceNo: proposal.proposal_no,
          investorOrVendor: inv?.full_name || 'Investor',
          amount: proposal.principal_amount,
          submittedByName: auth.profile.full_name,
          actorId: auth.userId,
          actorRole: auth.profile.role,
          entityId: proposalId,
        });
      }

      return NextResponse.json({ ok: true, status: nextStatus });
    }

    const verifiedAuth = auth;
    async function notifyBdoOutcome(opts: {
      eventType: 'proposal_returned' | 'proposal_rejected' | 'proposal_terminated';
      title: string;
      notes: string;
      smsText: string;
    }) {
      try {
        const [{ data: bdoUser }, { data: inv }] = await Promise.all([
          proposal.bdo_id
            ? verifiedAuth.supabaseAdmin
                .from('user_profiles')
                .select('id, full_name, email, phone')
                .eq('id', proposal.bdo_id)
                .maybeSingle()
            : Promise.resolve({ data: null }),
          verifiedAuth.supabaseAdmin
            .from('investors')
            .select('full_name, phone')
            .eq('id', proposal.investor_id)
            .maybeSingle(),
        ]);

        const recipientEmails = bdoUser?.email ? [bdoUser.email] : undefined;
        await sendAdminApprovalEmail({
          supabaseAdmin: verifiedAuth.supabaseAdmin,
          eventType: opts.eventType,
          title: opts.title,
          submittedByName: verifiedAuth.profile.full_name,
          submittedByRole: verifiedAuth.profile.role,
          referenceNo: proposal.proposal_no,
          investorOrVendor: inv?.full_name || 'Investor',
          amount: proposal.principal_amount,
          notes: opts.notes,
          overrideRecipients: recipientEmails,
        });

        if (smsAllowed && bdoUser?.phone) {
          await sendAndLogSms({
            supabaseAdmin: verifiedAuth.supabaseAdmin,
            triggerEvent: 'custom_broadcast',
            templateId: 'custom',
            recipients: [{ phone: bdoUser.phone, name: bdoUser.full_name }],
            customText: opts.smsText,
            triggeredBy: verifiedAuth.profile.full_name,
            actorId: verifiedAuth.userId,
            actorRole: verifiedAuth.profile.role,
            entityId: proposalId,
            isAutoTrigger: true,
          });
        }
      } catch {
        // Non-blocking notification
      }
    }

    if (action === 'return' || action === 'reject') {
      if (action === 'reject' && !canPerform(auth.permissions, 'proposals', 'reject')) {
        return NextResponse.json({ error: 'Permission denied: cannot reject proposals' }, { status: 403 });
      }
      if (!remarks || !remarks.trim()) {
        return NextResponse.json({ error: 'Remarks are required when returning or rejecting a proposal' }, { status: 400 });
      }
      const nextStatus: ProposalStatus = action === 'return' ? 'returned' : 'rejected';

      await auth.supabaseAdmin
        .from('proposals')
        .update({
          status: nextStatus,
          return_remarks: remarks,
          updated_at: new Date().toISOString(),
        })
        .eq('id', proposalId);

      await auth.supabaseAdmin.from('proposal_approvals').insert({
        proposal_id: proposalId,
        stage: currentStatus,
        action: action === 'return' ? 'returned' : 'rejected',
        actor_id: auth.userId,
        actor_role: auth.profile.role,
        remarks,
      });

      await auth.supabaseAdmin.from('audit_logs').insert({
        actor_id: auth.userId,
        actor_name: auth.profile.full_name,
        actor_role: auth.profile.role,
        action: `PROPOSAL_${action.toUpperCase()}`,
        entity_type: 'proposals',
        entity_id: proposalId,
        details: { proposal_no: proposal.proposal_no, remarks },
      });

      await notifyBdoOutcome({
        eventType: action === 'return' ? 'proposal_returned' : 'proposal_rejected',
        title: `Proposal ${proposal.proposal_no}`,
        notes: remarks.trim(),
        smsText:
          action === 'return'
            ? `NovaGreen: Proposal ${proposal.proposal_no} was RETURNED for re-do by ${auth.profile.full_name}. Reason: ${remarks.trim()}`
            : `NovaGreen: Proposal ${proposal.proposal_no} was REJECTED by ${auth.profile.full_name}. Reason: ${remarks.trim()}`,
      });

      return NextResponse.json({ ok: true, status: nextStatus });
    }

    // Approve action: advance stage or finalize if admin
    if (action === 'approve') {
      const isAdmin = canPerform(auth.permissions, 'proposals', 'approve_admin');
      if (currentStatus === 'pending_admin' || isAdmin) {
        if (!isAdmin) {
          return NextResponse.json({ error: 'Only Super Admin can grant final approval' }, { status: 403 });
        }
        const { error: rpcErr } = await auth.supabaseAdmin.rpc('finalize_proposal_approval', {
          p_proposal_id: proposalId,
          p_actor_id: auth.userId,
          p_remarks: remarks || 'Approved by Head Office',
        });
        if (rpcErr) {
          return NextResponse.json({ error: rpcErr.message }, { status: 400 });
        }

        // Resolve final commission recipients & rates (Admin override or smart role-based defaults)
        const [{ data: usersRows }, { data: branchesRows }, { data: regionsRows }, { data: zonesRows }] =
          await Promise.all([
            auth.supabaseAdmin.from('user_profiles').select('*'),
            auth.supabaseAdmin.from('branches').select('*'),
            auth.supabaseAdmin.from('regions').select('*'),
            auth.supabaseAdmin.from('zones').select('*'),
          ]);

        const allUsers = (usersRows as UserProfile[]) || [];
        const resolved = resolveProposalCommissionTiers({
          proposal: proposal as Proposal,
          users: allUsers,
          branches: (branchesRows as Branch[]) || [],
          regions: (regionsRows as Region[]) || [],
          zones: (zonesRows as Zone[]) || [],
        });

        const finalTiers: CustomCommissionAllocationInput[] =
          Array.isArray(reqBody.commissionAllocations) && reqBody.commissionAllocations.length > 0
            ? reqBody.commissionAllocations
            : resolved.tiers.map((t) => ({
                tier: t.tier,
                tierLabel: t.tierLabel,
                include: t.include,
                staffId: t.staffId,
                ratePct: t.ratePct,
              }));

        const tierDefaultLabels: Record<CommissionTierKey, string> = {
          bdo: 'BDO Direct Commission',
          bm: 'Branch Manager Override',
          rm: 'Regional Manager Override',
          zm: 'Zonal Manager Override',
        };

        await auth.supabaseAdmin.from('commissions').delete().eq('proposal_id', proposalId);

        const principalNum = Number(proposal.principal_amount || 0);
        const approvedRows = finalTiers
          .filter((t) => t.include && t.staffId && Number(t.ratePct) > 0)
          .map((t) => {
            const staff = allUsers.find((u) => u.id === t.staffId);
            const rateNum = Math.max(0, Number(t.ratePct || 0));
            return {
              proposal_id: proposalId,
              staff_id: t.staffId!,
              staff_role: staff?.role || (t.tier === 'bdo' ? 'bdo' : t.tier === 'bm' ? 'branch_manager' : t.tier === 'rm' ? 'regional_manager' : 'zonal_manager'),
              tier_label: t.tierLabel || tierDefaultLabels[t.tier],
              base_amount: principalNum,
              rate_pct: rateNum,
              commission_amount: Math.round(principalNum * (rateNum / 100) * 100) / 100,
              status: 'pending' as const,
            };
          });

        if (approvedRows.length > 0) {
          await auth.supabaseAdmin.from('commissions').insert(approvedRows);
        }

        const rateFor = (tierKey: CommissionTierKey) => {
          const match = finalTiers.find((t) => t.tier === tierKey);
          if (!match || !match.include || !match.staffId) return 0;
          return Math.max(0, Number(match.ratePct || 0));
        };

        await auth.supabaseAdmin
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
          .eq('id', proposalId);

        await auth.supabaseAdmin.from('audit_logs').insert({
          actor_id: auth.userId,
          actor_name: auth.profile.full_name,
          actor_role: auth.profile.role,
          action: 'PROPOSAL_FINAL_APPROVED',
          entity_type: 'proposals',
          entity_id: proposalId,
          details: {
            proposal_no: proposal.proposal_no,
            principal: proposal.principal_amount,
            commissions_awarded: approvedRows.map((r) => ({
              staff_id: r.staff_id,
              tier: r.tier_label,
              rate_pct: r.rate_pct,
              amount: r.commission_amount,
            })),
          },
        });

        // Mandatory SMS notification on Investment Approval
        let smsResult = null;
        try {
          const [{ data: inv }, { data: plan }] = await Promise.all([
            auth.supabaseAdmin.from('investors').select('full_name, phone').eq('id', proposal.investor_id).maybeSingle(),
            proposal.plan_id
              ? auth.supabaseAdmin.from('investment_plans').select('name').eq('id', proposal.plan_id).maybeSingle()
              : Promise.resolve({ data: null }),
          ]);
          if (smsAllowed && inv?.phone) {
            smsResult = await sendAndLogSms({
              supabaseAdmin: auth.supabaseAdmin,
              triggerEvent: 'investment_approved',
              templateId: 'investment_approved',
              recipients: [{ phone: inv.phone, name: inv.full_name }],
              vars: {
                fullName: inv.full_name,
                amount: proposal.principal_amount,
                planName: plan?.name || 'Short term crop cultivation',
                proposalNo: proposal.proposal_no,
              },
              triggeredBy: auth.profile.full_name,
              actorId: auth.userId,
              actorRole: auth.profile.role,
              entityId: proposalId,
              isAutoTrigger: true,
            });
          }
          if (smsAllowed) {
            void sendAdminSmsAlert({
              supabaseAdmin: auth.supabaseAdmin,
              eventType: 'proposal_approved',
              referenceNo: proposal.proposal_no,
              investorOrVendor: inv?.full_name || 'Investor',
              amount: proposal.principal_amount,
              submittedByName: auth.profile.full_name,
              actorId: auth.userId,
              actorRole: auth.profile.role,
              entityId: proposalId,
            });
          }
        } catch {
          // Non-blocking SMS dispatch
        }

        // Auto-allocate customizable Agreement Number if not yet assigned
        let agreementNo: string | null = null;
        try {
          const { allocateAgreementNumberForProposal } = await import('@/lib/agreementNumbering');
          let branchCode: string | null = null;
          if (proposal.branch_id) {
            const { data: br } = await auth.supabaseAdmin.from('branches').select('code').eq('id', proposal.branch_id).maybeSingle();
            branchCode = br?.code || null;
          }
          agreementNo = await allocateAgreementNumberForProposal(auth.supabaseAdmin, {
            proposalId,
            startDate: proposal.start_date,
            branchCode,
          });
        } catch {
          // Non-blocking agreement number generation
        }

        return NextResponse.json({ ok: true, status: 'approved', agreementNo, smsResult });
      }

      let nextStatus: ProposalStatus = 'pending_admin';
      if (currentStatus === 'pending_branch') {
        if (!canPerform(auth.permissions, 'proposals', 'approve_branch')) {
          return NextResponse.json({ error: 'Branch approval permission required' }, { status: 403 });
        }
        nextStatus = 'pending_region';
      } else if (currentStatus === 'pending_region') {
        if (!canPerform(auth.permissions, 'proposals', 'approve_region')) {
          return NextResponse.json({ error: 'Regional approval permission required' }, { status: 403 });
        }
        nextStatus = 'pending_zone';
      } else if (currentStatus === 'pending_zone') {
        if (!canPerform(auth.permissions, 'proposals', 'approve_zone')) {
          return NextResponse.json({ error: 'Zonal approval permission required' }, { status: 403 });
        }
        nextStatus = 'pending_admin';
      }

      await auth.supabaseAdmin
        .from('proposals')
        .update({ status: nextStatus, updated_at: new Date().toISOString() })
        .eq('id', proposalId);

      await auth.supabaseAdmin.from('proposal_approvals').insert({
        proposal_id: proposalId,
        stage: currentStatus,
        action: 'approved',
        actor_id: auth.userId,
        actor_role: auth.profile.role,
        remarks: remarks || `Verified at ${currentStatus}`,
      });

      if (nextStatus === 'pending_admin') {
        const { data: inv } = await auth.supabaseAdmin
          .from('investors')
          .select('full_name')
          .eq('id', proposal.investor_id)
          .maybeSingle();

        void sendAdminApprovalEmail({
          supabaseAdmin: auth.supabaseAdmin,
          eventType: 'stage_advanced',
          title: `Proposal ${proposal.proposal_no} Ready for Final Admin Approval`,
          submittedByName: auth.profile.full_name,
          submittedByRole: auth.profile.role,
          referenceNo: proposal.proposal_no,
          investorOrVendor: inv?.full_name || 'Investor',
          amount: proposal.principal_amount,
          notes: remarks || `Verified at ${currentStatus}`,
        });

        if (smsAllowed) {
          void sendAdminSmsAlert({
            supabaseAdmin: auth.supabaseAdmin,
            eventType: 'stage_advanced',
            referenceNo: proposal.proposal_no,
            investorOrVendor: inv?.full_name || 'Investor',
            amount: proposal.principal_amount,
            submittedByName: auth.profile.full_name,
            actorId: auth.userId,
            actorRole: auth.profile.role,
            entityId: proposalId,
          });
        }
      }

      return NextResponse.json({ ok: true, status: nextStatus });
    }

    if (action === 'terminate') {
      const canTerminate = canPerform(auth.permissions, 'proposals', 'approve_admin');
      if (!canTerminate) {
        return NextResponse.json({ error: 'Permission denied: only Admins can authorize agreement termination' }, { status: 403 });
      }
      if (!remarks || !remarks.trim()) {
        return NextResponse.json({ error: 'Termination reason is required' }, { status: 400 });
      }

      const bodyClone = (proposal as unknown as Record<string, unknown>);
      void bodyClone;
      const settlement = (reqBody.settlement || {}) as {
        agreementNo?: string;
        penaltyPct?: number;
        penaltyAmount?: number;
        benefitsAlreadyPaid?: number;
        commissionsDeducted?: number;
        adminFeeLkr?: number;
        netRefundable?: number;
      };

      const { loadAgreementNumberState, allocateAgreementNumberForProposal } = await import('@/lib/agreementNumbering');
      const state = await loadAgreementNumberState(auth.supabaseAdmin);
      const agreementNo =
        settlement.agreementNo ||
        state.agreementMap[proposalId] ||
        (await allocateAgreementNumberForProposal(auth.supabaseAdmin, {
          proposalId,
          startDate: proposal.start_date,
        }));

      const termRecord = {
        proposalId,
        proposalNo: proposal.proposal_no,
        agreementNo,
        terminatedAt: new Date().toISOString(),
        terminatedBy: auth.profile.full_name,
        principalAmount: Number(proposal.principal_amount || 0),
        penaltyPct: Number(settlement.penaltyPct ?? state.terminationPolicy.defaultPenaltyPct),
        penaltyAmount: Number(settlement.penaltyAmount ?? 0),
        benefitsAlreadyPaid: Number(settlement.benefitsAlreadyPaid ?? 0),
        commissionsDeducted: Number(settlement.commissionsDeducted ?? 0),
        adminFeeLkr: Number(settlement.adminFeeLkr ?? state.terminationPolicy.adminFeeLkr),
        netRefundable: Number(settlement.netRefundable ?? 0),
        reason: remarks.trim(),
      };

      // Update proposal status to 'rejected' (schema-compliant) with [TERMINATED] prefix
      await auth.supabaseAdmin
        .from('proposals')
        .update({
          status: 'rejected',
          return_remarks: `[TERMINATED] ${remarks.trim()}`,
          updated_at: new Date().toISOString(),
        })
        .eq('id', proposalId);

      // Remove remaining scheduled/unpaid payouts while preserving already-paid history
      await auth.supabaseAdmin
        .from('investor_payouts')
        .delete()
        .eq('proposal_id', proposalId)
        .neq('status', 'paid');

      const nextTerminatedMap = { ...state.terminatedMap, [proposalId]: termRecord };
      await auth.supabaseAdmin
        .from('system_settings')
        .upsert({ key: 'terminated_agreements_map', value: nextTerminatedMap });

      await auth.supabaseAdmin.from('proposal_approvals').insert({
        proposal_id: proposalId,
        stage: currentStatus,
        action: 'rejected',
        actor_id: auth.userId,
        actor_role: auth.profile.role,
        remarks: `[TERMINATED] Penalty ${termRecord.penaltyPct}% (${termRecord.penaltyAmount}), Net Refundable ${termRecord.netRefundable}. ${remarks.trim()}`,
      });

      await auth.supabaseAdmin.from('audit_logs').insert({
        actor_id: auth.userId,
        actor_name: auth.profile.full_name,
        actor_role: auth.profile.role,
        action: 'AGREEMENT_TERMINATED',
        entity_type: 'proposals',
        entity_id: proposalId,
        details: termRecord,
      });

      await notifyBdoOutcome({
        eventType: 'proposal_terminated',
        title: `Agreement Terminated / Refunded (${agreementNo})`,
        notes: `Penalty ${termRecord.penaltyPct}% (${termRecord.penaltyAmount}), Net Refundable: LKR ${termRecord.netRefundable}. Reason: ${remarks.trim()}`,
        smsText: `NovaGreen: Agreement ${agreementNo} (${proposal.proposal_no}) was TERMINATED / REFUNDED by ${auth.profile.full_name}. Net Refund: LKR ${termRecord.netRefundable}. Reason: ${remarks.trim()}`,
      });

      if (smsAllowed) {
        void sendAdminSmsAlert({
          supabaseAdmin: auth.supabaseAdmin,
          eventType: 'termination_requested',
          referenceNo: agreementNo || proposal.proposal_no,
          investorOrVendor: `Refund Rs.${Math.round(termRecord.netRefundable)}`,
          amount: termRecord.netRefundable,
          submittedByName: auth.profile.full_name,
          actorId: auth.userId,
          actorRole: auth.profile.role,
          entityId: proposalId,
        });
      }

      return NextResponse.json({ ok: true, status: 'terminated', termRecord });
    }

    return NextResponse.json({ error: 'Unsupported action' }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Workflow action failed' },
      { status: 500 }
    );
  }
}
