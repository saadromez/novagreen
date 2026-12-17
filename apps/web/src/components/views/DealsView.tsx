'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  Briefcase,
  CheckCircle2,
  Clock,
  Download,
  Eye,
  FileText,
  HandCoins,
  PauseCircle,
  PlayCircle,
  PlusCircle,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import {
  calculateEarlyTermination,
  canPerform,
  DEFAULT_TERMINATION_POLICY,
  formatLKR,
  matchesProposalQuery,
  numberToWordsLKR,
  resolveProposalSmsPref,
  summarizeProposalPayments,
  type InvestmentPaymentKind,
  type InvestmentPaymentRecord,
  type ProposalSmsPrefValue,
  type PaymentSettlementMethod,
  type Proposal,
  type TerminationPolicyConfig,
  type TerminationSettlementRecord,
} from '@novagreen/shared';
import { useApp } from '@/components/AppProvider';
import { getSupabaseBrowser } from '@/lib/supabase';
import { loadAgreementNumberState, type OnHoldDealRecord } from '@/lib/agreementNumbering';
import {
  exportBenefitPayoutReceiptPdf,
  exportOfficialLegalReceiptPdf,
  exportTerminationSettlementPdf,
} from '@/lib/exports';
import { executeAdminDelete } from '@/lib/adminDelete';
import { ReceiptPreviewModal, useReceiptPreview } from '@/components/ReceiptPreviewModal';

type DealFilterId =
  | 'ongoing'
  | 'unpaid_partial'
  | 'fully_paid'
  | 'completed'
  | 'on_hold'
  | 'terminated'
  | 'all';

