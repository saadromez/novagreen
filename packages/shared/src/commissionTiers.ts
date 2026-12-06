import type { Branch, Proposal, Region, RoleType, UserProfile, Zone } from './types';
import { ROLE_LABELS } from './permissions';

export type CommissionTierKey = 'bdo' | 'bm' | 'rm' | 'zm';

export interface CommissionTierAllocation {
  tier: CommissionTierKey;
  tierLabel: string;
  include: boolean;
  staffId: string | null;
  staffName: string;
  staffRole: RoleType | null;
  ratePct: number;
  amount: number;
  note: string;
}

export interface CommissionResolutionResult {
  submitter: UserProfile | null;
  branch: Branch | null;
  region: Region | null;
  zone: Zone | null;
  tiers: CommissionTierAllocation[];
}

function roundLkr(val: number): number {
  return Math.round(val * 100) / 100;
}

function findManager(
  preferredId: string | null | undefined,
  users: UserProfile[],
  fallbackRole: RoleType,
  hierarchyField: 'branch_id' | 'region_id' | 'zone_id',
  hierarchyId: string | null
): UserProfile | null {
  if (preferredId) {
    const direct = users.find((u) => u.id === preferredId && u.is_active !== false);
    if (direct) return direct;
  }
  if (!hierarchyId) return null;
  return (
    users.find(
      (u) => u[hierarchyField] === hierarchyId && u.role === fallbackRole && u.is_active !== false
    ) || null
  );
}

/**
 * Resolves the proposal submitter, full territory chain (Branch -> Region -> Zone),
 * and default commission eligibility for BDO, BM, RM, and ZM based on who submitted it.
 * Admin can then override/toggle any tier at approval time.
 */
export function resolveProposalCommissionTiers(params: {
  proposal: Proposal;
  users: UserProfile[];
  branches: Branch[];
  regions: Region[];
  zones: Zone[];
}): CommissionResolutionResult {
  const { proposal, users, branches, regions, zones } = params;
  const principal = Number(proposal.principal_amount || 0);

  const submitter =
    users.find((u) => u.id === proposal.submitted_by) ||
    users.find((u) => u.id === proposal.bdo_id) ||
    null;

  const branchId = proposal.branch_id || submitter?.branch_id || null;
  const branch = branchId ? branches.find((b) => b.id === branchId) || null : null;

  const regionId = proposal.region_id || branch?.region_id || submitter?.region_id || null;
  const region = regionId ? regions.find((r) => r.id === regionId) || null : null;

  const zoneId = proposal.zone_id || region?.zone_id || submitter?.zone_id || null;
  const zone = zoneId ? zones.find((z) => z.id === zoneId) || null : null;

  const submitterRole = submitter?.role || 'bdo';

  // Resolve natural person for each tier
  const bdoOriginator =
    submitterRole === 'bdo'
      ? submitter
      : proposal.bdo_id && proposal.bdo_id !== submitter?.id
      ? users.find((u) => u.id === proposal.bdo_id && u.role === 'bdo') || null
      : null;

  const bmPerson =
    submitterRole === 'branch_manager'
      ? submitter
      : findManager(branch?.manager_id, users, 'branch_manager', 'branch_id', branchId);

  const rmPerson =
    submitterRole === 'regional_manager'
      ? submitter
      : findManager(region?.manager_id, users, 'regional_manager', 'region_id', regionId);

  const zmPerson =
    submitterRole === 'zonal_manager'
      ? submitter
      : findManager(zone?.manager_id, users, 'zonal_manager', 'zone_id', zoneId);

  // Default inclusion depends on who originated/submitted the proposal:
  // - BDO submits -> BDO + BM + RM + ZM all included
  // - BM submits -> BDO excluded by default; BM + RM + ZM included
  // - RM submits -> BDO & BM excluded by default; RM + ZM included
  // - ZM submits -> BDO, BM & RM excluded by default; ZM included
  // - Super Admin submits -> all excluded by default unless Admin picks staff
  const defaultInclude: Record<CommissionTierKey, boolean> = {
    bdo: submitterRole === 'bdo' && Boolean(bdoOriginator),
    bm: (submitterRole === 'bdo' || submitterRole === 'branch_manager') && Boolean(bmPerson),
    rm:
      (submitterRole === 'bdo' ||
        submitterRole === 'branch_manager' ||
        submitterRole === 'regional_manager') &&
      Boolean(rmPerson),
    zm:
      (submitterRole === 'bdo' ||
        submitterRole === 'branch_manager' ||
        submitterRole === 'regional_manager' ||
        submitterRole === 'zonal_manager') &&
      Boolean(zmPerson),
  };

  const bdoRate = Number(bdoOriginator?.commission_rate_override ?? proposal.bdo_commission_pct ?? 9.0);
  const bmRate = Number(bmPerson?.commission_rate_override ?? proposal.bm_commission_pct ?? 3.5);
  const rmRate = Number(rmPerson?.commission_rate_override ?? proposal.rm_commission_pct ?? 1.5);
  const zmRate = Number(zmPerson?.commission_rate_override ?? proposal.zm_commission_pct ?? 1.0);

  const submitterNote = submitter
    ? `Submitted by ${submitter.full_name} (${ROLE_LABELS[submitter.role]})`
    : 'Submitter unknown';

  const makeRow = (
    tier: CommissionTierKey,
    tierLabel: string,
    person: UserProfile | null,
    ratePct: number,
    note: string
  ): CommissionTierAllocation => {
    const include = defaultInclude[tier] && Boolean(person) && ratePct > 0;
    return {
      tier,
      tierLabel,
      include,
      staffId: person?.id || null,
      staffName: person?.full_name || 'Unassigned',
      staffRole: person?.role || null,
      ratePct,
      amount: include ? roundLkr((principal * ratePct) / 100) : 0,
      note,
    };
  };

  const tiers: CommissionTierAllocation[] = [
    makeRow(
      'bdo',
      'BDO Direct Commission',
      bdoOriginator,
      bdoRate,
      bdoOriginator ? 'Direct BDO on proposal' : `No BDO (${submitterNote})`
    ),
    makeRow(
      'bm',
      'Branch Manager Override',
      bmPerson,
      bmRate,
      bmPerson
        ? submitterRole === 'branch_manager'
          ? 'Originating Branch Manager'
          : branch?.name || 'Branch Manager'
        : 'No Branch Manager assigned'
    ),
    makeRow(
      'rm',
      'Regional Manager Override',
      rmPerson,
      rmRate,
      rmPerson
        ? submitterRole === 'regional_manager'
          ? 'Originating Regional Manager'
          : region?.name || 'Regional Manager'
        : 'No Regional Manager assigned'
    ),
    makeRow(
      'zm',
      'Zonal Manager Override',
      zmPerson,
      zmRate,
      zmPerson
        ? submitterRole === 'zonal_manager'
          ? 'Originating Zonal Manager'
          : zone?.name || 'Zonal Manager'
        : 'No Zonal Manager assigned'
    ),
  ];

  return { submitter, branch, region, zone, tiers };
}
