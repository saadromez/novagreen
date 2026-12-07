import type {
  Branch,
  Commission,
  Expense,
  InvestmentPlan,
  Proposal,
  Region,
  UserProfile,
  Zone,
} from './types';

export type ExpenseBucket = 'rent' | 'electricity' | 'water' | 'salaries' | 'other';

export function classifyExpenseBucket(category?: string | null, title?: string | null): ExpenseBucket {
  const combined = `${category || ''} ${title || ''}`.toLowerCase();
  if (/rent|lease|premises|building/.test(combined)) return 'rent';
  if (/electric|light|ceb|leco|power|utility\s*-\s*power/.test(combined)) return 'electricity';
  if (/water|nwsdb|drainage/.test(combined)) return 'water';
  if (/salar|wage|payroll|epf|etf|allowance|commission\s*bonus|staff/.test(combined)) return 'salaries';
  return 'other';
}

export interface NacCostBreakdown {
  rent: number;
  electricity: number;
  water: number;
  salaries: number;
  other: number;
  commissions: number;
  totalExpenses: number;
  totalCosts: number;
}

export interface NacTerritoryRow {
  id: string;
  level: 'zone' | 'region' | 'branch';
  code: string;
  name: string;
  color: string;
  leaderName: string;
  leaderRole: string;
  dealsCount: number;
  investmentBrought: number;
  monthlyTarget: number;
  targetAttainmentPct: number;
  costs: NacCostBreakdown;
  netProfitability: number;
  profitMarginPct: number;
  costRatioPct: number;
}

export interface NacBdoRankRow {
  staffId: string;
  fullName: string;
  employeeCode: string;
  branchName: string;
  dealsCount: number;
  investmentBrought: number;
  commissionEarned: number;
}

export interface NacPlanProfitRow {
  planId: string;
  planName: string;
  dealsCount: number;
  investmentBrought: number;
  totalInterestCommitted: number;
  totalCommissions: number;
  netRetainedCapital: number;
  marginPct: number;
}

export interface NacStaffOverheadOverride {
  water: number;
  electricity: number;
  rent: number;
}

export interface NacStaffSalaryOverride {
  salary10th?: number;
  commission25th?: number;
}

export interface NacStaffPayrollRow {
  staffId: string;
  designation: 'ZM' | 'RM' | 'BDM' | 'BDO';
  displayLabel?: string; // e.g. "( Z Direct )" header marker in hierarchy export
  isZoneDirect: boolean;
  fullName: string;
  employeeCode: string;
  mobile: string;
  zoneName: string;
  regionName: string;
  branchName: string;
  reportsToId?: string | null;
  businessCount: number;
  performanceAmount: number;
  salary10th: number;
  commission25th: number;
  totalPackage: number;
  waterAmount: number;
  electricityAmount: number;
  rentAmount: number;
  utilitiesAndRent: number;
  totalMemberExpenses: number;
  hasCustomOverhead?: boolean;
}

export interface NacBdmTeamRow {
  bdmId: string;
  bdmName: string;
  roleTag: 'BDM' | 'RM' | 'ZM';
  employeeCode: string;
  mobile: string;
  zoneName: string;
  regionOrDirectLabel: string;
  branchName: string;
  subordinateRmCount: number;
  subordinateBdmCount: number;
  subordinateBdoCount: number;
  ownBusinessCount: number;
  ownPerformanceAmount: number;
  teamBusinessCount: number;
  teamPerformanceAmount: number;
  team10thSalary: number;
  team25thCommission: number;
  teamTotalPackage: number; // Manager + subordinates 10th Salary + 25th Commission & Incentives
  waterAmount: number;
  electricityAmount: number;
  rentAmount: number;
  utilitiesAndRent: number; // Water + Electricity + Building Rent allocated
  totalExpenses: number; // teamTotalPackage + utilitiesAndRent
  netProfit: number; // teamPerformanceAmount - totalExpenses
  profitabilityPct: number; // (netProfit / teamPerformanceAmount) * 100
}

export type NacManagerTeamRow = NacBdmTeamRow;

