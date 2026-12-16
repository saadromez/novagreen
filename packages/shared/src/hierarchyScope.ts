import type {
  AuditLog,
  Branch,
  Commission,
  Expense,
  Investor,
  InvestorDocument,
  InvestorPayout,
  Project,
  ProjectAllocation,
  ProjectRevenue,
  Proposal,
  Region,
  RoleType,
  UserProfile,
  Zone,
} from './types';
import { ROLE_HIERARCHY_LEVEL } from './permissions';
import { parseExpenseTerritory } from './expenseTerritory';

export interface HierarchyScope {
  isAdmin: boolean;
  hasGlobalScope: boolean;
  role: RoleType | null;
  userId: string | null;
  allowedZoneIds: Set<string>;
  allowedRegionIds: Set<string>;
  allowedBranchIds: Set<string>;
  allowedUserIds: Set<string>;
  higherRankUserIds: Set<string>;
  scopedZones: Zone[];
  scopedRegions: Region[];
  scopedBranches: Branch[];
  scopedUsers: UserProfile[];
  canSeeProposal: (proposal: Proposal) => boolean;
  canSeeInvestor: (investor: Investor, visibleProposals?: Proposal[]) => boolean;
  canSeeExpense: (expense: Expense) => boolean;
  canSeeCommission: (commission: Commission) => boolean;
  canSeePayout: (
    payout: InvestorPayout,
    visibleProposalIds: Set<string>,
    visibleInvestorIds?: Set<string>
  ) => boolean;
}

/**
 * Computes strict hierarchical visibility for a logged-in user.
 * - super_admin sees all company data.
 * - zonal_manager sees only their assigned zone, regions/branches inside it, self, and subordinate staff.
 * - regional_manager sees only their assigned region, branches inside it, self, and subordinate staff (never Z Direct or ZM data).
 * - branch_manager sees only their assigned branch, self, and branch BDOs reporting in that branch (never RM/ZM data).
 * - bdo sees only their own submitted/assigned records.
 */
