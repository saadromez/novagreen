import type {
  Branch,
  Commission,
  Expense,
  Investor,
  InvestorPayout,
  Project,
  ProjectAllocation,
  ProjectRevenue,
  Proposal,
  Region,
  UserProfile,
  Zone,
} from './types';

export interface ChartOfAccountItem {
  code: string;
  name: string;
  accountType: 'Asset' | 'Liability' | 'Equity' | 'Revenue' | 'Expense';
  normalSide: 'Debit' | 'Credit';
}

export const DEFAULT_CHART_OF_ACCOUNTS: ChartOfAccountItem[] = [
  { code: '1000', name: 'Cash & Bank Balances', accountType: 'Asset', normalSide: 'Debit' },
  { code: '1010', name: 'Branch Petty Cash Float', accountType: 'Asset', normalSide: 'Debit' },
  { code: '1100', name: 'Accounts Receivable & Recoverables', accountType: 'Asset', normalSide: 'Debit' },
  { code: '1200', name: 'Capital Deployed in Projects & Farms', accountType: 'Asset', normalSide: 'Debit' },
  { code: '1300', name: 'Property, Plant & Equipment (Cost)', accountType: 'Asset', normalSide: 'Debit' },
  { code: '1390', name: 'Accumulated Depreciation', accountType: 'Asset', normalSide: 'Credit' },
  { code: '2000', name: 'Accounts Payable & Vendor Creditors', accountType: 'Liability', normalSide: 'Credit' },
  { code: '2100', name: 'Investor Principal Liabilities', accountType: 'Liability', normalSide: 'Credit' },
  { code: '2200', name: 'Accrued Investor Interest & Payouts Payable', accountType: 'Liability', normalSide: 'Credit' },
  { code: '2300', name: 'Staff Commissions Payable', accountType: 'Liability', normalSide: 'Credit' },
  { code: '2400', name: 'Statutory Taxes Payable (WHT / APIT / CIT)', accountType: 'Liability', normalSide: 'Credit' },
  { code: '3000', name: 'Retained Reserves & Capital Adjustments', accountType: 'Equity', normalSide: 'Credit' },
  { code: '4000', name: 'Project Harvest & Operating Revenues', accountType: 'Revenue', normalSide: 'Credit' },
  { code: '5000', name: 'Direct Project Operating Costs', accountType: 'Expense', normalSide: 'Debit' },
  { code: '5100', name: 'Staff Commission Expenses', accountType: 'Expense', normalSide: 'Debit' },
  { code: '5200', name: 'Branch Operating Overhead Expenses', accountType: 'Expense', normalSide: 'Debit' },
  { code: '5300', name: 'Head Office & General Admin Expenses', accountType: 'Expense', normalSide: 'Debit' },
  { code: '5400', name: 'Investor Interest & Finance Costs', accountType: 'Expense', normalSide: 'Debit' },
  { code: '5500', name: 'Depreciation Expense', accountType: 'Expense', normalSide: 'Debit' },
];

export type OpeningBalanceMap = Record<string, { debit: number; credit: number }>;

export interface ManualJournalEntry {
  id: string;
  entryDate: string;
  voucherNo: string;
  drCode: string;
  crCode: string;
  amount: number;
  particulars: string;
  postedBy: string;
  createdAt: string;
  status: 'posted' | 'reversed';
  reversalOfId?: string | null;
  reversalReason?: string | null;
}

export interface FixedAssetRecord {
  id: string;
  asset_code: string;
  name: string;
  category: 'Vehicles' | 'Farm Machinery' | 'Office Equipment' | 'IT Hardware' | 'Land & Buildings';
  branch_or_project: string;
  purchase_date: string;
  cost_lkr: number;
  useful_life_years: number;
  depreciation_rate_pct: number;
}

export interface BankReconRecord {
  txId: string;
  matched: boolean;
  statementDate?: string;
  bankNotes?: string;
}

export interface SriLankaFiscalPeriod {
  id: string;
  label: string;
  startDate: string;
  endDate: string;
}

export function getSriLankaFiscalPeriods(referenceYear = new Date().getFullYear()): SriLankaFiscalPeriod[] {
  // If current month is Jan-Mar, current SL FY started last year April 1
  const nowMonth = new Date().getMonth() + 1;
  const currentFyStartYear = nowMonth >= 4 ? referenceYear : referenceYear - 1;
  return [
    {
      id: `FY_${currentFyStartYear}_${currentFyStartYear + 1}`,
      label: `FY ${currentFyStartYear}/${String(currentFyStartYear + 1).slice(-2)} (Apr 1, ${currentFyStartYear} – Mar 31, ${currentFyStartYear + 1})`,
      startDate: `${currentFyStartYear}-04-01`,
      endDate: `${currentFyStartYear + 1}-03-31`,
    },
    {
      id: `FY_${currentFyStartYear - 1}_${currentFyStartYear}`,
      label: `FY ${currentFyStartYear - 1}/${String(currentFyStartYear).slice(-2)} (Apr 1, ${currentFyStartYear - 1} – Mar 31, ${currentFyStartYear})`,
      startDate: `${currentFyStartYear - 1}-04-01`,
      endDate: `${currentFyStartYear}-03-31`,
    },
    {
      id: `FY_${currentFyStartYear + 1}_${currentFyStartYear + 2}`,
      label: `FY ${currentFyStartYear + 1}/${String(currentFyStartYear + 2).slice(-2)} (Apr 1, ${currentFyStartYear + 1} – Mar 31, ${currentFyStartYear + 2})`,
      startDate: `${currentFyStartYear + 1}-04-01`,
      endDate: `${currentFyStartYear + 2}-03-31`,
    },
    {
      id: 'ALL_TIME',
      label: 'All Time / Cumulative Since Inception',
      startDate: '2000-01-01',
      endDate: '2099-12-31',
    },
  ];
}

export interface JournalLine {
  entryId: string;
  date: string;
  voucherNo: string;
  accountCode: string;
  accountName: string;
  accountType: ChartOfAccountItem['accountType'];
  particulars: string;
  postedBy: string;
  receiptRef: string | null;
  debit: number;
  credit: number;
}

export interface DoubleEntryPair {
  entryId: string;
  date: string;
  voucherNo: string;
  sourceModule: string;
  drCode: string;
  drName: string;
  crCode: string;
  crName: string;
  amount: number;
  particulars: string;
  postedBy: string;
}

export interface DataSourceSummary {
  approvedProposalsCount: number;
  payoutsScopedCount: number;
  projectAllocationsCount: number;
  projectRevenuesCount: number;
  approvedExpensesCount: number;
  commissionsCount: number;
  fixedAssetsCount: number;
  manualJournalsCount: number;
  openingBalanceAccountsCount: number;
}

export interface TrialBalanceRow {
  accountCode: string;
  accountName: string;
  accountType: ChartOfAccountItem['accountType'];
  totalDebit: number;
  totalCredit: number;
  netBalance: number;
  balanceSide: 'DR' | 'CR';
}

export interface IncomeStatementData {
  revenueProjectReturns: number;
  directProjectCosts: number;
  grossProfit: number;
  branchExpenses: number;
  generalAdminExpenses: number;
  staffCommissions: number;
  depreciationExpense: number;
  totalOperatingExpenses: number;
  operatingProfitEBIT: number;
  financeCostInvestorInterest: number;
  profitBeforeTax: number;
  estimatedCIT: number;
  profitAfterTax: number;
}