export interface NacMonthlyReport {
  selectedMonth: string; // 'YYYY-MM' or 'ALL'
  availableMonths: string[];
  zones: NacTerritoryRow[];
  regions: NacTerritoryRow[];
  branches: NacTerritoryRow[];
  bdoLeaderboard: NacBdoRankRow[];
  staffPayrollRows: NacStaffPayrollRow[];
  bdmRankings: NacBdmTeamRow[];
  rmRankings: NacBdmTeamRow[];
  zmRankings: NacBdmTeamRow[];
  planProfitability: NacPlanProfitRow[];
  leadingZone: NacTerritoryRow | null;
  mostProfitableZone: NacTerritoryRow | null;
  leadingRegion: NacTerritoryRow | null;
  mostProfitableRegion: NacTerritoryRow | null;
  leadingBranch: NacTerritoryRow | null;
  mostProfitableBranch: NacTerritoryRow | null;
  leadingBdo: NacBdoRankRow | null;
  mostProfitableBdm: NacBdmTeamRow | null;
  mostProfitableRm: NacBdmTeamRow | null;
  mostProfitableZm: NacBdmTeamRow | null;
  mostProfitablePlan: NacPlanProfitRow | null;
  totals: {
    dealsCount: number;
    investmentBrought: number;
    costs: NacCostBreakdown;
    netProfitability: number;
    profitMarginPct: number;
  };
}

function matchesMonth(dateStr: string | null | undefined, month: string): boolean {
  if (month === 'ALL') return true;
  if (!dateStr) return false;
  return dateStr.slice(0, 7) === month;
}

function emptyCostBreakdown(): NacCostBreakdown {
  return {
    rent: 0,
    electricity: 0,
    water: 0,
    salaries: 0,
    other: 0,
    commissions: 0,
    totalExpenses: 0,
    totalCosts: 0,
  };
}

function sumExpensesByBucket(expList: Expense[], commTotal: number): NacCostBreakdown {
  const c = emptyCostBreakdown();
  for (const e of expList) {
    const amt = Number(e.amount || 0);
    const bucket = classifyExpenseBucket(e.category, e.title);
    c[bucket] += amt;
    c.totalExpenses += amt;
  }
  c.commissions = commTotal;
  c.totalCosts = c.totalExpenses + commTotal;
  return c;
}