export function buildUserHierarchyScope(params: {
  currentUser: UserProfile | null | undefined;
  zones: Zone[];
  regions: Region[];
  branches: Branch[];
  users: UserProfile[];
}): HierarchyScope {
  const { currentUser, zones, regions, branches, users } = params;

  const isAdmin = currentUser?.role === 'super_admin';
  const userId = currentUser?.id || null;
  const role = currentUser?.role || null;
  const hasGlobalScope =
    isAdmin ||
    role === 'management' ||
    role === 'finance' ||
    role === 'hr' ||
    Boolean(currentUser?.custom_permissions?.dashboard?.view_national);

  if (!currentUser || hasGlobalScope) {
    return {
      isAdmin,
      hasGlobalScope: Boolean(currentUser && hasGlobalScope),
      role,
      userId,
      allowedZoneIds: new Set(zones.map((z) => z.id)),
      allowedRegionIds: new Set(regions.map((r) => r.id)),
      allowedBranchIds: new Set(branches.map((b) => b.id)),
      allowedUserIds: new Set(users.map((u) => u.id)),
      higherRankUserIds: new Set(),
      scopedZones: zones,
      scopedRegions: regions,
      scopedBranches: branches,
      scopedUsers: users,
      canSeeProposal: () => Boolean(currentUser),
      canSeeInvestor: () => Boolean(currentUser),
      canSeeExpense: () => Boolean(currentUser),
      canSeeCommission: () => Boolean(currentUser),
      canSeePayout: () => Boolean(currentUser),
    };
  }

  const regionById = new Map(regions.map((r) => [r.id, r]));
  const branchById = new Map(branches.map((b) => [b.id, b]));

  const resolveEffectiveRegionId = (regionId?: string | null, branchId?: string | null): string | null => {
    if (regionId) return regionId;
    if (branchId) return branchById.get(branchId)?.region_id || null;
    return null;
  };

  const resolveEffectiveZoneId = (
    zoneId?: string | null,
    regionId?: string | null,
    branchId?: string | null
  ): string | null => {
    if (zoneId) return zoneId;
    const effRegionId = resolveEffectiveRegionId(regionId, branchId);
    if (effRegionId) return regionById.get(effRegionId)?.zone_id || null;
    return null;
  };

  const myLevel = ROLE_HIERARCHY_LEVEL[currentUser.role] ?? 5;
  const higherRankUserIds = new Set<string>(
    users
      .filter((u) => u.id !== currentUser.id && (ROLE_HIERARCHY_LEVEL[u.role] ?? 5) < myLevel)
      .map((u) => u.id)
  );

  const allowedZoneIds = new Set<string>();
  const allowedRegionIds = new Set<string>();
  const allowedBranchIds = new Set<string>();
  const allowedUserIds = new Set<string>([currentUser.id]);

  // Expand territory bounds strictly from the user's rank downward
  if (currentUser.role === 'zonal_manager') {
    if (currentUser.zone_id) allowedZoneIds.add(currentUser.zone_id);
    zones.forEach((z) => {
      if (z.manager_id === currentUser.id) allowedZoneIds.add(z.id);
    });
    regions.forEach((r) => {
      if (allowedZoneIds.has(r.zone_id)) allowedRegionIds.add(r.id);
    });
    branches.forEach((b) => {
      if (allowedRegionIds.has(b.region_id)) {
        allowedBranchIds.add(b.id);
      }
    });
  } else if (currentUser.role === 'regional_manager') {
    if (currentUser.region_id) allowedRegionIds.add(currentUser.region_id);
    regions.forEach((r) => {
      if (r.manager_id === currentUser.id) allowedRegionIds.add(r.id);
    });
    branches.forEach((b) => {
      if (allowedRegionIds.has(b.region_id)) allowedBranchIds.add(b.id);
    });
  } else if (currentUser.role === 'branch_manager') {
    if (currentUser.branch_id) allowedBranchIds.add(currentUser.branch_id);
    branches.forEach((b) => {
      if (b.manager_id === currentUser.id) allowedBranchIds.add(b.id);
    });
  }

  const isTerritoryWithinScope = (
    zoneId?: string | null,
    regionId?: string | null,
    branchId?: string | null,
    allowUnassigned = false
  ): boolean => {
    const effZoneId = resolveEffectiveZoneId(zoneId, regionId, branchId);
    const effRegionId = resolveEffectiveRegionId(regionId, branchId);
    const hasAnyTerritory = Boolean(effZoneId || effRegionId || branchId);
    if (!hasAnyTerritory) return allowUnassigned;

    if (currentUser.role === 'zonal_manager') {
      if (effZoneId) return allowedZoneIds.has(effZoneId);
      if (effRegionId) return allowedRegionIds.has(effRegionId);
      if (branchId) return allowedBranchIds.has(branchId);
      return allowUnassigned;
    }
    if (currentUser.role === 'regional_manager') {
      if (effRegionId) return allowedRegionIds.has(effRegionId);
      if (branchId) return allowedBranchIds.has(branchId);
      if (effZoneId) return false;
      return allowUnassigned;
    }
    if (currentUser.role === 'branch_manager') {
      if (branchId) return allowedBranchIds.has(branchId);
      return false;
    }
    if (currentUser.role === 'bdo') {
      if (!currentUser.branch_id) return allowUnassigned;
      if (branchId) return branchId === currentUser.branch_id;
      return false;
    }
    return false;
  };

  // Direct and transitive `reports_to_id` subordinates (same or lower rank only, and never across another territory)
  let added = true;
  while (added) {
    added = false;
    for (const u of users) {
      if (allowedUserIds.has(u.id) || higherRankUserIds.has(u.id)) continue;
      if (u.reports_to_id && allowedUserIds.has(u.reports_to_id)) {
        if (!isTerritoryWithinScope(u.zone_id, u.region_id, u.branch_id, true)) {
          continue;
        }
        allowedUserIds.add(u.id);
        added = true;
      }
    }
  }

  // Territory subordinates (strictly below or same rank, never superior ranks)
  for (const u of users) {
    if (allowedUserIds.has(u.id) || higherRankUserIds.has(u.id)) continue;
    const uLevel = ROLE_HIERARCHY_LEVEL[u.role] ?? 5;
    if (uLevel < myLevel) continue;

    if (currentUser.role === 'zonal_manager') {
      if (isTerritoryWithinScope(u.zone_id, u.region_id, u.branch_id, false)) {
        allowedUserIds.add(u.id);
      }
    } else if (currentUser.role === 'regional_manager') {
      if (isTerritoryWithinScope(u.zone_id, u.region_id, u.branch_id, false)) {
        allowedUserIds.add(u.id);
      }
    } else if (currentUser.role === 'branch_manager') {
      if (u.branch_id && allowedBranchIds.has(u.branch_id)) {
        allowedUserIds.add(u.id);
      }
    }
  }

  const scopedZones = zones.filter((z) => allowedZoneIds.has(z.id));
  const scopedRegions = regions.filter((r) => allowedRegionIds.has(r.id));
  const scopedBranches = branches.filter((b) => allowedBranchIds.has(b.id));
  const scopedUsers = users.filter((u) => allowedUserIds.has(u.id));

  const canSeeProposal = (p: Proposal): boolean => {
    const isOwnRecord = p.bdo_id === currentUser.id || p.submitted_by === currentUser.id;
    const hasExplicitTerritory = Boolean(p.zone_id || p.region_id || p.branch_id);

    if (isOwnRecord) {
      // If a manager has explicit territory scope and the deal carries an explicit territory tag outside it, isolate it
      if (hasExplicitTerritory && currentUser.role !== 'bdo') {
        return isTerritoryWithinScope(p.zone_id, p.region_id, p.branch_id, true);
      }
      return true;
    }

    if (currentUser.role === 'bdo') return false;

    // Exclude proposals owned by a superior-ranked user (even if tagged inside this manager's zone/branch)
    if (p.bdo_id && higherRankUserIds.has(p.bdo_id)) return false;
    if (p.submitted_by && higherRankUserIds.has(p.submitted_by) && (!p.bdo_id || !allowedUserIds.has(p.bdo_id))) {
      return false;
    }

    // If deal explicitly belongs to another territory outside this manager's scope, block it even if staff moved
    if (hasExplicitTerritory && !isTerritoryWithinScope(p.zone_id, p.region_id, p.branch_id, false)) {
      return false;
    }

    if ((p.bdo_id && allowedUserIds.has(p.bdo_id)) || (p.submitted_by && allowedUserIds.has(p.submitted_by))) {
      return true;
    }

    // Only allow unowned legacy territory deals (both bdo_id and submitted_by empty)
    if (!p.bdo_id && !p.submitted_by) {
      return isTerritoryWithinScope(p.zone_id, p.region_id, p.branch_id, false);
    }
    return false;
  };

  const canSeeInvestor = (inv: Investor, visibleProposals?: Proposal[]): boolean => {
    if (visibleProposals && visibleProposals.some((p) => p.investor_id === inv.id)) {
      return true;
    }
    if (inv.created_by === currentUser.id || inv.assigned_bdo_id === currentUser.id) {
      return true;
    }
    if (currentUser.role === 'bdo') return false;

    // Never expose investors owned by a superior rank (e.g. Super Admin) even if tagged to a branch in this zone
    if (inv.assigned_bdo_id && higherRankUserIds.has(inv.assigned_bdo_id)) return false;
    if (inv.created_by && higherRankUserIds.has(inv.created_by) && (!inv.assigned_bdo_id || !allowedUserIds.has(inv.assigned_bdo_id))) {
      return false;
    }

    if (inv.branch_id && !isTerritoryWithinScope(null, null, inv.branch_id, false)) {
      return false;
    }
    if (
      (inv.created_by && allowedUserIds.has(inv.created_by)) ||
      (inv.assigned_bdo_id && allowedUserIds.has(inv.assigned_bdo_id))
    ) {
      return true;
    }
    // Only allow unowned legacy branch investors when neither creator nor assigned officer is recorded
    if (!inv.created_by && !inv.assigned_bdo_id && inv.branch_id && allowedBranchIds.has(inv.branch_id)) {
      return true;
    }
    return false;
  };

  const canSeeExpense = (exp: Expense): boolean => {
    if (exp.submitted_by === currentUser.id) return true;
    if (exp.scope !== 'branch') return false;
    const parsed = parseExpenseTerritory(exp, branches, regions);
    if (parsed.branchId) return allowedBranchIds.has(parsed.branchId);
    if (parsed.regionId) {
      return (
        (currentUser.role === 'zonal_manager' || currentUser.role === 'regional_manager') &&
        allowedRegionIds.has(parsed.regionId)
      );
    }
    if (parsed.zoneId) {
      return currentUser.role === 'zonal_manager' && allowedZoneIds.has(parsed.zoneId);
    }
    return false;
  };

  const canSeeCommission = (c: Commission): boolean => allowedUserIds.has(c.staff_id);

  const canSeePayout = (
    pay: InvestorPayout,
    visibleProposalIds: Set<string>,
    visibleInvestorIds?: Set<string>
  ): boolean => {
    if (pay.proposal_id && visibleProposalIds.has(pay.proposal_id)) return true;
    if (!pay.proposal_id && visibleInvestorIds && visibleInvestorIds.has(pay.investor_id)) return true;
    return false;
  };

  return {
    isAdmin: false,
    hasGlobalScope: false,
    role,
    userId,
    allowedZoneIds,
    allowedRegionIds,
    allowedBranchIds,
    allowedUserIds,
    higherRankUserIds,
    scopedZones,
    scopedRegions,
    scopedBranches,
    scopedUsers,
    canSeeProposal,
    canSeeInvestor,
    canSeeExpense,
    canSeeCommission,
    canSeePayout,
  };
}

