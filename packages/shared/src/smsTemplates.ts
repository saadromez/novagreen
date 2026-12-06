export type SmsTemplateId =
  | 'customer_benefit'
  | 'investment_receipt'
  | 'investment_approved'
  | 'client_welcome'
  | 'customer_birthday'
  | 'staff_birthday'
  | 'thero_birthday'
  | 'custom';

export type SmsTriggerEvent =
  | 'benefit_paid'
  | 'investment_created'
  | 'investment_approved'
  | 'client_created'
  | 'birthday_wish'
  | 'custom_broadcast'
  | 'gateway_test';

export interface SmsGatewayConfig {
  enabled: boolean;
  username: string;
  password: string;
  senderAlias: string; // Max 11 alphanumeric chars for Mobitel mSMS Enterprise
  apiUrl: string;
  multilangApiUrl: string;
  autoOnClientCreate: boolean;
  autoOnInvestmentCreate: boolean;
  autoOnInvestmentApprove: boolean;
  autoOnBenefitPaid: boolean;
  purchasedCredits?: number;
  creditResetAt?: string;
}

export const DEFAULT_SMS_GATEWAY_CONFIG: SmsGatewayConfig = {
  enabled: true,
  username: '',
  password: '',
  senderAlias: 'NovaGreen',
  apiUrl: 'https://msmsenterpriseapi.mobitel.lk/mSMSEnterpriseAPI/esmsproxyURL.php',
  multilangApiUrl: 'https://msmsenterpriseapi.mobitel.lk/mSMSEnterpriseAPI/esmsproxyMultilang.php',
  autoOnClientCreate: true,
  autoOnInvestmentCreate: true,
  autoOnInvestmentApprove: true,
  autoOnBenefitPaid: true,
};

export interface SmsTemplateDefinition {
  id: SmsTemplateId;
  label: string;
  category: 'transactional' | 'birthday' | 'custom';
  messageType: 0 | 1; // 0 = Non-Promotional, 1 = Promotional
  description: string;
  body: string;
}

export const OFFICIAL_NGZ_SMS_TEMPLATES: SmsTemplateDefinition[] = [
  {
    id: 'customer_benefit',
    label: 'Customer Benefit Payout',
    category: 'transactional',
    messageType: 0,
    description: 'Mandatory alert when a monthly harvest income benefit / payout is credited.',
    body:
      'Dear valued customer your monthly average harvest income benefit of Rs.{amount} has been credited to your account {accountMasked}\nThankyou !\n\nNova Green Zest (Pvt) Ltd.\nHotmail : info@novagreenzest.com',
  },
  {
    id: 'investment_receipt',
    label: 'Investment Payment / Proposal Receipt',
    category: 'transactional',
    messageType: 0,
    description: 'Mandatory confirmation when an investment or cultivation proposal payment is created.',
    body:
      '{salutation},\nWe have received your payment of Rs.{amount} for {planName}. Thank you for your valuable payment.\nIf you need any further assistance, please contact us.\n\nBest regards,\nNova Green Zest (Pvt) Ltd\nHotmail : info@novagreenzest.com',
  },
  {
    id: 'investment_approved',
    label: 'Investment Final Approval Notice',
    category: 'transactional',
    messageType: 0,
    description: 'Mandatory notice when Head Office approves an investment certificate.',
    body:
      '{salutation},\nYour investment ({proposalNo}) of Rs.{amount} under {planName} has been officially approved and activated. Thank you for partnering with us.\n\nBest regards,\nNova Green Zest (Pvt) Ltd\nHotmail : info@novagreenzest.com',
  },
  {
    id: 'client_welcome',
    label: 'Client / Investor Registration Welcome',
    category: 'transactional',
    messageType: 0,
    description: 'Mandatory welcome SMS when a new customer/investor profile is registered.',
    body:
      'Dear {fullName},\nWelcome to Nova Green Zest (Pvt) Ltd. Your investor registration ({investorCode}) has been recorded.\nFor inquiries contact +94 452289814 or info@novagreenzest.com.\n\nNova Green Zest (Pvt) Ltd.',
  },
  {
    id: 'customer_birthday',
    label: 'Customer Birthday Wish',
    category: 'birthday',
    messageType: 1,
    description: 'Official Nova Green Zest customer birthday greeting.',
    body:
      'Happy Birthday !\n\nWishing you a wonderful birthday filled with happiness and success.Thankyou for being a valued customer.\n\nBest wishes\n\nNova Green Zest (Pvt) Ltd.',
  },
  {
    id: 'staff_birthday',
    label: 'Staff Birthday Wish',
    category: 'birthday',
    messageType: 1,
    description: 'Official personalized staff birthday greeting.',
    body:
      'Happy Birthday Dear {fullName}\n\nOur entire team wishes you a wonderful birthday celebration. May your special day be filled with happiness, and may the year ahead bring you success, good health, and many joyful moments.\n\nBest Wishes,\n\nNova Green Zest (Pvt) Ltd.',
  },
  {
    id: 'thero_birthday',
    label: 'Venerable Thero Birthday Wish',
    category: 'birthday',
    messageType: 1,
    description: 'Respectful birthday greeting for Venerable Buddhist Clergy investors/well-wishers.',
    body:
      'Happy Birthday Venerable {fullName} !\n\nMay you enjoy good health, long life, and continue to guide us on the path of Dhamma.\n\nNova Green Zest (Pvt) Ltd.',
  },
  {
    id: 'custom',
    label: 'Custom SMS Message',
    category: 'custom',
    messageType: 1,
    description: 'Write any custom announcement or personalized message.',
    body: '',
  },
];

