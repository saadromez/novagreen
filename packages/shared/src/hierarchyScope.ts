import type {
  Branch,
  Commission,
  Expense,
  Investor,
  InvestorPayout,
  Proposal,
  Region,
  RoleType,
  UserProfile,
  Zone,
} from './types';
import { ROLE_HIERARCHY_LEVEL } from './permissions';

export interface HierarchyScope {
  isAdmin: boolean;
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

  if (!currentUser || isAdmin) {
    return {
      isAdmin,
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

  // Direct and transitive `reports_to_id` subordinates (same or lower rank only)
  let added = true;
  while (added) {
    added = false;
    for (const u of users) {
      if (allowedUserIds.has(u.id) || higherRankUserIds.has(u.id)) continue;
      if (u.reports_to_id && allowedUserIds.has(u.reports_to_id)) {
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
      if (
        (u.zone_id && allowedZoneIds.has(u.zone_id)) ||
        (u.region_id && allowedRegionIds.has(u.region_id)) ||
        (u.branch_id && allowedBranchIds.has(u.branch_id))
      ) {
        allowedUserIds.add(u.id);
      }
    } else if (currentUser.role === 'regional_manager') {
      if (
        (u.region_id && allowedRegionIds.has(u.region_id)) ||
        (u.branch_id && allowedBranchIds.has(u.branch_id))
      ) {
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
    if (p.bdo_id === currentUser.id || p.submitted_by === currentUser.id) return true;
    if ((p.bdo_id && allowedUserIds.has(p.bdo_id)) || (p.submitted_by && allowedUserIds.has(p.submitted_by))) {
      return true;
    }
    if (currentUser.role === 'bdo') return false;

    // Exclude proposals owned by a superior-ranked manager unless explicitly reporting below
    if (p.bdo_id && higherRankUserIds.has(p.bdo_id)) return false;

    if (currentUser.role === 'zonal_manager') {
      return Boolean(
        (p.zone_id && allowedZoneIds.has(p.zone_id)) ||
          (p.region_id && allowedRegionIds.has(p.region_id)) ||
          (p.branch_id && allowedBranchIds.has(p.branch_id))
      );
    }
    if (currentUser.role === 'regional_manager') {
      return Boolean(
        (p.region_id && allowedRegionIds.has(p.region_id)) ||
          (p.branch_id && allowedBranchIds.has(p.branch_id))
      );
    }
    if (currentUser.role === 'branch_manager') {
      return Boolean(p.branch_id && allowedBranchIds.has(p.branch_id));
    }
    return false;
  };

  const canSeeInvestor = (inv: Investor, visibleProposals?: Proposal[]): boolean => {
    if (inv.created_by === currentUser.id) return true;
    if (inv.created_by && allowedUserIds.has(inv.created_by)) return true;
    if (visibleProposals) {
      return visibleProposals.some((p) => p.investor_id === inv.id);
    }
    return false;
  };

  const canSeeExpense = (exp: Expense): boolean => {
    if (exp.submitted_by === currentUser.id) return true;
    if (exp.scope !== 'branch') return false;
    return Boolean(exp.branch_id && allowedBranchIds.has(exp.branch_id));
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
