export interface AgreementNumberConfig {
  prefix: string;
  separator: '-' | '/' | '';
  includeYear: boolean;
  yearFormat: 'YYYY' | 'YY';
  includeBranchCode: boolean;
  branchCodePosition: 'after_prefix' | 'before_seq';
  nextSequence: number;
  paddingDigits: number;
}

export const DEFAULT_AGREEMENT_NUMBER_CONFIG: AgreementNumberConfig = {
  prefix: 'NGZ',
  separator: '',
  includeYear: true,
  yearFormat: 'YY',
  includeBranchCode: false,
  branchCodePosition: 'after_prefix',
  nextSequence: 101,
  paddingDigits: 7,
};

export function formatAgreementNumber(
  config: AgreementNumberConfig,
  sequenceNumber: number,
  opts?: { date?: string; branchCode?: string | null }
): string {
  const sep = config.separator ?? '-';
  const prefix = (config.prefix || 'NGZ-AGR').trim();
  const dateStr = opts?.date || new Date().toISOString().slice(0, 10);
  const yearPart = config.includeYear
    ? config.yearFormat === 'YY'
      ? dateStr.slice(2, 4)
      : dateStr.slice(0, 4)
    : '';
  const brClean = (opts?.branchCode || '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  const brPart = config.includeBranchCode && brClean ? brClean : '';
  const padLen = Math.max(2, Math.min(8, Number(config.paddingDigits || 4)));
  const seqPart = String(Math.max(1, Math.floor(sequenceNumber))).padStart(padLen, '0');

  const tokens: string[] = [];
  if (prefix) tokens.push(prefix);
  if (brPart && config.branchCodePosition === 'after_prefix') tokens.push(brPart);
  if (yearPart) tokens.push(yearPart);
  if (brPart && config.branchCodePosition === 'before_seq') tokens.push(brPart);
  tokens.push(seqPart);

  return tokens.join(sep);
}

const ONES = [
  '',
  'One',
  'Two',
  'Three',
  'Four',
  'Five',
  'Six',
  'Seven',
  'Eight',
  'Nine',
  'Ten',
  'Eleven',
  'Twelve',
  'Thirteen',
  'Fourteen',
  'Fifteen',
  'Sixteen',
  'SevenTeen',
  'Eighteen',
  'Nineteen',
];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

function threeDigitsToWords(n: number): string {
  let out = '';
  const h = Math.floor(n / 100);
  const rem = n % 100;
  if (h > 0) out += `${ONES[h]} Hundred `;
  if (rem > 0) {
    if (rem < 20) out += `${ONES[rem] === 'SevenTeen' ? 'Seventeen' : ONES[rem]} `;
    else out += `${TENS[Math.floor(rem / 10)]}${rem % 10 ? ` ${ONES[rem % 10]}` : ''} `;
  }
  return out.trim();
}

export function numberToWordsLKR(amount: number): string {
  const safe = Math.max(0, Number(amount || 0));
  const whole = Math.floor(safe);
  const cents = Math.round((safe - whole) * 100);
  if (whole === 0 && cents === 0) return 'Zero Sri Lankan Rupees Only';

  const parts: string[] = [];
  const billions = Math.floor(whole / 1_000_000_000);
  const millions = Math.floor((whole % 1_000_000_000) / 1_000_000);
  const thousands = Math.floor((whole % 1_000_000) / 1000);
  const units = whole % 1000;

  if (billions) parts.push(`${threeDigitsToWords(billions)} Billion`);
  if (millions) parts.push(`${threeDigitsToWords(millions)} Million`);
  if (thousands) parts.push(`${threeDigitsToWords(thousands)} Thousand`);
  if (units) parts.push(threeDigitsToWords(units));

  const rupeeText = `${parts.join(' ') || 'Zero'} Sri Lankan Rupees`;
  if (cents > 0) {
    return `${rupeeText} and ${threeDigitsToWords(cents)} Cents Only`;
  }
  return `${rupeeText} Only`;
}

export interface AgreementCustomFields {
  agreementNo: string;
  planName: string;
  investorName: string;
  nameWithInitials: string;
  address: string;
  nicOrPassport: string;
  beneficiaryText: string;
  startDate: string;
  maturityDate: string;
  principalAmount: number;
  cultivationTermLabel: string;
  modeOfPayment: string;
  endValue: number;
  monthlyIncome: number;
  dueDayLabel: string;
  allocatedExtent: string;
  securityText: string;
  arbitrationDistrict?: string;
  executionTown: string;
}

export interface ProposalSmsPrefs {
  onCreate: boolean;
  onInitialPayment: boolean;
  onApproval: boolean;
  onPayouts: boolean;
}

export type ProposalSmsPrefValue = boolean | Partial<ProposalSmsPrefs>;

export const DEFAULT_PROPOSAL_SMS_PREFS: ProposalSmsPrefs = {
  onCreate: true,
  onInitialPayment: true,
  onApproval: true,
  onPayouts: true,
};

export function resolveProposalSmsPref(
  pref: ProposalSmsPrefValue | undefined,
  event: keyof ProposalSmsPrefs
): boolean {
  if (pref === undefined) return true;
  if (typeof pref === 'boolean') return pref;
  return pref[event] !== false;
}

export function formatNameWithInitials(fullName?: string | null): string {
  const parts = String(fullName || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length <= 1) return parts[0] || '';
  const last = parts[parts.length - 1];
  const initials = parts
    .slice(0, -1)
    .map((p) => `${p[0].toUpperCase()}.`)
    .join('');
  return `${initials} ${last}`;
}

export interface TerminationPolicyConfig {
  earlyTerminationAllowed: boolean;
  defaultPenaltyPct: number;
  deductBenefitsAlreadyPaid: boolean;
  deductCommissions: boolean;
  adminFeeLkr: number;
  clauseNote: string;
}

export const DEFAULT_TERMINATION_POLICY: TerminationPolicyConfig = {
  earlyTerminationAllowed: true,
  defaultPenaltyPct: 25,
  deductBenefitsAlreadyPaid: true,
  deductCommissions: false,
  adminFeeLkr: 5000,
  clauseNote:
    'Per Clause 6 of the Plantation Agreement, early cancellation before maturity attracts Company penalty & recovery of disbursed monthly harvest benefits.',
};

export interface TerminationSettlementRecord {
  proposalId: string;
  proposalNo: string;
  agreementNo: string;
  terminatedAt: string;
  terminatedBy: string;
  principalAmount: number;
  penaltyPct: number;
  penaltyAmount: number;
  benefitsAlreadyPaid: number;
  commissionsDeducted: number;
  adminFeeLkr: number;
  netRefundable: number;
  reason: string;
}

export function calculateEarlyTermination(params: {
  principalAmount: number;
  benefitsAlreadyPaid: number;
  commissionsTotal?: number;
  policy: TerminationPolicyConfig;
  overridePenaltyPct?: number;
  overrideAdminFee?: number;
}) {
  const principal = Math.max(0, Number(params.principalAmount || 0));
  const penaltyPct = Math.max(0, Math.min(100, params.overridePenaltyPct ?? params.policy.defaultPenaltyPct));
  const penaltyAmount = (principal * penaltyPct) / 100;
  const benefitsDeducted = params.policy.deductBenefitsAlreadyPaid
    ? Math.max(0, Number(params.benefitsAlreadyPaid || 0))
    : 0;
  const commissionsDeducted = params.policy.deductCommissions
    ? Math.max(0, Number(params.commissionsTotal || 0))
    : 0;
  const adminFee = Math.max(0, Number(params.overrideAdminFee ?? params.policy.adminFeeLkr ?? 0));
  const totalDeductions = penaltyAmount + benefitsDeducted + commissionsDeducted + adminFee;
  const netRefundable = Math.max(0, principal - totalDeductions);

  return {
    principal,
    penaltyPct,
    penaltyAmount,
    benefitsDeducted,
    commissionsDeducted,
    adminFee,
    totalDeductions,
    netRefundable,
  };
}

export type PaymentSettlementMethod = 'Cash' | 'Bank Transfer' | 'Cheque' | 'Other';
export type InvestmentPaymentKind = 'investment_capital' | 'capital_handover';

export interface InvestmentPaymentRecord {
  id: string;
  receiptNo: string;
  proposalId: string;
  agreementNo: string;
  amount: number;
  paymentMethod: PaymentSettlementMethod;
  referenceNo?: string | null;
  paidAt: string;
  receivedBy: string;
  receivedById: string;
  notes?: string | null;
  paymentKind: InvestmentPaymentKind;
}

export function summarizeProposalPayments(
  principalAmount: number,
  records: InvestmentPaymentRecord[] | undefined
) {
  const principal = Math.max(0, Number(principalAmount || 0));
  const list = records || [];
  const capitalPayments = list.filter((r) => r.paymentKind === 'investment_capital');
  const handoverPayments = list.filter((r) => r.paymentKind === 'capital_handover');
  const totalCapitalPaid = capitalPayments.reduce((s, r) => s + Number(r.amount || 0), 0);
  const totalHandedOver = handoverPayments.reduce((s, r) => s + Number(r.amount || 0), 0);
  const balanceDue = Math.max(0, principal - totalCapitalPaid);
  return {
    principal,
    capitalPayments,
    handoverPayments,
    totalCapitalPaid,
    totalHandedOver,
    balanceDue,
    isFullyPaid: balanceDue <= 0.01 && principal > 0,
  };
}
