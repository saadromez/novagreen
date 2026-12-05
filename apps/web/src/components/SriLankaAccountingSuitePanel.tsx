'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  buildSriLankaAccountingSuite,
  DEFAULT_CHART_OF_ACCOUNTS,
  formatLKR,
  getSriLankaFiscalPeriods,
  type BankReconRecord,
  type ChartOfAccountItem,
  type FixedAssetRecord,
  type ManualJournalEntry,
  type OpeningBalanceMap,
} from '@novagreen/shared';
import { useApp } from '@/components/AppProvider';
import { getSupabaseBrowser } from '@/lib/supabase';
import {
  exportBrandedPdf,
  exportCsvFile,
  exportMultiSheetExcel,
  exportWhtCertificatePdf,
  triggerBlobDownload,
} from '@/lib/exports';
import {
  ArrowLeftRight,
  BookOpen,
  Calendar,
  CheckCircle2,
  Database,
  Download,
  FileArchive,
  FileSpreadsheet,
  FileText,
  History,
  Landmark,
  Lock,
  Plus,
  RotateCcw,
  Scale,
  ShieldAlert,
  Trash2,
  Unlock,
  Wallet,
} from 'lucide-react';

type MainCategoryId = 'statements' | 'double_entry' | 'investor_cash' | 'tax_assets' | 'controls_audit';

type SubReportId =
  | 'trial_balance'
  | 'general_ledger'
  | 'double_entry_pairs'
  | 'income_statement'
  | 'balance_sheet'
  | 'cash_flow'
  | 'wht'
  | 'apit'
  | 'cit'
  | 'vat_sscl'
  | 'fixed_assets'
  | 'maturity'
  | 'project_roi'
  | 'branch_zone'
  | 'bank_recon'
  | 'manual_journal'
  | 'period_closing'
  | 'cash_ar_ap'
  | 'audit_log';

