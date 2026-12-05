import type { Investor, Proposal } from './types';

export function normalizeIdentityNo(value?: string | null): string {
  return (value || '').trim().replace(/[\s-]+/g, '').toUpperCase();
}

export function normalizePersonName(value?: string | null): string {
  return (value || '').trim().replace(/\s+/g, ' ').toLowerCase();
}

export function normalizePhoneDigits(value?: string | null): string {
  const digits = (value || '').replace(/\D+/g, '');
  if (digits.startsWith('94') && digits.length >= 11) {
    return digits.slice(2);
  }
  if (digits.startsWith('0') && digits.length >= 10) {
    return digits.slice(1);
  }
  return digits;
}

export function resolveProposalAgreementNo(
  proposal: Pick<Proposal, 'id' | 'proposal_no'>,
  agreementMap?: Record<string, string>
): string {
  const mapped = agreementMap?.[proposal.id];
  if (mapped && mapped.trim()) return mapped.trim();
  return `AGR-${proposal.proposal_no.replace(/^PROP-/, '')}`;
}

export interface DuplicateInvestorMatch {
  investor: Investor;
  reason: 'name_and_nic' | 'nic';
  message: string;
}

/**
 * Checks whether an existing investor matches the same Name & NIC or the same normalized NIC/ID.
 * Used across both standalone investor registration and inline proposal creation to prevent duplicates.
 */
export function findDuplicateInvestor(
  investors: Investor[],
  candidate: { fullName?: string | null; nicOrPassport?: string | null }
): DuplicateInvestorMatch | null {
  const targetNic = normalizeIdentityNo(candidate.nicOrPassport);
  const targetName = normalizePersonName(candidate.fullName);
  if (!targetNic) return null;

  const nicMatches = investors.filter((inv) => normalizeIdentityNo(inv.nic_or_passport) === targetNic);
  if (nicMatches.length === 0) return null;

  const exactBoth = targetName
    ? nicMatches.find((inv) => normalizePersonName(inv.full_name) === targetName)
    : undefined;

  if (exactBoth) {
    return {
      investor: exactBoth,
      reason: 'name_and_nic',
      message: `Investor already exists: ${exactBoth.full_name} (${exactBoth.investor_code}) with NIC/ID ${exactBoth.nic_or_passport}. Please select the existing investor instead of creating a duplicate.`,
    };
  }

  if (targetNic.length >= 5) {
    const firstNicMatch = nicMatches[0];
    return {
      investor: firstNicMatch,
      reason: 'nic',
      message: `NIC/ID ${firstNicMatch.nic_or_passport} is already registered to ${firstNicMatch.full_name} (${firstNicMatch.investor_code}). Please select the existing investor instead of creating a duplicate.`,
    };
  }

  return null;
}

export function matchesInvestorQuery(
  investor: Investor,
  rawQuery: string,
  opts?: { proposals?: Proposal[]; agreementMap?: Record<string, string> }
): boolean {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return true;

  const qCompact = q.replace(/[\s-]+/g, '');
  const qDigits = normalizePhoneDigits(q);

  if (
    investor.full_name.toLowerCase().includes(q) ||
    investor.nic_or_passport.toLowerCase().includes(q) ||
    normalizeIdentityNo(investor.nic_or_passport).toLowerCase().includes(qCompact) ||
    investor.investor_code.toLowerCase().includes(q) ||
    investor.phone.toLowerCase().includes(q) ||
    (investor.alt_phone || '').toLowerCase().includes(q) ||
    (investor.email || '').toLowerCase().includes(q) ||
    (investor.bank_account_no || '').toLowerCase().includes(q)
  ) {
    return true;
  }

  if (qDigits.length >= 4) {
    const p1 = normalizePhoneDigits(investor.phone);
    const p2 = normalizePhoneDigits(investor.alt_phone);
    if (p1.includes(qDigits) || (p2 && p2.includes(qDigits))) return true;
  }

  if (opts?.proposals) {
    const ownedProps = opts.proposals.filter((p) => p.investor_id === investor.id);
    for (const p of ownedProps) {
      const agrNo = resolveProposalAgreementNo(p, opts.agreementMap);
      const fallbackAgr = `AGR-${p.proposal_no.replace(/^PROP-/, '')}`;
      if (
        p.proposal_no.toLowerCase().includes(q) ||
        agrNo.toLowerCase().includes(q) ||
        fallbackAgr.toLowerCase().includes(q)
      ) {
        return true;
      }
    }
  }

  return false;
}

export function matchesProposalQuery(
  proposal: Proposal,
  rawQuery: string,
  opts?: { investor?: Investor; agreementMap?: Record<string, string>; planName?: string }
): boolean {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return true;

  const agrNo = resolveProposalAgreementNo(proposal, opts?.agreementMap);
  const fallbackAgr = `AGR-${proposal.proposal_no.replace(/^PROP-/, '')}`;

  if (
    proposal.proposal_no.toLowerCase().includes(q) ||
    agrNo.toLowerCase().includes(q) ||
    fallbackAgr.toLowerCase().includes(q) ||
    (opts?.planName || '').toLowerCase().includes(q)
  ) {
    return true;
  }

  if (opts?.investor) {
    return matchesInvestorQuery(opts.investor, rawQuery);
  }

  return false;
}
