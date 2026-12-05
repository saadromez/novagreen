import type {
  Commission,
  Expense,
  InvestorPayout,
  PayoutFrequency,
  Project,
  ProjectAllocation,
  ProjectRevenue,
  Proposal,
} from './types';

export function formatLKR(amount: number | string | null | undefined, compact = false): string {
  const num = Number(amount || 0);
  if (compact) {
    if (Math.abs(num) >= 1_000_000_000) return `Rs. ${(num / 1_000_000_000).toFixed(2)}B`;
    if (Math.abs(num) >= 1_000_000) return `Rs. ${(num / 1_000_000).toFixed(2)}M`;
    if (Math.abs(num) >= 1_000) return `Rs. ${(num / 1_000).toFixed(1)}K`;
  }
  return `Rs. ${num.toLocaleString('en-LK', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export interface ProposalPreview {
  totalInterest: number;
  totalMaturityPayout: number;
  installmentCount: number;
  periodicInterestAmount: number;
  bdoCommission: number;
  bmCommission: number;
  rmCommission: number;
  zmCommission: number;
  totalCommission: number;
  netCapitalForPool: number;
}

export function calculateProposalPreview(params: {
  principalAmount: number;
  annualInterestRate: number;
  tenureMonths: number;
  payoutFrequency: PayoutFrequency;
  bdoPct: number;
  bmPct: number;
  rmPct: number;
  zmPct: number;
}): ProposalPreview {
  const { principalAmount, annualInterestRate, tenureMonths, payoutFrequency, bdoPct, bmPct, rmPct, zmPct } = params;
  const totalInterest = Math.round(principalAmount * (annualInterestRate / 100) * (tenureMonths / 12) * 100) / 100;
  const totalMaturityPayout = Math.round((principalAmount + totalInterest) * 100) / 100;

  let intervalMonths = tenureMonths;
  if (payoutFrequency === 'monthly') intervalMonths = 1;
  else if (payoutFrequency === 'quarterly') intervalMonths = 3;
  else if (payoutFrequency === 'bi_annual') intervalMonths = 6;
  else if (payoutFrequency === 'annual') intervalMonths = 12;

  const installmentCount =
    payoutFrequency === 'at_maturity' || payoutFrequency === 'mutual' || intervalMonths >= tenureMonths
      ? 1
      : Math.max(1, Math.floor(tenureMonths / intervalMonths));

  const periodicInterestAmount =
    installmentCount === 1 ? totalInterest : Math.round((totalInterest / installmentCount) * 100) / 100;

  const bdoCommission = Math.round(principalAmount * (bdoPct / 100) * 100) / 100;
  const bmCommission = Math.round(principalAmount * (bmPct / 100) * 100) / 100;
  const rmCommission = Math.round(principalAmount * (rmPct / 100) * 100) / 100;
  const zmCommission = Math.round(principalAmount * (zmPct / 100) * 100) / 100;
  const totalCommission = Math.round((bdoCommission + bmCommission + rmCommission + zmCommission) * 100) / 100;
  const netCapitalForPool = Math.max(0, Math.round((principalAmount - totalCommission) * 100) / 100);

  return {
    totalInterest,
    totalMaturityPayout,
    installmentCount,
    periodicInterestAmount,
    bdoCommission,
    bmCommission,
    rmCommission,
    zmCommission,
    totalCommission,
    netCapitalForPool,
  };
}

export interface ProjectPnLRow {
  projectId: string;
  projectCode: string;
  projectName: string;
  category: string;
  status: string;
  allocatedCapital: number;
  totalRevenue: number;
  totalExpenses: number;
  netProjectProfit: number;
  roiPct: number;
}

export interface CapitalPoolAndPnLSummary {
  grossCapitalCollected: number;
  totalCommissionsAllocated: number;
  commissionsPaid: number;
  commissionsPending: number;
  netInvestableCapitalPool: number;
  capitalDeployedToProjects: number;
  unallocatedLiquidCapital: number;
  totalProjectReturns: number;
  projectExpenses: number;
  branchExpenses: number;
  generalExpenses: number;
  totalOperatingExpenses: number;
  totalInvestorInterestObligation: number;
  investorPayoutsPaid: number;
  upcomingPayoutLiability: number;
  netCompanyProfit: number;
  cashBalanceEstimate: number;
  isSolvent: boolean;
  projectWisePnL: ProjectPnLRow[];
}

export function calculateCapitalPoolAndPnL(input: {
  proposals: Proposal[];
  commissions: Commission[];
  projects: Project[];
  allocations: ProjectAllocation[];
  revenues: ProjectRevenue[];
  expenses: Expense[];
  payouts: InvestorPayout[];
}): CapitalPoolAndPnLSummary {
  const approvedProposals = input.proposals.filter((p) => p.status === 'approved');
  const grossCapitalCollected = approvedProposals.reduce((sum, p) => sum + Number(p.principal_amount || 0), 0);

  const totalCommissionsAllocated = input.commissions.reduce((sum, c) => sum + Number(c.commission_amount || 0), 0);
  const commissionsPaid = input.commissions
    .filter((c) => c.status === 'paid')
    .reduce((sum, c) => sum + Number(c.commission_amount || 0), 0);
  const commissionsPending = Math.max(0, totalCommissionsAllocated - commissionsPaid);

  const netInvestableCapitalPool = Math.max(0, grossCapitalCollected - totalCommissionsAllocated);

  const capitalDeployedToProjects = input.allocations.reduce((sum, a) => sum + Number(a.amount || 0), 0);
  const unallocatedLiquidCapital = netInvestableCapitalPool - capitalDeployedToProjects;

  const totalProjectReturns = input.revenues.reduce((sum, r) => sum + Number(r.amount || 0), 0);

  const approvedExpenses = input.expenses.filter((e) => e.status === 'approved');
  const projectExpenses = approvedExpenses
    .filter((e) => e.scope === 'project')
    .reduce((sum, e) => sum + Number(e.amount || 0), 0);
  const branchExpenses = approvedExpenses
    .filter((e) => e.scope === 'branch')
    .reduce((sum, e) => sum + Number(e.amount || 0), 0);
  const generalExpenses = approvedExpenses
    .filter((e) => e.scope === 'general')
    .reduce((sum, e) => sum + Number(e.amount || 0), 0);
  const totalOperatingExpenses = projectExpenses + branchExpenses + generalExpenses;

  const totalInvestorInterestObligation = approvedProposals.reduce((sum, p) => {
    const interest =
      Number(p.principal_amount || 0) * (Number(p.annual_interest_rate || 0) / 100) * (Number(p.tenure_months || 0) / 12);
    return sum + interest;
  }, 0);

  const investorPayoutsPaid = input.payouts
    .filter((pay) => pay.status === 'paid')
    .reduce((sum, pay) => sum + Number(pay.amount || 0), 0);

  const upcomingPayoutLiability = input.payouts
    .filter((pay) => pay.status !== 'paid')
    .reduce((sum, pay) => sum + Number(pay.amount || 0), 0);

  // Net Profit = Total Project Returns - (All Operating Expenses + Commissions + Investor Interest Obligation)
  const netCompanyProfit =
    totalProjectReturns - (totalOperatingExpenses + totalCommissionsAllocated + totalInvestorInterestObligation);

  // Cash flow balance = Gross Capital In + Project Returns - Commissions Paid - Expenses Paid - Project Capital Deployed - Investor Payouts Paid
  // Note: Project capital deployed moves cash into project assets; expenses/commissions/payouts leave the company.
  const cashBalanceEstimate =
    grossCapitalCollected + totalProjectReturns - commissionsPaid - totalOperatingExpenses - investorPayoutsPaid;

  const projectWisePnL: ProjectPnLRow[] = input.projects.map((proj) => {
    const alloc = input.allocations
      .filter((a) => a.project_id === proj.id)
      .reduce((s, a) => s + Number(a.amount || 0), 0) || Number(proj.allocated_capital || 0);
    const rev = input.revenues
      .filter((r) => r.project_id === proj.id)
      .reduce((s, r) => s + Number(r.amount || 0), 0);
    const exp = approvedExpenses
      .filter((e) => e.scope === 'project' && e.project_id === proj.id)
      .reduce((s, e) => s + Number(e.amount || 0), 0);
    const net = rev - exp;
    const roiPct = alloc > 0 ? (net / alloc) * 100 : 0;

    return {
      projectId: proj.id,
      projectCode: proj.project_code,
      projectName: proj.name,
      category: proj.category,
      status: proj.status,
      allocatedCapital: alloc,
      totalRevenue: rev,
      totalExpenses: exp,
      netProjectProfit: net,
      roiPct,
    };
  });

  return {
    grossCapitalCollected,
    totalCommissionsAllocated,
    commissionsPaid,
    commissionsPending,
    netInvestableCapitalPool,
    capitalDeployedToProjects,
    unallocatedLiquidCapital,
    totalProjectReturns,
    projectExpenses,
    branchExpenses,
    generalExpenses,
    totalOperatingExpenses,
    totalInvestorInterestObligation,
    investorPayoutsPaid,
    upcomingPayoutLiability,
    netCompanyProfit,
    cashBalanceEstimate,
    isSolvent: cashBalanceEstimate >= upcomingPayoutLiability * 0.25,
    projectWisePnL,
  };
}