export const MOBITEL_SMS_STATUS_CODES: Record<number, string> = {
  200: 'Message received OK (Delivered to Mobitel Gateway)',
  151: 'Invalid session',
  152: 'Session is still in use for previous request',
  155: 'Service halted',
  156: 'Other network messaging disabled',
  157: 'IDD messages disabled',
  159: 'Failed credit check (Insufficient SMS balance)',
  160: 'No message found',
  161: 'Message exceeding 160 characters (Use concise text or MultiLang)',
  162: 'Invalid message type found',
  164: 'Invalid group',
  165: 'No recipients found',
  166: 'Recipient list exceeding allowed limit',
  167: 'Invalid long number',
  168: 'Invalid short code',
  169: 'Invalid sender alias (Must be <= 11 chars registered on Mobitel)',
  170: 'Blacklisted numbers in recipient list',
  171: 'Non-whitelisted numbers in recipient list',
};

export interface SmsTemplateVars {
  fullName?: string;
  salutation?: string;
  amount?: number | string;
  accountNo?: string | null;
  accountMasked?: string;
  planName?: string;
  proposalNo?: string;
  investorCode?: string;
}

export function maskBankAccountNo(accountNo?: string | null): string {
  const clean = String(accountNo || '').replace(/\s+/g, '').trim();
  if (!clean) return 'xxxxxx000';
  if (clean.length <= 3) return `xxxxxx${clean}`;
  return `xxxxxx${clean.slice(-3)}`;
}

export function formatSmsAmount(amount?: number | string): string {
  const num = Number(amount || 0);
  if (!Number.isFinite(num)) return '0.00';
  return num.toFixed(2);
}

export function detectTheroName(fullName?: string | null): boolean {
  if (!fullName) return false;
  return /\b(thero|himi|ven\.?|venerable|bhikkhu|maha\s*thero|nayaka)\b/i.test(fullName);
}

export function renderSmsTemplate(
  templateId: SmsTemplateId,
  vars: SmsTemplateVars = {},
  customText?: string
): string {
  const tpl = OFFICIAL_NGZ_SMS_TEMPLATES.find((t) => t.id === templateId);
  const raw = customText !== undefined && templateId === 'custom' ? customText : tpl?.body || customText || '';

  const fullName = (vars.fullName || 'Valued Customer').trim();
  const salutation =
    vars.salutation ||
    (detectTheroName(fullName) ? `Venerable ${fullName}` : fullName ? `Mr./Ms. ${fullName}` : 'Mr.');

  return raw
    .replace(/\{fullName\}/g, fullName)
    .replace(/\{salutation\}/g, salutation)
    .replace(/\{amount\}/g, formatSmsAmount(vars.amount))
    .replace(/\{accountMasked\}/g, vars.accountMasked || maskBankAccountNo(vars.accountNo))
    .replace(/\{planName\}/g, vars.planName || 'Short term crop cultivation')
    .replace(/\{proposalNo\}/g, vars.proposalNo || '')
    .replace(/\{investorCode\}/g, vars.investorCode || '');
}

/**
 * Normalizes Sri Lankan mobile numbers to local 10-digit '07XXXXXXXX' format
 * expected by Mobitel mSMS Enterprise Gateway, preserving international numbers if prefixed with '+'.
 */
export function normalizeSriLankaPhone(input?: string | null): string | null {
  if (!input) return null;
  const trimmed = input.trim();
  if (!trimmed) return null;
  const digits = trimmed.replace(/[^\d]/g, '');
  if (!digits) return null;

  if (digits.length === 9 && digits.startsWith('7')) {
    return `0${digits}`;
  }
  if (digits.length === 10 && digits.startsWith('0')) {
    return digits;
  }
  if (digits.length === 11 && digits.startsWith('94')) {
    return `0${digits.slice(2)}`;
  }
  if (digits.length >= 10) {
    return digits;
  }
  return null;
}

export function parsePhoneList(raw: string): string[] {
  const parts = raw
    .split(/[\s,;|\n\r]+/)
    .map((p) => normalizeSriLankaPhone(p))
    .filter((p): p is string => Boolean(p));
  return Array.from(new Set(parts));
}

export function containsNonAscii(text: string): boolean {
  return /[^\x00-\x7F]/.test(text);
}

export interface SmsDispatchResult {
  ok: boolean;
  status: 'sent' | 'failed' | 'unconfigured';
  gatewayCode?: number;
  gatewayMessage: string;
  recipients: string[];
  renderedMessage: string;
  logId?: string;
}

export interface SmsLogRecord {
  id: string;
  createdAt: string;
  triggerEvent: SmsTriggerEvent;
  templateId: SmsTemplateId;
  recipients: string[];
  recipientNames: string[];
  messageText: string;
  senderAlias: string;
  messageType: 0 | 1;
  status: 'sent' | 'failed' | 'unconfigured';
  gatewayCode?: number;
  gatewayMessage: string;
  triggeredBy: string;
  entityId?: string | null;
}