export function DealsView({ searchQuery }: { searchQuery: string }) {
  const {
    currentUser,
    permissions,
    hierarchyScope,
    proposals,
    investors,
    investorDocuments,
    plans,
    users,
    branches,
    payouts,
    commissions,
    expenses,
    projects,
    allocations,
    revenues,
    refreshAll,
    apiFetch,
  } = useApp();

  const [dealFilter, setDealFilter] = useState<DealFilterId>('ongoing');
  const [agreementMap, setAgreementMap] = useState<Record<string, string>>({});
  const [terminatedMap, setTerminatedMap] = useState<Record<string, TerminationSettlementRecord>>({});
  const [terminationPolicy, setTerminationPolicy] = useState<TerminationPolicyConfig>(DEFAULT_TERMINATION_POLICY);
  const [paymentsMap, setPaymentsMap] = useState<Record<string, InvestmentPaymentRecord[]>>({});
  const [onHoldMap, setOnHoldMap] = useState<Record<string, OnHoldDealRecord>>({});
  const [smsPrefsMap, setSmsPrefsMap] = useState<Record<string, ProposalSmsPrefValue>>({});
  const [feedback, setFeedback] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState(false);

  // Payment / Handover Modal State
  const [payModal, setPayModal] = useState<{
    proposal: Proposal;
    kind: InvestmentPaymentKind;
  } | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<PaymentSettlementMethod>('Cash');
  const [payRef, setPayRef] = useState('');
  const [payDate, setPayDate] = useState(new Date().toISOString().slice(0, 10));
  const [payNotes, setPayNotes] = useState('');
  const [paySendSms, setPaySendSms] = useState(true);
  const [payBusy, setPayBusy] = useState(false);
  const [payError, setPayError] = useState<string | null>(null);

  // Deal Inspector Modal + Terminate / Hold inline forms
  const [inspectDeal, setInspectDeal] = useState<Proposal | null>(null);
  const [showTermBox, setShowTermBox] = useState(false);
  const [termReason, setTermReason] = useState('');
  const [termPenaltyPct, setTermPenaltyPct] = useState(25);
  const [termAdminFee, setTermAdminFee] = useState(5000);
  const [holdReason, setHoldReason] = useState('');
  const [showHoldBox, setShowHoldBox] = useState(false);

  const { previewTarget, openPreview, closePreview } = useReceiptPreview();

  const isAdminUser = canPerform(permissions, 'proposals', 'approve_admin');
  const canRecordPay = isAdminUser || canPerform(permissions, 'payouts', 'mark_paid');
  const todayIso = new Date().toISOString().slice(0, 10);

  useEffect(() => {
    loadAgreementNumberState(getSupabaseBrowser())
      .then((st) => {
        setAgreementMap(st.agreementMap);
        setTerminatedMap(st.terminatedMap);
        setTerminationPolicy(st.terminationPolicy);
        setTermPenaltyPct(st.terminationPolicy.defaultPenaltyPct);
        setTermAdminFee(st.terminationPolicy.adminFeeLkr);
        setPaymentsMap(st.paymentsMap || {});
        setOnHoldMap(st.onHoldMap || {});
        setSmsPrefsMap(st.smsPrefsMap || {});
      })
      .catch(() => {});
  }, [proposals.length]);

  const approvedDeals = useMemo(() => {
    return proposals
      .filter((p) => p.status === 'approved' && hierarchyScope.canSeeProposal(p))
      .sort((a, b) => (b.approved_at || b.created_at || '').localeCompare(a.approved_at || a.created_at || ''));
  }, [proposals, hierarchyScope]);

  const getDealLifecycle = (p: Proposal) => {
    const isTerm = Boolean(terminatedMap[p.id]);
    const isHeld = !isTerm && Boolean(onHoldMap[p.id]);
    const dealPayouts = payouts.filter((pay) => pay.proposal_id === p.id);
    const totalPayoutsCount = dealPayouts.length;
    const paidPayoutsCount = dealPayouts.filter((pay) => pay.status === 'paid').length;
    const totalBenefitsPaid = dealPayouts
      .filter((pay) => pay.status === 'paid')
      .reduce((s, x) => s + Number(x.amount || 0), 0);
    const totalBenefitsDue = dealPayouts
      .filter((pay) => pay.status !== 'paid')
      .reduce((s, x) => s + Number(x.amount || 0), 0);

    const paySummary = summarizeProposalPayments(Number(p.principal_amount), paymentsMap[p.id]);
    const allPayoutsSettled = totalPayoutsCount > 0 && paidPayoutsCount === totalPayoutsCount;
    const handoverSettled =
      paySummary.totalHandedOver >= Math.max(1, paySummary.totalCapitalPaid || paySummary.principal) - 0.01;
    const isCompleted = !isTerm && !isHeld && (allPayoutsSettled || handoverSettled);
    const isOngoing = !isTerm && !isHeld && !isCompleted;

    return {
      isTerm,
      isHeld,
      isCompleted,
      isOngoing,
      dealPayouts,
      totalPayoutsCount,
      paidPayoutsCount,
      totalBenefitsPaid,
      totalBenefitsDue,
      paySummary,
      allPayoutsSettled,
      handoverSettled,
    };
  };

  // Full Treasury & Capital Flow Analytics (Inflows vs Commissions, Expenses, Payouts, Projects)
  const analytics = useMemo(() => {
    let contractPrincipal = 0;
    let capitalReceived = 0;
    let capitalBalanceDue = 0;
    let ongoingCount = 0;
    let completedCount = 0;
    let onHoldCount = 0;
    let terminatedCount = 0;
    let totalHandedOver = 0;

    for (const p of approvedDeals) {
      const lc = getDealLifecycle(p);
      contractPrincipal += lc.paySummary.principal;
      capitalReceived += lc.paySummary.totalCapitalPaid;
      totalHandedOver += lc.paySummary.totalHandedOver;
      if (lc.isTerm) terminatedCount++;
      else if (lc.isHeld) onHoldCount++;
      else if (lc.isCompleted) completedCount++;
      else {
        ongoingCount++;
        capitalBalanceDue += lc.paySummary.balanceDue;
      }
    }

    const approvedProposalIds = new Set(approvedDeals.map((p) => p.id));
    const totalCommissions = commissions
      .filter((c) => approvedProposalIds.has(c.proposal_id))
      .reduce((s, c) => s + Number(c.commission_amount || 0), 0);
    const paidCommissions = commissions
      .filter((c) => approvedProposalIds.has(c.proposal_id) && c.status === 'paid')
      .reduce((s, c) => s + Number(c.commission_amount || 0), 0);

    const totalPayoutsPaidToInvestors = payouts
      .filter((pay) => approvedProposalIds.has(pay.proposal_id) && pay.status === 'paid')
      .reduce((s, pay) => s + Number(pay.amount || 0), 0);

    const approvedExpenses = expenses
      .filter((e) => e.status === 'approved')
      .reduce((s, e) => s + Number(e.amount || 0), 0);

    const projectCapitalDeployed = allocations.reduce(
      (s, a) => s + Number((a as unknown as { amount_allocated?: number; allocated_amount?: number }).amount_allocated ?? (a as unknown as { allocated_amount?: number }).allocated_amount ?? 0),
      0
    );
    const projectRevenueGained = revenues.reduce((s, r) => s + Number(r.amount || 0), 0);
    const activeProjectCount = projects.filter((pr) => pr.status === 'active').length;

    const afterCommissions = capitalReceived - totalCommissions;
    const afterExpensesAndComm = capitalReceived - totalCommissions - approvedExpenses;
    const netTreasuryBalance =
      capitalReceived +
      projectRevenueGained -
      totalCommissions -
      approvedExpenses -
      totalPayoutsPaidToInvestors -
      totalHandedOver -
      projectCapitalDeployed;

    return {
      contractPrincipal,
      capitalReceived,
      capitalBalanceDue,
      ongoingCount,
      completedCount,
      onHoldCount,
      terminatedCount,
      totalHandedOver,
      totalCommissions,
      paidCommissions,
      totalPayoutsPaidToInvestors,
      approvedExpenses,
      projectCapitalDeployed,
      projectRevenueGained,
      activeProjectCount,
      afterCommissions,
      afterExpensesAndComm,
      netTreasuryBalance,
    };
  }, [approvedDeals, terminatedMap, onHoldMap, paymentsMap, payouts, commissions, expenses, allocations, revenues, projects]);

  const filteredDeals = useMemo(() => {
    return approvedDeals.filter((p) => {
      const lc = getDealLifecycle(p);
      if (dealFilter === 'ongoing' && !lc.isOngoing) return false;
      if (dealFilter === 'unpaid_partial' && (!lc.isOngoing || lc.paySummary.isFullyPaid)) return false;
      if (dealFilter === 'fully_paid' && !lc.paySummary.isFullyPaid) return false;
      if (dealFilter === 'completed' && !lc.isCompleted) return false;
      if (dealFilter === 'on_hold' && !lc.isHeld) return false;
      if (dealFilter === 'terminated' && !lc.isTerm) return false;

      if (searchQuery) {
        const inv = investors.find((i) => i.id === p.investor_id);
        const pl = plans.find((x) => x.id === p.plan_id);
        return matchesProposalQuery(p, searchQuery, {
          investor: inv,
          agreementMap,
          planName: pl?.name,
        });
      }
      return true;
    });
  }, [approvedDeals, terminatedMap, onHoldMap, paymentsMap, payouts, dealFilter, searchQuery, investors, plans, agreementMap]);

  const openPaymentModal = (proposal: Proposal, kind: InvestmentPaymentKind) => {
    const sum = summarizeProposalPayments(Number(proposal.principal_amount), paymentsMap[proposal.id]);
    const termRec = terminatedMap[proposal.id];
    const defaultAmt =
      kind === 'capital_handover'
        ? termRec
          ? termRec.netRefundable
          : sum.totalCapitalPaid || sum.principal
        : sum.balanceDue > 0
        ? sum.balanceDue
        : sum.principal;
    setPayAmount(String(defaultAmt));
    setPayMethod('Cash');
    setPayRef('');
    setPayDate(todayIso);
    setPayNotes('');
    setPaySendSms(resolveProposalSmsPref(smsPrefsMap[proposal.id], 'onPayouts'));
    setPayError(null);
    setPayModal({ proposal, kind });
  };

  const handleSavePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payModal) return;
    const amt = Number(payAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setPayError('Please enter a valid positive amount.');
      return;
    }
    setPayBusy(true);
    setPayError(null);
    try {
      const res = await apiFetch('/api/proposals/payments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          proposalId: payModal.proposal.id,
          amount: amt,
          paymentMethod: payMethod,
          paymentKind: payModal.kind,
          referenceNo: payRef.trim() || null,
          paidAt: `${payDate}T${new Date().toTimeString().slice(0, 8)}`,
          notes: payNotes.trim() || null,
          sendSms: paySendSms,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to record payment');
      setPaymentsMap((prev) => ({
        ...prev,
        [payModal.proposal.id]: json.records || [],
      }));
      setFeedback(
        `${payModal.kind === 'capital_handover' ? 'Capital Handover' : 'Investment Payment'} recorded (${json.record.receiptNo})${paySendSms ? ' & SMS sent to investor.' : ' (SMS skipped).'}`
      );
      const savedProp = payModal.proposal;
      setPayModal(null);
      setInspectDeal(savedProp);
    } catch (err) {
      setPayError(err instanceof Error ? err.message : 'Unable to save payment');
    } finally {
      setPayBusy(false);
    }
  };

  const handleToggleHold = async (proposal: Proposal, putOnHold: boolean) => {
    if (!currentUser) return;
    setActionBusy(true);
    try {
      const sb = getSupabaseBrowser();
      const nextMap = { ...onHoldMap };
      if (putOnHold) {
        nextMap[proposal.id] = {
          proposalId: proposal.id,
          heldAt: new Date().toISOString(),
          heldBy: currentUser.full_name,
          reason: holdReason.trim() || 'Placed on hold by Admin',
        };
      } else {
        delete nextMap[proposal.id];
      }
      const { error } = await sb.from('system_settings').upsert({ key: 'on_hold_deals_map', value: nextMap });
      if (error) throw new Error(error.message);
      setOnHoldMap(nextMap);
      setShowHoldBox(false);
      setHoldReason('');
      setFeedback(
        putOnHold
          ? `Deal ${agreementMap[proposal.id] || proposal.proposal_no} placed ON HOLD.`
          : `Deal ${agreementMap[proposal.id] || proposal.proposal_no} resumed to ACTIVE.`
      );
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Failed to update hold status');
    } finally {
      setActionBusy(false);
    }
  };

  const handleDeleteDeal = async (proposal: Proposal) => {
    setActionBusy(true);
    try {
      const res = await executeAdminDelete(apiFetch, {
        entityType: 'proposal',
        id: proposal.id,
        label: `Deal ${agreementMap[proposal.id] || proposal.proposal_no}`,
        warning: 'All payout schedules and commissions linked to this deal will also be deleted.',
      });
      if (res.deleted) {
        setInspectDeal(null);
        await refreshAll();
        setFeedback(`Deleted deal ${proposal.proposal_no}.`);
      } else if (res.error) {
        setFeedback(res.error);
      }
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Delete failed');
    } finally {
      setActionBusy(false);
    }
  };

  const downloadReceiptPdf = (
    proposal: Proposal,
    rec: InvestmentPaymentRecord,
    idx: number,
    allRecs: InvestmentPaymentRecord[]
  ) => {
    const inv = investors.find((i) => i.id === proposal.investor_id);
    const planObj = plans.find((pl) => pl.id === proposal.plan_id);
    const agrNo = agreementMap[proposal.id] || proposal.proposal_no.replace('PROP', 'NGZ');
    const prevPaid = allRecs
      .slice(0, idx)
      .filter((x) => x.paymentKind === 'investment_capital')
      .reduce((s, x) => s + Number(x.amount || 0), 0);
    const afterBalance = Math.max(
      0,
      Number(proposal.principal_amount) -
        (prevPaid + (rec.paymentKind === 'investment_capital' ? Number(rec.amount) : 0))
    );
    void exportOfficialLegalReceiptPdf({
      receiptNo: rec.receiptNo,
      receiptKind: rec.paymentKind,
      agreementNo: agrNo,
      proposalNo: proposal.proposal_no,
      planName: planObj?.name || 'Cultivation Plan',
      investorName: inv?.full_name || 'Investor',
      nicOrPassport: inv?.nic_or_passport || 'N/A',
      address: inv?.residential_address || 'N/A',
      phone: inv?.phone || 'N/A',
      purposeOfPayment:
        rec.paymentKind === 'capital_handover'
          ? 'Cultivation Investment Capital Handover / Settlement'
          : `Cultivation Investment Capital Payment (${afterBalance <= 0.01 ? 'Full / Final Settlement' : 'Partial / Installment'})`,
      businessAmount: Number(proposal.principal_amount),
      previouslyPaid: prevPaid,
      currentAmount: Number(rec.amount),
      balanceDue: afterBalance,
      paymentMethod: rec.paymentMethod,
      referenceNo: rec.referenceNo,
      paidAt: rec.paidAt,
      checkedBy: rec.receivedBy,
      notes: rec.notes,
    });
  };

  const triggerSignedFileDownload = async (b2FileName: string, cleanName: string) => {
    const res = await apiFetch(`/api/storage/signed-url?fileName=${encodeURIComponent(b2FileName)}`);
    const j = await res.json().catch(() => ({}));
    if (j?.url) {
      const a = document.createElement('a');
      a.href = j.url;
      a.download = cleanName || 'document';
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      document.body.appendChild(a);
      a.click();
      a.remove();
    }
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900 flex items-center gap-2">
            <Briefcase className="w-6 h-6 text-[#0D4A1F]" />
            Approved Deals, Capital Flow &amp; Treasury Analytics
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Track money received from investors separately from benefits/handovers paid out, manage On Hold / Terminated / Completed deals, and view live post-commission, post-expense, and project capital analytics.
          </p>
        </div>
      </div>

      {feedback && (
        <div className="p-3.5 rounded-xl bg-[#0D4A1F] text-[#C4E344] text-xs font-bold flex items-center justify-between gap-3">
          <span>{feedback}</span>
          <button onClick={() => setFeedback(null)} className="text-white/70 hover:text-white cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Full Capital Flow & Treasury Analytics (Admin sees full company flow; Field roles see scoped deal KPIs) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="p-4 rounded-2xl bg-white border border-slate-200/80 shadow-2xs">
          <div className="text-[11px] font-bold uppercase text-slate-400">Capital Got From Investors (Inflow)</div>
          <div className="text-2xl font-extrabold text-emerald-700 mt-1">{formatLKR(analytics.capitalReceived)}</div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            Contract Principal: {formatLKR(analytics.contractPrincipal)} • Due:{' '}
            <span className="font-bold text-rose-600">{formatLKR(analytics.capitalBalanceDue)}</span>
          </div>
        </div>

        <div className="p-4 rounded-2xl bg-white border border-slate-200/80 shadow-2xs">
          <div className="text-[11px] font-bold uppercase text-slate-400">Paid Out to Investors (Outflow)</div>
          <div className="text-2xl font-extrabold text-slate-900 mt-1">
            {formatLKR(analytics.totalPayoutsPaidToInvestors + analytics.totalHandedOver)}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            Benefits Paid: {formatLKR(analytics.totalPayoutsPaidToInvestors)} • Handovers: {formatLKR(analytics.totalHandedOver)}
          </div>
        </div>

        {isAdminUser ? (
          <>
            <div className="p-4 rounded-2xl bg-white border border-slate-200/80 shadow-2xs">
              <div className="text-[11px] font-bold uppercase text-slate-400">After Commissions &amp; Expenses</div>
              <div className={`text-2xl font-extrabold mt-1 ${analytics.afterExpensesAndComm >= 0 ? 'text-[#0D4A1F]' : 'text-rose-600'}`}>
                {formatLKR(analytics.afterExpensesAndComm)}
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                Comm: {formatLKR(analytics.totalCommissions)} • Expenses: {formatLKR(analytics.approvedExpenses)}
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-[#0D4A1F] text-white shadow-2xs">
              <div className="text-[11px] font-bold uppercase text-emerald-200">Projects &amp; Net Treasury Balance</div>
              <div className="text-2xl font-extrabold text-[#C4E344] mt-1">
                {formatLKR(analytics.netTreasuryBalance)}
              </div>
              <div className="text-[11px] text-emerald-100 mt-0.5">
                In Projects ({analytics.activeProjectCount}): {formatLKR(analytics.projectCapitalDeployed)} • Gained:{' '}
                <span className="font-bold text-[#C4E344]">{formatLKR(analytics.projectRevenueGained)}</span>
              </div>
            </div>
          </>
        ) : (
          <>
            <div className="p-4 rounded-2xl bg-white border border-slate-200/80 shadow-2xs">
              <div className="text-[11px] font-bold uppercase text-slate-400">Active / Ongoing Deals</div>
              <div className="text-2xl font-extrabold text-[#0D4A1F] mt-1">{analytics.ongoingCount}</div>
              <div className="text-[11px] text-slate-500 mt-0.5">On Hold: {analytics.onHoldCount}</div>
            </div>
            <div className="p-4 rounded-2xl bg-white border border-slate-200/80 shadow-2xs">
              <div className="text-[11px] font-bold uppercase text-slate-400">Completed / Terminated</div>
              <div className="text-2xl font-extrabold text-slate-800 mt-1">
                {analytics.completedCount + analytics.terminatedCount}
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                Completed: {analytics.completedCount} • Terminated: {analytics.terminatedCount}
              </div>
            </div>
          </>
        )}
      </div>

      {/* Filter Tabs */}
      <div className="flex flex-wrap items-center gap-2">
        {(
          [
            { id: 'ongoing', label: 'Ongoing / Active', count: analytics.ongoingCount },
            {
              id: 'unpaid_partial',
              label: 'Unpaid / Partial',
              count: approvedDeals.filter((p) => {
                const lc = getDealLifecycle(p);
                return lc.isOngoing && !lc.paySummary.isFullyPaid;
              }).length,
            },
            {
              id: 'fully_paid',
              label: 'Capital Paid 100%',
              count: approvedDeals.filter((p) => getDealLifecycle(p).paySummary.isFullyPaid).length,
            },
            { id: 'completed', label: 'Completed / Settled', count: analytics.completedCount },
            { id: 'on_hold', label: 'On Hold', count: analytics.onHoldCount },
            { id: 'terminated', label: 'Terminated', count: analytics.terminatedCount },
            { id: 'all', label: 'All Deals', count: approvedDeals.length },
          ] as Array<{ id: DealFilterId; label: string; count: number }>
        ).map((tab) => (
          <button
            key={tab.id}
            onClick={() => setDealFilter(tab.id)}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold transition cursor-pointer inline-flex items-center gap-1.5 ${
              dealFilter === tab.id
                ? 'bg-[#0D4A1F] text-[#C4E344]'
                : 'bg-white border border-slate-200 text-slate-600 hover:text-slate-900'
            }`}
          >
            <span>{tab.label}</span>
            <span
              className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold ${
                dealFilter === tab.id ? 'bg-white/15 text-[#C4E344]' : 'bg-slate-100 text-slate-600'
              }`}
            >
              {tab.count}
            </span>
          </button>
        ))}
      </div>

      {/* Deals Table */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm overflow-x-auto">
        <table className="w-full text-sm text-left">
          <thead>
            <tr className="text-xs uppercase text-slate-400 border-b border-slate-100 bg-slate-50/50">
              <th className="py-3 px-4">Agreement / Plan</th>
              <th className="py-3 px-4">Investor</th>
              <th className="py-3 px-4">Capital In (From Investor)</th>
              <th className="py-3 px-4">Paid Out (To Investor)</th>
              <th className="py-3 px-4">Status</th>
              <th className="py-3 px-4 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filteredDeals.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-10 text-center text-xs text-slate-400">
                  No deals match this filter.
                </td>
              </tr>
            ) : (
              filteredDeals.map((p) => {
                const inv = investors.find((i) => i.id === p.investor_id);
                const planObj = plans.find((pl) => pl.id === p.plan_id);
                const agrNo = agreementMap[p.id] || p.proposal_no.replace('PROP', 'NGZ');
                const lc = getDealLifecycle(p);
                const pct =
                  lc.paySummary.principal > 0
                    ? Math.min(100, Math.round((lc.paySummary.totalCapitalPaid / lc.paySummary.principal) * 100))
                    : 0;
                const methodsUsed = Array.from(new Set(lc.paySummary.capitalPayments.map((r) => r.paymentMethod)));

                return (
                  <tr key={p.id} className="hover:bg-slate-50/70">
                    <td className="py-3.5 px-4">
                      <div className="font-bold text-[#0D4A1F] font-mono text-xs">{agrNo}</div>
                      <div className="text-xs font-semibold text-slate-800">{planObj?.name || 'Custom Plan'}</div>
                      <div className="text-[10.5px] text-slate-400">
                        {p.proposal_no} • {p.start_date} → {p.maturity_date}
                      </div>
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="font-semibold text-slate-900">{inv?.full_name || 'Investor'}</div>
                      <div className="text-xs text-slate-400">{inv?.nic_or_passport} • {inv?.phone}</div>
                    </td>
                    <td className="py-3.5 px-4 min-w-[195px]">
                      <div className="font-bold text-slate-900">{formatLKR(p.principal_amount)}</div>
                      <div className="w-full h-1.5 rounded-full bg-slate-100 mt-1 overflow-hidden">
                        <div
                          className={`h-full ${lc.paySummary.isFullyPaid ? 'bg-emerald-600' : 'bg-amber-500'}`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <div className="text-[11px] mt-1 font-semibold">
                        {lc.paySummary.isFullyPaid ? (
                          <span className="text-emerald-700 inline-flex items-center gap-1">
                            <CheckCircle2 className="w-3 h-3" /> Paid 100% ({methodsUsed.join(', ') || 'Recorded'})
                          </span>
                        ) : lc.paySummary.totalCapitalPaid > 0 ? (
                          <span className="text-amber-700">
                            Paid {formatLKR(lc.paySummary.totalCapitalPaid)} ({pct}%) • Due {formatLKR(lc.paySummary.balanceDue)}
                          </span>
                        ) : (
                          <span className="text-rose-600 inline-flex items-center gap-1">
                            <Clock className="w-3 h-3" /> Unpaid — Due {formatLKR(lc.paySummary.balanceDue)}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-xs">
                      <div className="font-bold text-slate-800">
                        Paid: {formatLKR(lc.totalBenefitsPaid + lc.paySummary.totalHandedOver)}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {lc.paidPayoutsCount}/{lc.totalPayoutsCount} installments • Left:{' '}
                        <span className={lc.totalBenefitsDue > 0 ? 'font-bold text-amber-700' : 'font-bold text-emerald-700'}>
                          {formatLKR(lc.totalBenefitsDue)}
                        </span>
                      </div>
                      {lc.paySummary.totalHandedOver > 0 && (
                        <div className="text-[10.5px] font-bold text-[#0D4A1F]">
                          Capital Handover: {formatLKR(lc.paySummary.totalHandedOver)}
                        </div>
                      )}
                    </td>
                    <td className="py-3.5 px-4">
                      {lc.isTerm ? (
                        <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-rose-100 text-rose-800">
                          Terminated
                        </span>
                      ) : lc.isHeld ? (
                        <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-amber-100 text-amber-800">
                          On Hold
                        </span>
                      ) : lc.isCompleted ? (
                        <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-slate-200 text-slate-800">
                          Completed / Settled
                        </span>
                      ) : (
                        <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800">
                          Active / Ongoing
                        </span>
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      <div className="inline-flex flex-wrap justify-end gap-1.5">
                        {canRecordPay && !lc.paySummary.isFullyPaid && !lc.isTerm && !lc.isCompleted && (
                          <button
                            type="button"
                            onClick={() => openPaymentModal(p, 'investment_capital')}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#0D4A1F] hover:bg-[#083615] text-[#C4E344] text-[11px] font-bold cursor-pointer"
                          >
                            <PlusCircle className="w-3.5 h-3.5" /> Record Payment
                          </button>
                        )}
                        {canRecordPay && !lc.allPayoutsSettled && !lc.handoverSettled && (
                          <button
                            type="button"
                            onClick={() => openPaymentModal(p, 'capital_handover')}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-[#0D4A1F] text-[11px] font-bold cursor-pointer"
                          >
                            <HandCoins className="w-3.5 h-3.5" /> Handover
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setShowHoldBox(false);
                            setShowTermBox(false);
                            setInspectDeal(p);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-[11px] font-bold cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" /> Details
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* RECORD INVESTMENT PAYMENT / CAPITAL HANDOVER MODAL */}
      {payModal && (() => {
        const inv = investors.find((i) => i.id === payModal.proposal.investor_id);
        const sum = summarizeProposalPayments(Number(payModal.proposal.principal_amount), paymentsMap[payModal.proposal.id]);
        const isHandover = payModal.kind === 'capital_handover';
        return (
          <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
            <form
              onSubmit={handleSavePayment}
              className="bg-white rounded-2xl max-w-lg w-full shadow-2xl border border-slate-200 overflow-hidden"
            >
              <div className="px-5 py-4 bg-[#0D4A1F] text-white flex items-center justify-between">
                <div>
                  <h2 className="text-base font-bold">
                    {isHandover ? 'Record Capital Handover (To Investor)' : 'Record Investment Payment (From Investor)'}
                  </h2>
                  <p className="text-xs text-[#C4E344]">
                    {agreementMap[payModal.proposal.id] || payModal.proposal.proposal_no} • {inv?.full_name}
                  </p>
                </div>
                <button type="button" onClick={() => setPayModal(null)} className="text-white/70 hover:text-white cursor-pointer">
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="p-5 space-y-3.5 text-xs">
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between">
                  <div>
                    <div className="text-slate-500">Contract Principal</div>
                    <div className="font-extrabold text-slate-900">{formatLKR(sum.principal)}</div>
                  </div>
                  <div>
                    <div className="text-slate-500">Paid So Far</div>
                    <div className="font-extrabold text-emerald-700">{formatLKR(sum.totalCapitalPaid)}</div>
                  </div>
                  <div>
                    <div className="text-slate-500">Balance Due</div>
                    <div className="font-extrabold text-rose-600">{formatLKR(sum.balanceDue)}</div>
                  </div>
                </div>

                {payError && (
                  <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 font-semibold">
                    {payError}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="block">
                    <span className="font-bold text-slate-600">Amount (LKR) *</span>
                    <input
                      type="number"
                      min={1}
                      step="any"
                      required
                      value={payAmount}
                      onChange={(e) => setPayAmount(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-bold text-[#0D4A1F]"
                    />
                  </label>
                  <label className="block">
                    <span className="font-bold text-slate-600">How Paid (Method) *</span>
                    <select
                      value={payMethod}
                      onChange={(e) => setPayMethod(e.target.value as PaymentSettlementMethod)}
                      className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white"
                    >
                      <option value="Cash">Cash</option>
                      <option value="Bank Transfer">Bank Transfer</option>
                      <option value="Cheque">Cheque</option>
                      <option value="Other">Other</option>
                    </select>
                  </label>
                  <label className="block">
                    <span className="font-bold text-slate-600">Payment Date *</span>
                    <input
                      type="date"
                      required
                      value={payDate}
                      onChange={(e) => setPayDate(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                    />
                  </label>
                  <label className="block">
                    <span className="font-bold text-slate-600">Bank / Cheque Ref No</span>
                    <input
                      placeholder="Slip / Cheque / Transfer Ref"
                      value={payRef}
                      onChange={(e) => setPayRef(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                    />
                  </label>
                </div>

                {!isHandover && sum.balanceDue > 0 && (
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => setPayAmount(String(Math.round(sum.balanceDue / 2)))}
                      className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold cursor-pointer"
                    >
                      Half ({formatLKR(Math.round(sum.balanceDue / 2))})
                    </button>
                    <button
                      type="button"
                      onClick={() => setPayAmount(String(sum.balanceDue))}
                      className="px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-[#0D4A1F] font-bold cursor-pointer"
                    >
                      Full Balance ({formatLKR(sum.balanceDue)})
                    </button>
                  </div>
                )}

                <label className="block">
                  <span className="font-bold text-slate-600">Remarks / Notes</span>
                  <input
                    placeholder={isHandover ? 'e.g. Maturity principal handover' : 'e.g. 1st Partial Installment / Full Payment'}
                    value={payNotes}
                    onChange={(e) => setPayNotes(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                  />
                </label>

                <label className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={paySendSms}
                    onChange={(e) => setPaySendSms(e.target.checked)}
                    className="w-4 h-4 accent-[#0D4A1F]"
                  />
                  <span className="text-xs font-bold text-slate-700">
                    Send SMS Receipt to Investor
                    <span className="block text-[10.5px] font-normal text-slate-500">
                      Uncheck when entering past/historical payments to avoid sending old SMS alerts.
                    </span>
                  </span>
                </label>

                <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setPayModal(null)}
                    className="px-4 py-2 rounded-xl border border-slate-200 text-slate-600 font-bold cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={payBusy}
                    className="px-4 py-2 rounded-xl bg-[#0D4A1F] hover:bg-[#083615] text-[#C4E344] font-extrabold cursor-pointer disabled:opacity-50"
                  >
                    {payBusy
                      ? paySendSms
                        ? 'Saving & Sending SMS...'
                        : 'Saving...'
                      : paySendSms
                      ? 'Save Payment & Trigger SMS'
                      : 'Save Payment (No SMS)'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        );
      })()}

      {/* FULL DEAL DETAILS, CUSTOMER INFO, INFLOW/OUTFLOW LEDGERS, SIGNED DOCS & LIFECYCLE CONTROLS */}
      {inspectDeal && (() => {
        const inv = investors.find((i) => i.id === inspectDeal.investor_id);
        const planObj = plans.find((pl) => pl.id === inspectDeal.plan_id);
        const br = branches.find((b) => b.id === inspectDeal.branch_id);
        const bdo = users.find((u) => u.id === inspectDeal.bdo_id);
        const agrNo = agreementMap[inspectDeal.id] || inspectDeal.proposal_no.replace('PROP', 'NGZ');
        const lc = getDealLifecycle(inspectDeal);
        const recs = paymentsMap[inspectDeal.id] || [];
        const holdRec = onHoldMap[inspectDeal.id];
        const termRec = terminatedMap[inspectDeal.id];

        const dealDocs = investorDocuments.filter((d) => {
          if (
            !(d.investor_id === inspectDeal.investor_id || d.proposal_id === inspectDeal.id) ||
            d.file_name.startsWith('[PAYOUT_RECEIPT:')
          ) {
            return false;
          }
          if (!isAdminUser) {
            const isSealed =
              d.file_name.startsWith('[ADMIN_SEALED_PROPOSAL]') ||
              d.file_name.startsWith('[ADMIN_SEALED_AGREEMENT]');
            const isPropOrAgr =
              d.doc_type === 'signed_agreement' ||
              d.file_name.startsWith('[SIGNED_PROPOSAL]') ||
              d.file_name.startsWith('[ZM_RM_SIGNED_PROPOSAL]') ||
              d.file_name.startsWith('[INVESTOR_SIGNED_PROPOSAL]') ||
              d.file_name.startsWith('[INVESTOR_SIGNED_AGREEMENT]') ||
              isSealed;
            if (isPropOrAgr) return isSealed;
          }
          return true;
        });

        const termCalc = calculateEarlyTermination({
          principalAmount: Number(inspectDeal.principal_amount),
          benefitsAlreadyPaid: lc.totalBenefitsPaid,
          policy: terminationPolicy,
          overridePenaltyPct: termPenaltyPct,
          overrideAdminFee: termAdminFee,
        });

        return (
          <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
            <div className="bg-white rounded-2xl max-w-3xl w-full max-h-[90vh] overflow-y-auto shadow-2xl border border-slate-200">
              <div className="px-5 py-4 bg-[#0D4A1F] text-white flex items-center justify-between">
                <div>
                  <h2 className="text-base font-bold">{agrNo} — Full Deal &amp; Customer Details</h2>
                  <p className="text-xs text-[#C4E344]">
                    {inv?.full_name} • {planObj?.name || 'Custom Plan'} • {inspectDeal.proposal_no}
                  </p>
                </div>
                <button type="button" onClick={() => setInspectDeal(null)} className="text-white/70 hover:text-white cursor-pointer">
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-5 space-y-4">
                {/* Customer & Deal Particulars */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 text-xs">
                  <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                    <div className="font-extrabold uppercase text-[#0D4A1F] text-[11px]">Customer / Investor Details</div>
                    <div className="font-bold text-slate-900 text-sm">{inv?.full_name || '—'}</div>
                    <div>NIC / ID: <strong>{inv?.nic_or_passport || '—'}</strong> • DOB: {inv?.dob || '—'}</div>
                    <div>Phone: <strong>{inv?.phone || '—'}</strong> • Email: {inv?.email || '—'}</div>
                    <div>Address: {inv?.residential_address || '—'}</div>
                    <div>Occupation: {inv?.occupation || '—'}</div>
                    <div>Nominee: {inv?.nominee_name || '—'} ({inv?.nominee_relationship || '—'} • {inv?.nominee_nic || '—'})</div>
                    <div>Bank: {inv?.bank_name || '—'} ({inv?.bank_branch || '—'}) • Acc: {inv?.bank_account_no || '—'}</div>
                  </div>
                  <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                    <div className="font-extrabold uppercase text-[#0D4A1F] text-[11px]">Deal Terms &amp; Lifecycle Status</div>
                    <div className="text-lg font-extrabold text-[#0D4A1F]">{formatLKR(inspectDeal.principal_amount)}</div>
                    <div>Plan: <strong>{planObj?.name || 'Custom'}</strong> • {inspectDeal.annual_interest_rate}% p.a.</div>
                    <div className="capitalize">Tenure: {inspectDeal.tenure_months} Months • Payout: {inspectDeal.payout_frequency.replace('_', ' ')}</div>
                    <div>Term: {inspectDeal.start_date} → {inspectDeal.maturity_date}</div>
                    <div>Branch: {br?.name || 'Head Office'} • Advisor: {bdo?.full_name || 'Direct'}</div>
                    <div className="pt-1">
                      Status:{' '}
                      <strong className={lc.isTerm ? 'text-rose-700' : lc.isHeld ? 'text-amber-700' : lc.isCompleted ? 'text-slate-700' : 'text-emerald-700'}>
                        {lc.isTerm ? 'TERMINATED' : lc.isHeld ? 'ON HOLD' : lc.isCompleted ? 'COMPLETED / SETTLED' : 'ACTIVE / ONGOING'}
                      </strong>
                    </div>
                  </div>
                </div>

                {holdRec && (
                  <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
                    <strong>Deal On Hold</strong> (by {holdRec.heldBy} on {holdRec.heldAt.slice(0, 10)}): {holdRec.reason}
                  </div>
                )}

                {termRec && (
                  <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-900 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <strong>Deal Terminated</strong> — Penalty {termRec.penaltyPct}% ({formatLKR(termRec.penaltyAmount)}) • Net Refundable: <strong>{formatLKR(termRec.netRefundable)}</strong>
                      <div>Reason: {termRec.reason}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        void exportTerminationSettlementPdf({
                          ...termRec,
                          investorName: inv?.full_name || 'Investor',
                          nicOrPassport: inv?.nic_or_passport || 'N/A',
                          amountInWords: numberToWordsLKR(termRec.netRefundable),
                        })
                      }
                      className="px-3 py-1.5 rounded-lg bg-rose-700 text-white font-bold cursor-pointer inline-flex items-center gap-1"
                    >
                      <Download className="w-3.5 h-3.5" /> Settlement PDF
                    </button>
                  </div>
                )}

                {/* SECTION A: CAPITAL RECEIVED FROM INVESTOR (INFLOW) */}
                <div className="p-4 rounded-xl border border-emerald-200 bg-emerald-50/40 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-xs font-extrabold uppercase text-[#0D4A1F]">
                        1. Capital Received From Investor (Inflow)
                      </div>
                      <div className="text-xs text-slate-600">
                        Paid: <strong>{formatLKR(lc.paySummary.totalCapitalPaid)}</strong> / {formatLKR(lc.paySummary.principal)} • Balance Due:{' '}
                        <strong className={lc.paySummary.balanceDue > 0 ? 'text-rose-600' : 'text-emerald-700'}>
                          {formatLKR(lc.paySummary.balanceDue)}
                        </strong>
                      </div>
                    </div>
                    {canRecordPay && !lc.paySummary.isFullyPaid && !lc.isTerm && !lc.isCompleted && (
                      <button
                        type="button"
                        onClick={() => openPaymentModal(inspectDeal, 'investment_capital')}
                        className="px-3 py-1.5 rounded-lg bg-[#0D4A1F] text-[#C4E344] text-xs font-bold cursor-pointer"
                      >
                        + Record Investment Payment
                      </button>
                    )}
                  </div>
                  {lc.paySummary.capitalPayments.length === 0 ? (
                    <p className="text-xs text-slate-400">No capital received payments recorded yet.</p>
                  ) : (
                    lc.paySummary.capitalPayments.map((rec) => {
                      const idx = recs.findIndex((x) => x.id === rec.id);
                      return (
                        <div key={rec.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs">
                          <div>
                            <div className="font-bold text-slate-900">{rec.receiptNo} — {formatLKR(rec.amount)}</div>
                            <div className="text-[11px] text-slate-500">
                              {rec.paidAt.slice(0, 10)} • Paid via <strong>{rec.paymentMethod}</strong>
                              {rec.referenceNo ? ` (Ref: ${rec.referenceNo})` : ''} • By {rec.receivedBy}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => downloadReceiptPdf(inspectDeal, rec, idx, recs)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-[#0D4A1F] font-bold text-[11px] cursor-pointer"
                          >
                            <Download className="w-3 h-3" /> Legal Receipt PDF
                          </button>
                        </div>
                      );
                    })
                  )}
                </div>

                {/* SECTION B: PAID OUT TO INVESTOR (BENEFITS & CAPITAL HANDOVER — OUTFLOW) */}
                <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-xs font-extrabold uppercase text-slate-800">
                        2. Benefits &amp; Capital Paid Out To Investor (Outflow)
                      </div>
                      <div className="text-xs text-slate-600">
                        Benefits Paid: <strong>{formatLKR(lc.totalBenefitsPaid)}</strong> • Remaining Due: <strong>{formatLKR(lc.totalBenefitsDue)}</strong> • Capital Handover: <strong>{formatLKR(lc.paySummary.totalHandedOver)}</strong>
                      </div>
                    </div>
                    {canRecordPay && !lc.allPayoutsSettled && !lc.handoverSettled && (
                      <button
                        type="button"
                        onClick={() => openPaymentModal(inspectDeal, 'capital_handover')}
                        className="px-3 py-1.5 rounded-lg bg-white border border-emerald-300 text-[#0D4A1F] text-xs font-bold cursor-pointer"
                      >
                        + Record Capital Handover
                      </button>
                    )}
                  </div>
                  {lc.dealPayouts.map((pay) => (
                    <div key={pay.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs">
                      <div>
                        <div className="font-bold text-slate-900">
                          Inst #{pay.installment_no} ({pay.payout_type.replace(/_/g, ' ')}) — {formatLKR(pay.amount)}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          Due: {pay.due_date} • Status: <strong className={pay.status === 'paid' ? 'text-emerald-700' : 'text-amber-700'}>{pay.status.toUpperCase()}</strong>
                          {pay.paid_at ? ` (${pay.paid_at.slice(0, 10)})` : ''}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          void exportBenefitPayoutReceiptPdf({
                            receiptNo: `RCP-${pay.id.slice(0, 8).toUpperCase()}`,
                            agreementNo: agrNo,
                            proposalNo: inspectDeal.proposal_no,
                            planName: planObj?.name || 'Cultivation Plan',
                            investorName: inv?.full_name || 'Investor',
                            nicOrPassport: inv?.nic_or_passport || 'N/A',
                            address: inv?.residential_address || 'N/A',
                            phone: inv?.phone || 'N/A',
                            installmentNo: pay.installment_no,
                            payoutType: pay.payout_type,
                            dueDate: pay.due_date,
                            paidAt: pay.paid_at,
                            status: pay.status,
                            bankReference: pay.bank_reference,
                            bankName: inv?.bank_name,
                            bankBranch: inv?.bank_branch,
                            bankAccountNo: inv?.bank_account_no,
                            grossAmount: Number(pay.amount),
                            netPaidAmount: Number(pay.amount),
                            businessAmount: Number(inspectDeal.principal_amount),
                            amountInWords: numberToWordsLKR(Number(pay.amount)),
                          })
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-[11px] cursor-pointer"
                      >
                        <Download className="w-3 h-3" /> Benefit Receipt
                      </button>
                    </div>
                  ))}
                  {lc.paySummary.handoverPayments.map((rec) => {
                    const idx = recs.findIndex((x) => x.id === rec.id);
                    return (
                      <div key={rec.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-white px-3 py-2 text-xs">
                        <div>
                          <div className="font-bold text-emerald-900">{rec.receiptNo} (Capital Handover) — {formatLKR(rec.amount)}</div>
                          <div className="text-[11px] text-slate-500">
                            {rec.paidAt.slice(0, 10)} • Paid via <strong>{rec.paymentMethod}</strong> • By {rec.receivedBy}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => downloadReceiptPdf(inspectDeal, rec, idx, recs)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-[#0D4A1F] font-bold text-[11px] cursor-pointer"
                        >
                          <Download className="w-3 h-3" /> Handover Receipt PDF
                        </button>
                      </div>
                    );
                  })}
                </div>

                {/* SIGNED & UPLOADED DOCUMENTS (VIEW + DIRECT DOWNLOAD) */}
                <div className="space-y-2">
                  <div className="text-xs font-extrabold uppercase text-[#0D4A1F]">
                    Signed &amp; Uploaded Deal Documents ({dealDocs.length})
                  </div>
                  {dealDocs.length === 0 ? (
                    <p className="text-xs text-slate-400">No signed/uploaded documents available yet.</p>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {dealDocs.map((d) => {
                        const cleanName = d.file_name.replace(
                          /^\[(ADMIN_SEALED_PROPOSAL|ADMIN_SEALED_AGREEMENT|ZM_RM_SIGNED_PROPOSAL|INVESTOR_SIGNED_PROPOSAL|INVESTOR_SIGNED_AGREEMENT|SIGNED_PROPOSAL|SIGNATURE_INVESTOR|SIGNATURE_BDO|SIGNATURE_MANAGER|DRIVING_LICENSE|SIGNATURE)\]\s*/i,
                          ''
                        );
                        return (
                          <div key={d.id} className="flex items-center justify-between gap-2 p-2.5 rounded-xl border border-slate-200 bg-slate-50 text-xs">
                            <div className="flex items-center gap-2 min-w-0">
                              <FileText className="w-4 h-4 text-[#0D4A1F] shrink-0" />
                              <span className="font-semibold text-slate-700 truncate" title={d.file_name}>
                                {d.file_name}
                              </span>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => void openPreview(d.b2_file_name, `${agrNo} — Document`, cleanName)}
                                className="p-1.5 rounded-lg bg-white border border-slate-200 hover:border-[#0D4A1F] text-[#0D4A1F] cursor-pointer"
                                title="View"
                              >
                                <Eye className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => void triggerSignedFileDownload(d.b2_file_name, cleanName)}
                                className="p-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 cursor-pointer"
                                title="Download"
                              >
                                <Download className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* ADMIN LIFECYCLE CONTROLS: ON HOLD / TERMINATE / DELETE */}
                {isAdminUser && (
                  <div className="pt-3 border-t border-slate-200 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-extrabold uppercase text-slate-500">Admin Deal Controls</span>
                      <div className="flex flex-wrap gap-2">
                        {!lc.isTerm && (
                          lc.isHeld ? (
                            <button
                              type="button"
                              disabled={actionBusy}
                              onClick={() => void handleToggleHold(inspectDeal, false)}
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-bold cursor-pointer"
                            >
                              <PlayCircle className="w-3.5 h-3.5" /> Resume Deal
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={actionBusy}
                              onClick={() => {
                                setShowTermBox(false);
                                setShowHoldBox((v) => !v);
                              }}
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-amber-100 hover:bg-amber-200 text-amber-900 text-xs font-bold cursor-pointer"
                            >
                              <PauseCircle className="w-3.5 h-3.5" /> Put On Hold
                            </button>
                          )
                        )}
                        {!lc.isTerm && (
                          <button
                            type="button"
                            disabled={actionBusy}
                            onClick={() => {
                              setShowHoldBox(false);
                              setShowTermBox((v) => !v);
                            }}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-rose-100 hover:bg-rose-200 text-rose-800 text-xs font-bold cursor-pointer"
                          >
                            <XCircle className="w-3.5 h-3.5" /> Terminate Deal
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={actionBusy}
                          onClick={() => void handleDeleteDeal(inspectDeal)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" /> Delete Deal
                        </button>
                      </div>
                    </div>

                    {showHoldBox && (
                      <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 space-y-2 text-xs">
                        <input
                          placeholder="Reason for placing this deal On Hold *"
                          value={holdReason}
                          onChange={(e) => setHoldReason(e.target.value)}
                          className="w-full rounded-lg border border-amber-200 bg-white px-3 py-1.5"
                        />
                        <div className="flex justify-end">
                          <button
                            type="button"
                            disabled={actionBusy}
                            onClick={() => void handleToggleHold(inspectDeal, true)}
                            className="px-3.5 py-1.5 rounded-lg bg-amber-600 text-white font-bold cursor-pointer"
                          >
                            Confirm Put On Hold
                          </button>
                        </div>
                      </div>
                    )}

                    {showTermBox && (
                      <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 space-y-2.5 text-xs">
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                          <label>
                            <span className="text-[10px] font-bold text-slate-600">Penalty %</span>
                            <input
                              type="number"
                              value={termPenaltyPct}
                              onChange={(e) => setTermPenaltyPct(Number(e.target.value))}
                              className="w-full rounded-lg border border-rose-200 bg-white px-2 py-1 font-bold"
                            />
                          </label>
                          <label>
                            <span className="text-[10px] font-bold text-slate-600">Admin Fee</span>
                            <input
                              type="number"
                              value={termAdminFee}
                              onChange={(e) => setTermAdminFee(Number(e.target.value))}
                              className="w-full rounded-lg border border-rose-200 bg-white px-2 py-1 font-bold"
                            />
                          </label>
                          <div className="p-1.5 rounded-lg bg-white border border-rose-100">
                            <div className="text-[10px] text-slate-500">Benefits Deducted</div>
                            <div className="font-bold text-rose-700">{formatLKR(termCalc.benefitsDeducted)}</div>
                          </div>
                          <div className="p-1.5 rounded-lg bg-[#0D4A1F] text-white">
                            <div className="text-[10px] text-emerald-200">Net Refundable</div>
                            <div className="font-extrabold text-[#C4E344]">{formatLKR(termCalc.netRefundable)}</div>
                          </div>
                        </div>
                        <textarea
                          rows={2}
                          placeholder="Termination reason & settlement note *"
                          value={termReason}
                          onChange={(e) => setTermReason(e.target.value)}
                          className="w-full rounded-lg border border-rose-200 bg-white px-3 py-1.5"
                        />
                        <div className="flex justify-end">
                          <button
                            type="button"
                            disabled={actionBusy || !termReason.trim()}
                            onClick={async () => {
                              setActionBusy(true);
                              try {
                                const res = await apiFetch('/api/proposals/action', {
                                  method: 'POST',
                                  headers: { 'Content-Type': 'application/json' },
                                  body: JSON.stringify({
                                    proposalId: inspectDeal.id,
                                    action: 'terminate',
                                    remarks: termReason,
                                    settlement: {
                                      agreementNo: agrNo,
                                      penaltyPct: termCalc.penaltyPct,
                                      penaltyAmount: termCalc.penaltyAmount,
                                      benefitsAlreadyPaid: termCalc.benefitsDeducted,
                                      commissionsDeducted: termCalc.commissionsDeducted,
                                      adminFeeLkr: termCalc.adminFee,
                                      netRefundable: termCalc.netRefundable,
                                    },
                                  }),
                                });
                                const json = await res.json();
                                if (!res.ok) throw new Error(json.error || 'Termination failed');
                                setTerminatedMap((prev) => ({ ...prev, [inspectDeal.id]: json.termRecord }));
                                setShowTermBox(false);
                                setTermReason('');
                                await refreshAll();
                                setFeedback(`Deal ${agrNo} terminated. Net Refundable: ${formatLKR(termCalc.netRefundable)}.`);
                              } catch (err) {
                                setFeedback(err instanceof Error ? err.message : 'Termination failed');
                              } finally {
                                setActionBusy(false);
                              }
                            }}
                            className="px-4 py-1.5 rounded-lg bg-rose-700 text-white font-bold disabled:opacity-50 cursor-pointer"
                          >
                            Confirm Terminate Deal
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      <ReceiptPreviewModal target={previewTarget} onClose={closePreview} />
    </div>
  );
}
