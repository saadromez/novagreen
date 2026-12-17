'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Download,
  FileText,
  Percent,
  CalendarClock,
  Upload,
  Eye,
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  Users,
  ListFilter,
  Trash2,
} from 'lucide-react';
import {
  canPerform,
  formatLKR,
  matchesInvestorQuery,
  matchesProposalQuery,
  resolveProposalSmsPref,
  type ProposalSmsPrefValue,
  numberToWordsLKR,
  ROLE_LABELS,
  type InvestorPayout,
} from '@novagreen/shared';
import { useApp } from '@/components/AppProvider';
import { getSupabaseBrowser } from '@/lib/supabase';
import { loadAgreementNumberState } from '@/lib/agreementNumbering';
import { exportBenefitPayoutReceiptPdf, exportBrandedPdf, exportMultiSheetExcel } from '@/lib/exports';
import { optimizeUploadFileToWebp } from '@/lib/imageWebp';
import { executeAdminDelete } from '@/lib/adminDelete';
import { ReceiptPreviewModal, useReceiptPreview } from '@/components/ReceiptPreviewModal';
import { InfoTip } from '@/components/InfoTip';

const PAGE_SIZE = 25;

export function PayoutsCommissionsView({ searchQuery }: { searchQuery: string }) {
  const {
    currentUser,
    permissions,
    hierarchyScope,
    payouts,
    commissions,
    investors,
    investorDocuments,
    proposals,
    users,
    plans,
    refreshAll,
    apiFetch,
  } = useApp();

  const [tab, setTab] = useState<'payouts' | 'commissions' | 'rates'>('payouts');
  const [calendarViewMode, setCalendarViewMode] = useState<'calendar' | 'by_investor' | 'queue'>('calendar');
  const todayStr = new Date().toISOString().slice(0, 10);
  const [calMonth, setCalMonth] = useState<string>(todayStr.slice(0, 7));
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [queueScope, setQueueScope] = useState<'action_due' | 'overdue' | 'scheduled' | 'paid' | 'all'>('action_due');
  const [expandedProposalIds, setExpandedProposalIds] = useState<Record<string, boolean>>({});
  const [queuePage, setQueuePage] = useState(1);
  const [investorPage, setInvestorPage] = useState(1);

  const [bankRefInput, setBankRefInput] = useState<Record<string, string>>({});
  const [slipFileInput, setSlipFileInput] = useState<Record<string, File | null>>({});
  const [payingId, setPayingId] = useState<string | null>(null);
  const { previewTarget, openPreview, closePreview } = useReceiptPreview();
  const [agreementMap, setAgreementMap] = useState<Record<string, string>>({});
  const [smsPrefsMap, setSmsPrefsMap] = useState<Record<string, ProposalSmsPrefValue>>({});
  const [payoutSendSmsOverride, setPayoutSendSmsOverride] = useState<Record<string, boolean>>({});

  useEffect(() => {
    loadAgreementNumberState(getSupabaseBrowser())
      .then((st) => {
        setAgreementMap(st.agreementMap);
        setSmsPrefsMap(st.smsPrefsMap || {});
      })
      .catch(() => {});
  }, [payouts.length]);

  const handleDownloadBenefitReceipt = async (payoutId: string) => {
    const pay = payouts.find((p) => p.id === payoutId);
    if (!pay) return;
    const inv = investors.find((i) => i.id === pay.investor_id);
    const prop = proposals.find((p) => p.id === pay.proposal_id);
    const planObj = plans.find((pl) => pl.id === prop?.plan_id);
    const agreementNo =
      (prop && agreementMap[prop.id]) ||
      (prop ? `NGZ${prop.start_date.slice(2, 4)}-${prop.proposal_no.replace(/\D/g, '').slice(-4) || '0101'}` : 'NGZ-AGR');
    const receiptNo = `NGZ-RCP-${new Date().getFullYear()}-${String(pay.installment_no).padStart(2, '0')}-${pay.id.slice(0, 5).toUpperCase()}`;
    const amt = Number(pay.amount || 0);
    const propBalanceDue = payouts
      .filter((p) => p.proposal_id === pay.proposal_id && p.status !== 'paid')
      .reduce((s, p) => s + Number(p.amount || 0), 0);

    await exportBenefitPayoutReceiptPdf({
      receiptNo,
      agreementNo,
      proposalNo: prop?.proposal_no || '—',
      planName: planObj?.name || 'Short term crop cultivation',
      investorName: inv?.full_name || 'Valued Investor',
      investorCode: inv?.investor_code,
      nicOrPassport: inv?.nic_or_passport || '—',
      address: inv?.residential_address,
      phone: inv?.phone,
      installmentNo: pay.installment_no,
      payoutType: pay.payout_type,
      dueDate: pay.due_date,
      paidAt: pay.paid_at,
      status: pay.status,
      bankReference: pay.bank_reference,
      bankName: inv?.bank_name,
      bankBranch: inv?.bank_branch,
      bankAccountNo: inv?.bank_account_no,
      grossAmount: amt,
      whtDeducted: 0,
      netPaidAmount: amt,
      businessAmount: prop ? Number(prop.principal_amount || 0) : undefined,
      balanceDue: propBalanceDue,
      paymentMethod: pay.bank_reference ? 'Bank Transfer' : 'Cash',
      amountInWords: numberToWordsLKR(amt),
      issuedBy: currentUser?.full_name || 'Nova Green Zest Treasury',
    });
  };

  const scopedProposals = useMemo(
    () => proposals.filter((p) => hierarchyScope.canSeeProposal(p)),
    [proposals, hierarchyScope]
  );

  const scopedPropIds = useMemo(
    () => new Set(scopedProposals.map((p) => p.id)),
    [scopedProposals]
  );

  const scopedInvIds = useMemo(
    () => new Set(investors.filter((inv) => hierarchyScope.canSeeInvestor(inv, scopedProposals)).map((i) => i.id)),
    [investors, hierarchyScope, scopedProposals]
  );

  const visiblePayouts = useMemo(() => {
    return payouts
      .filter((pay) => {
        if (!hierarchyScope.canSeePayout(pay, scopedPropIds, scopedInvIds)) return false;
        if (!searchQuery) return true;
        const inv = investors.find((i) => i.id === pay.investor_id);
        const prop = scopedProposals.find((p) => p.id === pay.proposal_id);
        const q = searchQuery.toLowerCase();
        if (pay.due_date.includes(q) || (pay.bank_reference || '').toLowerCase().includes(q)) return true;
        if (prop && matchesProposalQuery(prop, searchQuery, { investor: inv, agreementMap })) return true;
        if (inv && matchesInvestorQuery(inv, searchQuery)) return true;
        return false;
      })
      .sort((a, b) => a.due_date.localeCompare(b.due_date) || a.installment_no - b.installment_no);
  }, [payouts, hierarchyScope, scopedPropIds, scopedInvIds, investors, scopedProposals, searchQuery, agreementMap]);

  const payoutKpis = useMemo(() => {
    const curYm = todayStr.slice(0, 7);
    const overdueList = visiblePayouts.filter((p) => p.status !== 'paid' && p.due_date <= todayStr);
    const monthList = visiblePayouts.filter((p) => p.status !== 'paid' && p.due_date.startsWith(curYm));
    const scheduledList = visiblePayouts.filter((p) => p.status !== 'paid');
    const paidList = visiblePayouts.filter((p) => p.status === 'paid');
    const sum = (arr: InvestorPayout[]) => arr.reduce((s, p) => s + Number(p.amount || 0), 0);
    return {
      overdueCount: overdueList.length,
      overdueTotal: sum(overdueList),
      monthCount: monthList.length,
      monthTotal: sum(monthList),
      scheduledCount: scheduledList.length,
      scheduledTotal: sum(scheduledList),
      paidCount: paidList.length,
      paidTotal: sum(paidList),
    };
  }, [visiblePayouts, todayStr]);

  const calendarGridData = useMemo(() => {
    const [yrStr, moStr] = calMonth.split('-');
    const year = Number(yrStr) || new Date().getFullYear();
    const monthIdx = (Number(moStr) || 1) - 1;
    const firstDay = new Date(year, monthIdx, 1);
    const daysInMonth = new Date(year, monthIdx + 1, 0).getDate();
    const startWeekday = firstDay.getDay();

    const monthPayouts = visiblePayouts.filter((p) => p.due_date.startsWith(calMonth));
    const byDate: Record<string, InvestorPayout[]> = {};
    for (const p of monthPayouts) {
      if (!byDate[p.due_date]) byDate[p.due_date] = [];
      byDate[p.due_date].push(p);
    }

    const cells: Array<{ dateStr: string | null; dayNum: number | null; items: InvestorPayout[] }> = [];
    for (let i = 0; i < startWeekday; i++) cells.push({ dateStr: null, dayNum: null, items: [] });
    for (let d = 1; d <= daysInMonth; d++) {
      const dateStr = `${calMonth}-${String(d).padStart(2, '0')}`;
      cells.push({ dateStr, dayNum: d, items: byDate[dateStr] || [] });
    }
    return { year, monthIdx, monthPayouts, cells, byDate };
  }, [calMonth, visiblePayouts]);

  const investorGroups = useMemo(() => {
    const map = new Map<
      string,
      {
        proposalId: string;
        proposalNo: string;
        agreementNo: string;
        investorName: string;
        nic: string;
        bankText: string;
        principal: number;
        items: InvestorPayout[];
        paidCount: number;
        paidTotal: number;
        leftTotal: number;
        nextDue?: InvestorPayout;
      }
    >();

    for (const pay of visiblePayouts) {
      const prop = proposals.find((p) => p.id === pay.proposal_id);
      const inv = investors.find((i) => i.id === pay.investor_id);
      const key = pay.proposal_id || pay.investor_id;
      if (!map.has(key)) {
        map.set(key, {
          proposalId: pay.proposal_id,
          proposalNo: prop?.proposal_no || '—',
          agreementNo: (prop && agreementMap[prop.id]) || '',
          investorName: inv?.full_name || 'Investor',
          nic: inv?.nic_or_passport || '—',
          bankText: inv?.bank_name ? `${inv.bank_name} (${inv.bank_account_no || 'No Acc'})` : 'Bank N/A',
          principal: Number(prop?.principal_amount || 0),
          items: [],
          paidCount: 0,
          paidTotal: 0,
          leftTotal: 0,
        });
      }
      const grp = map.get(key)!;
      grp.items.push(pay);
      if (pay.status === 'paid') {
        grp.paidCount += 1;
        grp.paidTotal += Number(pay.amount || 0);
      } else {
        grp.leftTotal += Number(pay.amount || 0);
        if (!grp.nextDue || pay.due_date < grp.nextDue.due_date) {
          grp.nextDue = pay;
        }
      }
    }

    return Array.from(map.values()).sort((a, b) =>
      (a.nextDue?.due_date || '9999-12-31').localeCompare(b.nextDue?.due_date || '9999-12-31')
    );
  }, [visiblePayouts, proposals, investors, agreementMap]);

  const scopedQueuePayouts = useMemo(() => {
    const plus30 = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
    return visiblePayouts.filter((p) => {
      if (queueScope === 'overdue') return p.status !== 'paid' && p.due_date <= todayStr;
      if (queueScope === 'action_due') return p.status !== 'paid' && p.due_date <= plus30;
      if (queueScope === 'scheduled') return p.status !== 'paid';
      if (queueScope === 'paid') return p.status === 'paid';
      return true;
    });
  }, [visiblePayouts, queueScope, todayStr]);

  const visibleCommissions = useMemo(() => {
    const canAll = hierarchyScope.hasGlobalScope || canPerform(permissions, 'commissions', 'view_all');
    const canTeam = canPerform(permissions, 'commissions', 'view_team');
    return commissions.filter((c) => {
      if (!canAll && !hierarchyScope.canSeeCommission(c)) return false;
      if (!canAll && !canTeam && currentUser && c.staff_id !== currentUser.id) return false;
      if (!searchQuery) return true;
      const staff = users.find((u) => u.id === c.staff_id);
      return staff?.full_name.toLowerCase().includes(searchQuery.toLowerCase());
    });
  }, [commissions, hierarchyScope, permissions, currentUser, users, searchQuery]);

  const handleMarkPayoutPaid = async (payoutId: string) => {
    const payout = payouts.find((p) => p.id === payoutId);
    const inv = payout ? investors.find((i) => i.id === payout.investor_id) : undefined;
    const ref = bankRefInput[payoutId] || `SLIPS-${Date.now().toString().slice(-6)}`;
    const slipFile = slipFileInput[payoutId];
    setPayingId(payoutId);

    try {
      const sb = getSupabaseBrowser();
      if (slipFile && payout) {
        const preparedFile = await optimizeUploadFileToWebp(slipFile);
        const fd = new FormData();
        fd.append('file', preparedFile);
        fd.append('category', 'payout');
        fd.append('entityId', payout.investor_id);
        fd.append('docType', 'receipt');
        const upRes = await apiFetch('/api/storage/upload', { method: 'POST', body: fd });
        const upJson = await upRes.json();
        if (!upRes.ok) {
          throw new Error(upJson.error || 'Could not save attached bank slip');
        }
        await sb.from('investor_documents').insert({
          investor_id: payout.investor_id,
          proposal_id: payout.proposal_id,
          doc_type: 'other',
          file_name: `[PAYOUT_RECEIPT:${payout.id}] ${upJson.originalName}`,
          b2_file_id: upJson.fileId,
          b2_file_name: upJson.fileName,
          b2_bucket: upJson.bucketName,
          mime_type: upJson.mimeType,
          file_size: upJson.contentLength,
          uploaded_by: currentUser?.id || null,
        });
      }

      const { error } = await sb
        .from('investor_payouts')
        .update({
          status: 'paid',
          paid_at: new Date().toISOString(),
          paid_by: currentUser?.id,
          bank_reference: ref,
        })
        .eq('id', payoutId);
      if (error) throw new Error(error.message);

      const shouldSendSms = payout
        ? payoutSendSmsOverride[payoutId] ?? resolveProposalSmsPref(smsPrefsMap[payout.proposal_id], 'onPayouts')
        : false;
      if (shouldSendSms && payout && inv?.phone) {
        apiFetch('/api/sms/send', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            triggerEvent: 'benefit_paid',
            templateId: 'customer_benefit',
            recipients: [{ phone: inv.phone, name: inv.full_name }],
            vars: {
              fullName: inv.full_name,
              amount: payout.amount,
              accountNo: inv.bank_account_no,
            },
            entityId: payoutId,
            isAutoTrigger: true,
          }),
        }).catch(() => {});
      }

      setSlipFileInput((prev) => ({ ...prev, [payoutId]: null }));
      await refreshAll();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Unable to settle payment');
    } finally {
      setPayingId(null);
    }
  };

  const handleViewSlip = async (b2FileName: string, title: string, subtitle?: string) => {
    await openPreview(b2FileName, title, subtitle);
  };

  const handleMarkCommissionPaid = async (commissionId: string) => {
    const ref = bankRefInput[commissionId] || `COM-${Date.now().toString().slice(-6)}`;
    const sb = getSupabaseBrowser();
    await sb
      .from('commissions')
      .update({
        status: 'paid',
        paid_at: new Date().toISOString(),
        paid_by: currentUser?.id,
        payment_reference: ref,
      })
      .eq('id', commissionId);
    await refreshAll();
  };

  const handleUpdatePlanRates = async (
    planId: string,
    rates: { bdo: number; bm: number; rm: number; zm: number }
  ) => {
    const sb = getSupabaseBrowser();
    await sb
      .from('investment_plans')
      .update({
        bdo_commission_pct: rates.bdo,
        bm_commission_pct: rates.bm,
        rm_commission_pct: rates.rm,
        zm_commission_pct: rates.zm,
      })
      .eq('id', planId);
    await refreshAll();
  };

  const canDeletePlans =
    currentUser?.role === 'super_admin' || canPerform(permissions, 'admin', 'manage_plans');

  const handleDeletePlan = async (planId: string, planName: string) => {
    const res = await executeAdminDelete(apiFetch, {
      entityType: 'plan',
      id: planId,
      label: `Investment Plan "${planName}"`,
      warning: 'Existing proposals under this plan will remain intact as Custom Mutually Agreed terms.',
    });
    if (res.error) {
      window.alert(res.error);
      return;
    }
    if (res.deleted) {
      await refreshAll();
    }
  };

  const handleExport = (mode: 'excel' | 'pdf') => {
    if (tab === 'payouts') {
      const rows = visiblePayouts.map((p) => {
        const inv = investors.find((i) => i.id === p.investor_id);
        const prop = proposals.find((pr) => pr.id === p.proposal_id);
        return {
          ProposalNo: prop?.proposal_no || '',
          Investor: inv?.full_name || '',
          Installment: p.installment_no,
          Type: p.payout_type,
          DueDate: p.due_date,
          AmountLKR: Number(p.amount),
          Status: p.status,
          BankRef: p.bank_reference || '',
        };
      });
      if (mode === 'excel') {
        exportMultiSheetExcel([{ sheetName: 'Investor_Payouts', rows }], 'NovaGreen_Investor_Payout_Calendar.xlsx');
      } else {
        exportBrandedPdf({
          title: 'Investor Interest & Maturity Payout Schedule',
          columns: ['Proposal', 'Investor', 'Inst #', 'Type', 'Due Date', 'Amount (Rs.)', 'Status', 'Bank Ref'],
          rows: rows.map((r) => [
            r.ProposalNo,
            r.Investor,
            r.Installment,
            r.Type,
            r.DueDate,
            formatLKR(r.AmountLKR),
            r.Status,
            r.BankRef,
          ]),
          filename: 'NovaGreen_Investor_Payout_Calendar.pdf',
        });
      }
    } else {
      const rows = visibleCommissions.map((c) => {
        const st = users.find((u) => u.id === c.staff_id);
        const prop = proposals.find((pr) => pr.id === c.proposal_id);
        return {
          ProposalNo: prop?.proposal_no || '',
          StaffName: st?.full_name || '',
          Role: c.staff_role,
          Tier: c.tier_label,
          BaseCapital: Number(c.base_amount),
          RatePct: `${c.rate_pct}%`,
          CommissionLKR: Number(c.commission_amount),
          Status: c.status,
          Reference: c.payment_reference || '',
        };
      });
      if (mode === 'excel') {
        exportMultiSheetExcel([{ sheetName: 'Commission_Payroll', rows }], 'NovaGreen_Commission_Payroll.xlsx');
      } else {
        exportBrandedPdf({
          title: 'Multi-Tier Staff Commission Payroll Ledger',
          columns: ['Proposal', 'Staff Member', 'Role', 'Base Capital', 'Rate', 'Commission (Rs.)', 'Status'],
          rows: rows.map((r) => [
            r.ProposalNo,
            r.StaffName,
            r.Role,
            formatLKR(r.BaseCapital),
            r.RatePct,
            formatLKR(r.CommissionLKR),
            r.Status,
          ]),
          filename: 'NovaGreen_Commission_Payroll.pdf',
        });
      }
    }
  };

  const shiftCalMonth = (delta: number) => {
    const [yrStr, moStr] = calMonth.split('-');
    const d = new Date(Number(yrStr), (Number(moStr) || 1) - 1 + delta, 1);
    const nextYm = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    setCalMonth(nextYm);
    setSelectedDay(null);
  };

  const renderPayoutTable = (items: InvestorPayout[], emptyMessage: string) => {
    if (items.length === 0) {
      return (
        <div className="p-8 text-center text-xs text-slate-400">
          {emptyMessage}
        </div>
      );
    }

    return (
      <div className="overflow-x-auto">
        <table className="w-full text-sm text-left">
          <thead>
            <tr className="text-[11px] uppercase text-slate-400 border-b border-slate-100 bg-slate-50/70">
              <th className="py-2.5 px-4">Investor / Proposal</th>
              <th className="py-2.5 px-3">Inst #</th>
              <th className="py-2.5 px-3">Due Date</th>
              <th className="py-2.5 px-3">Amount</th>
              <th className="py-2.5 px-3">Status</th>
              <th className="py-2.5 px-4 text-right">Disbursement &amp; Receipt</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {items.map((pay) => {
              const inv = investors.find((i) => i.id === pay.investor_id);
              const prop = proposals.find((p) => p.id === pay.proposal_id);
              const slipDoc = investorDocuments.find((d) =>
                d.file_name.startsWith(`[PAYOUT_RECEIPT:${pay.id}]`)
              );
              const stagedSlip = slipFileInput[pay.id];
              const isPaying = payingId === pay.id;
              const isOverdue = pay.status !== 'paid' && pay.due_date < todayStr;

              return (
                <tr key={pay.id} className="hover:bg-[#F8FAFC]/70">
                  <td className="py-2.5 px-4">
                    <div className="font-semibold text-slate-900">{inv?.full_name || 'Investor'}</div>
                    <div className="text-[11px] text-slate-400">
                      {prop?.proposal_no} {inv?.bank_name ? `• ${inv.bank_name} ${inv.bank_account_no || ''}` : ''}
                    </div>
                  </td>
                  <td className="py-2.5 px-3 text-xs capitalize text-slate-700">
                    #{pay.installment_no} ({pay.payout_type.replace(/_/g, ' ')})
                  </td>
                  <td className="py-2.5 px-3 text-xs font-medium text-slate-700">
                    {pay.due_date}
                    {isOverdue && (
                      <span className="ml-1.5 px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 text-[10px] font-bold">
                        OVERDUE
                      </span>
                    )}
                  </td>
                  <td className="py-2.5 px-3 font-bold text-[#0D4A1F]">{formatLKR(pay.amount)}</td>
                  <td className="py-2.5 px-3">
                    <span
                      className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                        pay.status === 'paid'
                          ? 'bg-lime-100 text-lime-800'
                          : isOverdue || pay.status === 'overdue'
                          ? 'bg-rose-100 text-rose-700'
                          : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {pay.status}
                    </span>
                    {pay.bank_reference && (
                      <div className="text-[10px] text-slate-400 mt-0.5">Ref: {pay.bank_reference}</div>
                    )}
                  </td>
                  <td className="py-2.5 px-4 text-right">
                    <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                      {canPerform(permissions, 'payouts', 'mark_paid') && pay.status !== 'paid' && (
                        <>
                          <input
                            placeholder="Bank Ref #"
                            value={bankRefInput[pay.id] || ''}
                            onChange={(e) => setBankRefInput({ ...bankRefInput, [pay.id]: e.target.value })}
                            className="w-24 rounded-lg border border-slate-200 px-2 py-1 text-xs"
                          />
                          <label
                            title="Attach bank slip or receipt photo (auto WebP)"
                            className="cursor-pointer inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-dashed border-slate-300 bg-slate-50 hover:border-[#0D4A1F] text-[11px] font-semibold text-slate-700 max-w-[110px]"
                          >
                            <Upload className="w-3 h-3 text-[#0D4A1F] shrink-0" />
                            <span className="truncate">{stagedSlip ? stagedSlip.name : 'Slip'}</span>
                            <input
                              type="file"
                              accept="image/*,.pdf"
                              className="hidden"
                              onChange={(ev) =>
                                setSlipFileInput((prev) => ({
                                  ...prev,
                                  [pay.id]: ev.target.files?.[0] || null,
                                }))
                              }
                            />
                          </label>
                          <label
                            title="Send SMS receipt to investor when marking paid (unchecked by default for historical/no-SMS deals)"
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 bg-white text-[11px] font-bold text-slate-700 cursor-pointer select-none"
                          >
                            <input
                              type="checkbox"
                              checked={payoutSendSmsOverride[pay.id] ?? resolveProposalSmsPref(smsPrefsMap[pay.proposal_id], 'onPayouts')}
                              onChange={(e) =>
                                setPayoutSendSmsOverride((prev) => ({
                                  ...prev,
                                  [pay.id]: e.target.checked,
                                }))
                              }
                              className="w-3.5 h-3.5 accent-[#0D4A1F]"
                            />
                            SMS
                          </label>
                          <button
                            type="button"
                            disabled={isPaying}
                            onClick={() => void handleMarkPayoutPaid(pay.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#0D4A1F] hover:bg-[#083615] disabled:opacity-50 text-[#C4E344] text-xs font-bold cursor-pointer"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" /> {isPaying ? 'Saving...' : 'Pay'}
                          </button>
                        </>
                      )}
                      {pay.status === 'paid' && (
                        <span className="text-[11px] text-slate-400 mr-1">Paid {pay.paid_at?.slice(0, 10)}</span>
                      )}
                      {slipDoc && (
                        <button
                          type="button"
                          onClick={() =>
                            void handleViewSlip(
                              slipDoc.b2_file_name,
                              `Payment Slip • ${inv?.full_name || 'Investor'} (#${pay.installment_no})`,
                              `${prop?.proposal_no || ''} • ${formatLKR(pay.amount)} • Ref: ${pay.bank_reference || 'Settled'}`
                            )
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#E2E8F0] bg-white hover:border-[#0D4A1F] text-[#0D4A1F] text-xs font-bold cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" /> Slip
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleDownloadBenefitReceipt(pay.id)}
                        title="Download Official A4 Benefit Payment Receipt"
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold cursor-pointer ${
                          pay.status === 'paid'
                            ? 'bg-[#0D4A1F] text-[#C4E344]'
                            : 'bg-slate-100 hover:bg-emerald-50 text-slate-700'
                        }`}
                      >
                        <FileText className="w-3.5 h-3.5" /> {pay.status === 'paid' ? 'Receipt' : 'Voucher'}
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    );
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <h1 className="text-2xl font-bold text-slate-900">Payouts &amp; Commissions</h1>
          <InfoTip text="Investor benefit schedules, staff commission payroll, and plan commission rates." />
        </div>
        {(hierarchyScope.isAdmin ||
          canPerform(permissions, 'payouts', 'export') ||
          canPerform(permissions, 'commissions', 'export')) && (
          <div className="flex items-center gap-2">
            <button
              onClick={() => handleExport('excel')}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" /> Excel
            </button>
            <button
              onClick={() => handleExport('pdf')}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5" /> PDF
            </button>
          </div>
        )}
      </div>

      {/* Sub-Tabs */}
      <div className="flex flex-wrap gap-2">
        <button
          onClick={() => setTab('payouts')}
          className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer ${
            tab === 'payouts' ? 'bg-[#0D4A1F] text-[#C4E344]' : 'bg-white border border-slate-200 text-slate-600'
          }`}
        >
          <CalendarClock className="w-4 h-4" /> Investor Payout Calendar
        </button>
        <button
          onClick={() => setTab('commissions')}
          className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer ${
            tab === 'commissions' ? 'bg-[#0D4A1F] text-[#C4E344]' : 'bg-white border border-slate-200 text-slate-600'
          }`}
        >
          <Percent className="w-4 h-4" /> Staff Commission Ledger
        </button>
        {canPerform(permissions, 'commissions', 'configure_rates') && (
          <button
            onClick={() => setTab('rates')}
            className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer ${
              tab === 'rates' ? 'bg-[#0D4A1F] text-[#C4E344]' : 'bg-white border border-slate-200 text-slate-600'
            }`}
          >
            Configure Plan Commission %
          </button>
        )}
      </div>

      {tab === 'payouts' && (
        <div className="space-y-4">
          {/* KPI Summary Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <button
              type="button"
              onClick={() => {
                setCalendarViewMode('queue');
                setQueueScope('overdue');
                setQueuePage(1);
              }}
              className="text-left p-4 rounded-2xl bg-white border border-rose-200 hover:border-rose-400 shadow-2xs transition cursor-pointer"
            >
              <div className="text-[11px] font-bold uppercase text-rose-600">Due Now / Overdue</div>
              <div className="text-xl font-extrabold text-slate-900 mt-1">{formatLKR(payoutKpis.overdueTotal)}</div>
              <div className="text-[11px] text-slate-500 mt-0.5">{payoutKpis.overdueCount} installment(s)</div>
            </button>

            <button
              type="button"
              onClick={() => {
                setCalendarViewMode('calendar');
                setCalMonth(todayStr.slice(0, 7));
                setSelectedDay(null);
              }}
              className="text-left p-4 rounded-2xl bg-white border border-amber-200 hover:border-amber-400 shadow-2xs transition cursor-pointer"
            >
              <div className="text-[11px] font-bold uppercase text-amber-700">Due This Month</div>
              <div className="text-xl font-extrabold text-slate-900 mt-1">{formatLKR(payoutKpis.monthTotal)}</div>
              <div className="text-[11px] text-slate-500 mt-0.5">{payoutKpis.monthCount} pending this month</div>
            </button>

            <button
              type="button"
              onClick={() => setCalendarViewMode('by_investor')}
              className="text-left p-4 rounded-2xl bg-white border border-[#E2E8F0] hover:border-[#0D4A1F] shadow-2xs transition cursor-pointer"
            >
              <div className="text-[11px] font-bold uppercase text-[#0D4A1F]">Total Left To Pay</div>
              <div className="text-xl font-extrabold text-slate-900 mt-1">{formatLKR(payoutKpis.scheduledTotal)}</div>
              <div className="text-[11px] text-slate-500 mt-0.5">{investorGroups.length} active agreements</div>
            </button>

            <button
              type="button"
              onClick={() => {
                setCalendarViewMode('queue');
                setQueueScope('paid');
                setQueuePage(1);
              }}
              className="text-left p-4 rounded-2xl bg-white border border-emerald-200 hover:border-emerald-500 shadow-2xs transition cursor-pointer"
            >
              <div className="text-[11px] font-bold uppercase text-emerald-700">Paid Out To Date</div>
              <div className="text-xl font-extrabold text-emerald-900 mt-1">{formatLKR(payoutKpis.paidTotal)}</div>
              <div className="text-[11px] text-slate-500 mt-0.5">{payoutKpis.paidCount} settled payouts</div>
            </button>
          </div>

          {/* Mode Switcher Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 bg-white px-4 py-3 rounded-2xl border border-[#E2E8F0]">
            <div className="flex flex-wrap gap-2">
              {(
                [
                  { id: 'calendar', label: 'Monthly Calendar', Icon: CalendarIcon },
                  { id: 'by_investor', label: `By Investor (${investorGroups.length})`, Icon: Users },
                  { id: 'queue', label: 'Due Queue & Filter', Icon: ListFilter },
                ] as const
              ).map(({ id, label, Icon }) => {
                const active = calendarViewMode === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setCalendarViewMode(id)}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-bold cursor-pointer transition ${
                      active ? 'bg-[#0D4A1F] text-[#C4E344]' : 'bg-[#F8FAFC] text-slate-700 hover:bg-emerald-50'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" /> {label}
                  </button>
                );
              })}
            </div>

            {calendarViewMode === 'calendar' && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => shiftCalMonth(-1)}
                  className="p-1.5 rounded-lg border border-slate-200 hover:border-[#0D4A1F] cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4 text-slate-700" />
                </button>
                <span className="text-xs font-extrabold text-[#0D4A1F] min-w-[120px] text-center">
                  {new Date(calendarGridData.year, calendarGridData.monthIdx, 1).toLocaleString('en-US', {
                    month: 'long',
                    year: 'numeric',
                  })}
                </span>
                <button
                  type="button"
                  onClick={() => shiftCalMonth(1)}
                  className="p-1.5 rounded-lg border border-slate-200 hover:border-[#0D4A1F] cursor-pointer"
                >
                  <ChevronRight className="w-4 h-4 text-slate-700" />
                </button>
                {(() => {
                  const firstPending = visiblePayouts.find((p) => p.status !== 'paid');
                  const targetYm = firstPending?.due_date.slice(0, 7);
                  if (!targetYm || targetYm === calMonth) return null;
                  return (
                    <button
                      type="button"
                      onClick={() => {
                        setCalMonth(targetYm);
                        setSelectedDay(null);
                      }}
                      className="ml-1 px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 hover:border-[#0D4A1F] text-[11px] font-bold text-[#0D4A1F] cursor-pointer"
                    >
                      Next Due ({targetYm})
                    </button>
                  );
                })()}
                {selectedDay && (
                  <button
                    type="button"
                    onClick={() => setSelectedDay(null)}
                    className="ml-1 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-[11px] font-bold text-slate-700 cursor-pointer"
                  >
                    Show Full Month
                  </button>
                )}
              </div>
            )}

            {calendarViewMode === 'queue' && (
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    { id: 'action_due', label: 'Due Next 30 Days' },
                    { id: 'overdue', label: 'Overdue / Today' },
                    { id: 'scheduled', label: 'All Pending' },
                    { id: 'paid', label: 'Paid History' },
                    { id: 'all', label: 'All' },
                  ] as const
                ).map((pill) => (
                  <button
                    key={pill.id}
                    type="button"
                    onClick={() => {
                      setQueueScope(pill.id);
                      setQueuePage(1);
                    }}
                    className={`px-3 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                      queueScope === pill.id
                        ? 'bg-[#C4E344] text-[#0D4A1F]'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    {pill.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* VIEW 1: MONTHLY CALENDAR GRID + SELECTED DATE QUEUE */}
          {calendarViewMode === 'calendar' && (
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
              <div className="xl:col-span-5 bg-white rounded-2xl border border-[#E2E8F0] p-4 shadow-2xs">
                <div className="grid grid-cols-7 text-center text-[10px] font-extrabold uppercase text-slate-400 pb-2">
                  {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
                    <div key={d}>{d}</div>
                  ))}
                </div>
                <div className="grid grid-cols-7 gap-1.5">
                  {calendarGridData.cells.map((cell, idx) => {
                    if (!cell.dateStr || !cell.dayNum) {
                      return <div key={`empty-${idx}`} className="h-16 rounded-xl bg-slate-50/40" />;
                    }
                    const dueItems = cell.items.filter((i) => i.status !== 'paid');
                    const paidItems = cell.items.filter((i) => i.status === 'paid');
                    const hasOverdue = dueItems.some((i) => i.due_date < todayStr);
                    const totalAmt = cell.items.reduce((s, i) => s + Number(i.amount || 0), 0);
                    const isSelected = selectedDay === cell.dateStr;
                    const isToday = cell.dateStr === todayStr;

                    return (
                      <button
                        key={cell.dateStr}
                        type="button"
                        onClick={() =>
                          setSelectedDay((prev) => (prev === cell.dateStr ? null : cell.dateStr))
                        }
                        className={`h-16 p-1.5 rounded-xl border text-left flex flex-col justify-between transition cursor-pointer ${
                          isSelected
                            ? 'bg-[#0D4A1F] border-[#0D4A1F] text-white shadow-sm'
                            : dueItems.length > 0
                            ? hasOverdue
                              ? 'bg-rose-50/80 border-rose-200 hover:border-rose-400'
                              : 'bg-amber-50/80 border-amber-200 hover:border-amber-400'
                            : paidItems.length > 0
                            ? 'bg-emerald-50/70 border-emerald-200 hover:border-emerald-400'
                            : 'bg-white border-slate-100 hover:border-slate-300'
                        }`}
                      >
                        <div className="flex items-center justify-between w-full">
                          <span
                            className={`text-[11px] font-extrabold ${
                              isSelected
                                ? 'text-[#C4E344]'
                                : isToday
                                ? 'text-[#0D4A1F] underline'
                                : 'text-slate-700'
                            }`}
                          >
                            {cell.dayNum}
                          </span>
                          {cell.items.length > 0 && (
                            <span
                              className={`text-[9px] px-1 rounded font-extrabold ${
                                isSelected
                                  ? 'bg-[#C4E344] text-[#0D4A1F]'
                                  : dueItems.length > 0
                                  ? 'bg-amber-200 text-amber-950'
                                  : 'bg-emerald-200 text-emerald-950'
                              }`}
                            >
                              {cell.items.length}
                            </span>
                          )}
                        </div>
                        {totalAmt > 0 && (
                          <div
                            className={`text-[9.5px] font-bold truncate ${
                              isSelected ? 'text-white' : 'text-slate-600'
                            }`}
                          >
                            {formatLKR(totalAmt, true)}
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>
                <div className="flex flex-wrap gap-3 pt-3 mt-3 border-t border-slate-100 text-[10.5px] text-slate-500">
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2.5 h-2.5 rounded-full bg-rose-400" /> Overdue
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2.5 h-2.5 rounded-full bg-amber-400" /> Scheduled Due
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2.5 h-2.5 rounded-full bg-emerald-400" /> Paid
                  </span>
                  <span className="ml-auto font-semibold text-slate-600">
                    Click any date to inspect
                  </span>
                </div>
              </div>

              <div className="xl:col-span-7 bg-white rounded-2xl border border-[#E2E8F0] shadow-2xs overflow-hidden">
                <div className="px-4 py-3 bg-[#F8FAFC] border-b border-[#E2E8F0] flex items-center justify-between">
                  <div>
                    <div className="text-xs font-extrabold text-[#0D4A1F] uppercase">
                      {selectedDay ? `Payouts Due on ${selectedDay}` : `All Payouts for ${calMonth}`}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      Showing{' '}
                      {selectedDay
                        ? (calendarGridData.byDate[selectedDay] || []).length
                        : calendarGridData.monthPayouts.length}{' '}
                      scheduled disbursement(s)
                    </div>
                  </div>
                </div>
                {renderPayoutTable(
                  selectedDay
                    ? calendarGridData.byDate[selectedDay] || []
                    : calendarGridData.monthPayouts,
                  selectedDay
                    ? `No payouts scheduled on ${selectedDay}. Click another highlighted date or Show Full Month.`
                    : `No payouts scheduled in ${calMonth}. Use < / > arrows to browse months with installments.`
                )}
              </div>
            </div>
          )}

          {/* VIEW 2: GROUPED BY INVESTOR / AGREEMENT ACCORDION */}
          {calendarViewMode === 'by_investor' && (() => {
            const INVESTORS_PER_PAGE = 20;
            const totalPages = Math.max(1, Math.ceil(investorGroups.length / INVESTORS_PER_PAGE));
            const safePage = Math.min(investorPage, totalPages);
            const pagedInvestors = investorGroups.slice(
              (safePage - 1) * INVESTORS_PER_PAGE,
              safePage * INVESTORS_PER_PAGE
            );

            return (
              <div className="space-y-3">
                {pagedInvestors.length === 0 ? (
                  <div className="bg-white rounded-2xl border border-[#E2E8F0] p-8 text-center text-xs text-slate-400">
                    No investor payout schedules match your search.
                  </div>
                ) : (
                  pagedInvestors.map((grp) => {
                    const isOpen = Boolean(expandedProposalIds[grp.proposalId]);
                    return (
                      <div
                        key={grp.proposalId}
                        className="bg-white rounded-2xl border border-[#E2E8F0] shadow-2xs overflow-hidden"
                      >
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedProposalIds((prev) => ({
                              ...prev,
                              [grp.proposalId]: !prev[grp.proposalId],
                            }))
                          }
                          className="w-full px-5 py-4 flex flex-wrap items-center justify-between gap-4 text-left hover:bg-[#F8FAFC]/80 transition cursor-pointer"
                        >
                          <div className="space-y-0.5 min-w-[210px]">
                            <div className="flex items-center gap-2">
                              <span className="font-bold text-slate-900">{grp.investorName}</span>
                              <span className="px-2 py-0.5 rounded-full bg-[#0D4A1F] text-[#C4E344] text-[10px] font-bold">
                                {grp.proposalNo}
                              </span>
                              {grp.agreementNo && (
                                <span className="text-[11px] font-mono text-slate-500">({grp.agreementNo})</span>
                              )}
                            </div>
                            <div className="text-xs text-slate-500">
                              NIC: {grp.nic} • {grp.bankText}
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-5 text-xs">
                            <div>
                              <div className="text-[10px] uppercase text-slate-400 font-bold">Progress</div>
                              <div className="font-bold text-slate-800">
                                {grp.paidCount} / {grp.items.length} Paid
                              </div>
                            </div>
                            <div>
                              <div className="text-[10px] uppercase text-slate-400 font-bold">Paid So Far</div>
                              <div className="font-bold text-emerald-700">{formatLKR(grp.paidTotal)}</div>
                            </div>
                            <div>
                              <div className="text-[10px] uppercase text-slate-400 font-bold">Left To Pay</div>
                              <div className="font-bold text-amber-700">{formatLKR(grp.leftTotal)}</div>
                            </div>
                            <div>
                              <div className="text-[10px] uppercase text-slate-400 font-bold">Next Due</div>
                              <div className="font-bold text-[#0D4A1F]">
                                {grp.nextDue ? `${grp.nextDue.due_date} (${formatLKR(grp.nextDue.amount)})` : 'All Settled'}
                              </div>
                            </div>
                            <div className="p-1.5 rounded-lg bg-slate-100 text-slate-700">
                              {isOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                            </div>
                          </div>
                        </button>

                        {isOpen && (
                          <div className="border-t border-slate-100">
                            {renderPayoutTable(grp.items, 'No installments found.')}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}

                {investorGroups.length > INVESTORS_PER_PAGE && (
                  <div className="px-4 py-3 bg-white rounded-2xl border border-[#E2E8F0] flex items-center justify-between text-xs">
                    <span className="text-slate-600 font-semibold">
                      Showing Investors {(safePage - 1) * INVESTORS_PER_PAGE + 1}–
                      {Math.min(safePage * INVESTORS_PER_PAGE, investorGroups.length)} of {investorGroups.length}
                    </span>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={safePage <= 1}
                        onClick={() => setInvestorPage(safePage - 1)}
                        className="px-3 py-1 rounded-lg border border-slate-200 bg-white font-bold disabled:opacity-40 cursor-pointer"
                      >
                        Previous
                      </button>
                      <button
                        type="button"
                        disabled={safePage >= totalPages}
                        onClick={() => setInvestorPage(safePage + 1)}
                        className="px-3 py-1 rounded-lg border border-slate-200 bg-white font-bold disabled:opacity-40 cursor-pointer"
                      >
                        Next
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })()}

          {/* VIEW 3: PAGINATED ACTION DUE QUEUE */}
          {calendarViewMode === 'queue' && (
            <div className="bg-white rounded-2xl border border-[#E2E8F0] shadow-2xs overflow-hidden">
              {renderPayoutTable(
                scopedQueuePayouts.slice((queuePage - 1) * PAGE_SIZE, queuePage * PAGE_SIZE),
                'No payouts match the selected queue filter.'
              )}
              {scopedQueuePayouts.length > PAGE_SIZE && (
                <div className="px-4 py-3 bg-[#F8FAFC] border-t border-slate-100 flex items-center justify-between text-xs">
                  <span className="text-slate-600 font-semibold">
                    Showing {(queuePage - 1) * PAGE_SIZE + 1}–
                    {Math.min(queuePage * PAGE_SIZE, scopedQueuePayouts.length)} of {scopedQueuePayouts.length}
                  </span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={queuePage <= 1}
                      onClick={() => setQueuePage((p) => Math.max(1, p - 1))}
                      className="px-3 py-1 rounded-lg border border-slate-200 bg-white font-bold disabled:opacity-40 cursor-pointer"
                    >
                      Previous
                    </button>
                    <button
                      type="button"
                      disabled={queuePage * PAGE_SIZE >= scopedQueuePayouts.length}
                      onClick={() => setQueuePage((p) => p + 1)}
                      className="px-3 py-1 rounded-lg border border-slate-200 bg-white font-bold disabled:opacity-40 cursor-pointer"
                    >
                      Next
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {tab === 'commissions' && (
        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead>
              <tr className="text-xs uppercase text-slate-400 border-b border-slate-100 bg-slate-50/50">
                <th className="py-3 px-4">Staff Officer</th>
                <th className="py-3 px-4">Proposal / Tier</th>
                <th className="py-3 px-4">Base Investment</th>
                <th className="py-3 px-4">Rate %</th>
                <th className="py-3 px-4">Commission</th>
                <th className="py-3 px-4">Status</th>
                {canPerform(permissions, 'commissions', 'mark_paid') && <th className="py-3 px-4 text-right">Payroll</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visibleCommissions.map((c) => {
                const staff = users.find((u) => u.id === c.staff_id);
                const prop = proposals.find((p) => p.id === c.proposal_id);
                return (
                  <tr key={c.id} className="hover:bg-slate-50/60">
                    <td className="py-3 px-4">
                      <div className="font-semibold text-slate-900">{staff?.full_name || 'Officer'}</div>
                      <div className="text-xs text-slate-400">
                        {ROLE_LABELS[staff?.role || 'bdo'] || c.staff_role}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-xs">
                      <div className="font-medium text-slate-800">{prop?.proposal_no}</div>
                      <div className="text-slate-400">{c.tier_label}</div>
                    </td>
                    <td className="py-3 px-4 text-slate-700">{formatLKR(c.base_amount)}</td>
                    <td className="py-3 px-4 font-semibold text-slate-900">{c.rate_pct}%</td>
                    <td className="py-3 px-4 font-bold text-emerald-700">{formatLKR(c.commission_amount)}</td>
                    <td className="py-3 px-4">
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                          c.status === 'paid' ? 'bg-lime-100 text-lime-800' : 'bg-blue-100 text-blue-800'
                        }`}
                      >
                        {c.status}
                      </span>
                      {c.payment_reference && (
                        <div className="text-[11px] text-slate-400 mt-0.5">Ref: {c.payment_reference}</div>
                      )}
                    </td>
                    {canPerform(permissions, 'commissions', 'mark_paid') && (
                      <td className="py-3 px-4 text-right">
                        {c.status !== 'paid' ? (
                          <div className="inline-flex items-center gap-1.5">
                            <input
                              placeholder="Payroll Ref #"
                              value={bankRefInput[c.id] || ''}
                              onChange={(e) => setBankRefInput({ ...bankRefInput, [c.id]: e.target.value })}
                              className="w-28 rounded-lg border border-slate-200 px-2 py-1 text-xs"
                            />
                            <button
                              onClick={() => handleMarkCommissionPaid(c.id)}
                              className="px-2.5 py-1 rounded-lg bg-[#0D4A1F] text-[#C4E344] text-xs font-bold cursor-pointer"
                            >
                              Mark Paid
                            </button>
                          </div>
                        ) : (
                          <span className="text-xs text-slate-400">Paid {c.paid_at?.slice(0, 10)}</span>
                        )}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'rates' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {plans.map((pl) => (
            <PlanRateCard
              key={pl.id}
              plan={pl}
              canDelete={canDeletePlans}
              onSave={(r) => handleUpdatePlanRates(pl.id, r)}
              onDelete={() => handleDeletePlan(pl.id, pl.name)}
            />
          ))}
        </div>
      )}
      <ReceiptPreviewModal target={previewTarget} onClose={closePreview} />
    </div>
  );
}

function PlanRateCard({
  plan,
  canDelete,
  onSave,
  onDelete,
}: {
  plan: { id: string; name: string; code: string; bdo_commission_pct: number; bm_commission_pct: number; rm_commission_pct: number; zm_commission_pct: number };
  canDelete: boolean;
  onSave: (rates: { bdo: number; bm: number; rm: number; zm: number }) => Promise<void>;
  onDelete: () => Promise<void>;
}) {
  const [bdo, setBdo] = useState(plan.bdo_commission_pct);
  const [bm, setBm] = useState(plan.bm_commission_pct);
  const [rm, setRm] = useState(plan.rm_commission_pct);
  const [zm, setZm] = useState(plan.zm_commission_pct);
  const [saved, setSaved] = useState(false);

  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-3">
      <div className="flex items-start justify-between gap-2">
        <div>
          <span className="text-[11px] font-semibold text-slate-400">{plan.code}</span>
          <h3 className="font-bold text-slate-900">{plan.name}</h3>
        </div>
        {canDelete && (
          <button
            type="button"
            title={`Delete ${plan.name}`}
            onClick={() => void onDelete()}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-xs font-bold cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" /> Delete
          </button>
        )}
      </div>
      <div className="grid grid-cols-2 gap-3 text-xs">
        <label>
          <span className="text-slate-500 block mb-1">BDO Commission %</span>
          <input type="number" step="0.1" value={bdo} onChange={(e) => setBdo(Number(e.target.value))} className="w-full rounded-xl border border-slate-200 px-3 py-2 font-semibold" />
        </label>
        <label>
          <span className="text-slate-500 block mb-1">Branch Manager %</span>
          <input type="number" step="0.1" value={bm} onChange={(e) => setBm(Number(e.target.value))} className="w-full rounded-xl border border-slate-200 px-3 py-2 font-semibold" />
        </label>
        <label>
          <span className="text-slate-500 block mb-1">Regional Manager %</span>
          <input type="number" step="0.1" value={rm} onChange={(e) => setRm(Number(e.target.value))} className="w-full rounded-xl border border-slate-200 px-3 py-2 font-semibold" />
        </label>
        <label>
          <span className="text-slate-500 block mb-1">Zonal Manager %</span>
          <input type="number" step="0.1" value={zm} onChange={(e) => setZm(Number(e.target.value))} className="w-full rounded-xl border border-slate-200 px-3 py-2 font-semibold" />
        </label>
      </div>
      <div className="flex items-center justify-between pt-2">
        <span className="text-xs text-slate-500">Total Tier Payout: {(bdo + bm + rm + zm).toFixed(2)}%</span>
        <button
          onClick={async () => {
            await onSave({ bdo, bm, rm, zm });
            setSaved(true);
            setTimeout(() => setSaved(false), 2000);
          }}
          className="px-4 py-1.5 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-bold cursor-pointer"
        >
          {saved ? 'Saved!' : 'Update Rates'}
        </button>
      </div>
    </div>
  );
}
