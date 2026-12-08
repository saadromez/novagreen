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
  PlusCircle,
  X,
} from 'lucide-react';
import {
  canPerform,
  formatLKR,
  matchesProposalQuery,
  summarizeProposalPayments,
  type InvestmentPaymentKind,
  type InvestmentPaymentRecord,
  type PaymentSettlementMethod,
  type Proposal,
  type TerminationSettlementRecord,
} from '@novagreen/shared';
import { useApp } from '@/components/AppProvider';
import { getSupabaseBrowser } from '@/lib/supabase';
import { loadAgreementNumberState } from '@/lib/agreementNumbering';
import { exportOfficialLegalReceiptPdf } from '@/lib/exports';
import { ReceiptPreviewModal, useReceiptPreview } from '@/components/ReceiptPreviewModal';

type DealFilterId = 'ongoing' | 'unpaid_partial' | 'fully_paid' | 'terminated' | 'matured' | 'all';

export function DealsView({ searchQuery }: { searchQuery: string }) {
  const {
    permissions,
    hierarchyScope,
    proposals,
    investors,
    investorDocuments,
    plans,
    users,
    branches,
    apiFetch,
  } = useApp();

  const [dealFilter, setDealFilter] = useState<DealFilterId>('ongoing');
  const [agreementMap, setAgreementMap] = useState<Record<string, string>>({});
  const [terminatedMap, setTerminatedMap] = useState<Record<string, TerminationSettlementRecord>>({});
  const [paymentsMap, setPaymentsMap] = useState<Record<string, InvestmentPaymentRecord[]>>({});
  const [feedback, setFeedback] = useState<string | null>(null);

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
  const [payBusy, setPayBusy] = useState(false);
  const [payError, setPayError] = useState<string | null>(null);

  // Deal Receipts & Sealed Docs Inspector Modal
  const [inspectDeal, setInspectDeal] = useState<Proposal | null>(null);
  const { previewTarget, openPreview, closePreview } = useReceiptPreview();

  const isAdminUser = canPerform(permissions, 'proposals', 'approve_admin');
  const canRecordPay = isAdminUser || canPerform(permissions, 'payouts', 'mark_paid');
  const todayIso = new Date().toISOString().slice(0, 10);

  useEffect(() => {
    loadAgreementNumberState(getSupabaseBrowser())
      .then((st) => {
        setAgreementMap(st.agreementMap);
        setTerminatedMap(st.terminatedMap);
        setPaymentsMap(st.paymentsMap || {});
      })
      .catch(() => {});
  }, [proposals.length]);

  const approvedDeals = useMemo(() => {
    return proposals
      .filter((p) => p.status === 'approved' && hierarchyScope.canSeeProposal(p))
      .sort((a, b) => (b.approved_at || b.created_at || '').localeCompare(a.approved_at || a.created_at || ''));
  }, [proposals, hierarchyScope]);

  const kpis = useMemo(() => {
    let ongoingCount = 0;
    let ongoingPrincipal = 0;
    let totalReceived = 0;
    let totalBalanceDue = 0;
    let closedCount = 0;
    let totalHandedOver = 0;

    for (const p of approvedDeals) {
      const isTerm = Boolean(terminatedMap[p.id]);
      const isMatured = !isTerm && p.maturity_date < todayIso;
      const sum = summarizeProposalPayments(Number(p.principal_amount), paymentsMap[p.id]);
      totalReceived += sum.totalCapitalPaid;
      totalHandedOver += sum.totalHandedOver;
      if (isTerm || isMatured) {
        closedCount++;
      } else {
        ongoingCount++;
        ongoingPrincipal += sum.principal;
        totalBalanceDue += sum.balanceDue;
      }
    }
    return { ongoingCount, ongoingPrincipal, totalReceived, totalBalanceDue, closedCount, totalHandedOver };
  }, [approvedDeals, terminatedMap, paymentsMap, todayIso]);

  const filteredDeals = useMemo(() => {
    return approvedDeals.filter((p) => {
      const isTerm = Boolean(terminatedMap[p.id]);
      const isMatured = !isTerm && p.maturity_date < todayIso;
      const isOngoing = !isTerm && !isMatured;
      const sum = summarizeProposalPayments(Number(p.principal_amount), paymentsMap[p.id]);

      if (dealFilter === 'ongoing' && !isOngoing) return false;
      if (dealFilter === 'unpaid_partial' && (!isOngoing || sum.isFullyPaid)) return false;
      if (dealFilter === 'fully_paid' && !sum.isFullyPaid) return false;
      if (dealFilter === 'terminated' && !isTerm) return false;
      if (dealFilter === 'matured' && !isMatured) return false;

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
  }, [approvedDeals, terminatedMap, paymentsMap, todayIso, dealFilter, searchQuery, investors, plans, agreementMap]);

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
    setPayDate(new Date().toISOString().slice(0, 10));
    setPayNotes('');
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
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to record payment');
      setPaymentsMap((prev) => ({
        ...prev,
        [payModal.proposal.id]: json.records || [],
      }));
      setFeedback(
        `${payModal.kind === 'capital_handover' ? 'Capital Handover' : 'Investment Payment'} recorded (${json.record.receiptNo}) & SMS sent to investor.`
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

  const downloadReceiptPdf = (proposal: Proposal, rec: InvestmentPaymentRecord, idx: number, allRecs: InvestmentPaymentRecord[]) => {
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

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900 flex items-center gap-2">
            <Briefcase className="w-6 h-6 text-[#0D4A1F]" />
            Approved Deals &amp; Investment Payments
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Track ongoing, unpaid/partial, fully paid, terminated, and matured deals — record received payments, capital handovers, trigger investor SMS, and print official legal receipts.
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

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="p-4 rounded-2xl bg-white border border-slate-200/80 shadow-2xs">
          <div className="text-[11px] font-bold uppercase text-slate-400">Ongoing / Active Deals</div>
          <div className="text-2xl font-extrabold text-[#0D4A1F] mt-1">{kpis.ongoingCount}</div>
          <div className="text-xs text-slate-500 mt-0.5">Contract Principal: {formatLKR(kpis.ongoingPrincipal)}</div>
        </div>
        <div className="p-4 rounded-2xl bg-white border border-slate-200/80 shadow-2xs">
          <div className="text-[11px] font-bold uppercase text-slate-400">Investment Capital Received</div>
          <div className="text-2xl font-extrabold text-emerald-700 mt-1">{formatLKR(kpis.totalReceived)}</div>
          <div className="text-xs text-slate-500 mt-0.5">Recorded across all approved deals</div>
        </div>
        <div className="p-4 rounded-2xl bg-white border border-slate-200/80 shadow-2xs">
          <div className="text-[11px] font-bold uppercase text-slate-400">Balance Due (Unpaid / Partial)</div>
          <div className={`text-2xl font-extrabold mt-1 ${kpis.totalBalanceDue > 0 ? 'text-rose-600' : 'text-emerald-700'}`}>
            {formatLKR(kpis.totalBalanceDue)}
          </div>
          <div className="text-xs text-slate-500 mt-0.5">Remaining capital to be collected</div>
        </div>
        <div className="p-4 rounded-2xl bg-white border border-slate-200/80 shadow-2xs">
          <div className="text-[11px] font-bold uppercase text-slate-400">Terminated / Matured Deals</div>
          <div className="text-2xl font-extrabold text-slate-800 mt-1">{kpis.closedCount}</div>
          <div className="text-xs text-slate-500 mt-0.5">Capital Handed Over: {formatLKR(kpis.totalHandedOver)}</div>
        </div>
      </div>

      {/* Filter Tabs */}
      <div className="flex flex-wrap items-center gap-2">
        {(
          [
            {
              id: 'ongoing',
              label: 'Ongoing / Active',
              count: approvedDeals.filter((p) => !terminatedMap[p.id] && p.maturity_date >= todayIso).length,
            },
            {
              id: 'unpaid_partial',
              label: 'Unpaid / Partial',
              count: approvedDeals.filter((p) => {
                if (terminatedMap[p.id] || p.maturity_date < todayIso) return false;
                return !summarizeProposalPayments(Number(p.principal_amount), paymentsMap[p.id]).isFullyPaid;
              }).length,
            },
            {
              id: 'fully_paid',
              label: 'Fully Paid',
              count: approvedDeals.filter(
                (p) => summarizeProposalPayments(Number(p.principal_amount), paymentsMap[p.id]).isFullyPaid
              ).length,
            },
            {
              id: 'terminated',
              label: 'Terminated',
              count: approvedDeals.filter((p) => Boolean(terminatedMap[p.id])).length,
            },
            {
              id: 'matured',
              label: 'Matured / Old',
              count: approvedDeals.filter((p) => !terminatedMap[p.id] && p.maturity_date < todayIso).length,
            },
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
              <th className="py-3 px-4">Agreement / Deal</th>
              <th className="py-3 px-4">Investor</th>
              <th className="py-3 px-4">Branch / BDO</th>
              <th className="py-3 px-4">Principal &amp; Capital Received</th>
              <th className="py-3 px-4">How Paid</th>
              <th className="py-3 px-4">Lifecycle</th>
              <th className="py-3 px-4 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filteredDeals.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-10 text-center text-xs text-slate-400">
                  No deals match this filter.
                </td>
              </tr>
            ) : (
              filteredDeals.map((p) => {
                const inv = investors.find((i) => i.id === p.investor_id);
                const br = branches.find((b) => b.id === p.branch_id);
                const bdo = users.find((u) => u.id === p.bdo_id);
                const agrNo = agreementMap[p.id] || p.proposal_no.replace('PROP', 'NGZ');
                const isTerm = Boolean(terminatedMap[p.id]);
                const isMatured = !isTerm && p.maturity_date < todayIso;
                const recs = paymentsMap[p.id] || [];
                const sum = summarizeProposalPayments(Number(p.principal_amount), recs);
                const pct =
                  sum.principal > 0 ? Math.min(100, Math.round((sum.totalCapitalPaid / sum.principal) * 100)) : 0;
                const methodsUsed = Array.from(new Set(sum.capitalPayments.map((r) => r.paymentMethod)));

                return (
                  <tr key={p.id} className="hover:bg-slate-50/70">
                    <td className="py-3.5 px-4">
                      <div className="font-bold text-[#0D4A1F] font-mono text-xs">{agrNo}</div>
                      <div className="text-[11px] text-slate-500">{p.proposal_no}</div>
                      <div className="text-[10px] text-slate-400">
                        {p.start_date} → {p.maturity_date}
                      </div>
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="font-semibold text-slate-900">{inv?.full_name || 'Investor'}</div>
                      <div className="text-xs text-slate-400">{inv?.nic_or_passport} • {inv?.phone}</div>
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="text-slate-800">{br?.name || 'Head Office'}</div>
                      <div className="text-xs text-slate-400">BDO: {bdo?.full_name || 'Direct'}</div>
                    </td>
                    <td className="py-3.5 px-4 min-w-[200px]">
                      <div className="font-bold text-slate-900">{formatLKR(p.principal_amount)}</div>
                      <div className="w-full h-1.5 rounded-full bg-slate-100 mt-1 overflow-hidden">
                        <div
                          className={`h-full ${sum.isFullyPaid ? 'bg-emerald-600' : 'bg-amber-500'}`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <div className="text-[11px] mt-1 font-semibold">
                        {sum.isFullyPaid ? (
                          <span className="text-emerald-700 inline-flex items-center gap-1">
                            <CheckCircle2 className="w-3 h-3" /> Paid 100% ({sum.capitalPayments.length} receipt{sum.capitalPayments.length === 1 ? '' : 's'})
                          </span>
                        ) : sum.totalCapitalPaid > 0 ? (
                          <span className="text-amber-700">
                            Paid {formatLKR(sum.totalCapitalPaid)} ({pct}%) • Due {formatLKR(sum.balanceDue)}
                          </span>
                        ) : (
                          <span className="text-rose-600 inline-flex items-center gap-1">
                            <Clock className="w-3 h-3" /> Unpaid — Due {formatLKR(sum.balanceDue)}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-3.5 px-4">
                      {methodsUsed.length > 0 ? (
                        <div className="flex flex-wrap gap-1">
                          {methodsUsed.map((m) => (
                            <span
                              key={m}
                              className="px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-900 text-[10.5px] font-bold"
                            >
                              {m}
                            </span>
                          ))}
                        </div>
                      ) : (
                        <span className="text-xs text-slate-400">Not paid yet</span>
                      )}
                      {sum.totalHandedOver > 0 && (
                        <div className="text-[10.5px] font-bold text-[#0D4A1F] mt-1">
                          Handed Over: {formatLKR(sum.totalHandedOver)}
                        </div>
                      )}
                    </td>
                    <td className="py-3.5 px-4">
                      {isTerm ? (
                        <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-rose-100 text-rose-800">
                          Terminated
                        </span>
                      ) : isMatured ? (
                        <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-slate-200 text-slate-700">
                          Matured / Old
                        </span>
                      ) : (
                        <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800">
                          Ongoing
                        </span>
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      <div className="inline-flex flex-wrap justify-end gap-1.5">
                        {canRecordPay && (
                          <>
                            <button
                              type="button"
                              onClick={() => openPaymentModal(p, 'investment_capital')}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#0D4A1F] hover:bg-[#083615] text-[#C4E344] text-[11px] font-bold cursor-pointer"
                            >
                              <PlusCircle className="w-3.5 h-3.5" /> Record Payment
                            </button>
                            <button
                              type="button"
                              onClick={() => openPaymentModal(p, 'capital_handover')}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-[#0D4A1F] text-[11px] font-bold cursor-pointer"
                            >
                              <HandCoins className="w-3.5 h-3.5" /> Handover
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => setInspectDeal(p)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" /> Receipts ({recs.length})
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
                    {isHandover ? 'Record Capital Handover' : 'Record Investment Payment (Full / Partial)'}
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
                    {payBusy ? 'Saving & Sending SMS...' : 'Save Payment & Trigger SMS'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        );
      })()}

      {/* DEAL RECEIPTS & SEALED DOCUMENTS MODAL */}
      {inspectDeal && (() => {
        const inv = investors.find((i) => i.id === inspectDeal.investor_id);
        const agrNo = agreementMap[inspectDeal.id] || inspectDeal.proposal_no.replace('PROP', 'NGZ');
        const recs = paymentsMap[inspectDeal.id] || [];
        const sum = summarizeProposalPayments(Number(inspectDeal.principal_amount), recs);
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

        return (
          <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
            <div className="bg-white rounded-2xl max-w-2xl w-full max-h-[88vh] overflow-y-auto shadow-2xl border border-slate-200">
              <div className="px-5 py-4 bg-[#0D4A1F] text-white flex items-center justify-between">
                <div>
                  <h2 className="text-base font-bold">{agrNo} — Receipts &amp; Deal Ledger</h2>
                  <p className="text-xs text-[#C4E344]">
                    {inv?.full_name} ({inv?.nic_or_passport}) • {inspectDeal.proposal_no}
                  </p>
                </div>
                <button type="button" onClick={() => setInspectDeal(null)} className="text-white/70 hover:text-white cursor-pointer">
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="p-5 space-y-4">
                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div>
                    <div className="text-slate-500">Contract Principal</div>
                    <div className="font-extrabold text-slate-900">{formatLKR(sum.principal)}</div>
                  </div>
                  <div>
                    <div className="text-slate-500">Total Paid</div>
                    <div className="font-extrabold text-emerald-700">{formatLKR(sum.totalCapitalPaid)}</div>
                  </div>
                  <div>
                    <div className="text-slate-500">Balance Due</div>
                    <div className={`font-extrabold ${sum.balanceDue > 0 ? 'text-rose-600' : 'text-emerald-700'}`}>
                      {formatLKR(sum.balanceDue)}
                    </div>
                  </div>
                  {canRecordPay && (
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        onClick={() => openPaymentModal(inspectDeal, 'investment_capital')}
                        className="px-3 py-1.5 rounded-lg bg-[#0D4A1F] text-[#C4E344] font-bold cursor-pointer"
                      >
                        + Record Payment
                      </button>
                      <button
                        type="button"
                        onClick={() => openPaymentModal(inspectDeal, 'capital_handover')}
                        className="px-3 py-1.5 rounded-lg bg-white border border-emerald-300 text-[#0D4A1F] font-bold cursor-pointer"
                      >
                        + Handover
                      </button>
                    </div>
                  )}
                </div>

                {/* Payment & Handover Receipts List */}
                <div className="space-y-2">
                  <div className="text-xs font-extrabold uppercase text-[#0D4A1F]">
                    Recorded Payments &amp; Handover Receipts ({recs.length})
                  </div>
                  {recs.length === 0 ? (
                    <p className="text-xs text-slate-400 py-2">
                      No investment capital payments recorded yet. Click <strong>+ Record Payment</strong> to record a full, half, or partial payment and generate a legal receipt.
                    </p>
                  ) : (
                    recs.map((rec, idx) => (
                      <div
                        key={rec.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs"
                      >
                        <div>
                          <div className="font-bold text-slate-900">
                            {rec.receiptNo} •{' '}
                            <span className={rec.paymentKind === 'capital_handover' ? 'text-emerald-800' : 'text-[#0D4A1F]'}>
                              {rec.paymentKind === 'capital_handover' ? 'Capital Handover' : 'Investment Payment'}
                            </span>{' '}
                            — {formatLKR(rec.amount)}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {rec.paidAt.slice(0, 10)} • Paid via <strong>{rec.paymentMethod}</strong>
                            {rec.referenceNo ? ` (Ref: ${rec.referenceNo})` : ''} • Checked by {rec.receivedBy}
                            {rec.notes ? ` • ${rec.notes}` : ''}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => downloadReceiptPdf(inspectDeal, rec, idx, recs)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-[#0D4A1F] font-bold text-[11px] cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" /> Legal Receipt PDF
                        </button>
                      </div>
                    ))
                  )}
                </div>

                {/* Sealed Documents */}
                <div className="space-y-2 pt-2 border-t border-slate-100">
                  <div className="text-xs font-extrabold uppercase text-[#0D4A1F]">
                    Sealed Legal Copies &amp; KYC Vault ({dealDocs.length})
                  </div>
                  {dealDocs.length === 0 ? (
                    <p className="text-xs text-slate-400">No sealed documents available yet.</p>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {dealDocs.map((d) => (
                        <button
                          key={d.id}
                          type="button"
                          onClick={() => void openPreview(d.b2_file_name, `${agrNo} — Document`, d.file_name)}
                          className="flex items-center justify-between gap-2 p-2.5 rounded-xl border border-slate-200 hover:border-[#0D4A1F] bg-slate-50 text-left text-xs cursor-pointer"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <FileText className="w-4 h-4 text-[#0D4A1F] shrink-0" />
                            <span className="font-semibold text-slate-700 truncate">{d.file_name}</span>
                          </div>
                          <Eye className="w-3.5 h-3.5 text-[#0D4A1F] shrink-0" />
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      <ReceiptPreviewModal target={previewTarget} onClose={closePreview} />
    </div>
  );
}