export function buildNacMonthlyReport(input: {
  selectedMonth: string; // 'YYYY-MM' or 'ALL'
  zones: Zone[];
  regions: Region[];
  branches: Branch[];
  users: UserProfile[];
  plans: InvestmentPlan[];
  proposals: Proposal[];
  commissions: Commission[];
  expenses: Expense[];
  overheadOverrides?: Record<string, Partial<NacStaffOverheadOverride>>;
  salaryOverridesByStaffId?: Record<string, NacStaffSalaryOverride>;
}): NacMonthlyReport {
  const {
    selectedMonth,
    zones,
    regions,
    branches,
    users,
    plans,
    proposals,
    commissions,
    expenses,
    overheadOverrides,
    salaryOverridesByStaffId,
  } = input;

  // Collect all distinct YYYY-MM months present across proposals & expenses + current month
  const monthSet = new Set<string>([new Date().toISOString().slice(0, 7)]);
  proposals.forEach((p) => {
    if (p.start_date) monthSet.add(p.start_date.slice(0, 7));
  });
  expenses.forEach((e) => {
    if (e.expense_date) monthSet.add(e.expense_date.slice(0, 7));
  });
  const availableMonths = Array.from(monthSet).sort((a, b) => b.localeCompare(a));

  const approvedProps = proposals.filter(
    (p) => p.status === 'approved' && matchesMonth(p.start_date, selectedMonth)
  );
  const approvedExps = expenses.filter(
    (e) => e.status === 'approved' && matchesMonth(e.expense_date, selectedMonth)
  );

  const proposalCommMap: Record<string, number> = {};
  commissions.forEach((c) => {
    proposalCommMap[c.proposal_id] = (proposalCommMap[c.proposal_id] || 0) + Number(c.commission_amount || 0);
  });

  const userName = (id?: string | null, fallback = 'Unassigned') =>
    users.find((u) => u.id === id)?.full_name || fallback;

  // Map branches -> region -> zone helpers
  const branchToRegion = new Map<string, string>();
  const regionToZone = new Map<string, string>();
  branches.forEach((b) => branchToRegion.set(b.id, b.region_id));
  regions.forEach((r) => regionToZone.set(r.id, r.zone_id));

  // 1. Branch rows
  const branchRows: NacTerritoryRow[] = branches
    .map((b) => {
      const bProps = approvedProps.filter((p) => p.branch_id === b.id);
      const bExps = approvedExps.filter((e) => e.scope === 'branch' && e.branch_id === b.id);
      const comm = bProps.reduce((s, p) => s + (proposalCommMap[p.id] || 0), 0);
      const inv = bProps.reduce((s, p) => s + Number(p.principal_amount || 0), 0);
      const costs = sumExpensesByBucket(bExps, comm);
      const net = inv - costs.totalCosts;
      const mgr =
        users.find((u) => u.id === b.manager_id) ||
        users.find((u) => u.branch_id === b.id && u.role === 'branch_manager');

      return {
        id: b.id,
        level: 'branch' as const,
        code: b.code,
        name: b.name,
        color: regions.find((r) => r.id === b.region_id)?.color || '#16A34A',
        leaderName: mgr?.full_name || 'Unassigned',
        leaderRole: 'Branch Manager',
        dealsCount: bProps.length,
        investmentBrought: inv,
        monthlyTarget: Number(b.monthly_target || 0),
        targetAttainmentPct: b.monthly_target > 0 ? (inv / b.monthly_target) * 100 : 0,
        costs,
        netProfitability: net,
        profitMarginPct: inv > 0 ? (net / inv) * 100 : 0,
        costRatioPct: inv > 0 ? (costs.totalCosts / inv) * 100 : 0,
      };
    })
    .sort((a, b) => b.netProfitability - a.netProfitability || b.investmentBrought - a.investmentBrought);

  // 2. Region rows
  const regionRows: NacTerritoryRow[] = regions
    .map((r) => {
      const rBrIds = new Set(branches.filter((b) => b.region_id === r.id).map((b) => b.id));
      const rProps = approvedProps.filter(
        (p) => p.region_id === r.id || (p.branch_id && rBrIds.has(p.branch_id))
      );
      const rExps = approvedExps.filter((e) => {
        if (e.scope !== 'branch') return false;
        if (e.branch_id) return rBrIds.has(e.branch_id);
        const match = (e.description || '').match(/^\[TERRITORY:region:([^\]]+)\]/i);
        return Boolean(match && match[1].trim() === r.id);
      });
      const comm = rProps.reduce((s, p) => s + (proposalCommMap[p.id] || 0), 0);
      const inv = rProps.reduce((s, p) => s + Number(p.principal_amount || 0), 0);
      const costs = sumExpensesByBucket(rExps, comm);
      const net = inv - costs.totalCosts;
      const mgr =
        users.find((u) => u.id === r.manager_id) ||
        users.find((u) => u.region_id === r.id && u.role === 'regional_manager');

      return {
        id: r.id,
        level: 'region' as const,
        code: r.code,
        name: r.name,
        color: r.color || '#16A34A',
        leaderName: mgr?.full_name || 'Unassigned',
        leaderRole: 'Regional Manager',
        dealsCount: rProps.length,
        investmentBrought: inv,
        monthlyTarget: Number(r.monthly_target || 0),
        targetAttainmentPct: r.monthly_target > 0 ? (inv / r.monthly_target) * 100 : 0,
        costs,
        netProfitability: net,
        profitMarginPct: inv > 0 ? (net / inv) * 100 : 0,
        costRatioPct: inv > 0 ? (costs.totalCosts / inv) * 100 : 0,
      };
    })
    .sort((a, b) => b.netProfitability - a.netProfitability || b.investmentBrought - a.investmentBrought);

  // 3. Zone rows
  const zoneRows: NacTerritoryRow[] = zones
    .map((z) => {
      const zRegIds = new Set(regions.filter((r) => r.zone_id === z.id).map((r) => r.id));
      const zBrIds = new Set(branches.filter((b) => zRegIds.has(b.region_id)).map((b) => b.id));
      const zProps = approvedProps.filter(
        (p) =>
          p.zone_id === z.id ||
          (p.region_id && zRegIds.has(p.region_id)) ||
          (p.branch_id && zBrIds.has(p.branch_id))
      );
      const zExps = approvedExps.filter((e) => {
        if (e.scope !== 'branch') return false;
        if (e.branch_id) return zBrIds.has(e.branch_id);
        const rMatch = (e.description || '').match(/^\[TERRITORY:region:([^\]]+)\]/i);
        if (rMatch && zRegIds.has(rMatch[1].trim())) return true;
        const zMatch = (e.description || '').match(/^\[TERRITORY:zone:([^\]]+)\]/i);
        return Boolean(zMatch && zMatch[1].trim() === z.id);
      });
      const comm = zProps.reduce((s, p) => s + (proposalCommMap[p.id] || 0), 0);
      const inv = zProps.reduce((s, p) => s + Number(p.principal_amount || 0), 0);
      const costs = sumExpensesByBucket(zExps, comm);
      const net = inv - costs.totalCosts;
      const mgr =
        users.find((u) => u.id === z.manager_id) ||
        users.find((u) => u.zone_id === z.id && u.role === 'zonal_manager');

      return {
        id: z.id,
        level: 'zone' as const,
        code: z.code,
        name: z.name,
        color: z.color || '#16A34A',
        leaderName: mgr?.full_name || 'Unassigned',
        leaderRole: 'Zonal Manager',
        dealsCount: zProps.length,
        investmentBrought: inv,
        monthlyTarget: Number(z.monthly_target || 0),
        targetAttainmentPct: z.monthly_target > 0 ? (inv / z.monthly_target) * 100 : 0,
        costs,
        netProfitability: net,
        profitMarginPct: inv > 0 ? (net / inv) * 100 : 0,
        costRatioPct: inv > 0 ? (costs.totalCosts / inv) * 100 : 0,
      };
    })
    .sort((a, b) => b.netProfitability - a.netProfitability || b.investmentBrought - a.investmentBrought);

  // 4. BDO Leaderboard
  const bdoMap: Record<string, NacBdoRankRow> = {};
  approvedProps.forEach((p) => {
    const staffId = p.bdo_id || p.submitted_by;
    if (!staffId) return;
    if (!bdoMap[staffId]) {
      const u = users.find((x) => x.id === staffId);
      const br = branches.find((b) => b.id === (u?.branch_id || p.branch_id));
      bdoMap[staffId] = {
        staffId,
        fullName: u?.full_name || userName(staffId, 'Field Advisor'),
        employeeCode: u?.employee_code || 'BDO',
        branchName: br?.name || 'Head Office',
        dealsCount: 0,
        investmentBrought: 0,
        commissionEarned: 0,
      };
    }
    bdoMap[staffId].dealsCount += 1;
    bdoMap[staffId].investmentBrought += Number(p.principal_amount || 0);
    bdoMap[staffId].commissionEarned += commissions
      .filter((c) => c.proposal_id === p.id && c.staff_id === staffId)
      .reduce((s, c) => s + Number(c.commission_amount || 0), 0);
  });
  const bdoLeaderboard = Object.values(bdoMap).sort((a, b) => b.investmentBrought - a.investmentBrought);

  // 5. Plan / Product Profitability Comparison
  const planMap: Record<string, NacPlanProfitRow> = {};
  approvedProps.forEach((p) => {
    const pid = p.plan_id || 'CUSTOM';
    const pl = plans.find((x) => x.id === pid);
    if (!planMap[pid]) {
      planMap[pid] = {
        planId: pid,
        planName: pl?.name || 'Custom / Mutual Plan',
        dealsCount: 0,
        investmentBrought: 0,
        totalInterestCommitted: 0,
        totalCommissions: 0,
        netRetainedCapital: 0,
        marginPct: 0,
      };
    }
    const row = planMap[pid];
    const amt = Number(p.principal_amount || 0);
    const interest = amt * (Number(p.annual_interest_rate || 0) / 100) * (Number(p.tenure_months || 0) / 12);
    const comm = proposalCommMap[p.id] || 0;
    row.dealsCount += 1;
    row.investmentBrought += amt;
    row.totalInterestCommitted += interest;
    row.totalCommissions += comm;
    row.netRetainedCapital = row.investmentBrought - row.totalCommissions;
    row.marginPct =
      row.investmentBrought > 0
        ? ((row.investmentBrought - row.totalCommissions - row.totalInterestCommitted) / row.investmentBrought) * 100
        : 0;
  });
  const planProfitability = Object.values(planMap).sort((a, b) => b.investmentBrought - a.investmentBrought);

  // 6. Staff Payroll & BDM Team Roll-up (per NAC Format.xlsx & BDM Profitability Spec)
  const approvedPropIds = new Set(approvedProps.map((p) => p.id));
  const salaryExps = approvedExps.filter((e) => classifyExpenseBucket(e.category, e.title) === 'salaries');

  const roleToDesignation = (role: UserProfile['role']): 'ZM' | 'RM' | 'BDM' | 'BDO' | null => {
    if (role === 'zonal_manager') return 'ZM';
    if (role === 'regional_manager') return 'RM';
    if (role === 'branch_manager') return 'BDM';
    if (role === 'bdo') return 'BDO';
    return null;
  };

  const salesUsers = users.filter((u) => u.is_active && roleToDesignation(u.role) !== null);
  const salaryByUserId: Record<string, number> = {};
  const matchedExpIds = new Set<string>();

  for (const exp of salaryExps) {
    const hay = `${exp.title || ''} ${exp.description || ''} ${exp.vendor_name || ''}`.toLowerCase();
    const matched = salesUsers.find(
      (u) =>
        (u.full_name && u.full_name.trim().length > 2 && hay.includes(u.full_name.trim().toLowerCase())) ||
        (u.employee_code && hay.includes(u.employee_code.trim().toLowerCase()))
    );
    if (matched) {
      salaryByUserId[matched.id] = (salaryByUserId[matched.id] || 0) + Number(exp.amount || 0);
      matchedExpIds.add(exp.id);
    }
  }

  // Allocate unmatched branch salary expenses evenly across active sales staff in that branch
  for (const exp of salaryExps) {
    if (matchedExpIds.has(exp.id)) continue;
    if (exp.scope === 'branch' && exp.branch_id) {
      const brStaff = salesUsers.filter((u) => u.branch_id === exp.branch_id);
      if (brStaff.length > 0) {
        const share = Number(exp.amount || 0) / brStaff.length;
        for (const s of brStaff) {
          salaryByUserId[s.id] = (salaryByUserId[s.id] || 0) + share;
        }
      }
    }
  }

  const staffCountByBranch: Record<string, number> = {};
  for (const u of salesUsers) {
    if (u.branch_id) staffCountByBranch[u.branch_id] = (staffCountByBranch[u.branch_id] || 0) + 1;
  }

  const rawStaffMap = new Map<string, NacStaffPayrollRow>();
  for (const u of salesUsers) {
    const des = roleToDesignation(u.role);
    if (!des) continue;
    const uBr = branches.find((b) => b.id === u.branch_id);
    const resolvedRegId = u.region_id || uBr?.region_id || null;
    const uReg = regions.find((r) => r.id === resolvedRegId);
    const resolvedZoneId = u.zone_id || uReg?.zone_id || null;
    const uZone = zones.find((z) => z.id === resolvedZoneId);
    const reportsToUser = u.reports_to_id ? users.find((x) => x.id === u.reports_to_id) : undefined;
    const isZoneDirect =
      (des === 'BDM' || des === 'BDO') &&
      (reportsToUser?.role === 'zonal_manager' || (!resolvedRegId && Boolean(resolvedZoneId)));

    const uProps = approvedProps.filter((p) => (p.bdo_id || p.submitted_by) === u.id);
    const businessCount = uProps.length;
    const performanceAmount = uProps.reduce((s, p) => s + Number(p.principal_amount || 0), 0);
    const commFromRows = commissions
      .filter((c) => c.staff_id === u.id && approvedPropIds.has(c.proposal_id))
      .reduce((s, c) => s + Number(c.commission_amount || 0), 0);
    const salOverride = salaryOverridesByStaffId?.[u.id];
    const commission25th =
      salOverride?.commission25th !== undefined
        ? Math.max(commFromRows, Number(salOverride.commission25th || 0))
        : commFromRows;
    const salary10th =
      salOverride?.salary10th !== undefined
        ? Math.round(Number(salOverride.salary10th || 0) * 100) / 100
        : Math.round((salaryByUserId[u.id] || 0) * 100) / 100;

    const customOh = overheadOverrides?.[u.id];
    let waterAmount = 0;
    let electricityAmount = 0;
    let rentAmount = 0;
    if (customOh) {
      waterAmount = Math.round(Number(customOh.water || 0) * 100) / 100;
      electricityAmount = Math.round(Number(customOh.electricity || 0) * 100) / 100;
      rentAmount = Math.round(Number(customOh.rent || 0) * 100) / 100;
    } else if (u.branch_id) {
      const brRow = branchRows.find((b) => b.id === u.branch_id);
      if (brRow) {
        const div = Math.max(1, staffCountByBranch[u.branch_id] || 1);
        waterAmount = Math.round((brRow.costs.water / div) * 100) / 100;
        electricityAmount = Math.round((brRow.costs.electricity / div) * 100) / 100;
        rentAmount = Math.round((brRow.costs.rent / div) * 100) / 100;
      }
    }

    const totalPackage = salary10th + commission25th;
    const utilitiesAndRent = Math.round((waterAmount + electricityAmount + rentAmount) * 100) / 100;

    rawStaffMap.set(u.id, {
      staffId: u.id,
      designation: des,
      isZoneDirect,
      fullName: u.full_name,
      employeeCode: u.employee_code || des,
      mobile: u.phone || '',
      zoneName: uZone?.name || 'Head Office',
      regionName: isZoneDirect ? '( Z Direct )' : uReg?.name || 'Unassigned Region',
      branchName: uBr?.name || (des === 'ZM' ? uZone?.name || 'Zone' : des === 'RM' ? uReg?.name || 'Region' : 'Unassigned'),
      reportsToId: u.reports_to_id || null,
      businessCount,
      performanceAmount,
      salary10th,
      commission25th,
      totalPackage,
      waterAmount,
      electricityAmount,
      rentAmount,
      utilitiesAndRent,
      totalMemberExpenses: Math.round((totalPackage + utilitiesAndRent) * 100) / 100,
      hasCustomOverhead: Boolean(customOh),
    });
  }

  // Order staff rows cleanly by Zone -> RM / ( Z Direct ) -> BDM -> BDO (matching NAC Format.xlsx)
  const staffPayrollRows: NacStaffPayrollRow[] = [];
  const emitted = new Set<string>();
  const pushRow = (r: NacStaffPayrollRow) => {
    if (!emitted.has(r.staffId)) {
      emitted.add(r.staffId);
      staffPayrollRows.push(r);
    }
  };
  const bdosForBdm = (bdm: NacStaffPayrollRow) => {
    const bdmUser = salesUsers.find((u) => u.id === bdm.staffId);
    return Array.from(rawStaffMap.values()).filter((c) => {
      if (c.designation !== 'BDO' || emitted.has(c.staffId)) return false;
      if (c.reportsToId) return c.reportsToId === bdm.staffId;
      const cUser = salesUsers.find((u) => u.id === c.staffId);
      return Boolean(bdmUser?.branch_id && cUser?.branch_id === bdmUser.branch_id);
    });
  };

  for (const z of zones) {
    const zms = Array.from(rawStaffMap.values()).filter((s) => {
      const u = salesUsers.find((x) => x.id === s.staffId);
      return s.designation === 'ZM' && (u?.zone_id === z.id || z.manager_id === s.staffId);
    });
    zms.forEach(pushRow);

    const zRegions = regions.filter((r) => r.zone_id === z.id);
    for (const r of zRegions) {
      const rms = Array.from(rawStaffMap.values()).filter((s) => {
        const u = salesUsers.find((x) => x.id === s.staffId);
        return s.designation === 'RM' && (u?.region_id === r.id || r.manager_id === s.staffId);
      });
      rms.forEach(pushRow);

      const rBrIds = new Set(branches.filter((b) => b.region_id === r.id).map((b) => b.id));
      const bdms = Array.from(rawStaffMap.values()).filter((s) => {
        const u = salesUsers.find((x) => x.id === s.staffId);
        return (
          s.designation === 'BDM' &&
          !s.isZoneDirect &&
          (u?.region_id === r.id || (u?.branch_id && rBrIds.has(u.branch_id)))
        );
      });
      for (const bdm of bdms) {
        pushRow(bdm);
        bdosForBdm(bdm).forEach(pushRow);
      }
    }

    // Zone Direct BDMs & BDOs (reported under ZM without RM)
    const zDirectBdms = Array.from(rawStaffMap.values()).filter((s) => {
      const u = salesUsers.find((x) => x.id === s.staffId);
      return s.designation === 'BDM' && s.isZoneDirect && (u?.zone_id === z.id || zms.some((zm) => zm.staffId === s.reportsToId));
    });
    for (const bdm of zDirectBdms) {
      pushRow(bdm);
      bdosForBdm(bdm).forEach(pushRow);
    }
  }
  for (const rem of rawStaffMap.values()) {
    pushRow(rem);
  }

  // Shared Manager Team Roll-up Helper (BDM -> RM -> ZM)
  const buildManagerTeamRow = (
    leader: NacStaffPayrollRow,
    roleTag: 'BDM' | 'RM' | 'ZM',
    subordinates: NacStaffPayrollRow[]
  ): NacBdmTeamRow => {
    const uniqSubs = Array.from(new Map(subordinates.map((s) => [s.staffId, s])).values()).filter(
      (s) => s.staffId !== leader.staffId
    );
    const teamMembers = [leader, ...uniqSubs];
    const teamBusinessCount = teamMembers.reduce((s, x) => s + x.businessCount, 0);
    const teamPerformanceAmount = teamMembers.reduce((s, x) => s + x.performanceAmount, 0);
    const team10thSalary = Math.round(teamMembers.reduce((s, x) => s + x.salary10th, 0) * 100) / 100;
    const team25thCommission = Math.round(teamMembers.reduce((s, x) => s + x.commission25th, 0) * 100) / 100;
    const teamTotalPackage = Math.round((team10thSalary + team25thCommission) * 100) / 100;

    const waterAmount = Math.round(teamMembers.reduce((s, x) => s + x.waterAmount, 0) * 100) / 100;
    const electricityAmount = Math.round(teamMembers.reduce((s, x) => s + x.electricityAmount, 0) * 100) / 100;
    const rentAmount = Math.round(teamMembers.reduce((s, x) => s + x.rentAmount, 0) * 100) / 100;
    const utilitiesAndRent = Math.round((waterAmount + electricityAmount + rentAmount) * 100) / 100;

    const totalExpenses = Math.round((teamTotalPackage + utilitiesAndRent) * 100) / 100;
    const netProfit = Math.round((teamPerformanceAmount - totalExpenses) * 100) / 100;
    const profitabilityPct = teamPerformanceAmount > 0 ? (netProfit / teamPerformanceAmount) * 100 : 0;

    return {
      bdmId: leader.staffId,
      bdmName: leader.fullName,
      roleTag,
      employeeCode: leader.employeeCode,
      mobile: leader.mobile,
      zoneName: leader.zoneName,
      regionOrDirectLabel: leader.isZoneDirect ? '( Z Direct )' : leader.regionName,
      branchName: leader.branchName,
      subordinateRmCount: uniqSubs.filter((s) => s.designation === 'RM').length,
      subordinateBdmCount: uniqSubs.filter((s) => s.designation === 'BDM').length,
      subordinateBdoCount: uniqSubs.filter((s) => s.designation === 'BDO').length,
      ownBusinessCount: leader.businessCount,
      ownPerformanceAmount: leader.performanceAmount,
      teamBusinessCount,
      teamPerformanceAmount,
      team10thSalary,
      team25thCommission,
      teamTotalPackage,
      waterAmount,
      electricityAmount,
      rentAmount,
      utilitiesAndRent,
      totalExpenses,
      netProfit,
      profitabilityPct,
    };
  };

  const allStaffList = Array.from(rawStaffMap.values());
  const userById = new Map(salesUsers.map((u) => [u.id, u]));
  const getUserRegionId = (u?: UserProfile) => {
    if (!u) return null;
    if (u.region_id) return u.region_id;
    const br = u.branch_id ? branches.find((b) => b.id === u.branch_id) : undefined;
    return br?.region_id || null;
  };
  const getUserZoneId = (u?: UserProfile) => {
    if (!u) return null;
    if (u.zone_id) return u.zone_id;
    const rid = getUserRegionId(u);
    const reg = rid ? regions.find((r) => r.id === rid) : undefined;
    return reg?.zone_id || null;
  };

  // BDM Ranking (BDM own + subordinate BDOs)
  const bdmSubordinatesMap = new Map<string, NacStaffPayrollRow[]>();
  const bdmRankings: NacBdmTeamRow[] = allStaffList
    .filter((s) => s.designation === 'BDM')
    .map((bdm) => {
      const bdmUser = userById.get(bdm.staffId);
      const subBdos = allStaffList.filter((c) => {
        if (c.designation !== 'BDO') return false;
        if (c.reportsToId) return c.reportsToId === bdm.staffId;
        const cUser = userById.get(c.staffId);
        return Boolean(bdmUser?.branch_id && cUser?.branch_id === bdmUser.branch_id);
      });
      bdmSubordinatesMap.set(bdm.staffId, subBdos);
      return buildManagerTeamRow(bdm, 'BDM', subBdos);
    })
    .sort((a, b) => b.netProfit - a.netProfit || b.teamPerformanceAmount - a.teamPerformanceAmount);

  // RM Ranking (RM own + subordinate BDMs + subordinate BDOs)
  const rmSubordinatesMap = new Map<string, NacStaffPayrollRow[]>();
  const rmRankings: NacBdmTeamRow[] = allStaffList
    .filter((s) => s.designation === 'RM')
    .map((rm) => {
      const rmUser = userById.get(rm.staffId);
      const rmRegIds = new Set<string>(
        regions.filter((r) => r.manager_id === rm.staffId || r.id === rmUser?.region_id).map((r) => r.id)
      );
      const directSubs = allStaffList.filter((c) => {
        if (c.staffId === rm.staffId || c.designation === 'ZM' || c.designation === 'RM') return false;
        if (c.isZoneDirect && c.reportsToId !== rm.staffId) return false;
        if (c.reportsToId === rm.staffId) return true;
        const regId = getUserRegionId(userById.get(c.staffId));
        return Boolean(regId && rmRegIds.has(regId));
      });
      const expanded: NacStaffPayrollRow[] = [...directSubs];
      for (const sub of directSubs) {
        if (sub.designation === 'BDM') {
          expanded.push(...(bdmSubordinatesMap.get(sub.staffId) || []));
        }
      }
      rmSubordinatesMap.set(rm.staffId, expanded);
      return buildManagerTeamRow(rm, 'RM', expanded);
    })
    .sort((a, b) => b.netProfit - a.netProfit || b.teamPerformanceAmount - a.teamPerformanceAmount);

  // ZM Ranking (ZM own + all RMs + BDMs (incl Z Direct) + BDOs in Zone)
  const zmRankings: NacBdmTeamRow[] = allStaffList
    .filter((s) => s.designation === 'ZM')
    .map((zm) => {
      const zmUser = userById.get(zm.staffId);
      const zmZoneIds = new Set<string>(
        zones.filter((z) => z.manager_id === zm.staffId || z.id === zmUser?.zone_id).map((z) => z.id)
      );
      const zoneSubs = allStaffList.filter((c) => {
        if (c.staffId === zm.staffId || c.designation === 'ZM') return false;
        if (c.reportsToId === zm.staffId) return true;
        const zId = getUserZoneId(userById.get(c.staffId));
        return Boolean(zId && zmZoneIds.has(zId));
      });
      const expanded: NacStaffPayrollRow[] = [...zoneSubs];
      for (const sub of zoneSubs) {
        if (sub.designation === 'RM') expanded.push(...(rmSubordinatesMap.get(sub.staffId) || []));
        if (sub.designation === 'BDM') expanded.push(...(bdmSubordinatesMap.get(sub.staffId) || []));
      }
      return buildManagerTeamRow(zm, 'ZM', expanded);
    })
    .sort((a, b) => b.netProfit - a.netProfit || b.teamPerformanceAmount - a.teamPerformanceAmount);

  // Company monthly totals (includes General + Project + Branch expenses for complete accuracy)
  const totalInv = approvedProps.reduce((s, p) => s + Number(p.principal_amount || 0), 0);
  const totalComm = approvedProps.reduce((s, p) => s + (proposalCommMap[p.id] || 0), 0);
  const totalCosts = sumExpensesByBucket(approvedExps, totalComm);
  const totalNet = totalInv - totalCosts.totalCosts;

  const pickBestVolume = (list: NacTerritoryRow[]) =>
    list.length > 0 ? [...list].sort((a, b) => b.investmentBrought - a.investmentBrought)[0] : null;
  const pickBestProfit = (list: NacTerritoryRow[]) =>
    list.length > 0 ? [...list].sort((a, b) => b.netProfitability - a.netProfitability)[0] : null;

  return {
    selectedMonth,
    availableMonths,
    zones: zoneRows,
    regions: regionRows,
    branches: branchRows,
    bdoLeaderboard,
    staffPayrollRows,
    bdmRankings,
    rmRankings,
    zmRankings,
    planProfitability,
    leadingZone: pickBestVolume(zoneRows),
    mostProfitableZone: pickBestProfit(zoneRows),
    leadingRegion: pickBestVolume(regionRows),
    mostProfitableRegion: pickBestProfit(regionRows),
    leadingBranch: pickBestVolume(branchRows),
    mostProfitableBranch: pickBestProfit(branchRows),
    leadingBdo: bdoLeaderboard[0] || null,
    mostProfitableBdm: bdmRankings[0] || null,
    mostProfitableRm: rmRankings[0] || null,
    mostProfitableZm: zmRankings[0] || null,
    mostProfitablePlan:
      planProfitability.length > 0
        ? [...planProfitability].sort((a, b) => b.netRetainedCapital - a.netRetainedCapital)[0]
        : null,
    totals: {
      dealsCount: approvedProps.length,
      investmentBrought: totalInv,
      costs: totalCosts,
      netProfitability: totalNet,
      profitMarginPct: totalInv > 0 ? (totalNet / totalInv) * 100 : 0,
    },
  };
}
