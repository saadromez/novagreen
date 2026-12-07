import type { Branch, Expense, Region, Zone } from './types';

const TERRITORY_TAG_REGEX = /^\[TERRITORY:(zone|region):([^\]]+)\]\s*/i;

export interface ParsedExpenseTerritory {
  level: 'general' | 'project' | 'zone' | 'region' | 'branch';
  zoneId: string | null;
  regionId: string | null;
  branchId: string | null;
  cleanDescription: string;
}

/**
 * Encodes Zone-level or Region-level allocation metadata cleanly inside `description`
 * when an expense is assigned at Zone or Region level without a single branch_id,
 * while stripping any prior territory prefix so edits stay idempotent.
 */
export function encodeExpenseTerritoryDescription(
  rawDescription: string | null | undefined,
  target: {
    scope: Expense['scope'];
    zoneId?: string | null;
    regionId?: string | null;
    branchId?: string | null;
  }
): string | null {
  const clean = (rawDescription || '').replace(TERRITORY_TAG_REGEX, '').trim();
  if (target.scope !== 'branch' || target.branchId) {
    return clean || null;
  }
  if (target.regionId) {
    const tag = `[TERRITORY:region:${target.regionId}]`;
    return clean ? `${tag} ${clean}` : tag;
  }
  if (target.zoneId) {
    const tag = `[TERRITORY:zone:${target.zoneId}]`;
    return clean ? `${tag} ${clean}` : tag;
  }
  return clean || null;
}

/**
 * Resolves full Zone -> Region -> Branch hierarchy for an Expense record,
 * supporting direct branch expenses as well as Zone-wide and Region-wide allocations.
 */
export function parseExpenseTerritory(
  expense: Pick<Expense, 'scope' | 'branch_id' | 'description'>,
  branches: Branch[],
  regions: Region[]
): ParsedExpenseTerritory {
  const desc = expense.description || '';
  const match = desc.match(TERRITORY_TAG_REGEX);
  const cleanDescription = desc.replace(TERRITORY_TAG_REGEX, '').trim();

  if (expense.scope === 'general') {
    return { level: 'general', zoneId: null, regionId: null, branchId: null, cleanDescription };
  }
  if (expense.scope === 'project') {
    return { level: 'project', zoneId: null, regionId: null, branchId: null, cleanDescription };
  }

  if (expense.branch_id) {
    const br = branches.find((b) => b.id === expense.branch_id);
    const reg = br ? regions.find((r) => r.id === br.region_id) : undefined;
    return {
      level: 'branch',
      zoneId: reg?.zone_id || null,
      regionId: br?.region_id || null,
      branchId: expense.branch_id,
      cleanDescription,
    };
  }

  if (match) {
    const kind = match[1].toLowerCase();
    const id = match[2].trim();
    if (kind === 'region') {
      const reg = regions.find((r) => r.id === id);
      return {
        level: 'region',
        zoneId: reg?.zone_id || null,
        regionId: id,
        branchId: null,
        cleanDescription,
      };
    }
    if (kind === 'zone') {
      return {
        level: 'zone',
        zoneId: id,
        regionId: null,
        branchId: null,
        cleanDescription,
      };
    }
  }

  return {
    level: 'branch',
    zoneId: null,
    regionId: null,
    branchId: null,
    cleanDescription,
  };
}

export function formatExpenseTerritoryLabel(
  parsed: ParsedExpenseTerritory,
  zones: Zone[],
  regions: Region[],
  branches: Branch[],
  projects: Array<{ id: string; name: string }>,
  projectId?: string | null
): string {
  if (parsed.level === 'general') return 'Head Office / General';
  if (parsed.level === 'project') {
    return projects.find((p) => p.id === projectId)?.name || 'Project Venture';
  }
  const zName = parsed.zoneId ? zones.find((z) => z.id === parsed.zoneId)?.name : null;
  const rName = parsed.regionId ? regions.find((r) => r.id === parsed.regionId)?.name : null;
  const bName = parsed.branchId ? branches.find((b) => b.id === parsed.branchId)?.name : null;

  if (bName) {
    return [zName, rName, bName].filter(Boolean).join(' › ');
  }
  if (rName) {
    return [zName, `${rName} (Entire Region)`].filter(Boolean).join(' › ');
  }
  if (zName) {
    return `${zName} (Entire Zone)`;
  }
  return 'Territory Expense';
}