export function SriLankaAccountingSuitePanel() {
  const {
    currentUser,
    zones,
    regions,
    branches,
    users,
    investors,
    proposals,
    payouts,
    commissions,
    projects,
    allocations,
    revenues,
    expenses,
    auditLogs,
    refreshAll,
    apiFetch,
  } = useApp();

  const periods = useMemo(() => getSriLankaFiscalPeriods(), []);
  const [selectedPeriodId, setSelectedPeriodId] = useState<string>(periods[0]?.id || 'ALL_TIME');
  const [startDate, setStartDate] = useState<string>(periods[0]?.startDate || '2025-04-01');
  const [endDate, setEndDate] = useState<string>(periods[0]?.endDate || '2026-03-31');
  const [whtRatePct, setWhtRatePct] = useState<number>(5);
  const [citRatePct, setCitRatePct] = useState<number>(30);
  const [activeCategory, setActiveCategory] = useState<MainCategoryId>('statements');
  const [activeReport, setActiveReport] = useState<SubReportId>('trial_balance');
  const [glSearch, setGlSearch] = useState('');
  const [auditPackBusy, setAuditPackBusy] = useState(false);

  // Persisted settings state (Fixed Assets, CoA, Bank Recon, Opening Balances, Manual Journals, Period Locks)
  const [fixedAssets, setFixedAssets] = useState<FixedAssetRecord[]>([]);
  const [bankReconMatches, setBankReconMatches] = useState<Record<string, BankReconRecord>>({});
  const [coaOverrides, setCoaOverrides] = useState<ChartOfAccountItem[] | undefined>(undefined);
  const [openingBalances, setOpeningBalances] = useState<OpeningBalanceMap>({});
  const [manualJournals, setManualJournals] = useState<ManualJournalEntry[]>([]);
  const [closedPeriods, setClosedPeriods] = useState<string[]>([]);
  const [periodMonthInput, setPeriodMonthInput] = useState<string>(new Date().toISOString().slice(0, 7));
  const [ledgerMessage, setLedgerMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [mjForm, setMjForm] = useState({
    entryDate: new Date().toISOString().slice(0, 10),
    voucherNo: `JV-${new Date().getFullYear()}-001`,
    drCode: '5300',
    crCode: '1010',
    amount: 10000,
    particulars: '',
  });

  // Add Fixed Asset inline form
  const [showAddAsset, setShowAddAsset] = useState(false);
  const [assetForm, setAssetForm] = useState<Omit<FixedAssetRecord, 'id'>>({
    asset_code: `FA-${new Date().getFullYear()}-001`,
    name: '',
    category: 'Office Equipment',
    branch_or_project: 'Colombo Head Office',
    purchase_date: new Date().toISOString().slice(0, 10),
    cost_lkr: 250000,
    useful_life_years: 5,
    depreciation_rate_pct: 20,
  });

  const activeCoa = coaOverrides || DEFAULT_CHART_OF_ACCOUNTS;

  useEffect(() => {
    const loadSavedAccountingSettings = async () => {
      const sb = getSupabaseBrowser();
      const { data } = await sb
        .from('system_settings')
        .select('key, value')
        .in('key', [
          'fixed_assets_register',
          'bank_recon_matches',
          'chart_of_accounts',
          'fiscal_rates',
          'coa_opening_balances',
          'manual_journal_entries',
          'closed_accounting_periods',
        ]);
      if (!data) return;
      for (const row of data) {
        if (row.key === 'fixed_assets_register' && Array.isArray(row.value)) {
          setFixedAssets(row.value as FixedAssetRecord[]);
        } else if (row.key === 'bank_recon_matches' && row.value && typeof row.value === 'object') {
          setBankReconMatches(row.value as Record<string, BankReconRecord>);
        } else if (row.key === 'chart_of_accounts' && Array.isArray(row.value)) {
          setCoaOverrides(row.value as ChartOfAccountItem[]);
        } else if (row.key === 'fiscal_rates' && row.value && typeof row.value === 'object') {
          const r = row.value as { whtRatePct?: number; citRatePct?: number };
          if (r.whtRatePct !== undefined) setWhtRatePct(Number(r.whtRatePct));
          if (r.citRatePct !== undefined) setCitRatePct(Number(r.citRatePct));
        } else if (row.key === 'coa_opening_balances' && row.value && typeof row.value === 'object') {
          setOpeningBalances(row.value as OpeningBalanceMap);
        } else if (row.key === 'manual_journal_entries' && Array.isArray(row.value)) {
          setManualJournals(row.value as ManualJournalEntry[]);
        } else if (row.key === 'closed_accounting_periods' && Array.isArray(row.value)) {
          setClosedPeriods(row.value as string[]);
        }
      }
    };
    void loadSavedAccountingSettings();
  }, []);

  const suite = useMemo(
    () =>
      buildSriLankaAccountingSuite({
        startDate,
        endDate,
        whtRatePct,
        citRatePct,
        accounts: coaOverrides,
        fixedAssets,
        bankReconMatches,
        openingBalances,
        manualJournals,
        zones,
        regions,
        branches,
        users,
        investors,
        proposals,
        payouts,
        commissions,
        projects,
        allocations,
        revenues,
        expenses,
      }),
    [
      startDate,
      endDate,
      whtRatePct,
      citRatePct,
      coaOverrides,
      fixedAssets,
      bankReconMatches,
      openingBalances,
      manualJournals,
      zones,
      regions,
      branches,
      users,
      investors,
      proposals,
      payouts,
      commissions,
      projects,
      allocations,
      revenues,
      expenses,
    ]
  );

  const handlePeriodSelect = (pid: string) => {
    setSelectedPeriodId(pid);
    const p = periods.find((x) => x.id === pid);
    if (p) {
      setStartDate(p.startDate);
      setEndDate(p.endDate);
    }
  };

  const persistSetting = async (key: string, value: unknown) => {
    const sb = getSupabaseBrowser();
    await sb.from('system_settings').upsert({ key, value });
  };

  const logAccountingAudit = async (
    action: string,
    entityType: string,
    entityId: string | null,
    details: Record<string, unknown>
  ) => {
    const sb = getSupabaseBrowser();
    await sb.from('audit_logs').insert({
      actor_id: currentUser?.id || null,
      actor_name: currentUser?.full_name || 'Finance Admin',
      actor_role: currentUser?.role || 'finance_admin',
      action,
      entity_type: entityType,
      entity_id: entityId,
      details,
    });
    await refreshAll();
  };

  const handlePostManualJournal = async (e: React.FormEvent) => {
    e.preventDefault();
    setLedgerMessage(null);
    const monthKey = mjForm.entryDate.slice(0, 7);
    if (closedPeriods.includes(monthKey)) {
      setLedgerMessage({
        type: 'err',
        text: `Period ${monthKey} is LOCKED. Reopen the period in Period Closing before posting journals.`,
      });
      return;
    }
    if (mjForm.drCode === mjForm.crCode) {
      setLedgerMessage({ type: 'err', text: 'Debit and Credit accounts must be different.' });
      return;
    }
    if (Number(mjForm.amount) <= 0 || !mjForm.particulars.trim()) {
      setLedgerMessage({ type: 'err', text: 'Enter a valid positive amount and narration.' });
      return;
    }
    const newEntry: ManualJournalEntry = {
      id: crypto.randomUUID(),
      entryDate: mjForm.entryDate,
      voucherNo: mjForm.voucherNo.trim() || `JV-${manualJournals.length + 1}`,
      drCode: mjForm.drCode,
      crCode: mjForm.crCode,
      amount: Math.round(Number(mjForm.amount) * 100) / 100,
      particulars: mjForm.particulars.trim(),
      postedBy: currentUser?.full_name || 'Finance Admin',
      createdAt: new Date().toISOString(),
      status: 'posted',
    };
    const next = [newEntry, ...manualJournals];
    setManualJournals(next);
    await persistSetting('manual_journal_entries', next);
    await logAccountingAudit('MANUAL_JOURNAL_POSTED', 'manual_journal', null, {
      voucherNo: newEntry.voucherNo,
      entryDate: newEntry.entryDate,
      drCode: newEntry.drCode,
      crCode: newEntry.crCode,
      amount: newEntry.amount,
      particulars: newEntry.particulars,
    });
    setMjForm({
      ...mjForm,
      voucherNo: `JV-${new Date().getFullYear()}-${String(next.length + 1).padStart(3, '0')}`,
      particulars: '',
    });
    setLedgerMessage({ type: 'ok', text: `Posted double-entry voucher ${newEntry.voucherNo}.` });
  };

  const handleReverseManualJournal = async (orig: ManualJournalEntry) => {
    const revDate = new Date().toISOString().slice(0, 10);
    const monthKey = revDate.slice(0, 7);
    if (closedPeriods.includes(monthKey)) {
      setLedgerMessage({
        type: 'err',
        text: `Current month ${monthKey} is LOCKED. Reopen ${monthKey} to post a reversal voucher.`,
      });
      return;
    }
    const reason = prompt(`Enter mandatory audit reason to reverse ${orig.voucherNo}:`, 'Correction of entry');
    if (!reason || !reason.trim()) return;
    const revEntry: ManualJournalEntry = {
      id: crypto.randomUUID(),
      entryDate: revDate,
      voucherNo: `REV-${orig.voucherNo}`,
      drCode: orig.crCode,
      crCode: orig.drCode,
      amount: orig.amount,
      particulars: orig.particulars,
      postedBy: currentUser?.full_name || 'Finance Admin',
      createdAt: new Date().toISOString(),
      status: 'posted',
      reversalOfId: orig.id,
      reversalReason: reason.trim(),
    };
    const next = [
      revEntry,
      ...manualJournals.map((m) => (m.id === orig.id ? { ...m, status: 'reversed' as const } : m)),
    ];
    setManualJournals(next);
    await persistSetting('manual_journal_entries', next);
    await logAccountingAudit('MANUAL_JOURNAL_REVERSED', 'manual_journal', null, {
      originalVoucher: orig.voucherNo,
      reversalVoucher: revEntry.voucherNo,
      amount: orig.amount,
      reason: reason.trim(),
    });
    setLedgerMessage({ type: 'ok', text: `Immutable reversal ${revEntry.voucherNo} posted.` });
  };

  const handleSaveOpeningBalances = async () => {
    await persistSetting('coa_opening_balances', openingBalances);
    await logAccountingAudit('OPENING_BALANCES_UPDATED', 'opening_balances', null, {
      accountsCount: Object.keys(openingBalances).length,
    });
    setLedgerMessage({ type: 'ok', text: 'Chart of Accounts opening balances saved to General Ledger.' });
  };

  const handleTogglePeriodLock = async (monthKey: string) => {
    if (!/^\d{4}-\d{2}$/.test(monthKey)) return;
    const isClosed = closedPeriods.includes(monthKey);
    const next = isClosed
      ? closedPeriods.filter((m) => m !== monthKey)
      : [...closedPeriods, monthKey].sort().reverse();
    setClosedPeriods(next);
    await persistSetting('closed_accounting_periods', next);
    await logAccountingAudit(
      isClosed ? 'PERIOD_REOPENED' : 'PERIOD_CLOSED',
      'accounting_period',
      null,
      { month: monthKey }
    );
  };

  const handleAddFixedAsset = async (e: React.FormEvent) => {
    e.preventDefault();
    const next: FixedAssetRecord[] = [
      ...fixedAssets,
      { id: crypto.randomUUID(), ...assetForm },
    ];
    setFixedAssets(next);
    await persistSetting('fixed_assets_register', next);
    setShowAddAsset(false);
    setAssetForm({
      ...assetForm,
      asset_code: `FA-${new Date().getFullYear()}-${String(next.length + 1).padStart(3, '0')}`,
      name: '',
    });
  };

  const handleDeleteAsset = async (id: string) => {
    const next = fixedAssets.filter((a) => a.id !== id);
    setFixedAssets(next);
    await persistSetting('fixed_assets_register', next);
  };

  const toggleBankMatch = async (txId: string, defaultDate: string) => {
    const existing = bankReconMatches[txId];
    const next: Record<string, BankReconRecord> = {
      ...bankReconMatches,
      [txId]: {
        txId,
        matched: !existing?.matched,
        statementDate: existing?.statementDate || defaultDate,
        bankNotes: existing?.bankNotes || '',
      },
    };
    setBankReconMatches(next);
    await persistSetting('bank_recon_matches', next);
  };

  const handleDownloadAuditPackZip = async () => {
    setAuditPackBusy(true);
    try {
      const res = await apiFetch(
        `/api/admin/audit-pack?startDate=${encodeURIComponent(startDate)}&endDate=${encodeURIComponent(
          endDate
        )}&whtRatePct=${whtRatePct}&citRatePct=${citRatePct}`
      );
      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: 'Audit pack export failed' }));
        alert(err.error || 'Audit pack export failed');
        return;
      }
      const blob = await res.blob();
      triggerBlobDownload(blob, `NovaGreen_Audit_Pack_${startDate}_to_${endDate}.zip`);
    } finally {
      setAuditPackBusy(false);
    }
  };

  const handleExportFormulaExcel = () => {
    const tbRows = suite.trialBalance.map((t) => ({
      AccountCode: t.accountCode,
      AccountName: t.accountName,
      Type: t.accountType,
      DebitLKR: t.totalDebit,
      CreditLKR: t.totalCredit,
      NetBalanceLKR: t.netBalance,
      Side: t.balanceSide,
    }));
    const tbLastRow = tbRows.length + 1;

    exportMultiSheetExcel(
      [
        {
          sheetName: 'Trial_Balance',
          rows: tbRows,
          formulaCells:
            tbRows.length > 0
              ? [
                  { cell: `A${tbLastRow + 1}`, formula: '"TOTALS"', value: 0 },
                  {
                    cell: `D${tbLastRow + 1}`,
                    formula: `SUM(D2:D${tbLastRow})`,
                    value: suite.trialBalanceTotalDebit,
                  },
                  {
                    cell: `E${tbLastRow + 1}`,
                    formula: `SUM(E2:E${tbLastRow})`,
                    value: suite.trialBalanceTotalCredit,
                  },
                ]
              : [],
        },
        {
          sheetName: 'General_Ledger',
          rows: suite.journalEntries.map((j) => ({
            Date: j.date,
            Voucher: j.voucherNo,
            Code: j.accountCode,
            Account: j.accountName,
            Particulars: j.particulars,
            PostedBy: j.postedBy,
            DebitLKR: j.debit,
            CreditLKR: j.credit,
          })),
          formulaCells:
            suite.journalEntries.length > 0
              ? [
                  {
                    cell: `G${suite.journalEntries.length + 2}`,
                    formula: `SUM(G2:G${suite.journalEntries.length + 1})`,
                    value: suite.trialBalanceTotalDebit,
                  },
                  {
                    cell: `H${suite.journalEntries.length + 2}`,
                    formula: `SUM(H2:H${suite.journalEntries.length + 1})`,
                    value: suite.trialBalanceTotalCredit,
                  },
                ]
              : [],
        },
        {
          sheetName: 'WHT_AIT_Schedule',
          rows: suite.whtSchedule.map((w) => ({
            Investor: w.investorName,
            NIC_TIN: w.nicOrTin,
            Proposal: w.proposalNo,
            DueDate: w.dueDate,
            GrossInterestLKR: w.grossInterest,
            WHT_Pct: w.whtRatePct,
            TaxDeductedLKR: w.whtDeducted,
            NetPayableLKR: w.netPayable,
          })),
        },
        {
          sheetName: 'APIT_Commission_Tax',
          rows: suite.apitSummary.map((a) => ({
            Code: a.employeeCode,
            Name: a.fullName,
            NIC: a.nic,
            Role: a.role,
            EarnedLKR: a.totalEarned,
            PaidLKR: a.totalPaid,
            EstAPIT_LKR: a.estimatedApitTax,
          })),
        },
        {
          sheetName: 'Maturity_Schedule',
          rows: suite.upcomingMaturitiesList.map((m) => ({
            DueDate: m.dueDate,
            DaysOut: m.daysFromNow,
            Investor: m.investorName,
            Proposal: m.proposalNo,
            Type: m.payoutType,
            AmountLKR: m.amount,
            Status: m.status,
          })),
        },
      ],
      `NovaGreen_LKAS1_Audit_Workbook_${startDate}_to_${endDate}.xlsx`
    );
  };

  const handleExportActivePdf = () => {
    if (activeReport === 'trial_balance') {
      exportBrandedPdf({
        title: 'Trial Balance (LKAS 1)',
        subtitle: `Period: ${startDate} to ${endDate}`,
        columns: ['Code', 'Account Name', 'Type', 'Debit (LKR)', 'Credit (LKR)', 'Net Balance'],
        rows: [
          ...suite.trialBalance.map((t) => [
            t.accountCode,
            t.accountName,
            t.accountType,
            formatLKR(t.totalDebit),
            formatLKR(t.totalCredit),
            `${formatLKR(t.netBalance)} ${t.balanceSide}`,
          ]),
          [
            'TOTAL',
            'Balanced Double-Entry Check',
            '',
            formatLKR(suite.trialBalanceTotalDebit),
            formatLKR(suite.trialBalanceTotalCredit),
            suite.trialBalanceTotalDebit === suite.trialBalanceTotalCredit ? 'BALANCED' : 'VARIANCE',
          ],
        ],
        filename: `Trial_Balance_${startDate}_${endDate}.pdf`,
      });
    } else if (activeReport === 'balance_sheet') {
      const bs = suite.balanceSheet;
      exportBrandedPdf({
        title: 'Statement of Financial Position (Balance Sheet)',
        subtitle: `As at ${endDate} (Sri Lanka LKAS 1)`,
        orientation: 'portrait',
        columns: ['Classification', 'Line Item', 'Amount (LKR)'],
        rows: [
          ['Non-Current Asset', 'Capital Deployed in Projects & Farms', formatLKR(bs.projectAssetsDeployed)],
          ['Non-Current Asset', 'Property, Plant & Equipment (Cost)', formatLKR(bs.fixedAssetsGrossCost)],
          ['Non-Current Asset', 'Less: Accumulated Depreciation', `(${formatLKR(bs.lessAccumulatedDepreciation)})`],
          ['Current Asset', 'Cash & Bank Balances', formatLKR(bs.cashAndBank)],
          ['TOTAL ASSETS', 'Total Assets', formatLKR(bs.totalAssets)],
          ['Liability', 'Investor Principal Liabilities', formatLKR(bs.investorPrincipalLiability)],
          ['Liability', 'Accrued Investor Interest Payable', formatLKR(bs.accruedInterestPayable)],
          ['Liability', 'Unpaid Staff Commissions', formatLKR(bs.commissionsPayable)],
          ['Liability', 'WHT / Statutory Taxes Payable', formatLKR(bs.statutoryTaxPayable)],
          ['Equity', 'Current Period Earnings & Reserves', formatLKR(bs.totalEquity)],
          ['TOTAL LIAB & EQUITY', 'Total Liabilities & Equity', formatLKR(bs.totalLiabilitiesAndEquity)],
        ],
        filename: `Balance_Sheet_${endDate}.pdf`,
      });
    } else {
      exportBrandedPdf({
        title: 'Sri Lanka Statutory & Management Schedule',
        subtitle: `Period: ${startDate} to ${endDate}`,
        columns: ['Date / Code', 'Reference / Name', 'Category', 'Amount (LKR)'],
        rows: suite.journalEntries.slice(0, 120).map((j) => [
          j.date,
          `${j.voucherNo} — ${j.accountName}`,
          j.particulars,
          j.debit > 0 ? `${formatLKR(j.debit)} DR` : `${formatLKR(j.credit)} CR`,
        ]),
        filename: `NovaGreen_${activeReport}_${endDate}.pdf`,
      });
    }
  };

  const filteredGl = useMemo(() => {
    const q = glSearch.trim().toLowerCase();
    if (!q) return suite.journalEntries;
    return suite.journalEntries.filter(
      (j) =>
        j.voucherNo.toLowerCase().includes(q) ||
        j.accountName.toLowerCase().includes(q) ||
        j.particulars.toLowerCase().includes(q) ||
        j.postedBy.toLowerCase().includes(q)
    );
  }, [suite.journalEntries, glSearch]);

  const filteredPairs = useMemo(() => {
    const q = glSearch.trim().toLowerCase();
    if (!q) return suite.doubleEntryPairs;
    return suite.doubleEntryPairs.filter(
      (p) =>
        p.voucherNo.toLowerCase().includes(q) ||
        p.sourceModule.toLowerCase().includes(q) ||
        p.drName.toLowerCase().includes(q) ||
        p.crName.toLowerCase().includes(q) ||
        p.particulars.toLowerCase().includes(q)
    );
  }, [suite.doubleEntryPairs, glSearch]);

  const categories: Array<{
    id: MainCategoryId;
    label: string;
    tabs: Array<{ id: SubReportId; label: string }>;
  }> = [
    {
      id: 'statements',
      label: '1. Financial Statements',
      tabs: [
        { id: 'trial_balance', label: 'Trial Balance' },
        { id: 'income_statement', label: 'Profit & Loss (P&L)' },
        { id: 'balance_sheet', label: 'Balance Sheet' },
        { id: 'cash_flow', label: 'Cash Flow Statement' },
      ],
    },
    {
      id: 'double_entry',
      label: '2. Double-Entry & Journals',
      tabs: [
        { id: 'double_entry_pairs', label: 'Double-Entry Ledger (DR / CR)' },
        { id: 'general_ledger', label: 'Split General Ledger' },
        { id: 'manual_journal', label: 'Manual Journal & Opening' },
      ],
    },
    {
      id: 'investor_cash',
      label: '3. Investor Pool & Cash',
      tabs: [
        { id: 'cash_ar_ap', label: 'Cash Book, Petty Cash & AR/AP' },
        { id: 'maturity', label: 'Upcoming Payouts (30/60/90d)' },
        { id: 'bank_recon', label: 'Bank Reconciliation' },
      ],
    },
    {
      id: 'tax_assets',
      label: '4. Tax & Fixed Assets',
      tabs: [
        { id: 'wht', label: 'WHT / AIT' },
        { id: 'apit', label: 'APIT / Payroll' },
        { id: 'cit', label: 'CIT Tax' },
        { id: 'vat_sscl', label: 'VAT / SSCL' },
        { id: 'fixed_assets', label: 'Fixed Assets' },
      ],
    },
    {
      id: 'controls_audit',
      label: '5. Branches, Lock & Audit',
      tabs: [
        { id: 'project_roi', label: 'Project ROI' },
        { id: 'branch_zone', label: 'Branch & Zone OpEx' },
        { id: 'period_closing', label: 'Month Lock (Close Period)' },
        { id: 'audit_log', label: 'Audit Trail' },
      ],
    },
  ];

  const currentCategory = categories.find((c) => c.id === activeCategory) || categories[0];

  const handleCategorySelect = (catId: MainCategoryId) => {
    setActiveCategory(catId);
    const found = categories.find((c) => c.id === catId);
    if (found && !found.tabs.some((t) => t.id === activeReport)) {
      setActiveReport(found.tabs[0].id);
    }
  };

  return (
    <div className="space-y-4">
      {/* Unified Executive Filter & Export Header */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold ${
                Math.abs(suite.trialBalanceTotalDebit - suite.trialBalanceTotalCredit) < 0.05
                  ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                  : 'bg-amber-50 text-amber-800 border border-amber-200'
              }`}
            >
              <Scale className="w-3.5 h-3.5" />
              {Math.abs(suite.trialBalanceTotalDebit - suite.trialBalanceTotalCredit) < 0.05
                ? 'Books Balanced (DR = CR)'
                : 'Ledger Variance'}
            </span>
            {closedPeriods.length > 0 && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-slate-100 text-slate-700 text-xs font-semibold">
                <Lock className="w-3 h-3" /> {closedPeriods.length} Closed Month(s)
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleExportFormulaExcel}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-bold cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" /> Export Excel
            </button>
            <button
              type="button"
              onClick={handleExportActivePdf}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5" /> Print PDF
            </button>
            <button
              type="button"
              onClick={() => exportCsvFile(suite.bulkBankTransferCsvRows, `Bulk_Bank_Transfers_${endDate}.csv`)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" /> Bank CSV
            </button>
            <button
              type="button"
              disabled={auditPackBusy}
              onClick={handleDownloadAuditPackZip}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#0D4A1F] text-[#C4E344] text-xs font-bold cursor-pointer disabled:opacity-60"
            >
              <FileArchive className="w-3.5 h-3.5" />
              {auditPackBusy ? 'Packing ZIP...' : 'Audit ZIP'}
            </button>
          </div>
        </div>

        {/* Period & Tax Rate Filters */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 pt-2 border-t border-slate-100 text-xs">
          <label className="lg:col-span-2">
            <span className="text-slate-400 font-semibold flex items-center gap-1 mb-1">
              <Calendar className="w-3 h-3" /> Financial Year
            </span>
            <select
              value={selectedPeriodId}
              onChange={(e) => handlePeriodSelect(e.target.value)}
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold bg-slate-50"
            >
              {periods.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
              <option value="CUSTOM">Custom Date Range</option>
            </select>
          </label>
          <label>
            <span className="text-slate-400 font-semibold block mb-1">From Date</span>
            <input
              type="date"
              value={startDate}
              onChange={(e) => {
                setSelectedPeriodId('CUSTOM');
                setStartDate(e.target.value);
              }}
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
            />
          </label>
          <label>
            <span className="text-slate-400 font-semibold block mb-1">To Date</span>
            <input
              type="date"
              value={endDate}
              onChange={(e) => {
                setSelectedPeriodId('CUSTOM');
                setEndDate(e.target.value);
              }}
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
            />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label>
              <span className="text-slate-400 font-semibold block mb-1">WHT %</span>
              <input
                type="number"
                step="0.5"
                value={whtRatePct}
                onChange={(e) => setWhtRatePct(Number(e.target.value))}
                className="w-full rounded-xl border border-slate-200 px-2.5 py-2 text-xs font-bold"
              />
            </label>
            <label>
              <span className="text-slate-400 font-semibold block mb-1">CIT %</span>
              <input
                type="number"
                step="1"
                value={citRatePct}
                onChange={(e) => setCitRatePct(Number(e.target.value))}
                className="w-full rounded-xl border border-slate-200 px-2.5 py-2 text-xs font-bold"
              />
            </label>
          </div>
        </div>

        {/* Clean 5-Category Top Navigation + Contextual Sub-Report Selector */}
        <div className="pt-2 border-t border-slate-100 space-y-2.5">
          <div className="flex flex-wrap gap-1.5">
            {categories.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => handleCategorySelect(cat.id)}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold transition cursor-pointer ${
                  activeCategory === cat.id
                    ? 'bg-[#0D4A1F] text-[#C4E344] shadow-xs'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-1.5 pl-0.5">
            {currentCategory.tabs.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveReport(t.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                  activeReport === t.id
                    ? 'bg-[#16A34A] text-white'
                    : 'bg-emerald-50/70 text-emerald-900 hover:bg-emerald-100'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Investor Solvency Reserve Summary (Shown specifically inside Investor Pool & Cash tab) */}
      {activeCategory === 'investor_cash' && (
        <div className="bg-[#0D4A1F] text-white rounded-2xl p-4 shadow-xs border border-emerald-900/50">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#C4E344]">
              <Wallet className="w-4 h-4" /> Investor Liability &amp; Solvency Reserve Pool
            </div>
            <span
              className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold ${
                suite.investorLiabilitySummary.cashReserveCoverageRatioPct >= 100
                  ? 'bg-[#16A34A] text-white'
                  : 'bg-amber-500 text-slate-950'
              }`}
            >
              {suite.investorLiabilitySummary.cashReserveCoverageRatioPct >= 100 ? (
                <CheckCircle2 className="w-3 h-3" />
              ) : (
                <ShieldAlert className="w-3 h-3" />
              )}
              90d Reserve Coverage: {suite.investorLiabilitySummary.cashReserveCoverageRatioPct.toFixed(1)}%
            </span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-xs">
            <div className="p-2.5 rounded-xl bg-white/5 border border-white/10">
              <div className="text-slate-300 text-[10px] uppercase">Outstanding Principal</div>
              <div className="font-extrabold text-sm text-white mt-0.5">
                {formatLKR(suite.investorLiabilitySummary.totalPrincipalOutstanding)}
              </div>
            </div>
            <div className="p-2.5 rounded-xl bg-white/5 border border-white/10">
              <div className="text-slate-300 text-[10px] uppercase">Benefits Paid</div>
              <div className="font-extrabold text-sm text-[#C4E344] mt-0.5">
                {formatLKR(suite.investorLiabilitySummary.benefitsAlreadyPaid)}
              </div>
            </div>
            <div className="p-2.5 rounded-xl bg-white/5 border border-white/10">
              <div className="text-slate-300 text-[10px] uppercase">Due &amp; Overdue Outflow</div>
              <div className="font-extrabold text-sm text-amber-300 mt-0.5">
                {formatLKR(suite.investorLiabilitySummary.benefitsDueUnpaid + suite.investorLiabilitySummary.overdueObligations)}
              </div>
            </div>
            <div className="p-2.5 rounded-xl bg-white/5 border border-white/10">
              <div className="text-slate-300 text-[10px] uppercase">Capital Deployed</div>
              <div className="font-extrabold text-sm text-white mt-0.5">
                {formatLKR(suite.investorLiabilitySummary.capitalDeployedInProjects)}
              </div>
            </div>
            <div className="p-2.5 rounded-xl bg-white/5 border border-white/10">
              <div className="text-slate-300 text-[10px] uppercase">Liquid Cash &amp; Bank</div>
              <div className="font-extrabold text-sm text-white mt-0.5">
                {formatLKR(suite.investorLiabilitySummary.liquidCashAndBank)}
              </div>
            </div>
            <div className="p-2.5 rounded-xl bg-white/5 border border-white/10">
              <div className="text-slate-300 text-[10px] uppercase">Net Free Deployable</div>
              <div className="font-extrabold text-sm text-[#C4E344] mt-0.5">
                {formatLKR(suite.investorLiabilitySummary.netFreeDeployableCash)}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* REPORT VIEWPORT */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
        {/* PAIRED DOUBLE-ENTRY LEDGER & DATA SOURCES */}
        {activeReport === 'double_entry_pairs' && (
          <div className="p-5 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h4 className="font-bold text-slate-900 flex items-center gap-2">
                  <ArrowLeftRight className="w-4 h-4 text-emerald-700" /> Paired Double-Entry Journal &amp; Live Data Sources
                </h4>
                <p className="text-xs text-slate-500 mt-0.5">
                  Every business action automatically posts an equal Debit (DR) and Credit (CR) voucher from your live operations database.
                </p>
              </div>
              <input
                value={glSearch}
                onChange={(e) => setGlSearch(e.target.value)}
                placeholder="Search voucher, source, account..."
                className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs w-64"
              />
            </div>

            {/* Live Database Lineage Card */}
            <div className="p-4 rounded-xl bg-emerald-50/60 border border-emerald-200 space-y-3">
              <div className="flex items-center gap-2 text-xs font-bold text-[#0D4A1F]">
                <Database className="w-4 h-4 text-emerald-700" />
                Where Report Numbers Come From ({startDate} to {endDate})
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 text-[11px]">
                <div className="p-2.5 rounded-lg bg-white border border-emerald-100">
                  <div className="font-bold text-slate-900">{suite.dataSourceSummary.approvedProposalsCount} Approved Proposals</div>
                  <div className="text-slate-500 mt-0.5">DR 1000 Bank / CR 2100 Principal</div>
                </div>
                <div className="p-2.5 rounded-lg bg-white border border-emerald-100">
                  <div className="font-bold text-slate-900">{suite.dataSourceSummary.projectAllocationsCount} Project Allocations</div>
                  <div className="text-slate-500 mt-0.5">DR 1200 Projects / CR 1000 Bank</div>
                </div>
                <div className="p-2.5 rounded-lg bg-white border border-emerald-100">
                  <div className="font-bold text-slate-900">{suite.dataSourceSummary.projectRevenuesCount} Harvest Revenues</div>
                  <div className="text-slate-500 mt-0.5">DR 1000 Bank / CR 4000 Revenue</div>
                </div>
                <div className="p-2.5 rounded-lg bg-white border border-emerald-100">
                  <div className="font-bold text-slate-900">{suite.dataSourceSummary.approvedExpensesCount} Approved Expenses</div>
                  <div className="text-slate-500 mt-0.5">DR 5000–5300 / CR 1000 Bank</div>
                </div>
                <div className="p-2.5 rounded-lg bg-white border border-emerald-100">
                  <div className="font-bold text-slate-900">{suite.dataSourceSummary.payoutsScopedCount} Payouts &amp; {suite.dataSourceSummary.commissionsCount} Comm.</div>
                  <div className="text-slate-500 mt-0.5">DR 5400/5100 / CR 2200/2300/1000</div>
                </div>
              </div>
            </div>

            <div className="overflow-x-auto max-h-[30rem] border border-slate-200 rounded-xl">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 text-slate-500 uppercase sticky top-0">
                  <tr>
                    <th className="py-2.5 px-3">Date</th>
                    <th className="py-2.5 px-3">Voucher</th>
                    <th className="py-2.5 px-3">Source Module</th>
                    <th className="py-2.5 px-3">Debit Account (DR +)</th>
                    <th className="py-2.5 px-3">Credit Account (CR -)</th>
                    <th className="py-2.5 px-3 text-right">Amount (LKR)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredPairs.slice(0, 300).map((p, idx) => (
                    <tr key={`${p.entryId}-${idx}`} className="hover:bg-slate-50/70">
                      <td className="py-2 px-3 whitespace-nowrap">{p.date}</td>
                      <td className="py-2 px-3 font-mono font-bold text-slate-900">{p.voucherNo}</td>
                      <td className="py-2 px-3">
                        <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-semibold text-[10px]">
                          {p.sourceModule}
                        </span>
                        <div className="text-[11px] text-slate-500 mt-0.5">{p.particulars}</div>
                      </td>
                      <td className="py-2 px-3">
                        <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-800 font-mono font-bold">{p.drCode}</span>{' '}
                        <span className="text-slate-800 font-medium">{p.drName}</span>
                      </td>
                      <td className="py-2 px-3">
                        <span className="px-1.5 py-0.5 rounded bg-sky-50 text-sky-800 font-mono font-bold">{p.crCode}</span>{' '}
                        <span className="text-slate-800 font-medium">{p.crName}</span>
                      </td>
                      <td className="py-2 px-3 text-right font-extrabold text-slate-900 whitespace-nowrap">
                        {formatLKR(p.amount)}
                      </td>
                    </tr>
                  ))}
                  {filteredPairs.length === 0 && (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-slate-400">
                        No double-entry vouchers match this date range or search.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* 1. TRIAL BALANCE */}
        {activeReport === 'trial_balance' && (
          <div className="p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="font-bold text-slate-900">Trial Balance ({startDate} to {endDate})</h4>
                <p className="text-xs text-slate-500">
                  Summarizes debit &amp; credit balances across all Chart of Accounts ledgers
                </p>
              </div>
              <span
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold ${
                  Math.abs(suite.trialBalanceTotalDebit - suite.trialBalanceTotalCredit) < 0.05
                    ? 'bg-emerald-100 text-emerald-800'
                    : 'bg-amber-100 text-amber-800'
                }`}
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                {Math.abs(suite.trialBalanceTotalDebit - suite.trialBalanceTotalCredit) < 0.05
                  ? 'Double-Entry Balanced'
                  : 'Variance Detected'}
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 text-slate-500 uppercase">
                  <tr>
                    <th className="py-2.5 px-4">Code</th>
                    <th className="py-2.5 px-4">Account Name</th>
                    <th className="py-2.5 px-4">Class</th>
                    <th className="py-2.5 px-4 text-right">Total Debit</th>
                    <th className="py-2.5 px-4 text-right">Total Credit</th>
                    <th className="py-2.5 px-4 text-right">Net Balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {suite.trialBalance.map((r) => (
                    <tr key={r.accountCode} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-4 font-mono font-bold text-slate-700">{r.accountCode}</td>
                      <td className="py-2.5 px-4 font-semibold text-slate-900">{r.accountName}</td>
                      <td className="py-2.5 px-4 text-slate-500">{r.accountType}</td>
                      <td className="py-2.5 px-4 text-right">{r.totalDebit > 0 ? formatLKR(r.totalDebit) : '—'}</td>
                      <td className="py-2.5 px-4 text-right">{r.totalCredit > 0 ? formatLKR(r.totalCredit) : '—'}</td>
                      <td className="py-2.5 px-4 text-right font-bold">
                        {formatLKR(r.netBalance)}{' '}
                        <span className="text-[10px] text-slate-400">{r.balanceSide}</span>
                      </td>
                    </tr>
                  ))}
                  <tr className="bg-[#0D4A1F] text-white font-bold">
                    <td colSpan={3} className="py-3 px-4">TOTALS (DOUBLE-ENTRY CHECK)</td>
                    <td className="py-3 px-4 text-right text-[#C4E344]">{formatLKR(suite.trialBalanceTotalDebit)}</td>
                    <td className="py-3 px-4 text-right text-[#C4E344]">{formatLKR(suite.trialBalanceTotalCredit)}</td>
                    <td className="py-3 px-4 text-right">0.00 Diff</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* 2. GENERAL LEDGER */}
        {activeReport === 'general_ledger' && (
          <div className="p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="font-bold text-slate-900">
                General Ledger &amp; Journal Audit Trail ({filteredGl.length} Lines)
              </h4>
              <div className="flex items-center gap-2">
                <input
                  value={glSearch}
                  onChange={(e) => setGlSearch(e.target.value)}
                  placeholder="Filter voucher, account, actor..."
                  className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs w-56"
                />
                <button
                  onClick={() =>
                    exportCsvFile(
                      suite.journalEntries as unknown as Array<Record<string, unknown>>,
                      `General_Ledger_${startDate}_${endDate}.csv`
                    )
                  }
                  className="px-3 py-1.5 rounded-xl bg-slate-100 text-xs font-semibold cursor-pointer"
                >
                  Export CSV
                </button>
              </div>
            </div>
            <div className="overflow-x-auto max-h-[480px]">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 text-slate-500 uppercase sticky top-0">
                  <tr>
                    <th className="py-2.5 px-3">Date</th>
                    <th className="py-2.5 px-3">Voucher</th>
                    <th className="py-2.5 px-3">Account</th>
                    <th className="py-2.5 px-3">Particulars</th>
                    <th className="py-2.5 px-3">Posted By</th>
                    <th className="py-2.5 px-3 text-right">Debit</th>
                    <th className="py-2.5 px-3 text-right">Credit</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredGl.map((j, idx) => (
                    <tr key={`${j.entryId}-${idx}`} className="hover:bg-slate-50">
                      <td className="py-2 px-3 text-slate-500 whitespace-nowrap">{j.date}</td>
                      <td className="py-2 px-3 font-mono font-semibold text-slate-800">{j.voucherNo}</td>
                      <td className="py-2 px-3">
                        <span className="font-mono text-slate-500 mr-1">{j.accountCode}</span>
                        {j.accountName}
                      </td>
                      <td className="py-2 px-3 text-slate-600">{j.particulars}</td>
                      <td className="py-2 px-3 text-slate-500">{j.postedBy}</td>
                      <td className="py-2 px-3 text-right font-semibold text-emerald-700">
                        {j.debit > 0 ? formatLKR(j.debit) : '—'}
                      </td>
                      <td className="py-2 px-3 text-right font-semibold text-rose-600">
                        {j.credit > 0 ? formatLKR(j.credit) : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* 3. STATEMENT OF PROFIT OR LOSS (LKAS 1) */}
        {activeReport === 'income_statement' && (
          <div className="p-6 max-w-3xl space-y-4">
            <h4 className="font-bold text-slate-900 text-base">
              Statement of Profit or Loss (LKAS 1 Income Statement)
            </h4>
            <div className="divide-y divide-slate-100 text-sm">
              <RowLine label="Project Harvest & Operating Revenues" val={suite.incomeStatement.revenueProjectReturns} positive />
              <RowLine label="Less: Direct Project Operating Costs" val={-suite.incomeStatement.directProjectCosts} />
              <RowLine label="Gross Profit" val={suite.incomeStatement.grossProfit} bold />
              <RowLine label="Less: Branch Operating Overhead Expenses" val={-suite.incomeStatement.branchExpenses} />
              <RowLine label="Less: Head Office & General Admin Expenses" val={-suite.incomeStatement.generalAdminExpenses} />
              <RowLine label="Less: Multi-Tier Staff Commissions" val={-suite.incomeStatement.staffCommissions} />
              <RowLine label="Less: Annual Depreciation Expense" val={-suite.incomeStatement.depreciationExpense} />
              <RowLine label="Operating Profit (EBIT)" val={suite.incomeStatement.operatingProfitEBIT} bold />
              <RowLine label="Less: Investor Interest Finance Cost" val={-suite.incomeStatement.financeCostInvestorInterest} />
              <RowLine label="Profit / (Loss) Before Income Tax" val={suite.incomeStatement.profitBeforeTax} bold />
              <RowLine label={`Less: Estimated Corporate Income Tax (${citRatePct}%)`} val={-suite.incomeStatement.estimatedCIT} />
              <div className="flex justify-between py-3 px-4 rounded-xl bg-[#0D4A1F] text-white font-extrabold mt-2">
                <span>Profit / (Loss) After Tax</span>
                <span className="text-[#C4E344]">{formatLKR(suite.incomeStatement.profitAfterTax)}</span>
              </div>
            </div>
          </div>
        )}

        {/* 4. STATEMENT OF FINANCIAL POSITION (BALANCE SHEET) */}
        {activeReport === 'balance_sheet' && (
          <div className="p-6 grid grid-cols-1 md:grid-cols-2 gap-6 text-sm">
            <div className="space-y-2">
              <h4 className="font-bold text-slate-900 text-base mb-3">Assets (As at {endDate})</h4>
              <RowLine label="Capital Deployed in Farms & Projects" val={suite.balanceSheet.projectAssetsDeployed} />
              <RowLine label="Property, Plant & Equipment (Cost)" val={suite.balanceSheet.fixedAssetsGrossCost} />
              <RowLine label="Less: Accumulated Depreciation" val={-suite.balanceSheet.lessAccumulatedDepreciation} />
              <RowLine label="Total Non-Current Assets" val={suite.balanceSheet.totalNonCurrentAssets} bold />
              <RowLine label="Cash & Bank Balances" val={suite.balanceSheet.cashAndBank} />
              <RowLine label="Branch Petty Cash Float" val={suite.balanceSheet.pettyCashFloat} />
              <RowLine label="Accounts Receivable & Recoverables" val={suite.balanceSheet.accountsReceivable} />
              <div className="flex justify-between py-3 px-4 rounded-xl bg-[#0D4A1F] text-white font-bold">
                <span>TOTAL ASSETS</span>
                <span className="text-[#C4E344]">{formatLKR(suite.balanceSheet.totalAssets)}</span>
              </div>
            </div>

            <div className="space-y-2">
              <h4 className="font-bold text-slate-900 text-base mb-3">Liabilities &amp; Equity</h4>
              <RowLine label="Accounts Payable & Vendor Creditors" val={suite.balanceSheet.accountsPayable} />
              <RowLine label="Investor Principal Liabilities" val={suite.balanceSheet.investorPrincipalLiability} />
              <RowLine label="Accrued Unpaid Investor Interest" val={suite.balanceSheet.accruedInterestPayable} />
              <RowLine label="Unpaid Staff Commissions" val={suite.balanceSheet.commissionsPayable} />
              <RowLine label="Statutory WHT / Tax Payable" val={suite.balanceSheet.statutoryTaxPayable} />
              <RowLine label="Total Liabilities" val={suite.balanceSheet.totalLiabilities} bold />
              <RowLine label="Current Period Earnings / Retained Equity" val={suite.balanceSheet.totalEquity} />
              <div className="flex justify-between py-3 px-4 rounded-xl bg-[#0D4A1F] text-white font-bold">
                <span>TOTAL LIABILITIES &amp; EQUITY</span>
                <span className="text-[#C4E344]">{formatLKR(suite.balanceSheet.totalLiabilitiesAndEquity)}</span>
              </div>
            </div>
          </div>
        )}

        {/* 5. 3-BUCKET CASH FLOW STATEMENT */}
        {activeReport === 'cash_flow' && (
          <div className="p-6 max-w-3xl space-y-4 text-sm">
            <h4 className="font-bold text-slate-900 text-base">Statement of Cash Flows (Operating / Investing / Financing)</h4>
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                <div className="text-xs font-bold uppercase text-emerald-700">1. Operating Cash Flows</div>
                <RowLine label="Cash Inflow from Project Revenues" val={suite.cashFlowStatement.cashFromProjectRevenues} positive />
                <RowLine label="Cash Paid for Operating Expenses" val={-suite.cashFlowStatement.cashPaidOperatingExpenses} />
                <RowLine label="Cash Paid for Staff Commissions" val={-suite.cashFlowStatement.cashPaidCommissions} />
                <RowLine label="Cash Paid for Investor Interest" val={-suite.cashFlowStatement.cashPaidInvestorInterest} />
                <RowLine label="Net Cash from Operating Activities" val={suite.cashFlowStatement.netOperatingCashFlow} bold />
              </div>

              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                <div className="text-xs font-bold uppercase text-blue-700">2. Investing Cash Flows</div>
                <RowLine label="Capital Deployed into Farms & Projects" val={-suite.cashFlowStatement.cashDeployedToProjects} />
                <RowLine label="Fixed Asset Purchases" val={-suite.cashFlowStatement.cashSpentOnFixedAssets} />
                <RowLine label="Net Cash Used in Investing Activities" val={suite.cashFlowStatement.netInvestingCashFlow} bold />
              </div>

              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                <div className="text-xs font-bold uppercase text-purple-700">3. Financing Cash Flows</div>
                <RowLine label="New Investor Principal Funds Received" val={suite.cashFlowStatement.cashReceivedFromInvestors} positive />
                <RowLine label="Investor Principal Repayments" val={-suite.cashFlowStatement.cashRepaidInvestorPrincipal} />
                <RowLine label="Net Cash from Financing Activities" val={suite.cashFlowStatement.netFinancingCashFlow} bold />
              </div>

              <div className="flex justify-between py-3 px-4 rounded-xl bg-[#0D4A1F] text-white font-extrabold">
                <span>Net Cash Movement During Period</span>
                <span className="text-[#C4E344]">{formatLKR(suite.cashFlowStatement.netCashMovement)}</span>
              </div>
            </div>
          </div>
        )}

        {/* 6. WHT / AIT SCHEDULE */}
        {activeReport === 'wht' && (
          <div className="p-5 space-y-3">
            <div className="flex justify-between items-center">
              <h4 className="font-bold text-slate-900">
                WHT / Advance Income Tax (AIT) Schedule ({whtRatePct}% Rate)
              </h4>
              <button
                onClick={() =>
                  exportCsvFile(
                    suite.whtSchedule as unknown as Array<Record<string, unknown>>,
                    `RAMIS_WHT_Schedule_${endDate}.csv`
                  )
                }
                className="px-3 py-1.5 rounded-xl bg-slate-100 text-xs font-semibold cursor-pointer"
              >
                Export RAMIS WHT CSV
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 text-slate-500 uppercase">
                  <tr>
                    <th className="py-2.5 px-3">Investor &amp; NIC / TIN</th>
                    <th className="py-2.5 px-3">Proposal</th>
                    <th className="py-2.5 px-3">Due / Paid</th>
                    <th className="py-2.5 px-3 text-right">Gross Interest</th>
                    <th className="py-2.5 px-3 text-right">WHT ({whtRatePct}%)</th>
                    <th className="py-2.5 px-3 text-right">Net Payout</th>
                    <th className="py-2.5 px-3 text-right">Certificate</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {suite.whtSchedule.map((w) => (
                    <tr key={w.payoutId}>
                      <td className="py-2.5 px-3">
                        <div className="font-bold text-slate-900">{w.investorName}</div>
                        <div className="text-slate-400">NIC/TIN: {w.nicOrTin}</div>
                      </td>
                      <td className="py-2.5 px-3 font-mono">{w.proposalNo}</td>
                      <td className="py-2.5 px-3">{w.paidDate || w.dueDate} ({w.status})</td>
                      <td className="py-2.5 px-3 text-right font-semibold">{formatLKR(w.grossInterest)}</td>
                      <td className="py-2.5 px-3 text-right font-bold text-rose-600">{formatLKR(w.whtDeducted)}</td>
                      <td className="py-2.5 px-3 text-right font-bold text-emerald-700">{formatLKR(w.netPayable)}</td>
                      <td className="py-2.5 px-3 text-right">
                        <button
                          onClick={() => exportWhtCertificatePdf(w)}
                          className="px-2.5 py-1 rounded-lg bg-[#0D4A1F] text-[#C4E344] text-[11px] font-bold cursor-pointer"
                        >
                          WHT Cert PDF
                        </button>
                      </td>
                    </tr>
                  ))}
                  {suite.whtSchedule.length === 0 && (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-slate-400">
                        No investor interest payouts fall inside the selected date range.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* 7. APIT / PAYROLL COMMISSION TAX */}
        {activeReport === 'apit' && (
          <div className="p-5 space-y-3">
            <div className="flex justify-between items-center">
              <h4 className="font-bold text-slate-900">Staff Commission &amp; APIT / PAYE Tax Summary</h4>
              <button
                onClick={() =>
                  exportCsvFile(
                    suite.apitSummary as unknown as Array<Record<string, unknown>>,
                    `APIT_Commission_Summary_${endDate}.csv`
                  )
                }
                className="px-3 py-1.5 rounded-xl bg-slate-100 text-xs font-semibold cursor-pointer"
              >
                Export APIT CSV
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 text-slate-500 uppercase">
                  <tr>
                    <th className="py-2.5 px-3">Staff Name &amp; Code</th>
                    <th className="py-2.5 px-3">NIC</th>
                    <th className="py-2.5 px-3">Role</th>
                    <th className="py-2.5 px-3 text-right">Commission Earned</th>
                    <th className="py-2.5 px-3 text-right">Disbursed</th>
                    <th className="py-2.5 px-3 text-right">Est. APIT Tax</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {suite.apitSummary.map((a) => (
                    <tr key={a.staffId}>
                      <td className="py-2.5 px-3 font-bold text-slate-900">
                        {a.fullName} <span className="font-normal text-slate-400">({a.employeeCode})</span>
                      </td>
                      <td className="py-2.5 px-3 font-mono">{a.nic}</td>
                      <td className="py-2.5 px-3 uppercase">{a.role}</td>
                      <td className="py-2.5 px-3 text-right font-semibold">{formatLKR(a.totalEarned)}</td>
                      <td className="py-2.5 px-3 text-right text-emerald-700 font-bold">{formatLKR(a.totalPaid)}</td>
                      <td className="py-2.5 px-3 text-right text-rose-600 font-bold">{formatLKR(a.estimatedApitTax)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* 8. CORPORATE INCOME TAX (CIT) */}
        {activeReport === 'cit' && (
          <div className="p-5 grid grid-cols-1 md:grid-cols-2 gap-6 text-xs">
            <div className="space-y-2">
              <h4 className="font-bold text-slate-900 text-sm mb-2">CIT Computation Breakdown</h4>
              <RowLine label="Assessable Project Income" val={suite.citSchedule.assessableRevenue} positive />
              <RowLine label="Less: Allowable Direct & OpEx" val={-suite.citSchedule.allowableDirectAndOpex} />
              <RowLine label="Less: Allowable Commissions" val={-suite.citSchedule.allowableCommissions} />
              <RowLine label="Less: Allowable Finance Interest Cost" val={-suite.citSchedule.allowableFinanceCost} />
              <RowLine label="Less: Capital Allowances (Depreciation)" val={-suite.citSchedule.capitalAllowancesDepreciation} />
              <RowLine label="Adjusted Taxable Income" val={suite.citSchedule.adjustedTaxableIncome} bold />
              <RowLine label={`Estimated Annual CIT (${citRatePct}%)`} val={suite.citSchedule.estimatedAnnualCit} bold />
            </div>
            <div className="space-y-2">
              <h4 className="font-bold text-slate-900 text-sm mb-2">Sri Lanka IRD RAMIS Installment Dates</h4>
              <div className="space-y-2">
                {suite.citSchedule.installmentDates.map((q) => (
                  <div key={q.quarter} className="flex justify-between items-center p-3 rounded-xl bg-slate-50 border border-slate-200">
                    <div>
                      <div className="font-bold text-slate-900">{q.quarter}</div>
                      <div className="text-slate-500">Statutory Due Date: {q.dueDate}</div>
                    </div>
                    <div className="font-extrabold text-slate-900">{formatLKR(q.amount)}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* 9. VAT / SSCL SUMMARY */}
        {activeReport === 'vat_sscl' && (
          <div className="p-6 space-y-4 text-sm max-w-2xl">
            <h4 className="font-bold text-slate-900 text-base">VAT &amp; SSCL Statutory Threshold Tracker</h4>
            <div className="grid grid-cols-2 gap-4">
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
                <div className="text-xs text-slate-500">Taxable Project Turnover</div>
                <div className="text-xl font-extrabold text-slate-900 mt-1">
                  {formatLKR(suite.vatSsclSummary.annualizedTurnover)}
                </div>
              </div>
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
                <div className="text-xs text-slate-500">VAT / SSCL Threshold (LKR 60M / yr)</div>
                <div className={`text-sm font-bold mt-1.5 ${suite.vatSsclSummary.exceedsVatThreshold ? 'text-rose-600' : 'text-emerald-700'}`}>
                  {suite.vatSsclSummary.exceedsVatThreshold ? 'Threshold Exceeded — Registration Required' : 'Below LKR 60M Threshold'}
                </div>
              </div>
            </div>
            <div className="text-xs text-slate-600">
              Approved Input Expense Vouchers Attached: <strong>{suite.vatSsclSummary.inputExpenseVouchersWithReceipts}</strong> receipts covering{' '}
              <strong>{formatLKR(suite.vatSsclSummary.totalInputExpenses)}</strong>. Estimated SSCL (2.5% if applicable):{' '}
              <strong>{formatLKR(suite.vatSsclSummary.estimatedOutputSscl)}</strong>.
            </div>
          </div>
        )}

        {/* 10. FIXED ASSETS & DEPRECIATION */}
        {activeReport === 'fixed_assets' && (
          <div className="p-5 space-y-4">
            <div className="flex justify-between items-center">
              <h4 className="font-bold text-slate-900">Fixed Asset &amp; Depreciation Register</h4>
              <button
                onClick={() => setShowAddAsset(!showAddAsset)}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-bold cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> Add Fixed Asset
              </button>
            </div>

            {showAddAsset && (
              <form onSubmit={handleAddFixedAsset} className="p-4 rounded-xl bg-slate-50 border border-slate-200 grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
                <input required placeholder="Asset Code" value={assetForm.asset_code} onChange={(e) => setAssetForm({ ...assetForm, asset_code: e.target.value })} className="rounded-lg border border-slate-200 px-2.5 py-2 bg-white" />
                <input required placeholder="Asset Name *" value={assetForm.name} onChange={(e) => setAssetForm({ ...assetForm, name: e.target.value })} className="rounded-lg border border-slate-200 px-2.5 py-2 bg-white" />
                <select value={assetForm.category} onChange={(e) => setAssetForm({ ...assetForm, category: e.target.value as FixedAssetRecord['category'] })} className="rounded-lg border border-slate-200 px-2.5 py-2 bg-white">
                  <option>Vehicles</option>
                  <option>Farm Machinery</option>
                  <option>Office Equipment</option>
                  <option>IT Hardware</option>
                  <option>Land &amp; Buildings</option>
                </select>
                <input placeholder="Branch / Project" value={assetForm.branch_or_project} onChange={(e) => setAssetForm({ ...assetForm, branch_or_project: e.target.value })} className="rounded-lg border border-slate-200 px-2.5 py-2 bg-white" />
                <input type="date" value={assetForm.purchase_date} onChange={(e) => setAssetForm({ ...assetForm, purchase_date: e.target.value })} className="rounded-lg border border-slate-200 px-2.5 py-2 bg-white" />
                <input type="number" required placeholder="Cost LKR" value={assetForm.cost_lkr} onChange={(e) => setAssetForm({ ...assetForm, cost_lkr: Number(e.target.value) })} className="rounded-lg border border-slate-200 px-2.5 py-2 bg-white" />
                <input type="number" step="0.5" placeholder="Dep Rate %" value={assetForm.depreciation_rate_pct} onChange={(e) => setAssetForm({ ...assetForm, depreciation_rate_pct: Number(e.target.value) })} className="rounded-lg border border-slate-200 px-2.5 py-2 bg-white" />
                <button type="submit" className="rounded-lg bg-[#0D4A1F] text-[#C4E344] font-bold cursor-pointer">Save Asset</button>
              </form>
            )}

            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 text-slate-500 uppercase">
                  <tr>
                    <th className="py-2.5 px-3">Code / Name</th>
                    <th className="py-2.5 px-3">Category &amp; Site</th>
                    <th className="py-2.5 px-3">Acquired</th>
                    <th className="py-2.5 px-3 text-right">Cost</th>
                    <th className="py-2.5 px-3 text-right">Annual Dep.</th>
                    <th className="py-2.5 px-3 text-right">Accumulated</th>
                    <th className="py-2.5 px-3 text-right">Net Book Value</th>
                    <th className="py-2.5 px-3"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {suite.fixedAssetRegister.map((fa) => (
                    <tr key={fa.id}>
                      <td className="py-2.5 px-3 font-bold">{fa.asset_code} — {fa.name}</td>
                      <td className="py-2.5 px-3">{fa.category} ({fa.branch_or_project})</td>
                      <td className="py-2.5 px-3">{fa.purchase_date}</td>
                      <td className="py-2.5 px-3 text-right">{formatLKR(fa.cost_lkr)}</td>
                      <td className="py-2.5 px-3 text-right text-amber-700">{formatLKR(fa.annualDepreciation)}</td>
                      <td className="py-2.5 px-3 text-right text-rose-600">{formatLKR(fa.accumulatedDepreciation)}</td>
                      <td className="py-2.5 px-3 text-right font-bold">{formatLKR(fa.netBookValue)}</td>
                      <td className="py-2.5 px-3 text-right">
                        <button onClick={() => handleDeleteAsset(fa.id)} className="text-rose-500 cursor-pointer"><Trash2 className="w-3.5 h-3.5" /></button>
                      </td>
                    </tr>
                  ))}
                  {suite.fixedAssetRegister.length === 0 && (
                    <tr><td colSpan={8} className="py-8 text-center text-slate-400">No fixed assets recorded yet.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* 11. MATURITY SCHEDULE */}
        {activeReport === 'maturity' && (
          <div className="p-5 space-y-4">
            <h4 className="font-bold text-slate-900">Investor Liability &amp; Maturity Cash Outflow Forecast (30 / 60 / 90d / 12M)</h4>
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-2.5">
              {suite.maturityBuckets.map((b) => (
                <div key={b.bucket} className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="text-[11px] font-bold text-slate-500">{b.bucket}</div>
                  <div className="text-sm font-extrabold text-slate-900 mt-1">{formatLKR(b.totalOutflow, true)}</div>
                  <div className="text-[10px] text-slate-400 mt-0.5">{b.count} payouts due</div>
                </div>
              ))}
            </div>
            <div className="overflow-x-auto max-h-96">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 text-slate-500 uppercase">
                  <tr>
                    <th className="py-2 px-3">Due Date</th>
                    <th className="py-2 px-3">Investor</th>
                    <th className="py-2 px-3">Proposal</th>
                    <th className="py-2 px-3">Type</th>
                    <th className="py-2 px-3 text-right">Amount</th>
                    <th className="py-2 px-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {suite.upcomingMaturitiesList.map((m) => (
                    <tr key={m.payoutId}>
                      <td className="py-2 px-3 font-medium">{m.dueDate}</td>
                      <td className="py-2 px-3 font-bold">{m.investorName}</td>
                      <td className="py-2 px-3 font-mono">{m.proposalNo}</td>
                      <td className="py-2 px-3 uppercase">{m.payoutType}</td>
                      <td className="py-2 px-3 text-right font-bold">{formatLKR(m.amount)}</td>
                      <td className="py-2 px-3">{m.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* 12. PROJECT ROI */}
        {activeReport === 'project_roi' && (
          <div className="p-5 space-y-3">
            <h4 className="font-bold text-slate-900">Project-Wise P&amp;L &amp; ROI Report</h4>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 text-slate-500 uppercase">
                  <tr>
                    <th className="py-2.5 px-3">Project</th>
                    <th className="py-2.5 px-3 text-right">Capital Allocated</th>
                    <th className="py-2.5 px-3 text-right">Returns</th>
                    <th className="py-2.5 px-3 text-right">Direct OpEx</th>
                    <th className="py-2.5 px-3 text-right">Net Profit</th>
                    <th className="py-2.5 px-3 text-right">ROI %</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {projects.map((p) => {
                    const alloc = allocations.filter((a) => a.project_id === p.id).reduce((s, a) => s + Number(a.amount), 0) || Number(p.allocated_capital || 0);
                    const rev = revenues.filter((r) => r.project_id === p.id).reduce((s, r) => s + Number(r.amount), 0);
                    const exp = expenses.filter((e) => e.status === 'approved' && e.scope === 'project' && e.project_id === p.id).reduce((s, e) => s + Number(e.amount), 0);
                    const net = rev - exp;
                    const roi = alloc > 0 ? (net / alloc) * 100 : 0;
                    return (
                      <tr key={p.id}>
                        <td className="py-2.5 px-3 font-bold">{p.project_code} — {p.name}</td>
                        <td className="py-2.5 px-3 text-right">{formatLKR(alloc)}</td>
                        <td className="py-2.5 px-3 text-right text-emerald-700 font-semibold">{formatLKR(rev)}</td>
                        <td className="py-2.5 px-3 text-right text-rose-600">{formatLKR(exp)}</td>
                        <td className="py-2.5 px-3 text-right font-bold">{formatLKR(net)}</td>
                        <td className="py-2.5 px-3 text-right font-bold">{roi.toFixed(1)}%</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* 13. BRANCH & ZONE COLLECTION VS EXPENSE */}
        {activeReport === 'branch_zone' && (
          <div className="p-5 space-y-3">
            <h4 className="font-bold text-slate-900">Branch &amp; Zone Expense vs. Capital Collection Report</h4>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 text-slate-500 uppercase">
                  <tr>
                    <th className="py-2.5 px-3">Level</th>
                    <th className="py-2.5 px-3">Territory Name</th>
                    <th className="py-2.5 px-3 text-right">Capital Collected</th>
                    <th className="py-2.5 px-3 text-right">Branch OpEx</th>
                    <th className="py-2.5 px-3 text-right">Commissions</th>
                    <th className="py-2.5 px-3 text-right">Cost %</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {suite.zoneBranchComparison.map((row) => (
                    <tr key={`${row.level}-${row.id}`}>
                      <td className="py-2.5 px-3 font-semibold uppercase text-slate-500">{row.level}</td>
                      <td className="py-2.5 px-3 font-bold text-slate-900">{row.name} ({row.code})</td>
                      <td className="py-2.5 px-3 text-right font-bold text-emerald-700">{formatLKR(row.capitalCollected)}</td>
                      <td className="py-2.5 px-3 text-right text-rose-600">{formatLKR(row.approvedExpenses)}</td>
                      <td className="py-2.5 px-3 text-right text-amber-700">{formatLKR(row.commissionsAllocated)}</td>
                      <td className="py-2.5 px-3 text-right font-bold">{row.costToCollectionPct.toFixed(1)}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* 14. BANK RECONCILIATION */}
        {activeReport === 'bank_recon' && (
          <div className="p-5 space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                <div className="text-slate-400">System Book Balance</div>
                <div className="text-base font-extrabold text-slate-900 mt-0.5">
                  {formatLKR(suite.bankReconciliation.systemClosingBalance)}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                <div className="text-slate-400">Cleared Bank Balance</div>
                <div className="text-base font-extrabold text-emerald-700 mt-0.5">
                  {formatLKR(suite.bankReconciliation.reconciledBankBalance)}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                <div className="text-slate-400">Uncleared Items</div>
                <div className="text-base font-extrabold text-amber-700 mt-0.5">
                  {suite.bankReconciliation.unclearedItemsCount}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                <div className="text-slate-400">Timing Difference</div>
                <div className="text-base font-extrabold text-slate-900 mt-0.5">
                  {formatLKR(
                    suite.bankReconciliation.systemClosingBalance -
                      suite.bankReconciliation.reconciledBankBalance
                  )}
                </div>
              </div>
            </div>

            <div className="overflow-x-auto max-h-96">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 text-slate-500 uppercase">
                  <tr>
                    <th className="py-2 px-3">Cleared</th>
                    <th className="py-2 px-3">Date</th>
                    <th className="py-2 px-3">Direction</th>
                    <th className="py-2 px-3">Voucher / Ref</th>
                    <th className="py-2 px-3">Counterparty</th>
                    <th className="py-2 px-3 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {suite.bankReconciliation.rows.map((r) => (
                    <tr key={r.txId}>
                      <td className="py-2 px-3">
                        <input
                          type="checkbox"
                          checked={r.matched}
                          onChange={() => void toggleBankMatch(r.txId, r.date)}
                          className="cursor-pointer rounded"
                        />
                      </td>
                      <td className="py-2 px-3">{r.date}</td>
                      <td className="py-2 px-3">
                        <span className={`px-2 py-0.5 rounded font-semibold ${r.direction === 'DEPOSIT' ? 'bg-lime-100 text-lime-800' : 'bg-rose-100 text-rose-700'}`}>
                          {r.direction}
                        </span>
                      </td>
                      <td className="py-2 px-3 font-mono">{r.voucherNo}</td>
                      <td className="py-2 px-3">{r.counterparty}</td>
                      <td className="py-2 px-3 text-right font-bold">{formatLKR(r.amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* 15. MANUAL DOUBLE-ENTRY JOURNALS & OPENING BALANCES */}
        {activeReport === 'manual_journal' && (
          <div className="p-5 space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h4 className="font-bold text-slate-900">Manual Double-Entry Journal Vouchers &amp; Opening Balances</h4>
                <p className="text-xs text-slate-500">
                  Post balanced Debit/Credit vouchers directly into GL, Trial Balance, and Statements (immutable — use Reversal to void).
                </p>
              </div>
              {closedPeriods.includes(mjForm.entryDate.slice(0, 7)) && (
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-rose-100 text-rose-800 text-xs font-bold">
                  <Lock className="w-3.5 h-3.5" /> Selected Month ({mjForm.entryDate.slice(0, 7)}) Is Locked
                </span>
              )}
            </div>

            {ledgerMessage && (
              <div
                className={`px-4 py-2.5 rounded-xl text-xs font-semibold ${
                  ledgerMessage.type === 'ok'
                    ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                    : 'bg-rose-50 text-rose-800 border border-rose-200'
                }`}
              >
                {ledgerMessage.text}
              </div>
            )}

            {/* Post Journal Form */}
            <form onSubmit={handlePostManualJournal} className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3 text-xs">
              <div className="font-bold text-slate-800 uppercase tracking-wider">Post Balanced Double-Entry Voucher</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
                <label>
                  <span className="text-slate-500 font-semibold block mb-1">Entry Date</span>
                  <input
                    type="date"
                    required
                    value={mjForm.entryDate}
                    onChange={(e) => setMjForm({ ...mjForm, entryDate: e.target.value })}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 bg-white"
                  />
                </label>
                <label>
                  <span className="text-slate-500 font-semibold block mb-1">Voucher No</span>
                  <input
                    required
                    value={mjForm.voucherNo}
                    onChange={(e) => setMjForm({ ...mjForm, voucherNo: e.target.value })}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 bg-white font-mono"
                  />
                </label>
                <label>
                  <span className="text-slate-500 font-semibold block mb-1">Debit Account (DR)</span>
                  <select
                    value={mjForm.drCode}
                    onChange={(e) => setMjForm({ ...mjForm, drCode: e.target.value })}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 bg-white"
                  >
                    {activeCoa.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.code} — {c.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  <span className="text-slate-500 font-semibold block mb-1">Credit Account (CR)</span>
                  <select
                    value={mjForm.crCode}
                    onChange={(e) => setMjForm({ ...mjForm, crCode: e.target.value })}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 bg-white"
                  >
                    {activeCoa.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.code} — {c.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  <span className="text-slate-500 font-semibold block mb-1">Amount (LKR)</span>
                  <input
                    type="number"
                    min="0.01"
                    step="0.01"
                    required
                    value={mjForm.amount}
                    onChange={(e) => setMjForm({ ...mjForm, amount: Number(e.target.value) })}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 bg-white font-bold"
                  />
                </label>
                <div className="flex items-end">
                  <button
                    type="submit"
                    className="w-full py-2 px-4 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white font-bold cursor-pointer"
                  >
                    Post Voucher
                  </button>
                </div>
              </div>
              <input
                required
                placeholder="Voucher Narration / Audit Particulars (e.g. Branch petty cash float replenishment, Vendor invoice accrual...)"
                value={mjForm.particulars}
                onChange={(e) => setMjForm({ ...mjForm, particulars: e.target.value })}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 bg-white"
              />
            </form>

            {/* Posted Manual Journals List */}
            <div className="overflow-x-auto max-h-72 border border-slate-200 rounded-xl">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 text-slate-500 uppercase">
                  <tr>
                    <th className="py-2 px-3">Date</th>
                    <th className="py-2 px-3">Voucher</th>
                    <th className="py-2 px-3">DR Account</th>
                    <th className="py-2 px-3">CR Account</th>
                    <th className="py-2 px-3">Particulars</th>
                    <th className="py-2 px-3 text-right">Amount</th>
                    <th className="py-2 px-3 text-right">Control</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {manualJournals.map((mj) => (
                    <tr key={mj.id} className={mj.status === 'reversed' ? 'opacity-60 bg-slate-50' : ''}>
                      <td className="py-2 px-3">{mj.entryDate}</td>
                      <td className="py-2 px-3 font-mono font-bold">{mj.voucherNo}</td>
                      <td className="py-2 px-3">{mj.drCode}</td>
                      <td className="py-2 px-3">{mj.crCode}</td>
                      <td className="py-2 px-3">
                        {mj.particulars}
                        {mj.reversalReason && (
                          <div className="text-[10px] text-rose-600">Reversal Reason: {mj.reversalReason}</div>
                        )}
                      </td>
                      <td className="py-2 px-3 text-right font-bold">{formatLKR(mj.amount)}</td>
                      <td className="py-2 px-3 text-right">
                        {mj.status === 'posted' && !mj.reversalOfId ? (
                          <button
                            type="button"
                            onClick={() => void handleReverseManualJournal(mj)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-50 text-rose-700 hover:bg-rose-100 font-semibold cursor-pointer"
                          >
                            <RotateCcw className="w-3 h-3" /> Reverse
                          </button>
                        ) : (
                          <span className="text-[10px] font-bold uppercase text-slate-400">
                            {mj.reversalOfId ? 'Reversal Entry' : 'Reversed'}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                  {manualJournals.length === 0 && (
                    <tr>
                      <td colSpan={7} className="py-6 text-center text-slate-400">
                        No manual journal vouchers posted yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {/* Chart of Accounts Opening Balances */}
            <div className="p-4 rounded-xl border border-slate-200 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h5 className="font-bold text-slate-900 text-sm">Opening Balances Register (As at {startDate})</h5>
                  <p className="text-xs text-slate-500">Enter brought-forward Ledger Debit / Credit balances prior to system cut-over.</p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleSaveOpeningBalances()}
                  className="px-4 py-2 rounded-xl bg-[#0D4A1F] text-[#C4E344] text-xs font-bold cursor-pointer"
                >
                  Save Opening Balances
                </button>
              </div>
              <div className="overflow-x-auto max-h-72">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50 text-slate-500 uppercase">
                    <tr>
                      <th className="py-2 px-3">Code</th>
                      <th className="py-2 px-3">Account</th>
                      <th className="py-2 px-3">Type</th>
                      <th className="py-2 px-3 text-right">Opening Debit (LKR)</th>
                      <th className="py-2 px-3 text-right">Opening Credit (LKR)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {activeCoa.map((acc) => {
                      const val = openingBalances[acc.code] || { debit: 0, credit: 0 };
                      return (
                        <tr key={acc.code}>
                          <td className="py-1.5 px-3 font-mono font-bold">{acc.code}</td>
                          <td className="py-1.5 px-3">{acc.name}</td>
                          <td className="py-1.5 px-3 text-slate-500">{acc.accountType}</td>
                          <td className="py-1.5 px-3 text-right">
                            <input
                              type="number"
                              min="0"
                              step="0.01"
                              value={val.debit || ''}
                              onChange={(e) =>
                                setOpeningBalances({
                                  ...openingBalances,
                                  [acc.code]: { debit: Number(e.target.value || 0), credit: val.credit },
                                })
                              }
                              className="w-32 text-right rounded-lg border border-slate-200 px-2 py-1"
                            />
                          </td>
                          <td className="py-1.5 px-3 text-right">
                            <input
                              type="number"
                              min="0"
                              step="0.01"
                              value={val.credit || ''}
                              onChange={(e) =>
                                setOpeningBalances({
                                  ...openingBalances,
                                  [acc.code]: { debit: val.debit, credit: Number(e.target.value || 0) },
                                })
                              }
                              className="w-32 text-right rounded-lg border border-slate-200 px-2 py-1"
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* 16. PERIOD CLOSING / MONTH LOCK */}
        {activeReport === 'period_closing' && (
          <div className="p-5 space-y-5">
            <div>
              <h4 className="font-bold text-slate-900">Accounting Period Closing &amp; Month Lock Controls</h4>
              <p className="text-xs text-slate-500">
                Lock finalized accounting months to protect historical statements and block unauthorized journal postings.
              </p>
            </div>

            <div className="flex flex-wrap items-end gap-3 p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs">
              <label>
                <span className="text-slate-500 font-semibold block mb-1">Select Accounting Month (YYYY-MM)</span>
                <input
                  type="month"
                  value={periodMonthInput}
                  onChange={(e) => setPeriodMonthInput(e.target.value)}
                  className="rounded-xl border border-slate-200 px-3 py-2 bg-white font-semibold"
                />
              </label>
              <button
                type="button"
                onClick={() => void handleTogglePeriodLock(periodMonthInput)}
                className={`inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl font-bold cursor-pointer ${
                  closedPeriods.includes(periodMonthInput)
                    ? 'bg-amber-600 text-white'
                    : 'bg-[#0D4A1F] text-[#C4E344]'
                }`}
              >
                {closedPeriods.includes(periodMonthInput) ? (
                  <>
                    <Unlock className="w-3.5 h-3.5" /> Unlock / Reopen {periodMonthInput}
                  </>
                ) : (
                  <>
                    <Lock className="w-3.5 h-3.5" /> Close &amp; Lock {periodMonthInput}
                  </>
                )}
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {closedPeriods.map((m) => (
                <div
                  key={m}
                  className="p-3.5 rounded-xl bg-emerald-50/70 border border-emerald-200 flex items-center justify-between"
                >
                  <div>
                    <div className="font-mono font-bold text-slate-900 text-sm">{m}</div>
                    <div className="text-[11px] font-semibold text-emerald-700 flex items-center gap-1 mt-0.5">
                      <Lock className="w-3 h-3" /> Period Closed
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleTogglePeriodLock(m)}
                    className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                  >
                    Reopen
                  </button>
                </div>
              ))}
              {closedPeriods.length === 0 && (
                <div className="col-span-4 py-6 text-center text-xs text-slate-400">
                  No months have been locked yet. Close months after bank reconciliation and benefit settlement.
                </div>
              )}
            </div>
          </div>
        )}

        {/* 17. CASH BOOK, PETTY CASH & AR/AP SUB-LEDGER */}
        {activeReport === 'cash_ar_ap' && (
          <div className="p-5 space-y-6">
            <div>
              <h4 className="font-bold text-slate-900">Cash Book, Petty Cash Float &amp; Accounts Receivable / Payable</h4>
              <p className="text-xs text-slate-500">
                Real-time running balances for Cash &amp; Bank (1000), Branch Petty Cash (1010), Receivables (1100), and Payables (2000 + Unsettled Obligations).
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                <div className="text-slate-400">Cash &amp; Bank (1000)</div>
                <div className="text-base font-extrabold text-slate-900 mt-0.5">{formatLKR(suite.balanceSheet.cashAndBank)}</div>
              </div>
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                <div className="text-slate-400">Branch Petty Cash (1010)</div>
                <div className="text-base font-extrabold text-slate-900 mt-0.5">{formatLKR(suite.balanceSheet.pettyCashFloat)}</div>
              </div>
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                <div className="text-slate-400">Accounts Receivable (1100)</div>
                <div className="text-base font-extrabold text-emerald-700 mt-0.5">{formatLKR(suite.receivablesAndPayables.accountsReceivableLedgerBalance)}</div>
              </div>
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                <div className="text-slate-400">Unpaid Staff Commissions</div>
                <div className="text-base font-extrabold text-amber-700 mt-0.5">{formatLKR(suite.receivablesAndPayables.unpaidStaffCommissions)}</div>
              </div>
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                <div className="text-slate-400">Pending Expenses + Vendor AP</div>
                <div className="text-base font-extrabold text-rose-700 mt-0.5">
                  {formatLKR(
                    suite.receivablesAndPayables.accountsPayableLedgerBalance +
                      suite.receivablesAndPayables.pendingExpenseVouchersAmount
                  )}
                </div>
              </div>
            </div>

            {/* Open Payables Register */}
            <div>
              <h5 className="font-bold text-slate-900 text-sm mb-2">Accounts Payable &amp; Due Obligations Queue ({suite.receivablesAndPayables.payableRows.length})</h5>
              <div className="overflow-x-auto max-h-60 border border-slate-200 rounded-xl">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50 text-slate-500 uppercase">
                    <tr>
                      <th className="py-2 px-3">Ref</th>
                      <th className="py-2 px-3">Party</th>
                      <th className="py-2 px-3">Category</th>
                      <th className="py-2 px-3">Date / Due</th>
                      <th className="py-2 px-3 text-right">Amount (LKR)</th>
                      <th className="py-2 px-3">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {suite.receivablesAndPayables.payableRows.map((row, idx) => (
                      <tr key={`${row.ref}-${idx}`}>
                        <td className="py-2 px-3 font-mono font-bold">{row.ref}</td>
                        <td className="py-2 px-3">{row.party}</td>
                        <td className="py-2 px-3">{row.category}</td>
                        <td className="py-2 px-3">{row.date}</td>
                        <td className="py-2 px-3 text-right font-bold">{formatLKR(row.amount)}</td>
                        <td className="py-2 px-3 uppercase font-semibold">{row.status}</td>
                      </tr>
                    ))}
                    {suite.receivablesAndPayables.payableRows.length === 0 && (
                      <tr>
                        <td colSpan={6} className="py-5 text-center text-slate-400">No outstanding payable obligations.</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Running Cash & Petty Cash Book */}
            <div>
              <h5 className="font-bold text-slate-900 text-sm mb-2">Cash Book &amp; Petty Cash Running Ledger ({suite.cashBookRows.length})</h5>
              <div className="overflow-x-auto max-h-72 border border-slate-200 rounded-xl">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50 text-slate-500 uppercase">
                    <tr>
                      <th className="py-2 px-3">Date</th>
                      <th className="py-2 px-3">Voucher</th>
                      <th className="py-2 px-3">Account</th>
                      <th className="py-2 px-3">Particulars</th>
                      <th className="py-2 px-3 text-right">Inflow</th>
                      <th className="py-2 px-3 text-right">Outflow</th>
                      <th className="py-2 px-3 text-right">Running Balance</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {suite.cashBookRows.map((c, idx) => (
                      <tr key={`${c.voucherNo}-${idx}`}>
                        <td className="py-2 px-3">{c.date}</td>
                        <td className="py-2 px-3 font-mono font-bold">{c.voucherNo}</td>
                        <td className="py-2 px-3">{c.accountCode} • {c.accountName}</td>
                        <td className="py-2 px-3">{c.particulars}</td>
                        <td className="py-2 px-3 text-right text-emerald-700 font-semibold">
                          {c.inflow > 0 ? formatLKR(c.inflow) : '—'}
                        </td>
                        <td className="py-2 px-3 text-right text-rose-600 font-semibold">
                          {c.outflow > 0 ? formatLKR(c.outflow) : '—'}
                        </td>
                        <td className="py-2 px-3 text-right font-extrabold text-slate-900">{formatLKR(c.runningBalance)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* 18. MANAGEMENT & ACCOUNTING AUDIT LOG */}
        {activeReport === 'audit_log' && (
          <div className="p-5 space-y-4">
            <div className="flex items-center gap-2">
              <History className="w-4 h-4 text-emerald-700" />
              <div>
                <h4 className="font-bold text-slate-900">Immutable Management &amp; Accounting Audit Trail ({auditLogs.length})</h4>
                <p className="text-xs text-slate-500">
                  Chronological log of approvals, payouts, journal postings, reversals, opening balances, and period locks.
                </p>
              </div>
            </div>
            <div className="overflow-x-auto max-h-[28rem] border border-slate-200 rounded-xl">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 text-slate-500 uppercase">
                  <tr>
                    <th className="py-2 px-3">Timestamp</th>
                    <th className="py-2 px-3">Actor</th>
                    <th className="py-2 px-3">Action</th>
                    <th className="py-2 px-3">Entity</th>
                    <th className="py-2 px-3">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {auditLogs.map((log) => (
                    <tr key={log.id}>
                      <td className="py-2 px-3 whitespace-nowrap text-slate-500">
                        {new Date(log.created_at).toLocaleString('en-LK')}
                      </td>
                      <td className="py-2 px-3 font-semibold text-slate-900">
                        {log.actor_name || 'System'} <span className="text-[10px] text-slate-400">({log.actor_role || 'system'})</span>
                      </td>
                      <td className="py-2 px-3">
                        <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 font-bold text-[10px]">
                          {log.action}
                        </span>
                      </td>
                      <td className="py-2 px-3 font-mono text-slate-600">{log.entity_type}</td>
                      <td className="py-2 px-3 text-slate-600 max-w-md truncate">
                        {log.details ? JSON.stringify(log.details) : '—'}
                      </td>
                    </tr>
                  ))}
                  {auditLogs.length === 0 && (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-slate-400">
                        No audit events recorded yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function RowLine({
  label,
  val,
  bold,
  positive,
}: {
  label: string;
  val: number;
  bold?: boolean;
  positive?: boolean;
}) {
  return (
    <div className={`flex justify-between py-2 border-b border-slate-100 ${bold ? 'font-bold text-slate-900' : ''}`}>
      <span className="text-slate-600">{label}</span>
      <span
        className={
          positive
            ? 'font-bold text-emerald-700'
            : val < 0
            ? 'font-semibold text-rose-600'
            : 'font-semibold text-slate-900'
        }
      >
        {val < 0 ? `(${formatLKR(Math.abs(val))})` : formatLKR(val)}
      </span>
    </div>
  );
}
