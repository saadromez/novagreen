'use client';

import React, { useMemo, useState } from 'react';
import { Receipt, Plus, Download, FileText, BookOpen, Upload, X, CheckCircle2, Eye, Printer, Calculator, Pencil, Trash2 } from 'lucide-react';
import {
  calculateCapitalPoolAndPnL,
  canPerform,
  encodeExpenseTerritoryDescription,
  formatExpenseTerritoryLabel,
  formatLKR,
  parseExpenseTerritory,
  type Expense,
  type ExpenseScope,
} from '@novagreen/shared';
import { useApp } from '@/components/AppProvider';
import { getSupabaseBrowser } from '@/lib/supabase';
import { executeAdminDelete } from '@/lib/adminDelete';
import { exportBrandedPdf, exportExpenseVoucherPdf, exportMultiSheetExcel } from '@/lib/exports';
import { optimizeUploadFileToWebp } from '@/lib/imageWebp';
import { ReceiptPreviewModal, useReceiptPreview } from '@/components/ReceiptPreviewModal';
import { SriLankaAccountingSuitePanel } from '@/components/SriLankaAccountingSuitePanel';
import { SalarySheetsPanel } from '@/components/SalarySheetsPanel';
import { InfoTip } from '@/components/InfoTip';

export function ExpensesAccountingView({ defaultTab = 'expenses' }: { defaultTab?: 'expenses' | 'salary' | 'accounting' }) {
  const {
    currentUser,
    permissions,
    hierarchyScope,
    proposals,
    commissions,
    projects,
    allocations,
    revenues,
    expenses,
    payouts,
    zones,
    regions,
    branches,
    investors,
    users,
    refreshAll,
    apiFetch,
  } = useApp();

  const isAdmin = hierarchyScope.isAdmin;
  const canViewSalaryTab = isAdmin || canPerform(permissions, 'salary_sheets', 'view');
  const canViewAccountingTab =
    isAdmin ||
    canPerform(permissions, 'accounting', 'view_pnl') ||
    canPerform(permissions, 'accounting', 'view_cashflow');
  const canViewExpensesTab = isAdmin || canPerform(permissions, 'expenses', 'view');
  const isFinanceOrGlobal =
    isAdmin ||
    currentUser?.role === 'finance' ||
    currentUser?.role === 'management' ||
    canViewAccountingTab ||
    canPerform(permissions, 'dashboard', 'view_national');

  const availableZones = isFinanceOrGlobal ? zones : hierarchyScope.scopedZones;
  const availableRegions = isFinanceOrGlobal ? regions : hierarchyScope.scopedRegions;
  const availableBranches = isFinanceOrGlobal ? branches : hierarchyScope.scopedBranches;
  const canPickZoneLevel = isFinanceOrGlobal || currentUser?.role === 'zonal_manager';
  const canPickRegionLevel =
    isFinanceOrGlobal || currentUser?.role === 'zonal_manager' || currentUser?.role === 'regional_manager';
  const [tab, setTab] = useState<'expenses' | 'salary' | 'accounting'>(defaultTab);
  const activeTab =
    tab === 'salary' && canViewSalaryTab
      ? 'salary'
      : tab === 'accounting' && canViewAccountingTab
      ? 'accounting'
      : canViewExpensesTab
      ? 'expenses'
      : canViewSalaryTab
      ? 'salary'
      : 'accounting';
  const [scopeFilter, setScopeFilter] = useState<'all' | ExpenseScope>('all');
  const [expenseMonthFilter, setExpenseMonthFilter] = useState<string>('');
  const [showAddExp, setShowAddExp] = useState(false);
  const [editingExpId, setEditingExpId] = useState<string | null>(null);
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [savingExp, setSavingExp] = useState(false);
  const { previewTarget, openPreview, closePreview } = useReceiptPreview();
  const [expForm, setExpForm] = useState({
    scope: (isAdmin || canPerform(permissions, 'expenses', 'create_general') ? 'general' : 'branch') as ExpenseScope,
    zone_id: availableZones[0]?.id || '',
    region_id: availableRegions[0]?.id || '',
    branch_id: availableBranches[0]?.id || '',
    project_id: projects[0]?.id || '',
    category: 'Electricity / Light Bill',
    title: '',
    description: '',
    amount: 50000,
    expense_date: new Date().toISOString().slice(0, 10),
    vendor_name: '',
  });

  const scopedProposals = useMemo(
    () => proposals.filter((p) => hierarchyScope.canSeeProposal(p)),
    [proposals, hierarchyScope]
  );
  const scopedProposalIds = useMemo(() => new Set(scopedProposals.map((p) => p.id)), [scopedProposals]);
  const scopedInvestors = useMemo(
    () => investors.filter((inv) => hierarchyScope.canSeeInvestor(inv, scopedProposals)),
    [investors, hierarchyScope, scopedProposals]
  );
  const scopedInvestorIds = useMemo(() => new Set(scopedInvestors.map((i) => i.id)), [scopedInvestors]);
  const scopedCommissions = useMemo(
    () => commissions.filter((c) => hierarchyScope.canSeeCommission(c)),
    [commissions, hierarchyScope]
  );
  const scopedPayouts = useMemo(
    () => payouts.filter((pay) => hierarchyScope.canSeePayout(pay, scopedProposalIds, scopedInvestorIds)),
    [payouts, hierarchyScope, scopedProposalIds, scopedInvestorIds]
  );

  const scopedExpenses = useMemo(
    () => expenses.filter((e) => hierarchyScope.canSeeExpense(e)),
    [expenses, hierarchyScope]
  );

  const summary = useMemo(
    () =>
      calculateCapitalPoolAndPnL({
        proposals: scopedProposals,
        commissions: scopedCommissions,
        projects: isFinanceOrGlobal ? projects : [],
        allocations: isFinanceOrGlobal ? allocations : [],
        revenues: isFinanceOrGlobal ? revenues : [],
        expenses: scopedExpenses,
        payouts: scopedPayouts,
      }),
    [scopedProposals, scopedCommissions, isFinanceOrGlobal, projects, allocations, revenues, scopedExpenses, scopedPayouts]
  );

  const filteredExpenses = useMemo(() => {
    return scopedExpenses.filter((e) => {
      if (isFinanceOrGlobal && scopeFilter !== 'all' && e.scope !== scopeFilter) return false;
      if (expenseMonthFilter && !e.expense_date.startsWith(expenseMonthFilter)) return false;
      return true;
    });
  }, [scopedExpenses, scopeFilter, expenseMonthFilter, isFinanceOrGlobal]);

  // Unified chronological Cash Flow Ledger
  const cashFlowLedger = useMemo(() => {
    type CashRow = {
      date: string;
      type: 'INFLOW' | 'OUTFLOW';
      category: string;
      description: string;
      inflow: number;
      outflow: number;
    };
    const rows: CashRow[] = [];

    scopedProposals
      .filter((p) => p.status === 'approved')
      .forEach((p) => {
        const inv = scopedInvestors.find((i) => i.id === p.investor_id);
        rows.push({
          date: p.start_date,
          type: 'INFLOW',
          category: 'Investor Capital',
          description: `${p.proposal_no} — ${inv?.full_name || 'Investor'}`,
          inflow: Number(p.principal_amount),
          outflow: 0,
        });
      });

    if (isFinanceOrGlobal) {
      revenues.forEach((r) => {
        const prj = projects.find((p) => p.id === r.project_id);
        rows.push({
          date: r.received_date,
          type: 'INFLOW',
          category: `Project Revenue (${r.revenue_type})`,
          description: `${prj?.name || 'Project'} — ${r.title}`,
          inflow: Number(r.amount),
          outflow: 0,
        });
      });
    }

    scopedCommissions
      .filter((c) => c.status === 'paid')
      .forEach((c) => {
        rows.push({
          date: c.paid_at?.slice(0, 10) || c.created_at?.slice(0, 10) || '2026-12-01',
          type: 'OUTFLOW',
          category: 'Staff Commission',
          description: `${c.tier_label} (${c.rate_pct}%)`,
          inflow: 0,
          outflow: Number(c.commission_amount),
        });
      });

    scopedPayouts
      .filter((pay) => pay.status === 'paid')
      .forEach((pay) => {
        const inv = scopedInvestors.find((i) => i.id === pay.investor_id);
        rows.push({
          date: pay.paid_at?.slice(0, 10) || pay.due_date,
          type: 'OUTFLOW',
          category: 'Investor Payout',
          description: `Inst #${pay.installment_no} — ${inv?.full_name || 'Investor'} (${pay.bank_reference || ''})`,
          inflow: 0,
          outflow: Number(pay.amount),
        });
      });

    scopedExpenses
      .filter((e) => e.status === 'approved')
      .forEach((e) => {
        rows.push({
          date: e.expense_date,
          type: 'OUTFLOW',
          category: `${e.scope.toUpperCase()} Expense`,
          description: `${e.title} (${e.vendor_name || e.category})`,
          inflow: 0,
          outflow: Number(e.amount),
        });
      });

    rows.sort((a, b) => a.date.localeCompare(b.date));
    let running = 0;
    return rows.map((r) => {
      running += r.inflow - r.outflow;
      return { ...r, runningBalance: running };
    });
  }, [proposals, investors, revenues, projects, commissions, payouts, expenses]);

  const formRegions = useMemo(
    () => (expForm.zone_id ? availableRegions.filter((r) => r.zone_id === expForm.zone_id) : availableRegions),
    [availableRegions, expForm.zone_id]
  );

  const formBranches = useMemo(() => {
    if (expForm.region_id) return availableBranches.filter((b) => b.region_id === expForm.region_id);
    if (expForm.zone_id) {
      const rIds = new Set(availableRegions.filter((r) => r.zone_id === expForm.zone_id).map((r) => r.id));
      return availableBranches.filter((b) => rIds.has(b.region_id));
    }
    return availableBranches;
  }, [availableBranches, availableRegions, expForm.region_id, expForm.zone_id]);

  const openEditExpense = (e: Expense) => {
    const parsed = parseExpenseTerritory(e, branches, regions);
    setEditingExpId(e.id);
    setExpForm({
      scope: e.scope,
      zone_id: parsed.zoneId || availableZones[0]?.id || '',
      region_id: parsed.regionId || '',
      branch_id: parsed.branchId || '',
      project_id: e.project_id || projects[0]?.id || '',
      category: e.category,
      title: e.title,
      description: parsed.cleanDescription,
      amount: Number(e.amount),
      expense_date: e.expense_date,
      vendor_name: e.vendor_name || '',
    });
    setReceiptFile(null);
    setShowAddExp(true);
  };

  const handleDeleteExpense = async (e: Expense) => {
    const res = await executeAdminDelete(apiFetch, {
      entityType: 'expense',
      id: e.id,
      label: `${e.expense_code} (${e.title} — ${formatLKR(e.amount)})`,
    });
    if (res.error) {
      alert(res.error);
      return;
    }
    if (res.deleted) {
      await refreshAll();
    }
  };

  const handleAddExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (expForm.scope === 'branch' && !expForm.branch_id && !expForm.region_id && !expForm.zone_id) {
      alert('Please select a Zone, Region, or Branch for this expense.');
      return;
    }
    setSavingExp(true);
    try {
      const code = `EXP-${new Date().getFullYear()}-${Math.floor(100 + Math.random() * 900)}`;

      let receiptMeta: { fileId?: string; fileName?: string; bucketName?: string } = {};
      if (receiptFile) {
        const preparedFile = await optimizeUploadFileToWebp(receiptFile);
        const fd = new FormData();
        fd.append('file', preparedFile);
        fd.append('category', 'expense');
        fd.append('entityId', expForm.scope);
        fd.append('docType', 'receipt');
        const upRes = await apiFetch('/api/storage/upload', { method: 'POST', body: fd });
        const upJson = await upRes.json();
        if (!upRes.ok) {
          throw new Error(upJson.error || 'Could not save attached receipt image');
        }
        receiptMeta = upJson;
      }

      const targetBranchId = expForm.scope === 'branch' ? expForm.branch_id || null : null;
      const encodedDescription = encodeExpenseTerritoryDescription(expForm.description, {
        scope: expForm.scope,
        zoneId: expForm.zone_id || null,
        regionId: expForm.region_id || null,
        branchId: targetBranchId,
      });

      const sb = getSupabaseBrowser();
      if (editingExpId) {
        const updatePayload: Record<string, unknown> = {
          scope: expForm.scope,
          branch_id: targetBranchId,
          project_id: expForm.scope === 'project' ? expForm.project_id : null,
          category: expForm.category,
          title: expForm.title,
          description: encodedDescription,
          amount: Number(expForm.amount),
          expense_date: expForm.expense_date,
          vendor_name: expForm.vendor_name || null,
        };
        if (receiptMeta.fileId) {
          updatePayload.receipt_b2_file_id = receiptMeta.fileId;
          updatePayload.receipt_b2_file_name = receiptMeta.fileName;
          updatePayload.receipt_b2_bucket = receiptMeta.bucketName;
        }
        const { error } = await sb.from('expenses').update(updatePayload).eq('id', editingExpId);
        if (error) throw new Error(error.message);
      } else {
        const initialStatus = canPerform(permissions, 'expenses', 'approve') ? 'approved' : 'pending';
        const { error } = await sb.from('expenses').insert({
          expense_code: code,
          scope: expForm.scope,
          branch_id: targetBranchId,
          project_id: expForm.scope === 'project' ? expForm.project_id : null,
          category: expForm.category,
          title: expForm.title,
          description: encodedDescription,
          amount: Number(expForm.amount),
          expense_date: expForm.expense_date,
          vendor_name: expForm.vendor_name || null,
          receipt_b2_file_id: receiptMeta.fileId || null,
          receipt_b2_file_name: receiptMeta.fileName || null,
          receipt_b2_bucket: receiptMeta.bucketName || null,
          status: initialStatus,
          submitted_by: currentUser?.id || null,
        });
        if (error) throw new Error(error.message);

        if (initialStatus === 'pending') {
          apiFetch('/api/notifications/approval-email', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              eventType: 'expense_submitted',
              title: `Pending Expense Voucher: ${expForm.title}`,
              referenceNo: code,
              investorOrVendor: expForm.vendor_name || expForm.category,
              amount: Number(expForm.amount),
              documentName: receiptMeta.fileName ? receiptFile?.name : undefined,
              notes: `${expForm.scope.toUpperCase()} expense awaiting approval`,
            }),
          }).catch(() => {});
        }
      }

      await refreshAll();
      setShowAddExp(false);
      setEditingExpId(null);
      setReceiptFile(null);
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Unable to save expense');
    } finally {
      setSavingExp(false);
    }
  };

  const handleViewReceipt = async (exp: Expense) => {
    if (!exp.receipt_b2_file_name) return;
    await openPreview(
      exp.receipt_b2_file_name,
      `Expense Receipt • ${exp.expense_code}`,
      `${exp.title} • ${formatLKR(exp.amount)} • ${exp.expense_date}`
    );
  };

  const handlePrintExpenseVoucher = async (exp: Expense, targetLabel: string) => {
    const submitter = users.find((u) => u.id === exp.submitted_by)?.full_name;
    const approver = users.find((u) => u.id === exp.approved_by)?.full_name;
    await exportExpenseVoucherPdf({
      expenseCode: exp.expense_code,
      expenseDate: exp.expense_date,
      scope: exp.scope,
      targetLabel,
      category: exp.category,
      title: exp.title,
      vendorName: exp.vendor_name,
      description: exp.description,
      amount: Number(exp.amount),
      status: exp.status,
      submittedByName: submitter,
      approvedByName: approver,
      hasReceiptAttachment: Boolean(exp.receipt_b2_file_name),
    });
  };

  const handleApproveExpense = async (expId: string) => {
    await getSupabaseBrowser().from('expenses').update({ status: 'approved', approved_by: currentUser?.id }).eq('id', expId);
    await refreshAll();
  };

  // Full Accounting Exports
  const exportFullAccountingWorkbook = () => {
    const pnlRows = [
      { LineItem: 'Gross Investor Capital Collected', AmountLKR: summary.grossCapitalCollected },
      { LineItem: 'Less: Staff Commissions Allocated', AmountLKR: -summary.totalCommissionsAllocated },
      { LineItem: 'Net Investable Capital Pool', AmountLKR: summary.netInvestableCapitalPool },
      { LineItem: 'Capital Deployed to Projects', AmountLKR: summary.capitalDeployedToProjects },
      { LineItem: 'Total Project Revenue / Harvest Returns', AmountLKR: summary.totalProjectReturns },
      { LineItem: 'Less: Project Operating Expenses', AmountLKR: -summary.projectExpenses },
      { LineItem: 'Less: Branch Overhead Expenses', AmountLKR: -summary.branchExpenses },
      { LineItem: 'Less: General / Head Office Expenses', AmountLKR: -summary.generalExpenses },
      { LineItem: 'Less: Investor Interest Obligation', AmountLKR: -summary.totalInvestorInterestObligation },
      { LineItem: 'NET COMPANY PROFIT / (LOSS)', AmountLKR: summary.netCompanyProfit },
    ];

    const expenseRows = expenses.map((e) => ({
      Code: e.expense_code,
      Scope: e.scope,
      Target:
        e.scope === 'branch'
          ? branches.find((b) => b.id === e.branch_id)?.name || ''
          : e.scope === 'project'
          ? projects.find((p) => p.id === e.project_id)?.name || ''
          : 'Head Office / General',
      Category: e.category,
      Title: e.title,
      Vendor: e.vendor_name || '',
      Date: e.expense_date,
      AmountLKR: Number(e.amount),
      Status: e.status,
    }));

    const cashRows = cashFlowLedger.map((r) => ({
      Date: r.date,
      Type: r.type,
      Category: r.category,
      Description: r.description,
      InflowLKR: r.inflow,
      OutflowLKR: r.outflow,
      RunningBalanceLKR: r.runningBalance,
    }));

    exportMultiSheetExcel(
      [
        { sheetName: 'Master_PnL_Statement', rows: pnlRows },
        { sheetName: 'Cash_Flow_Ledger', rows: cashRows },
        { sheetName: 'All_Expenses', rows: expenseRows },
        {
          sheetName: 'Project_Wise_PnL',
          rows: summary.projectWisePnL.map((p) => ({
            Code: p.projectCode,
            Project: p.projectName,
            AllocatedLKR: p.allocatedCapital,
            ReturnsLKR: p.totalRevenue,
            ExpensesLKR: p.totalExpenses,
            NetProfitLKR: p.netProjectProfit,
            ROIPct: `${p.roiPct.toFixed(1)}%`,
          })),
        },
      ],
      'NovaGreen_Full_Accounting_Suite.xlsx'
    );
  };

  const exportMasterPnLPdf = () => {
    exportBrandedPdf({
      title: 'Master Profit & Loss (P&L) Statement',
      subtitle: 'Company-Wide Income, Expenses, Commissions & Payout Obligations',
      summaryCards: [
        { label: 'Gross Capital', value: formatLKR(summary.grossCapitalCollected, true) },
        { label: 'Project Returns', value: formatLKR(summary.totalProjectReturns, true) },
        { label: 'Total Expenses', value: formatLKR(summary.totalOperatingExpenses, true) },
        { label: 'Commissions', value: formatLKR(summary.totalCommissionsAllocated, true) },
        { label: 'Net Profit', value: formatLKR(summary.netCompanyProfit, true) },
      ],
      columns: ['Accounting Line Item', 'Category', 'Amount (Rs.)'],
      rows: [
        ['Total Project Returns (Harvests & Sales)', 'Income', formatLKR(summary.totalProjectReturns)],
        ['Project-Specific Expenses', 'Direct Cost', `(${formatLKR(summary.projectExpenses)})`],
        ['Branch Overhead Expenses', 'Operating Cost', `(${formatLKR(summary.branchExpenses)})`],
        ['General / Head Office Expenses', 'Admin Cost', `(${formatLKR(summary.generalExpenses)})`],
        ['Multi-Tier Staff Commissions', 'Sales Cost', `(${formatLKR(summary.totalCommissionsAllocated)})`],
        ['Investor Interest Obligation', 'Finance Cost', `(${formatLKR(summary.totalInvestorInterestObligation)})`],
        ['NET COMPANY PROFIT / (LOSS)', 'Bottom Line', formatLKR(summary.netCompanyProfit)],
      ],
      filename: 'NovaGreen_Master_PnL_Statement.pdf',
      orientation: 'portrait',
    });
  };

  const exportCashFlowPdf = () => {
    exportBrandedPdf({
      title: 'Cash Flow Ledger & Running Liquidity Report',
      summaryCards: [
        { label: 'Cash Balance', value: formatLKR(summary.cashBalanceEstimate, true) },
        { label: 'Payouts Paid', value: formatLKR(summary.investorPayoutsPaid, true) },
        { label: 'Upcoming Liability', value: formatLKR(summary.upcomingPayoutLiability, true) },
      ],
      columns: ['Date', 'Flow', 'Category', 'Description', 'Inflow', 'Outflow', 'Running Balance'],
      rows: cashFlowLedger.map((r) => [
        r.date,
        r.type,
        r.category,
        r.description,
        r.inflow > 0 ? formatLKR(r.inflow) : '—',
        r.outflow > 0 ? formatLKR(r.outflow) : '—',
        formatLKR(r.runningBalance),
      ]),
      filename: 'NovaGreen_Cash_Flow_Ledger.pdf',
    });
  };

  const exportExpensesPdf = () => {
    exportBrandedPdf({
      title: `Expenses Report (${scopeFilter.toUpperCase()})`,
      columns: ['Code', 'Scope', 'Target', 'Category', 'Title', 'Date', 'Amount (Rs.)', 'Status'],
      rows: filteredExpenses.map((e) => [
        e.expense_code,
        e.scope,
        e.scope === 'branch'
          ? branches.find((b) => b.id === e.branch_id)?.name || ''
          : e.scope === 'project'
          ? projects.find((p) => p.id === e.project_id)?.name || ''
          : 'Head Office',
        e.category,
        e.title,
        e.expense_date,
        formatLKR(e.amount),
        e.status,
      ]),
      filename: 'NovaGreen_Expenses_Report.pdf',
    });
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <h1 className="text-2xl font-bold text-slate-900">
            {activeTab === 'expenses' ? 'Expenses' : activeTab === 'salary' ? 'Salary Sheets' : 'Accounting'}
          </h1>
          <InfoTip
            text={
              activeTab === 'expenses'
                ? isFinanceOrGlobal
                  ? 'Manage general, branch & project operational expenses with receipts and approvals.'
                  : 'View and submit branch expenses within your assigned territory scope.'
                : activeTab === 'salary'
                ? 'Customizable monthly staff salary sheets with custom allowances, bonuses, deductions, Excel/PDF exports & individual payslips.'
                : 'Financial statements, ledger entries, investor liabilities & audit trail.'
            }
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {Number(canViewExpensesTab) + Number(canViewSalaryTab) + Number(canViewAccountingTab) > 1 && (
            <div className="inline-flex rounded-xl bg-white border border-slate-200 p-1">
              {canViewExpensesTab && (
                <button
                  onClick={() => setTab('expenses')}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition ${
                    activeTab === 'expenses' ? 'bg-[#16A34A] text-white' : 'text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <Receipt className="w-3.5 h-3.5" /> Expenses
                </button>
              )}
              {canViewSalaryTab && (
                <button
                  onClick={() => setTab('salary')}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition ${
                    activeTab === 'salary' ? 'bg-[#16A34A] text-white' : 'text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <Calculator className="w-3.5 h-3.5" /> Salary Sheets
                </button>
              )}
              {canViewAccountingTab && (
                <button
                  onClick={() => setTab('accounting')}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition ${
                    activeTab === 'accounting' ? 'bg-[#16A34A] text-white' : 'text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <BookOpen className="w-3.5 h-3.5" /> Accounting Suite
                </button>
              )}
            </div>
          )}
          {(isAdmin || canPerform(permissions, 'accounting', 'export_excel')) && activeTab === 'expenses' && (
            <button
              onClick={exportFullAccountingWorkbook}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0D4A1F] text-[#C4E344] text-xs font-bold cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" /> Export Ledger (.xlsx)
            </button>
          )}
        </div>
      </div>

      {activeTab === 'salary' && canViewSalaryTab ? (
        <SalarySheetsPanel />
      ) : activeTab === 'expenses' ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex gap-2">
              {isFinanceOrGlobal ? (
                (['all', 'general', 'branch', 'project'] as const).map((sc) => (
                  <button
                    key={sc}
                    onClick={() => setScopeFilter(sc)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-semibold capitalize cursor-pointer ${
                      scopeFilter === sc ? 'bg-[#0D4A1F] text-white' : 'bg-white border border-slate-200 text-slate-600'
                    }`}
                  >
                    {sc === 'all' ? 'All Scopes' : `${sc} Expenses`}
                  </button>
                ))
              ) : (
                <span className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-[#0D4A1F] text-white">
                  My Scoped Branch Expenses
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5">
                <input
                  type="month"
                  value={expenseMonthFilter}
                  onChange={(e) => setExpenseMonthFilter(e.target.value)}
                  title="Filter expenses by month & year (blank = All History)"
                  className="bg-transparent text-xs font-semibold text-slate-700 outline-none"
                />
                {expenseMonthFilter && (
                  <button
                    type="button"
                    onClick={() => setExpenseMonthFilter('')}
                    className="text-[10px] font-bold text-emerald-700 hover:underline cursor-pointer"
                  >
                    All History
                  </button>
                )}
              </div>
              {(isAdmin || canPerform(permissions, 'expenses', 'export')) && (
                <button
                  onClick={exportExpensesPdf}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5" /> Expenses PDF
                </button>
              )}
              {(isAdmin ||
                canPerform(permissions, 'expenses', 'create_general') ||
                canPerform(permissions, 'expenses', 'create_project') ||
                ((availableZones.length > 0 || availableRegions.length > 0 || availableBranches.length > 0) &&
                  canPerform(permissions, 'expenses', 'create_branch'))) && (
                <button
                  onClick={() => {
                    const defBranch =
                      (currentUser?.branch_id &&
                        availableBranches.find((b) => b.id === currentUser.branch_id)) ||
                      (currentUser?.role === 'branch_manager' || currentUser?.role === 'bdo'
                        ? availableBranches[0]
                        : undefined);
                    const defReg =
                      (defBranch && availableRegions.find((r) => r.id === defBranch.region_id)) ||
                      (currentUser?.region_id &&
                        availableRegions.find((r) => r.id === currentUser.region_id)) ||
                      (currentUser?.role === 'regional_manager' ? availableRegions[0] : undefined);
                    const defZone =
                      (defReg && availableZones.find((z) => z.id === defReg.zone_id)) ||
                      (currentUser?.zone_id &&
                        availableZones.find((z) => z.id === currentUser.zone_id)) ||
                      availableZones[0];
                    setEditingExpId(null);
                    setExpForm({
                      scope: isAdmin || canPerform(permissions, 'expenses', 'create_general') ? 'general' : 'branch',
                      zone_id: defZone?.id || '',
                      region_id: defReg?.id || '',
                      branch_id: defBranch?.id || '',
                      project_id: projects[0]?.id || '',
                      category: 'Electricity / Light Bill',
                      title: '',
                      description: '',
                      amount: 50000,
                      expense_date: new Date().toISOString().slice(0, 10),
                      vendor_name: '',
                    });
                    setReceiptFile(null);
                    setShowAddExp(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-bold cursor-pointer"
                >
                  <Plus className="w-4 h-4" /> Record Expense
                </button>
              )}
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead>
                <tr className="text-xs uppercase text-slate-400 border-b border-slate-100 bg-slate-50/50">
                  <th className="py-3 px-4">Code / Date</th>
                  <th className="py-3 px-4">Scope &amp; Allocation</th>
                  <th className="py-3 px-4">Expense Details</th>
                  <th className="py-3 px-4">Vendor</th>
                  <th className="py-3 px-4">Amount</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Actions &amp; Voucher</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredExpenses.map((e) => {
                  const parsed = parseExpenseTerritory(e, branches, regions);
                  const target = formatExpenseTerritoryLabel(parsed, zones, regions, branches, projects, e.project_id);
                  return (
                    <tr key={e.id} className="hover:bg-slate-50/60">
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-900">{e.expense_code}</div>
                        <div className="text-xs text-slate-400">{e.expense_date}</div>
                      </td>
                      <td className="py-3 px-4">
                        <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[11px] font-semibold uppercase">
                          {parsed.level === 'branch' || parsed.level === 'region' || parsed.level === 'zone'
                            ? parsed.level
                            : e.scope}
                        </span>
                        <div className="text-xs text-slate-500 mt-0.5">{target}</div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900">{e.title}</div>
                        <div className="text-xs text-slate-400">{e.category}</div>
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600">{e.vendor_name || '—'}</td>
                      <td className="py-3 px-4 font-bold text-rose-600">{formatLKR(e.amount)}</td>
                      <td className="py-3 px-4">
                        {e.status === 'pending' && canPerform(permissions, 'expenses', 'approve') ? (
                          <button
                            onClick={() => handleApproveExpense(e.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#0D4A1F] hover:bg-[#083615] text-[#C4E344] text-xs font-bold cursor-pointer"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" /> Approve
                          </button>
                        ) : (
                          <span className="px-2.5 py-0.5 rounded-full bg-lime-100 text-[#0D4A1F] text-xs font-semibold capitalize">
                            {e.status}
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          {e.receipt_b2_file_name && (
                            <button
                              type="button"
                              onClick={() => void handleViewReceipt(e)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#E2E8F0] bg-white hover:border-[#0D4A1F] text-[#0D4A1F] text-xs font-bold cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5" /> View Receipt
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => void handlePrintExpenseVoucher(e, target)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#0D4A1F] hover:bg-[#083615] text-[#C4E344] text-xs font-bold cursor-pointer"
                          >
                            <Printer className="w-3.5 h-3.5" /> Voucher PDF
                          </button>
                          {(currentUser?.role === 'super_admin' || canPerform(permissions, 'expenses', 'approve')) && (
                            <>
                              <button
                                type="button"
                                onClick={() => openEditExpense(e)}
                                title="Edit Expense"
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer"
                              >
                                <Pencil className="w-3.5 h-3.5" /> Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDeleteExpense(e)}
                                title="Delete Expense"
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-rose-50 hover:bg-rose-600 hover:text-white text-rose-600 text-xs font-bold cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="space-y-5">
          <SriLankaAccountingSuitePanel />

          {/* Master P&L Reconciliation Card */}
          <div className="bg-white rounded-2xl border border-slate-200/80 p-6 shadow-sm">
            <h3 className="font-bold text-slate-900 text-base mb-4">Company-Wide Profit &amp; Loss Statement (P&amp;L)</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 text-sm">
              <div className="space-y-2.5">
                <div className="flex justify-between py-2 border-b border-slate-100">
                  <span className="text-slate-600">Total Project Returns (Harvests, Sales, Dividends)</span>
                  <span className="font-bold text-emerald-700">+ {formatLKR(summary.totalProjectReturns)}</span>
                </div>
                <div className="flex justify-between py-2 border-b border-slate-100">
                  <span className="text-slate-600">Project-Specific Operating Expenses</span>
                  <span className="font-semibold text-rose-600">− {formatLKR(summary.projectExpenses)}</span>
                </div>
                <div className="flex justify-between py-2 border-b border-slate-100">
                  <span className="text-slate-600">Branch-Level Overheads</span>
                  <span className="font-semibold text-rose-600">− {formatLKR(summary.branchExpenses)}</span>
                </div>
                <div className="flex justify-between py-2 border-b border-slate-100">
                  <span className="text-slate-600">General / Head Office Expenses</span>
                  <span className="font-semibold text-rose-600">− {formatLKR(summary.generalExpenses)}</span>
                </div>
                <div className="flex justify-between py-2 border-b border-slate-100">
                  <span className="text-slate-600">Multi-Tier Staff Commissions</span>
                  <span className="font-semibold text-rose-600">− {formatLKR(summary.totalCommissionsAllocated)}</span>
                </div>
                <div className="flex justify-between py-2 border-b border-slate-100">
                  <span className="text-slate-600">Accrued Investor Interest Obligation</span>
                  <span className="font-semibold text-rose-600">− {formatLKR(summary.totalInvestorInterestObligation)}</span>
                </div>
                <div className="flex justify-between py-3 px-3 rounded-xl bg-[#0D4A1F] text-white font-bold">
                  <span>NET COMPANY PROFIT / (LOSS)</span>
                  <span className={summary.netCompanyProfit >= 0 ? 'text-[#C4E344]' : 'text-rose-400'}>
                    {formatLKR(summary.netCompanyProfit)}
                  </span>
                </div>
              </div>

              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                <div className="text-xs font-bold uppercase text-slate-400">Cash Solvency &amp; Treasury Summary</div>
                <div className="flex justify-between text-xs">
                  <span>Gross Investor Capital Collected</span>
                  <span className="font-bold">{formatLKR(summary.grossCapitalCollected)}</span>
                </div>
                <div className="flex justify-between text-xs">
                  <span>Investor Payouts Disbursed to Date</span>
                  <span className="font-bold">{formatLKR(summary.investorPayoutsPaid)}</span>
                </div>
                <div className="flex justify-between text-xs">
                  <span>Upcoming Investor Payout Liability</span>
                  <span className="font-bold text-amber-700">{formatLKR(summary.upcomingPayoutLiability)}</span>
                </div>
                <div className="flex justify-between text-sm pt-2 border-t border-slate-200">
                  <span className="font-semibold">Estimated Treasury Cash Balance</span>
                  <span className="font-bold text-slate-900">{formatLKR(summary.cashBalanceEstimate)}</span>
                </div>
              </div>
            </div>
          </div>

          {/* Chronological Cash Flow Ledger */}
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm overflow-x-auto">
            <div className="px-5 py-3.5 border-b border-slate-100 font-bold text-slate-900 text-sm">
              Chronological Cash Flow Ledger
            </div>
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 text-slate-500 uppercase">
                <tr>
                  <th className="py-2.5 px-4">Date</th>
                  <th className="py-2.5 px-4">Type</th>
                  <th className="py-2.5 px-4">Category</th>
                  <th className="py-2.5 px-4">Description</th>
                  <th className="py-2.5 px-4 text-right">Inflow</th>
                  <th className="py-2.5 px-4 text-right">Outflow</th>
                  <th className="py-2.5 px-4 text-right">Running Balance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {cashFlowLedger.map((r, idx) => (
                  <tr key={idx}>
                    <td className="py-2.5 px-4 text-slate-500">{r.date}</td>
                    <td className="py-2.5 px-4">
                      <span className={`px-2 py-0.5 rounded font-semibold ${r.type === 'INFLOW' ? 'bg-lime-100 text-lime-800' : 'bg-rose-100 text-rose-700'}`}>
                        {r.type}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 font-medium">{r.category}</td>
                    <td className="py-2.5 px-4 text-slate-600">{r.description}</td>
                    <td className="py-2.5 px-4 text-right font-semibold text-emerald-700">
                      {r.inflow > 0 ? formatLKR(r.inflow) : '—'}
                    </td>
                    <td className="py-2.5 px-4 text-right font-semibold text-rose-600">
                      {r.outflow > 0 ? formatLKR(r.outflow) : '—'}
                    </td>
                    <td className="py-2.5 px-4 text-right font-bold text-slate-900">
                      {formatLKR(r.runningBalance)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ADD / EDIT EXPENSE MODAL */}
      {showAddExp && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full shadow-2xl overflow-hidden">
            <div className="px-5 py-4 bg-[#0D4A1F] text-white flex justify-between items-center">
              <h3 className="font-bold">{editingExpId ? 'Edit Expense Record' : 'Record New Expense'}</h3>
              <button onClick={() => { setShowAddExp(false); setEditingExpId(null); }}><X className="w-5 h-5" /></button>
            </div>
            <form onSubmit={handleAddExpense} className="p-5 space-y-3 text-sm">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <select value={expForm.scope} onChange={(e) => setExpForm({ ...expForm, scope: e.target.value as ExpenseScope })} className="rounded-xl border border-slate-200 px-3 py-2">
                  {(isAdmin || canPerform(permissions, 'expenses', 'create_general')) && <option value="general">General / Head Office</option>}
                  {(isFinanceOrGlobal || canPerform(permissions, 'expenses', 'create_branch')) && <option value="branch">Territory (Zone / Region / Branch)</option>}
                  {(isAdmin || canPerform(permissions, 'expenses', 'create_project')) && <option value="project">Project Expense</option>}
                </select>
                {(isAdmin || canPerform(permissions, 'expenses', 'create_project')) && expForm.scope === 'project' && (
                  <select value={expForm.project_id} onChange={(e) => setExpForm({ ...expForm, project_id: e.target.value })} className="rounded-xl border border-slate-200 px-3 py-2">
                    {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select>
                )}
              </div>
              {expForm.scope === 'branch' && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 bg-slate-50 p-3 rounded-xl border border-slate-200">
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Zone</label>
                    <select
                      value={expForm.zone_id}
                      disabled={!isFinanceOrGlobal && availableZones.length <= 1}
                      onChange={(e) =>
                        setExpForm({
                          ...expForm,
                          zone_id: e.target.value,
                          region_id: '',
                          branch_id: '',
                        })
                      }
                      className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-semibold disabled:bg-slate-100"
                    >
                      {availableZones.map((z) => (
                        <option key={z.id} value={z.id}>{z.name}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Region</label>
                    <select
                      value={expForm.region_id}
                      disabled={!canPickZoneLevel && formRegions.length <= 1}
                      onChange={(e) =>
                        setExpForm({
                          ...expForm,
                          region_id: e.target.value,
                          branch_id: '',
                        })
                      }
                      className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-semibold disabled:bg-slate-100"
                    >
                      {canPickZoneLevel && <option value="">Entire Zone (Zone-Level)</option>}
                      {formRegions.map((r) => (
                        <option key={r.id} value={r.id}>{r.name}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Branch</label>
                    <select
                      value={expForm.branch_id}
                      disabled={!canPickRegionLevel && formBranches.length <= 1}
                      onChange={(e) => {
                        const bId = e.target.value;
                        const br = branches.find((b) => b.id === bId);
                        const reg = br ? regions.find((r) => r.id === br.region_id) : undefined;
                        setExpForm({
                          ...expForm,
                          branch_id: bId,
                          region_id: br?.region_id || expForm.region_id,
                          zone_id: reg?.zone_id || expForm.zone_id,
                        });
                      }}
                      className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-semibold disabled:bg-slate-100"
                    >
                      {canPickRegionLevel && expForm.region_id && (
                        <option value="">Entire Region (Region-Level)</option>
                      )}
                      {!expForm.region_id && canPickZoneLevel && (
                        <option value="">All Zone Branches</option>
                      )}
                      {formBranches.map((b) => (
                        <option key={b.id} value={b.id}>{b.name}</option>
                      ))}
                    </select>
                  </div>
                </div>
              )}
              <input required placeholder="Expense Title *" value={expForm.title} onChange={(e) => setExpForm({ ...expForm, title: e.target.value })} className="w-full rounded-xl border border-slate-200 px-3 py-2" />
              <div className="grid grid-cols-2 gap-3">
                <select
                  required
                  value={expForm.category}
                  onChange={(e) => setExpForm({ ...expForm, category: e.target.value })}
                  className="rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white"
                >
                  <option value="Rent & Lease">Rent & Lease</option>
                  <option value="Electricity / Light Bill">Electricity / Light Bill</option>
                  <option value="Water Bill">Water Bill</option>
                  <option value="Salaries & Wages">Salaries & Wages</option>
                  <option value="Staff Salaries & Allowances">Staff Salaries & Allowances</option>
                  <option value="Fertilizer & Plantation Inputs">Fertilizer & Plantation Inputs</option>
                  <option value="Maintenance & Repairs">Maintenance & Repairs</option>
                  <option value="Marketing & Operations">Marketing & Operations</option>
                  <option value="Operations & Utilities">Operations & Utilities</option>
                  <option value="Other Expenses">Other Expenses</option>
                </select>
                <input placeholder="Vendor / Payee" value={expForm.vendor_name} onChange={(e) => setExpForm({ ...expForm, vendor_name: e.target.value })} className="rounded-xl border border-slate-200 px-3 py-2" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <input type="number" min={1} required value={expForm.amount} onChange={(e) => setExpForm({ ...expForm, amount: Number(e.target.value) })} className="rounded-xl border border-slate-200 px-3 py-2 font-bold" />
                <input type="date" value={expForm.expense_date} onChange={(e) => setExpForm({ ...expForm, expense_date: e.target.value })} className="rounded-xl border border-slate-200 px-3 py-2" />
              </div>
              <label className="flex items-center gap-2 p-3 rounded-xl border border-dashed border-slate-300 bg-slate-50 text-xs cursor-pointer">
                <Upload className="w-4 h-4 text-[#0D4A1F]" />
                <span>{receiptFile ? `Attached: ${receiptFile.name} (auto WebP on save)` : editingExpId ? 'Replace Receipt Image / PDF (optional)' : 'Attach Bill / Receipt Image or PDF'}</span>
                <input type="file" accept="image/*,.pdf" className="hidden" onChange={(e) => setReceiptFile(e.target.files?.[0] || null)} />
              </label>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => { setShowAddExp(false); setEditingExpId(null); }} className="px-4 py-2 rounded-xl border border-slate-200 font-semibold">Cancel</button>
                <button
                  type="submit"
                  disabled={savingExp}
                  className="px-4 py-2 rounded-xl bg-[#0D4A1F] hover:bg-[#083615] disabled:opacity-50 font-bold text-[#C4E344] cursor-pointer"
                >
                  {savingExp ? 'Saving Voucher...' : editingExpId ? 'Save Changes' : 'Submit Expense'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      <ReceiptPreviewModal target={previewTarget} onClose={closePreview} />
    </div>
  );
}