export interface BalanceSheetData {
  // Assets
  projectAssetsDeployed: number;
  fixedAssetsGrossCost: number;
  lessAccumulatedDepreciation: number;
  netPropertyPlantEquipment: number;
  totalNonCurrentAssets: number;
  cashAndBank: number;
  pettyCashFloat: number;
  accountsReceivable: number;
  totalCurrentAssets: number;
  totalAssets: number;
  // Liabilities & Equity
  accountsPayable: number;
  investorPrincipalLiability: number;
  accruedInterestPayable: number;
  commissionsPayable: number;
  statutoryTaxPayable: number;
  totalLiabilities: number;
  currentPeriodEarnings: number;
  capitalAndReserves: number;
  totalEquity: number;
  totalLiabilitiesAndEquity: number;
}

export interface InvestorLiabilitySummary {
  totalPrincipalReceived: number;
  totalPrincipalRepaid: number;
  totalPrincipalOutstanding: number;
  totalBenefitsAccrued: number;
  benefitsAlreadyPaid: number;
  benefitsDueUnpaid: number;
  overdueObligations: number;
  next90dObligations: number;
  capitalDeployedInProjects: number;
  liquidCashAndBank: number;
  cashReserveCoverageRatioPct: number;
  netFreeDeployableCash: number;
}

export interface ReceivablesAndPayablesSummary {
  accountsReceivableLedgerBalance: number;
  accountsPayableLedgerBalance: number;
  unpaidStaffCommissions: number;
  pendingExpenseVouchersAmount: number;
  unpaidDueInvestorBenefits: number;
  receivableRows: Array<{
    ref: string;
    party: string;
    category: string;
    date: string;
    amount: number;
  }>;
  payableRows: Array<{
    ref: string;
    party: string;
    category: string;
    date: string;
    amount: number;
    status: string;
  }>;
}

export interface CashBookRow {
  date: string;
  voucherNo: string;
  accountCode: string;
  accountName: string;
  particulars: string;
  inflow: number;
  outflow: number;
  runningBalance: number;
}

export interface CashFlowStatementData {
  // Operating
  cashFromProjectRevenues: number;
  cashPaidOperatingExpenses: number;
  cashPaidCommissions: number;
  cashPaidInvestorInterest: number;
  netOperatingCashFlow: number;
  // Investing
  cashDeployedToProjects: number;
  cashSpentOnFixedAssets: number;
  netInvestingCashFlow: number;
  // Financing
  cashReceivedFromInvestors: number;
  cashRepaidInvestorPrincipal: number;
  netFinancingCashFlow: number;
  // Total
  netCashMovement: number;
  closingCashBalance: number;
}

export interface WhtScheduleRow {
  payoutId: string;
  investorId: string;
  investorCode: string;
  investorName: string;
  nicOrTin: string;
  proposalNo: string;
  dueDate: string;
  paidDate: string | null;
  status: string;
  grossInterest: number;
  whtRatePct: number;
  whtDeducted: number;
  netPayable: number;
  bankReference: string;
}

export interface ApitStaffSummaryRow {
  staffId: string;
  employeeCode: string;
  fullName: string;
  nic: string;
  role: string;
  totalEarned: number;
  totalPaid: number;
  pendingPayable: number;
  estimatedApitPct: number;
  estimatedApitTax: number;
  netPaidAfterTax: number;
}

export interface FixedAssetComputedRow extends FixedAssetRecord {
  annualDepreciation: number;
  accumulatedDepreciation: number;
  netBookValue: number;
}

export interface MaturityBucketSummary {
  bucket: 'Next 30 Days' | '31 – 60 Days' | '61 – 90 Days' | '91 – 365 Days (12M)' | 'Beyond 12 Months' | 'Overdue';
  count: number;
  interestDue: number;
  principalDue: number;
  totalOutflow: number;
}

export interface BranchZoneEfficiencyRow {
  id: string;
  level: 'Zone' | 'Branch';
  code: string;
  name: string;
  capitalCollected: number;
  approvedExpenses: number;
  commissionsAllocated: number;
  netContribution: number;
  costToCollectionPct: number;
}

export interface BankReconTxRow {
  txId: string;
  date: string;
  direction: 'DEPOSIT' | 'WITHDRAWAL';
  voucherNo: string;
  counterparty: string;
  bankReference: string;
  amount: number;
  matched: boolean;
  statementDate: string;
  bankNotes: string;
}

export interface AccountingReportSuite {
  startDate: string;
  endDate: string;
  journalEntries: JournalLine[];
  trialBalance: TrialBalanceRow[];
  trialBalanceTotalDebit: number;
  trialBalanceTotalCredit: number;
  incomeStatement: IncomeStatementData;
  balanceSheet: BalanceSheetData;
  cashFlowStatement: CashFlowStatementData;
  whtSchedule: WhtScheduleRow[];
  apitSummary: ApitStaffSummaryRow[];
  citSchedule: {
    assessableRevenue: number;
    allowableDirectAndOpex: number;
    allowableCommissions: number;
    allowableFinanceCost: number;
    capitalAllowancesDepreciation: number;
    adjustedTaxableIncome: number;
    citRatePct: number;
    estimatedAnnualCit: number;
    quarterlyInstallment: number;
    installmentDates: Array<{ quarter: string; dueDate: string; amount: number }>;
    allowableExpenseLines: Array<{
      code: string;
      date: string;
      title: string;
      vendor: string;
      amount: number;
      hasReceipt: boolean;
    }>;
  };
  vatSsclSummary: {
    annualizedTurnover: number;
    vatThresholdLkr: number;
    ssclThresholdLkr: number;
    exceedsVatThreshold: boolean;
    exceedsSsclThreshold: boolean;
    estimatedOutputSscl: number;
    inputExpenseVouchersWithReceipts: number;
    totalInputExpenses: number;
  };
  fixedAssetRegister: FixedAssetComputedRow[];
  maturityBuckets: MaturityBucketSummary[];
  upcomingMaturitiesList: Array<{
    payoutId: string;
    dueDate: string;
    investorName: string;
    proposalNo: string;
    payoutType: string;
    amount: number;
    status: string;
    daysFromNow: number;
  }>;
  zoneBranchComparison: BranchZoneEfficiencyRow[];
  bankReconciliation: {
    rows: BankReconTxRow[];
    systemDeposits: number;
    systemWithdrawals: number;
    systemClosingBalance: number;
    clearedDeposits: number;
    clearedWithdrawals: number;
    unclearedItemsCount: number;
    reconciledBankBalance: number;
  };
  bulkBankTransferCsvRows: Array<{
    BeneficiaryName: string;
    BankName: string;
    BankBranch: string;
    AccountNumber: string;
    AmountLKR: number;
    Reference: string;
    Narration: string;
    Type: string;
  }>;
  investorLiabilitySummary: InvestorLiabilitySummary;
  receivablesAndPayables: ReceivablesAndPayablesSummary;
  cashBookRows: CashBookRow[];
  doubleEntryPairs: DoubleEntryPair[];
  dataSourceSummary: DataSourceSummary;
}

function inDateRange(dateStr: string | null | undefined, start: string, end: string): boolean {
  if (!dateStr) return false;
  const d = dateStr.slice(0, 10);
  return d >= start && d <= end;
}

