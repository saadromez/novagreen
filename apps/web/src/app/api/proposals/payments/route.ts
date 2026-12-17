import { NextResponse } from 'next/server';
import { authenticateApiRequest } from '@/lib/supabase';
import { loadAgreementNumberState } from '@/lib/agreementNumbering';
import { sendAndLogSms } from '@/lib/smsServer';
import {
  canPerform,
  formatLKR,
  resolveProposalSmsPref,
  summarizeProposalPayments,
  type InvestmentPaymentKind,
  type InvestmentPaymentRecord,
  type PaymentSettlementMethod,
} from '@novagreen/shared';

export async function POST(req: Request) {
  try {
    const auth = await authenticateApiRequest(req);
    if (!auth) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const canRecord =
      canPerform(auth.permissions, 'proposals', 'approve_admin') ||
      canPerform(auth.permissions, 'payouts', 'mark_paid');
    if (!canRecord) {
      return NextResponse.json(
        { error: 'Permission denied: only Admin or Finance can record investment payments & handovers' },
        { status: 403 }
      );
    }

    const body = (await req.json()) as {
      proposalId: string;
      amount: number;
      paymentMethod: PaymentSettlementMethod;
      paymentKind: InvestmentPaymentKind;
      referenceNo?: string | null;
      paidAt?: string;
      notes?: string | null;
      sendSms?: boolean;
    };

    const amount = Number(body.amount || 0);
    if (!body.proposalId || !Number.isFinite(amount) || amount <= 0) {
      return NextResponse.json({ error: 'Valid proposalId and positive amount are required' }, { status: 400 });
    }

    const { data: proposal, error: pErr } = await auth.supabaseAdmin
      .from('proposals')
      .select('id, proposal_no, investor_id, principal_amount, status')
      .eq('id', body.proposalId)
      .single();

    if (pErr || !proposal) {
      return NextResponse.json({ error: 'Proposal not found' }, { status: 404 });
    }

    const { data: investor } = await auth.supabaseAdmin
      .from('investors')
      .select('id, full_name, phone')
      .eq('id', proposal.investor_id)
      .maybeSingle();

    const state = await loadAgreementNumberState(auth.supabaseAdmin);
    const agreementNo = state.agreementMap[proposal.id] || proposal.proposal_no.replace('PROP', 'NGZ');
    const existingList = state.paymentsMap[proposal.id] || [];

    const totalExistingReceipts = Object.values(state.paymentsMap).reduce(
      (sum, arr) => sum + (Array.isArray(arr) ? arr.length : 0),
      0
    );
    const seq = String(totalExistingReceipts + 1).padStart(7, '0');
    const yy = String(new Date().getFullYear()).slice(-2);
    const kindCode = body.paymentKind === 'capital_handover' ? 'H' : 'R';
    const receiptNo = `NGZ${yy}${kindCode}${seq}`;

    const record: InvestmentPaymentRecord = {
      id: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      receiptNo,
      proposalId: proposal.id,
      agreementNo,
      amount,
      paymentMethod: body.paymentMethod || 'Cash',
      referenceNo: body.referenceNo?.trim() || null,
      paidAt: body.paidAt || new Date().toISOString(),
      receivedBy: auth.profile.full_name,
      receivedById: auth.userId,
      notes: body.notes?.trim() || null,
      paymentKind: body.paymentKind || 'investment_capital',
    };

    const nextList = [...existingList, record];
    const nextPaymentsMap = { ...state.paymentsMap, [proposal.id]: nextList };

    const { error: saveErr } = await auth.supabaseAdmin
      .from('system_settings')
      .upsert({ key: 'proposal_payments_map', value: nextPaymentsMap });

    if (saveErr) {
      return NextResponse.json({ error: saveErr.message }, { status: 500 });
    }

    const summary = summarizeProposalPayments(Number(proposal.principal_amount), nextList);

    // Trigger investor SMS confirmation cleanly (unless disabled for historical / no-SMS deals)
    const shouldSendSms =
      typeof body.sendSms === 'boolean'
        ? body.sendSms
        : resolveProposalSmsPref(state.smsPrefsMap[proposal.id], 'onPayouts');
    let smsSent = false;
    if (shouldSendSms && investor?.phone) {
      const smsText =
        record.paymentKind === 'capital_handover'
          ? `Nova Green Zest: Capital Handover of ${formatLKR(amount)} for Agreement ${agreementNo} (Receipt ${receiptNo}) has been disbursed. Thank you.`
          : `Nova Green Zest: Received ${formatLKR(amount)} for Agreement ${agreementNo} (Receipt ${receiptNo}). Total Paid: ${formatLKR(summary.totalCapitalPaid)}. Balance Due: ${formatLKR(summary.balanceDue)}. Thank you.`;

      smsSent = true;
      void sendAndLogSms({
        supabaseAdmin: auth.supabaseAdmin,
        triggerEvent: 'benefit_paid',
        templateId: 'custom',
        recipients: [{ phone: investor.phone, name: investor.full_name }],
        customText: smsText,
        triggeredBy: auth.profile.full_name,
        actorId: auth.userId,
        actorRole: auth.profile.role,
        entityId: proposal.id,
        isAutoTrigger: false,
      });
    }

    return NextResponse.json({
      ok: true,
      record,
      records: nextList,
      summary,
      smsSent,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to record payment';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
