import { NextResponse } from 'next/server';
import { authenticateApiRequest } from '@/lib/supabase';
import { sendAndLogSms } from '@/lib/smsServer';
import { sendAdminApprovalEmail } from '@/lib/emailServer';
import { canPerform, type ProposalStatus } from '@novagreen/shared';

export async function POST(req: Request) {
  try {
    const auth = await authenticateApiRequest(req);
    if (!auth) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const reqBody = (await req.json()) as {
      proposalId: string;
      action: 'submit' | 'approve' | 'return' | 'reject' | 'terminate';
      remarks?: string;
      settlement?: Record<string, unknown>;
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

    const currentStatus = proposal.status as ProposalStatus;

    if (action === 'submit') {
      const nextStatus: ProposalStatus =
        proposal.approval_mode === 'direct_to_admin' ? 'pending_admin' : 'pending_branch';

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
        notes: remarks || `Workflow stage: ${nextStatus}`,
      });

      return NextResponse.json({ ok: true, status: nextStatus });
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

        await auth.supabaseAdmin.from('audit_logs').insert({
          actor_id: auth.userId,
          actor_name: auth.profile.full_name,
          actor_role: auth.profile.role,
          action: 'PROPOSAL_FINAL_APPROVED',
          entity_type: 'proposals',
          entity_id: proposalId,
          details: { proposal_no: proposal.proposal_no, principal: proposal.principal_amount },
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
          if (inv?.phone) {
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