export function buildSriLankaAccountingSuite(input: {
  startDate: string;
  endDate: string;
  whtRatePct?: number;
  citRatePct?: number;
  accounts?: ChartOfAccountItem[];
  fixedAssets?: FixedAssetRecord[];
  bankReconMatches?: Record<string, BankReconRecord>;
  openingBalances?: OpeningBalanceMap;
  manualJournals?: ManualJournalEntry[];
  zones: Zone[];
  regions: Region[];
  branches: Branch[];
  users: UserProfile[];
  investors: Investor[];
  proposals: Proposal[];
  payouts: InvestorPayout[];
  commissions: Commission[];
  projects: Project[];
  allocations: ProjectAllocation[];
  revenues: ProjectRevenue[];
  expenses: Expense[];
}): AccountingReportSuite {
  const {
    startDate,
    endDate,
    whtRatePct = 5,
    citRatePct = 30,
    accounts = DEFAULT_CHART_OF_ACCOUNTS,
    fixedAssets = [],
    bankReconMatches = {},
    openingBalances = {},
    manualJournals = [],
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
  } = input;

  const accountByCode: Record<string, ChartOfAccountItem> = {};
  accounts.forEach((a) => {
    accountByCode[a.code] = a;
  });

  const userName = (id?: string | null) =>
    users.find((u) => u.id === id)?.full_name || 'Finance System';

  const investorById = (id?: string | null) => investors.find((i) => i.id === id);

  // Scoped approved proposals in date range
  const approvedProposals = proposals.filter(
    (p) => p.status === 'approved' && inDateRange(p.start_date, startDate, endDate)
  );
  const allApprovedProposals = proposals.filter((p) => p.status === 'approved');
  const approvedExpenses = expenses.filter(
    (e) => e.status === 'approved' && inDateRange(e.expense_date, startDate, endDate)
  );
  const scopedRevenues = revenues.filter((r) => inDateRange(r.received_date, startDate, endDate));
  const scopedAllocations = allocations.filter((a) => inDateRange(a.allocation_date, startDate, endDate));
  const scopedCommissions = commissions.filter((c) =>
    inDateRange(c.created_at || c.paid_at || '2026-04-01', startDate, endDate)
  );
  const scopedPayouts = payouts.filter((pay) =>
    inDateRange(pay.paid_at || pay.due_date, startDate, endDate)
  );

  // 1. Build Double-Entry General Ledger
  const journalEntries: JournalLine[] = [];
  const doubleEntryPairs: DoubleEntryPair[] = [];
  const inferSourceModule = (entryId: string) => {
    if (entryId.startsWith('PROP-')) return 'Approved Investment Proposals';
    if (entryId.startsWith('ALLOC-')) return 'Project Capital Allocations';
    if (entryId.startsWith('REV-')) return 'Project Harvest & Revenues';
    if (entryId.startsWith('EXP-')) return 'Approved Expenses & Vouchers';
    if (entryId.startsWith('COM-')) return 'Staff Commissions Engine';
    if (entryId.startsWith('PRIN-') || entryId.startsWith('INT-') || entryId.startsWith('WHT-'))
      return 'Investor Payouts & Maturity';
    if (entryId.startsWith('FA-')) return 'Fixed Assets & Depreciation';
    if (entryId.startsWith('MJ-')) return 'Manual Double-Entry Voucher';
    return 'General Ledger';
  };
  const pushPair = (params: {
    entryId: string;
    date: string;
    voucherNo: string;
    drCode: string;
    crCode: string;
    amount: number;
    particulars: string;
    postedBy: string;
    receiptRef?: string | null;
  }) => {
    const amt = Math.round(Number(params.amount || 0) * 100) / 100;
    if (amt <= 0) return;
    const drAcc = accountByCode[params.drCode] || {
      code: params.drCode,
      name: `Account ${params.drCode}`,
      accountType: 'Asset' as const,
    };
    const crAcc = accountByCode[params.crCode] || {
      code: params.crCode,
      name: `Account ${params.crCode}`,
      accountType: 'Liability' as const,
    };
    doubleEntryPairs.push({
      entryId: params.entryId,
      date: params.date,
      voucherNo: params.voucherNo,
      sourceModule: inferSourceModule(params.entryId),
      drCode: drAcc.code,
      drName: drAcc.name,
      crCode: crAcc.code,
      crName: crAcc.name,
      amount: amt,
      particulars: params.particulars,
      postedBy: params.postedBy,
    });
    journalEntries.push(
      {
        entryId: params.entryId,
        date: params.date,
        voucherNo: params.voucherNo,
        accountCode: drAcc.code,
        accountName: drAcc.name,
        accountType: drAcc.accountType,
        particulars: params.particulars,
        postedBy: params.postedBy,
        receiptRef: params.receiptRef || null,
        debit: amt,
        credit: 0,
      },
      {
        entryId: params.entryId,
        date: params.date,
        voucherNo: params.voucherNo,
        accountCode: crAcc.code,
        accountName: crAcc.name,
        accountType: crAcc.accountType,
        particulars: params.particulars,
        postedBy: params.postedBy,
        receiptRef: params.receiptRef || null,
        debit: 0,
        credit: amt,
      }
    );
  };

  // Approved Proposals: DR 1000 Cash & Bank / CR 2100 Investor Principal Liability
  approvedProposals.forEach((p) => {
    const inv = investorById(p.investor_id);
    pushPair({
      entryId: `PROP-${p.id}`,
      date: p.start_date,
      voucherNo: p.proposal_no,
      drCode: '1000',
      crCode: '2100',
      amount: Number(p.principal_amount),
      particulars: `Capital Receipt — ${inv?.full_name || 'Investor'} (${p.annual_interest_rate}% / ${p.tenure_months}M)`,
      postedBy: userName(p.approved_by || p.submitted_by),
    });
  });

  // Project Allocations: DR 1200 Project Assets / CR 1000 Cash
  scopedAllocations.forEach((a) => {
    const prj = projects.find((x) => x.id === a.project_id);
    pushPair({
      entryId: `ALLOC-${a.id}`,
      date: a.allocation_date,
      voucherNo: prj?.project_code || 'PRJ-ALLOC',
      drCode: '1200',
      crCode: '1000',
      amount: Number(a.amount),
      particulars: `Capital Deployment — ${prj?.name || 'Project'} ${a.notes ? `(${a.notes})` : ''}`,
      postedBy: userName(a.allocated_by),
    });
  });

  // Project Revenues: DR 1000 Cash / CR 4000 Project Revenues
  scopedRevenues.forEach((r) => {
    const prj = projects.find((x) => x.id === r.project_id);
    pushPair({
      entryId: `REV-${r.id}`,
      date: r.received_date,
      voucherNo: r.reference_no || prj?.project_code || 'REV',
      drCode: '1000',
      crCode: '4000',
      amount: Number(r.amount),
      particulars: `Project Return (${r.revenue_type}) — ${prj?.name || 'Project'}: ${r.title}`,
      postedBy: userName(r.recorded_by),
    });
  });

  // Expenses: DR 5000/5200/5300 / CR 1000 Cash
  approvedExpenses.forEach((e) => {
    const drCode = e.scope === 'project' ? '5000' : e.scope === 'branch' ? '5200' : '5300';
    pushPair({
      entryId: `EXP-${e.id}`,
      date: e.expense_date,
      voucherNo: e.expense_code,
      drCode,
      crCode: '1000',
      amount: Number(e.amount),
      particulars: `${e.scope.toUpperCase()} Expense — ${e.title}${e.vendor_name ? ` (${e.vendor_name})` : ''}`,
      postedBy: userName(e.approved_by || e.submitted_by),
      receiptRef: e.receipt_b2_file_name || null,
    });
  });

  // Commissions: Accrued DR 5100 / CR 2300; if paid DR 2300 / CR 1000
  scopedCommissions.forEach((c) => {
    const staff = users.find((u) => u.id === c.staff_id);
    const dt = (c.created_at || c.paid_at || startDate).slice(0, 10);
    pushPair({
      entryId: `COM-ACC-${c.id}`,
      date: dt,
      voucherNo: `COM-${c.id.slice(0, 6).toUpperCase()}`,
      drCode: '5100',
      crCode: '2300',
      amount: Number(c.commission_amount),
      particulars: `Commission Accrued (${c.tier_label} @ ${c.rate_pct}%) — ${staff?.full_name || c.staff_role}`,
      postedBy: 'Commission Engine',
    });
    if (c.status === 'paid') {
      pushPair({
        entryId: `COM-PAY-${c.id}`,
        date: (c.paid_at || dt).slice(0, 10),
        voucherNo: c.payment_reference || `PAY-COM-${c.id.slice(0, 6).toUpperCase()}`,
        drCode: '2300',
        crCode: '1000',
        amount: Number(c.commission_amount),
        particulars: `Commission Paid — ${staff?.full_name || c.staff_role}`,
        postedBy: userName(c.paid_by),
      });
    }
  });

  // Investor Payouts (Interest accrual + WHT + Bank settlement, and Principal repayment)
  const whtSchedule: WhtScheduleRow[] = [];
  scopedPayouts.forEach((pay) => {
    const prop = proposals.find((p) => p.id === pay.proposal_id);
    const inv = investorById(pay.investor_id);
    const due = pay.due_date;
    const paidDt = pay.paid_at ? pay.paid_at.slice(0, 10) : null;
    const gross = Number(pay.amount || 0);

    if (pay.payout_type === 'principal') {
      if (pay.status === 'paid') {
        pushPair({
          entryId: `PRIN-PAY-${pay.id}`,
          date: paidDt || due,
          voucherNo: pay.bank_reference || `PRIN-${pay.installment_no}`,
          drCode: '2100',
          crCode: '1000',
          amount: gross,
          particulars: `Principal Redemption — ${inv?.full_name || 'Investor'} (${prop?.proposal_no || ''})`,
          postedBy: userName(pay.paid_by),
        });
      }
    } else {
      // Interest (or combined interest payout)
      const whtAmt = Math.round(gross * (whtRatePct / 100) * 100) / 100;
      const netAmt = Math.max(0, Math.round((gross - whtAmt) * 100) / 100);

      pushPair({
        entryId: `INT-ACC-${pay.id}`,
        date: due,
        voucherNo: `${prop?.proposal_no || 'INT'}-#${pay.installment_no}`,
        drCode: '5400',
        crCode: '2200',
        amount: gross,
        particulars: `Interest Accrued (#${pay.installment_no}) — ${inv?.full_name || 'Investor'}`,
        postedBy: 'Interest Scheduler',
      });

      if (pay.status === 'paid') {
        if (whtAmt > 0) {
          pushPair({
            entryId: `WHT-${pay.id}`,
            date: paidDt || due,
            voucherNo: pay.bank_reference || `WHT-${pay.id.slice(0, 6).toUpperCase()}`,
            drCode: '2200',
            crCode: '2400',
            amount: whtAmt,
            particulars: `WHT/AIT (${whtRatePct}%) Deducted — ${inv?.full_name || 'Investor'}`,
            postedBy: userName(pay.paid_by),
          });
        }
        pushPair({
          entryId: `INT-PAY-${pay.id}`,
          date: paidDt || due,
          voucherNo: pay.bank_reference || `INT-${pay.id.slice(0, 6).toUpperCase()}`,
          drCode: '2200',
          crCode: '1000',
          amount: netAmt,
          particulars: `Net Interest Settled — ${inv?.full_name || 'Investor'}`,
          postedBy: userName(pay.paid_by),
        });
      }

      whtSchedule.push({
        payoutId: pay.id,
        investorId: pay.investor_id,
        investorCode: inv?.investor_code || '',
        investorName: inv?.full_name || 'Investor',
        nicOrTin: inv?.nic_or_passport || 'N/A',
        proposalNo: prop?.proposal_no || 'N/A',
        dueDate: due,
        paidDate: paidDt,
        status: pay.status,
        grossInterest: gross,
        whtRatePct,
        whtDeducted: whtAmt,
        netPayable: netAmt,
        bankReference: pay.bank_reference || '',
      });
    }
  });

  // Fixed Assets & Annual Depreciation Register
  const fixedAssetRegister: FixedAssetComputedRow[] = fixedAssets
    .filter((fa) => fa.purchase_date <= endDate)
    .map((fa) => {
      const annualDep = Math.round(Number(fa.cost_lkr) * (Number(fa.depreciation_rate_pct) / 100) * 100) / 100;
      const startYear = new Date(fa.purchase_date).getFullYear();
      const endYear = new Date(endDate).getFullYear();
      const yearsHeld = Math.max(1, Math.min(fa.useful_life_years, endYear - startYear + 1));
      const accum = Math.min(Number(fa.cost_lkr), Math.round(annualDep * yearsHeld * 100) / 100);
      const nbv = Math.max(0, Math.round((Number(fa.cost_lkr) - accum) * 100) / 100);

      if (inDateRange(fa.purchase_date, startDate, endDate)) {
        pushPair({
          entryId: `FA-BUY-${fa.id}`,
          date: fa.purchase_date,
          voucherNo: fa.asset_code,
          drCode: '1300',
          crCode: '1000',
          amount: Number(fa.cost_lkr),
          particulars: `Fixed Asset Acquisition — ${fa.name} (${fa.category})`,
          postedBy: 'Asset Register',
        });
      }
      pushPair({
        entryId: `FA-DEP-${fa.id}`,
        date: endDate,
        voucherNo: `DEP-${fa.asset_code}`,
        drCode: '5500',
        crCode: '1390',
        amount: annualDep,
        particulars: `Annual Depreciation (${fa.depreciation_rate_pct}%) — ${fa.name}`,
        postedBy: 'Depreciation Engine',
      });

      return {
        ...fa,
        annualDepreciation: annualDep,
        accumulatedDepreciation: accum,
        netBookValue: nbv,
      };
    });

  // Opening Balances Brought Forward (as at period startDate)
  Object.entries(openingBalances).forEach(([code, ob]) => {
    const dr = Math.round(Number(ob?.debit || 0) * 100) / 100;
    const cr = Math.round(Number(ob?.credit || 0) * 100) / 100;
    if (dr <= 0 && cr <= 0) return;
    const acc = accountByCode[code] || {
      code,
      name: `Account ${code}`,
      accountType: 'Equity' as const,
    };
    journalEntries.push({
      entryId: `OPEN-${code}`,
      date: startDate,
      voucherNo: 'OPEN-BAL',
      accountCode: acc.code,
      accountName: acc.name,
      accountType: acc.accountType,
      particulars: `Opening Balance Brought Forward — ${acc.name}`,
      postedBy: 'Finance Opening Register',
      receiptRef: null,
      debit: dr,
      credit: cr,
    });
  });

  // Manual Double-Entry Journal Vouchers (including immutable Reversals)
  manualJournals.forEach((mj) => {
    if (!inDateRange(mj.entryDate, startDate, endDate)) return;
    pushPair({
      entryId: `MJ-${mj.id}`,
      date: mj.entryDate,
      voucherNo: mj.voucherNo,
      drCode: mj.drCode,
      crCode: mj.crCode,
      amount: mj.amount,
      particulars: mj.reversalOfId
        ? `[REVERSAL] ${mj.particulars}${mj.reversalReason ? ` (${mj.reversalReason})` : ''}`
        : mj.particulars,
      postedBy: mj.postedBy || 'Finance Accountant',
    });
  });

  journalEntries.sort((a, b) => a.date.localeCompare(b.date));
  doubleEntryPairs.sort((a, b) => a.date.localeCompare(b.date));

  // 2. Trial Balance
  const tbMap: Record<string, { dr: number; cr: number; acc: ChartOfAccountItem }> = {};
  accounts.forEach((a) => {
    tbMap[a.code] = { dr: 0, cr: 0, acc: a };
  });
  journalEntries.forEach((jl) => {
    if (!tbMap[jl.accountCode]) {
      tbMap[jl.accountCode] = {
        dr: 0,
        cr: 0,
        acc: {
          code: jl.accountCode,
          name: jl.accountName,
          accountType: jl.accountType,
          normalSide: 'Debit',
        },
      };
    }
    tbMap[jl.accountCode].dr += jl.debit;
    tbMap[jl.accountCode].cr += jl.credit;
  });

  const trialBalance: TrialBalanceRow[] = Object.values(tbMap)
    .filter((entry) => entry.dr > 0 || entry.cr > 0)
    .map(({ dr, cr, acc }) => {
      const diff = Math.round((dr - cr) * 100) / 100;
      return {
        accountCode: acc.code,
        accountName: acc.name,
        accountType: acc.accountType,
        totalDebit: Math.round(dr * 100) / 100,
        totalCredit: Math.round(cr * 100) / 100,
        netBalance: Math.abs(diff),
        balanceSide: (diff >= 0 ? 'DR' : 'CR') as 'DR' | 'CR',
      };
    })
    .sort((a, b) => a.accountCode.localeCompare(b.accountCode));

  const trialBalanceTotalDebit = Math.round(trialBalance.reduce((s, r) => s + r.totalDebit, 0) * 100) / 100;
  const trialBalanceTotalCredit = Math.round(trialBalance.reduce((s, r) => s + r.totalCredit, 0) * 100) / 100;

  const netAccount = (code: string): number => {
    const row = trialBalance.find((t) => t.accountCode === code);
    if (!row) return 0;
    return row.balanceSide === 'DR' ? row.netBalance : -row.netBalance;
  };
  const creditPositive = (code: string) => -netAccount(code);

  // 3. Statement of Profit or Loss (LKAS 1)
  const revenueProjectReturns = Math.max(0, creditPositive('4000'));
  const directProjectCosts = Math.max(0, netAccount('5000'));
  const grossProfit = revenueProjectReturns - directProjectCosts;
  const branchExpenses = Math.max(0, netAccount('5200'));
  const generalAdminExpenses = Math.max(0, netAccount('5300'));
  const staffCommissions = Math.max(0, netAccount('5100'));
  const depreciationExpense = Math.max(0, netAccount('5500'));
  const totalOperatingExpenses = branchExpenses + generalAdminExpenses + staffCommissions + depreciationExpense;
  const operatingProfitEBIT = grossProfit - totalOperatingExpenses;
  const financeCostInvestorInterest = Math.max(0, netAccount('5400'));
  const profitBeforeTax = operatingProfitEBIT - financeCostInvestorInterest;
  const estimatedCIT = profitBeforeTax > 0 ? Math.round(profitBeforeTax * (citRatePct / 100) * 100) / 100 : 0;
  const profitAfterTax = profitBeforeTax - estimatedCIT;

  const incomeStatement: IncomeStatementData = {
    revenueProjectReturns,
    directProjectCosts,
    grossProfit,
    branchExpenses,
    generalAdminExpenses,
    staffCommissions,
    depreciationExpense,
    totalOperatingExpenses,
    operatingProfitEBIT,
    financeCostInvestorInterest,
    profitBeforeTax,
    estimatedCIT,
    profitAfterTax,
  };

  // 4. Statement of Financial Position (Balance Sheet)
  const projectAssetsDeployed = Math.max(0, netAccount('1200'));
  const fixedAssetsGrossCost = Math.max(0, netAccount('1300'));
  const lessAccumulatedDepreciation = Math.max(0, creditPositive('1390'));
  const netPropertyPlantEquipment = Math.max(0, fixedAssetsGrossCost - lessAccumulatedDepreciation);
  const totalNonCurrentAssets = projectAssetsDeployed + netPropertyPlantEquipment;
  const cashAndBank = netAccount('1000');
  const pettyCashFloat = netAccount('1010');
  const accountsReceivable = netAccount('1100');
  const totalCurrentAssets = cashAndBank + pettyCashFloat + accountsReceivable;
  const totalAssets = totalNonCurrentAssets + totalCurrentAssets;

  const accountsPayable = creditPositive('2000');
  const investorPrincipalLiability = Math.max(0, creditPositive('2100'));
  const accruedInterestPayable = Math.max(0, creditPositive('2200'));
  const commissionsPayable = Math.max(0, creditPositive('2300'));
  const statutoryTaxPayable = Math.max(0, creditPositive('2400'));
  const totalLiabilities =
    accountsPayable +
    investorPrincipalLiability +
    accruedInterestPayable +
    commissionsPayable +
    statutoryTaxPayable;
  const currentPeriodEarnings = profitBeforeTax;
  const capitalAndReserves = creditPositive('3000');
  const totalEquity = capitalAndReserves + currentPeriodEarnings;
  const totalLiabilitiesAndEquity = totalLiabilities + totalEquity;

  const balanceSheet: BalanceSheetData = {
    projectAssetsDeployed,
    fixedAssetsGrossCost,
    lessAccumulatedDepreciation,
    netPropertyPlantEquipment,
    totalNonCurrentAssets,
    cashAndBank,
    pettyCashFloat,
    accountsReceivable,
    totalCurrentAssets,
    totalAssets,
    accountsPayable,
    investorPrincipalLiability,
    accruedInterestPayable,
    commissionsPayable,
    statutoryTaxPayable,
    totalLiabilities,
    currentPeriodEarnings,
    capitalAndReserves,
    totalEquity,
    totalLiabilitiesAndEquity,
  };

  // 5. Statement of Cash Flows (Operating / Investing / Financing)
  const cashFromProjectRevenues = scopedRevenues.reduce((s, r) => s + Number(r.amount || 0), 0);
  const cashPaidOperatingExpenses = approvedExpenses.reduce((s, e) => s + Number(e.amount || 0), 0);
  const cashPaidCommissions = scopedCommissions
    .filter((c) => c.status === 'paid')
    .reduce((s, c) => s + Number(c.commission_amount || 0), 0);
  const cashPaidInvestorInterest = whtSchedule
    .filter((w) => w.status === 'paid')
    .reduce((s, w) => s + w.netPayable, 0);
  const netOperatingCashFlow =
    cashFromProjectRevenues - cashPaidOperatingExpenses - cashPaidCommissions - cashPaidInvestorInterest;

  const cashDeployedToProjects = scopedAllocations.reduce((s, a) => s + Number(a.amount || 0), 0);
  const cashSpentOnFixedAssets = fixedAssets
    .filter((fa) => inDateRange(fa.purchase_date, startDate, endDate))
    .reduce((s, fa) => s + Number(fa.cost_lkr || 0), 0);
  const netInvestingCashFlow = -(cashDeployedToProjects + cashSpentOnFixedAssets);

  const cashReceivedFromInvestors = approvedProposals.reduce((s, p) => s + Number(p.principal_amount || 0), 0);
  const cashRepaidInvestorPrincipal = scopedPayouts
    .filter((pay) => pay.payout_type === 'principal' && pay.status === 'paid')
    .reduce((s, pay) => s + Number(pay.amount || 0), 0);
  const netFinancingCashFlow = cashReceivedFromInvestors - cashRepaidInvestorPrincipal;

  const netCashMovement = netOperatingCashFlow + netInvestingCashFlow + netFinancingCashFlow;

  const cashFlowStatement: CashFlowStatementData = {
    cashFromProjectRevenues,
    cashPaidOperatingExpenses,
    cashPaidCommissions,
    cashPaidInvestorInterest,
    netOperatingCashFlow,
    cashDeployedToProjects,
    cashSpentOnFixedAssets,
    netInvestingCashFlow,
    cashReceivedFromInvestors,
    cashRepaidInvestorPrincipal,
    netFinancingCashFlow,
    netCashMovement,
    closingCashBalance: netCashMovement,
  };

  // 6. Staff Commission & Payroll Tax (APIT / PAYE) Summary
  const apitMap: Record<string, ApitStaffSummaryRow> = {};
  scopedCommissions.forEach((c) => {
    const u = users.find((x) => x.id === c.staff_id);
    if (!apitMap[c.staff_id]) {
      apitMap[c.staff_id] = {
        staffId: c.staff_id,
        employeeCode: u?.employee_code || 'STAFF',
        fullName: u?.full_name || c.staff_role,
        nic: u?.nic || 'Pending NIC',
        role: c.staff_role,
        totalEarned: 0,
        totalPaid: 0,
        pendingPayable: 0,
        estimatedApitPct: 6,
        estimatedApitTax: 0,
        netPaidAfterTax: 0,
      };
    }
    const row = apitMap[c.staff_id];
    const amt = Number(c.commission_amount || 0);
    row.totalEarned += amt;
    if (c.status === 'paid') row.totalPaid += amt;
    else row.pendingPayable += amt;
  });

  const apitSummary = Object.values(apitMap).map((row) => {
    // Simplified Sri Lanka APIT estimate above Rs. 150,000/month equivalent
    const taxRate = row.totalEarned > 150000 ? 6 : 0;
    const tax = Math.round(row.totalPaid * (taxRate / 100) * 100) / 100;
    return {
      ...row,
      estimatedApitPct: taxRate,
      estimatedApitTax: tax,
      netPaidAfterTax: Math.max(0, row.totalPaid - tax),
    };
  });

  // 7. Corporate Income Tax (CIT) Supporting Schedule
  const adjustedTaxableIncome = Math.max(
    0,
    revenueProjectReturns - (directProjectCosts + branchExpenses + generalAdminExpenses + staffCommissions + financeCostInvestorInterest + depreciationExpense)
  );
  const estimatedAnnualCit = Math.round(adjustedTaxableIncome * (citRatePct / 100) * 100) / 100;
  const quarterlyInstallment = Math.round((estimatedAnnualCit / 4) * 100) / 100;
  const fyStartYear = Number(startDate.slice(0, 4)) || new Date().getFullYear();

  const citSchedule = {
    assessableRevenue: revenueProjectReturns,
    allowableDirectAndOpex: directProjectCosts + branchExpenses + generalAdminExpenses,
    allowableCommissions: staffCommissions,
    allowableFinanceCost: financeCostInvestorInterest,
    capitalAllowancesDepreciation: depreciationExpense,
    adjustedTaxableIncome,
    citRatePct,
    estimatedAnnualCit,
    quarterlyInstallment,
    installmentDates: [
      { quarter: 'Q1 CIT Installment', dueDate: `${fyStartYear}-08-15`, amount: quarterlyInstallment },
      { quarter: 'Q2 CIT Installment', dueDate: `${fyStartYear}-11-15`, amount: quarterlyInstallment },
      { quarter: 'Q3 CIT Installment', dueDate: `${fyStartYear + 1}-02-15`, amount: quarterlyInstallment },
      { quarter: 'Q4 CIT Installment', dueDate: `${fyStartYear + 1}-05-15`, amount: quarterlyInstallment },
      { quarter: 'Annual CIT Return Filing', dueDate: `${fyStartYear + 1}-11-30`, amount: estimatedAnnualCit },
    ],
    allowableExpenseLines: approvedExpenses.map((e) => ({
      code: e.expense_code,
      date: e.expense_date,
      title: e.title,
      vendor: e.vendor_name || e.category,
      amount: Number(e.amount || 0),
      hasReceipt: Boolean(e.receipt_b2_file_name),
    })),
  };

  // 8. VAT / SSCL Turnover Tracker
  const vatThresholdLkr = 60_000_000;
  const ssclThresholdLkr = 60_000_000;
  const vatSsclSummary = {
    annualizedTurnover: revenueProjectReturns,
    vatThresholdLkr,
    ssclThresholdLkr,
    exceedsVatThreshold: revenueProjectReturns >= vatThresholdLkr,
    exceedsSsclThreshold: revenueProjectReturns >= ssclThresholdLkr,
    estimatedOutputSscl:
      revenueProjectReturns >= ssclThresholdLkr ? Math.round(revenueProjectReturns * 0.025 * 100) / 100 : 0,
    inputExpenseVouchersWithReceipts: approvedExpenses.filter((e) => Boolean(e.receipt_b2_file_name)).length,
    totalInputExpenses: approvedExpenses.reduce((s, e) => s + Number(e.amount || 0), 0),
  };

  // 9. Investor Liability & Maturity Schedule (30 / 60 / 90 Days & 12M)
  const todayMs = new Date().setHours(0, 0, 0, 0);
  const bucketMap: Record<MaturityBucketSummary['bucket'], MaturityBucketSummary> = {
    Overdue: { bucket: 'Overdue', count: 0, interestDue: 0, principalDue: 0, totalOutflow: 0 },
    'Next 30 Days': { bucket: 'Next 30 Days', count: 0, interestDue: 0, principalDue: 0, totalOutflow: 0 },
    '31 – 60 Days': { bucket: '31 – 60 Days', count: 0, interestDue: 0, principalDue: 0, totalOutflow: 0 },
    '61 – 90 Days': { bucket: '61 – 90 Days', count: 0, interestDue: 0, principalDue: 0, totalOutflow: 0 },
    '91 – 365 Days (12M)': { bucket: '91 – 365 Days (12M)', count: 0, interestDue: 0, principalDue: 0, totalOutflow: 0 },
    'Beyond 12 Months': { bucket: 'Beyond 12 Months', count: 0, interestDue: 0, principalDue: 0, totalOutflow: 0 },
  };

  const upcomingMaturitiesList: AccountingReportSuite['upcomingMaturitiesList'] = [];
  payouts
    .filter((pay) => pay.status !== 'paid')
    .forEach((pay) => {
      const dueMs = new Date(pay.due_date).setHours(0, 0, 0, 0);
      const days = Math.round((dueMs - todayMs) / (1000 * 60 * 60 * 24));
      let bKey: MaturityBucketSummary['bucket'] = 'Beyond 12 Months';
      if (days < 0) bKey = 'Overdue';
      else if (days <= 30) bKey = 'Next 30 Days';
      else if (days <= 60) bKey = '31 – 60 Days';
      else if (days <= 90) bKey = '61 – 90 Days';
      else if (days <= 365) bKey = '91 – 365 Days (12M)';

      const amt = Number(pay.amount || 0);
      const b = bucketMap[bKey];
      b.count += 1;
      if (pay.payout_type === 'principal') b.principalDue += amt;
      else b.interestDue += amt;
      b.totalOutflow += amt;

      const inv = investorById(pay.investor_id);
      const prop = proposals.find((p) => p.id === pay.proposal_id);
      upcomingMaturitiesList.push({
        payoutId: pay.id,
        dueDate: pay.due_date,
        investorName: inv?.full_name || 'Investor',
        proposalNo: prop?.proposal_no || '',
        payoutType: pay.payout_type,
        amount: amt,
        status: days < 0 ? 'overdue' : pay.status,
        daysFromNow: days,
      });
    });

  upcomingMaturitiesList.sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const maturityBuckets = Object.values(bucketMap);

  // 10. Zone & Branch Expense vs Collection Comparison
  const zoneBranchComparison: BranchZoneEfficiencyRow[] = [
    ...zones.map((z) => {
      const zRegIds = new Set(regions.filter((r) => r.zone_id === z.id).map((r) => r.id));
      const zBrIds = new Set(branches.filter((b) => zRegIds.has(b.region_id)).map((b) => b.id));
      const zProps = allApprovedProposals.filter(
        (p) => (p.zone_id === z.id || (p.branch_id && zBrIds.has(p.branch_id))) && inDateRange(p.start_date, startDate, endDate)
      );
      const cap = zProps.reduce((s, p) => s + Number(p.principal_amount || 0), 0);
      const exp = approvedExpenses
        .filter((e) => e.scope === 'branch' && e.branch_id && zBrIds.has(e.branch_id))
        .reduce((s, e) => s + Number(e.amount || 0), 0);
      const pIds = new Set(zProps.map((p) => p.id));
      const com = scopedCommissions
        .filter((c) => pIds.has(c.proposal_id))
        .reduce((s, c) => s + Number(c.commission_amount || 0), 0);
      const totalCost = exp + com;
      return {
        id: z.id,
        level: 'Zone' as const,
        code: z.code,
        name: z.name,
        capitalCollected: cap,
        approvedExpenses: exp,
        commissionsAllocated: com,
        netContribution: cap - totalCost,
        costToCollectionPct: cap > 0 ? (totalCost / cap) * 100 : 0,
      };
    }),
    ...branches.map((b) => {
      const bProps = approvedProposals.filter((p) => p.branch_id === b.id);
      const cap = bProps.reduce((s, p) => s + Number(p.principal_amount || 0), 0);
      const exp = approvedExpenses
        .filter((e) => e.scope === 'branch' && e.branch_id === b.id)
        .reduce((s, e) => s + Number(e.amount || 0), 0);
      const pIds = new Set(bProps.map((p) => p.id));
      const com = scopedCommissions
        .filter((c) => pIds.has(c.proposal_id))
        .reduce((s, c) => s + Number(c.commission_amount || 0), 0);
      const totalCost = exp + com;
      return {
        id: b.id,
        level: 'Branch' as const,
        code: b.code,
        name: b.name,
        capitalCollected: cap,
        approvedExpenses: exp,
        commissionsAllocated: com,
        netContribution: cap - totalCost,
        costToCollectionPct: cap > 0 ? (totalCost / cap) * 100 : 0,
      };
    }),
  ];

  // 11. Bank Reconciliation Report
  const bankRows: BankReconTxRow[] = [];
  approvedProposals.forEach((p) => {
    const inv = investorById(p.investor_id);
    const txId = `BANK-PROP-${p.id}`;
    const rec = bankReconMatches[txId];
    bankRows.push({
      txId,
      date: p.start_date,
      direction: 'DEPOSIT',
      voucherNo: p.proposal_no,
      counterparty: inv?.full_name || 'Investor',
      bankReference: p.proposal_no,
      amount: Number(p.principal_amount),
      matched: Boolean(rec?.matched),
      statementDate: rec?.statementDate || p.start_date,
      bankNotes: rec?.bankNotes || '',
    });
  });

  scopedRevenues.forEach((r) => {
    const prj = projects.find((x) => x.id === r.project_id);
    const txId = `BANK-REV-${r.id}`;
    const rec = bankReconMatches[txId];
    bankRows.push({
      txId,
      date: r.received_date,
      direction: 'DEPOSIT',
      voucherNo: r.reference_no || prj?.project_code || 'REV',
      counterparty: `${prj?.name || 'Project'} (${r.title})`,
      bankReference: r.reference_no || '',
      amount: Number(r.amount),
      matched: Boolean(rec?.matched),
      statementDate: rec?.statementDate || r.received_date,
      bankNotes: rec?.bankNotes || '',
    });
  });

  scopedPayouts
    .filter((pay) => pay.status === 'paid')
    .forEach((pay) => {
      const inv = investorById(pay.investor_id);
      const txId = `BANK-PAY-${pay.id}`;
      const rec = bankReconMatches[txId];
      const net =
        pay.payout_type === 'principal'
          ? Number(pay.amount)
          : Math.max(0, Number(pay.amount) * (1 - whtRatePct / 100));
      bankRows.push({
        txId,
        date: (pay.paid_at || pay.due_date).slice(0, 10),
        direction: 'WITHDRAWAL',
        voucherNo: pay.bank_reference || `PAY-${pay.installment_no}`,
        counterparty: inv?.full_name || 'Investor',
        bankReference: pay.bank_reference || '',
        amount: Math.round(net * 100) / 100,
        matched: Boolean(rec?.matched),
        statementDate: rec?.statementDate || (pay.paid_at || pay.due_date).slice(0, 10),
        bankNotes: rec?.bankNotes || '',
      });
    });

  scopedCommissions
    .filter((c) => c.status === 'paid')
    .forEach((c) => {
      const staff = users.find((u) => u.id === c.staff_id);
      const txId = `BANK-COM-${c.id}`;
      const rec = bankReconMatches[txId];
      bankRows.push({
        txId,
        date: (c.paid_at || c.created_at || startDate).slice(0, 10),
        direction: 'WITHDRAWAL',
        voucherNo: c.payment_reference || `COM-${c.id.slice(0, 6).toUpperCase()}`,
        counterparty: staff?.full_name || c.staff_role,
        bankReference: c.payment_reference || '',
        amount: Number(c.commission_amount),
        matched: Boolean(rec?.matched),
        statementDate: rec?.statementDate || (c.paid_at || startDate).slice(0, 10),
        bankNotes: rec?.bankNotes || '',
      });
    });

  approvedExpenses.forEach((e) => {
    const txId = `BANK-EXP-${e.id}`;
    const rec = bankReconMatches[txId];
    bankRows.push({
      txId,
      date: e.expense_date,
      direction: 'WITHDRAWAL',
      voucherNo: e.expense_code,
      counterparty: e.vendor_name || e.title,
      bankReference: e.expense_code,
      amount: Number(e.amount),
      matched: Boolean(rec?.matched),
      statementDate: rec?.statementDate || e.expense_date,
      bankNotes: rec?.bankNotes || '',
    });
  });

  bankRows.sort((a, b) => a.date.localeCompare(b.date));
  const systemDeposits = bankRows.filter((r) => r.direction === 'DEPOSIT').reduce((s, r) => s + r.amount, 0);
  const systemWithdrawals = bankRows.filter((r) => r.direction === 'WITHDRAWAL').reduce((s, r) => s + r.amount, 0);
  const clearedDeposits = bankRows.filter((r) => r.direction === 'DEPOSIT' && r.matched).reduce((s, r) => s + r.amount, 0);
  const clearedWithdrawals = bankRows.filter((r) => r.direction === 'WITHDRAWAL' && r.matched).reduce((s, r) => s + r.amount, 0);

  // 12. Bulk Bank Transfer CSV rows (for Scheduled Investor Payouts & Pending Commissions)
  const bulkBankTransferCsvRows = payouts
    .filter((pay) => pay.status !== 'paid')
    .map((pay) => {
      const inv = investorById(pay.investor_id);
      const prop = proposals.find((p) => p.id === pay.proposal_id);
      const netAmount =
        pay.payout_type === 'principal'
          ? Number(pay.amount)
          : Math.round(Number(pay.amount) * (1 - whtRatePct / 100) * 100) / 100;
      return {
        BeneficiaryName: inv?.bank_account_holder || inv?.full_name || 'Investor',
        BankName: inv?.bank_name || '',
        BankBranch: inv?.bank_branch || '',
        AccountNumber: inv?.bank_account_no || '',
        AmountLKR: netAmount,
        Reference: `${prop?.proposal_no || 'NG'}-${pay.installment_no}`,
        Narration: `NovaGreen ${pay.payout_type} Due ${pay.due_date}`,
        Type: 'Investor Payout',
      };
    });

  // 13. Investor Liability & Reserve Solvency Summary
  const todayStr = new Date().toISOString().slice(0, 10);
  const totalPrincipalReceived = allApprovedProposals.reduce((s, p) => s + Number(p.principal_amount || 0), 0);
  const totalPrincipalRepaid = payouts
    .filter((pay) => pay.payout_type === 'principal' && pay.status === 'paid')
    .reduce((s, pay) => s + Number(pay.amount || 0), 0);
  const totalPrincipalOutstanding = Math.max(0, totalPrincipalReceived - totalPrincipalRepaid);
  const totalBenefitsAccrued = payouts
    .filter((pay) => pay.payout_type !== 'principal')
    .reduce((s, pay) => s + Number(pay.amount || 0), 0);
  const benefitsAlreadyPaid = payouts
    .filter((pay) => pay.payout_type !== 'principal' && pay.status === 'paid')
    .reduce((s, pay) => s + Number(pay.amount || 0), 0);
  const benefitsDueUnpaid = payouts
    .filter((pay) => pay.payout_type !== 'principal' && pay.status !== 'paid' && pay.due_date <= todayStr)
    .reduce((s, pay) => s + Number(pay.amount || 0), 0);
  const overdueObligations = bucketMap.Overdue.totalOutflow;
  const next90dObligations =
    bucketMap.Overdue.totalOutflow +
    bucketMap['Next 30 Days'].totalOutflow +
    bucketMap['31 – 60 Days'].totalOutflow +
    bucketMap['61 – 90 Days'].totalOutflow;
  const capitalDeployedInProjects = allocations.reduce((s, a) => s + Number(a.amount || 0), 0);
  const liquidCashAndBank = Math.max(0, cashAndBank + pettyCashFloat);
  const cashReserveCoverageRatioPct =
    next90dObligations > 0 ? Math.min(999, Math.round((liquidCashAndBank / next90dObligations) * 1000) / 10) : 100;
  const netFreeDeployableCash = Math.max(0, liquidCashAndBank - next90dObligations);

  const investorLiabilitySummary: InvestorLiabilitySummary = {
    totalPrincipalReceived,
    totalPrincipalRepaid,
    totalPrincipalOutstanding,
    totalBenefitsAccrued,
    benefitsAlreadyPaid,
    benefitsDueUnpaid,
    overdueObligations,
    next90dObligations,
    capitalDeployedInProjects,
    liquidCashAndBank,
    cashReserveCoverageRatioPct,
    netFreeDeployableCash,
  };

  // 14. Accounts Receivable & Accounts Payable Sub-Ledger Summary
  const pendingCommsList = commissions.filter((c) => c.status !== 'paid');
  const pendingExpensesList = expenses.filter((e) => e.status === 'pending');
  const dueUnpaidPayouts = payouts.filter((pay) => pay.status !== 'paid' && pay.due_date <= todayStr);

  const receivableRows: ReceivablesAndPayablesSummary['receivableRows'] = [];
  manualJournals
    .filter((mj) => inDateRange(mj.entryDate, startDate, endDate) && (mj.drCode === '1100' || mj.crCode === '1100'))
    .forEach((mj) => {
      receivableRows.push({
        ref: mj.voucherNo,
        party: mj.particulars,
        category: mj.drCode === '1100' ? 'Receivable Raised' : 'Receivable Settled',
        date: mj.entryDate,
        amount: mj.drCode === '1100' ? mj.amount : -mj.amount,
      });
    });

  const payableRows: ReceivablesAndPayablesSummary['payableRows'] = [
    ...dueUnpaidPayouts.map((pay) => {
      const inv = investorById(pay.investor_id);
      const prop = proposals.find((p) => p.id === pay.proposal_id);
      return {
        ref: prop?.proposal_no || `PAY-${pay.installment_no}`,
        party: inv?.full_name || 'Investor',
        category: pay.payout_type === 'principal' ? 'Principal Redemption Due' : 'Investor Benefit Due',
        date: pay.due_date,
        amount: Number(pay.amount || 0),
        status: pay.due_date < todayStr ? 'overdue' : pay.status,
      };
    }),
    ...pendingCommsList.map((c) => {
      const staff = users.find((u) => u.id === c.staff_id);
      return {
        ref: `COM-${c.id.slice(0, 6).toUpperCase()}`,
        party: staff?.full_name || c.staff_role,
        category: `Staff Commission (${c.tier_label})`,
        date: (c.created_at || todayStr).slice(0, 10),
        amount: Number(c.commission_amount || 0),
        status: c.status,
      };
    }),
    ...pendingExpensesList.map((e) => ({
      ref: e.expense_code,
      party: e.vendor_name || e.title,
      category: `Expense (${e.category})`,
      date: e.expense_date,
      amount: Number(e.amount || 0),
      status: e.status,
    })),
  ].sort((a, b) => a.date.localeCompare(b.date));

  const receivablesAndPayables: ReceivablesAndPayablesSummary = {
    accountsReceivableLedgerBalance: Math.max(0, accountsReceivable),
    accountsPayableLedgerBalance: Math.max(0, accountsPayable),
    unpaidStaffCommissions: pendingCommsList.reduce((s, c) => s + Number(c.commission_amount || 0), 0),
    pendingExpenseVouchersAmount: pendingExpensesList.reduce((s, e) => s + Number(e.amount || 0), 0),
    unpaidDueInvestorBenefits: benefitsDueUnpaid,
    receivableRows,
    payableRows,
  };

  // 15. Cash Book, Bank & Petty Cash Running Ledger (1000 & 1010)
  let runningCash = 0;
  const cashBookRows: CashBookRow[] = journalEntries
    .filter((j) => j.accountCode === '1000' || j.accountCode === '1010')
    .map((j) => {
      runningCash = Math.round((runningCash + j.debit - j.credit) * 100) / 100;
      return {
        date: j.date,
        voucherNo: j.voucherNo,
        accountCode: j.accountCode,
        accountName: j.accountName,
        particulars: j.particulars,
        inflow: j.debit,
        outflow: j.credit,
        runningBalance: runningCash,
      };
    });

  const dataSourceSummary: DataSourceSummary = {
    approvedProposalsCount: approvedProposals.length,
    payoutsScopedCount: scopedPayouts.length,
    projectAllocationsCount: scopedAllocations.length,
    projectRevenuesCount: scopedRevenues.length,
    approvedExpensesCount: approvedExpenses.length,
    commissionsCount: scopedCommissions.length,
    fixedAssetsCount: fixedAssets.filter((fa) => fa.purchase_date <= endDate).length,
    manualJournalsCount: manualJournals.filter((mj) => inDateRange(mj.entryDate, startDate, endDate)).length,
    openingBalanceAccountsCount: Object.values(openingBalances).filter(
      (v) => Number(v?.debit || 0) > 0 || Number(v?.credit || 0) > 0
    ).length,
  };

  return {
    startDate,
    endDate,
    journalEntries,
    trialBalance,
    trialBalanceTotalDebit,
    trialBalanceTotalCredit,
    incomeStatement,
    balanceSheet,
    cashFlowStatement,
    whtSchedule,
    apitSummary,
    citSchedule,
    vatSsclSummary,
    fixedAssetRegister,
    maturityBuckets,
    upcomingMaturitiesList,
    zoneBranchComparison,
    bankReconciliation: {
      rows: bankRows,
      systemDeposits,
      systemWithdrawals,
      systemClosingBalance: systemDeposits - systemWithdrawals,
      clearedDeposits,
      clearedWithdrawals,
      unclearedItemsCount: bankRows.filter((r) => !r.matched).length,
      reconciledBankBalance: clearedDeposits - clearedWithdrawals,
    },
    bulkBankTransferCsvRows,
    investorLiabilitySummary,
    receivablesAndPayables,
    cashBookRows,
    doubleEntryPairs,
    dataSourceSummary,
  };
}