export interface ScopedDatasetInput {
  zones: Zone[];
  regions: Region[];
  branches: Branch[];
  users: UserProfile[];
  investors: Investor[];
  investorDocuments?: InvestorDocument[];
  proposals: Proposal[];
  commissions: Commission[];
  payouts: InvestorPayout[];
  expenses: Expense[];
  projects?: Project[];
  allocations?: ProjectAllocation[];
  revenues?: ProjectRevenue[];
  auditLogs?: AuditLog[];
}

export interface ScopedDatasetOutput extends ScopedDatasetInput {
  proposals: Proposal[];
  investors: Investor[];
  investorDocuments: InvestorDocument[];
  commissions: Commission[];
  payouts: InvestorPayout[];
  expenses: Expense[];
  auditLogs: AuditLog[];
}

/**
 * Strips all out-of-scope records from an in-memory dataset for non-admin users.
 * Ensures Zonal Managers, Regional Managers, Branch Managers, and BDOs never retain
 * sibling zones', superior managers', or other branches' records in client state.
 */
export function filterDatasetByHierarchyScope(
  scope: HierarchyScope,
  dataset: ScopedDatasetInput
): ScopedDatasetOutput {
  if (scope.isAdmin || scope.hasGlobalScope) {
    return {
      ...dataset,
      investorDocuments: dataset.investorDocuments ?? [],
      auditLogs: dataset.auditLogs ?? [],
    };
  }

  const proposals = dataset.proposals.filter((p) => scope.canSeeProposal(p));
  const visibleProposalIds = new Set(proposals.map((p) => p.id));
  const investors = dataset.investors.filter((inv) => scope.canSeeInvestor(inv, proposals));
  const visibleInvestorIds = new Set(investors.map((inv) => inv.id));

  const investorDocuments = (dataset.investorDocuments ?? []).filter(
    (doc) =>
      visibleInvestorIds.has(doc.investor_id) ||
      (doc.proposal_id ? visibleProposalIds.has(doc.proposal_id) : false)
  );
  const commissions = dataset.commissions.filter((c) => scope.canSeeCommission(c));
  const expenses = dataset.expenses.filter((e) => scope.canSeeExpense(e));
  const payouts = dataset.payouts.filter((pay) =>
    scope.canSeePayout(pay, visibleProposalIds, visibleInvestorIds)
  );
  const auditLogs = (dataset.auditLogs ?? []).filter(
    (log) => Boolean(log.actor_id && scope.allowedUserIds.has(log.actor_id))
  );

  return {
    zones: scope.scopedZones,
    regions: scope.scopedRegions,
    branches: scope.scopedBranches,
    users: scope.scopedUsers,
    investors,
    investorDocuments,
    proposals,
    commissions,
    payouts,
    expenses,
    projects: dataset.projects,
    allocations: dataset.allocations,
    revenues: dataset.revenues,
    auditLogs,
  };
}

