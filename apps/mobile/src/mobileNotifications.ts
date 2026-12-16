import {
  DEFAULT_SMS_GATEWAY_CONFIG,
  MOBITEL_SMS_STATUS_CODES,
  buildAdminAlertSmsText,
  buildAdminReminderDigestSmsText,
  containsNonAscii,
  formatLKR,
  normalizeSriLankaPhone,
  parsePhoneList,
  renderSmsTemplate,
  type AdminSmsAlertEventType,
  type SmsGatewayConfig,
  type SmsTemplateId,
  type SmsTemplateVars,
  type SmsTriggerEvent,
} from '@novagreen/shared';
import { supabaseMobile } from './supabase';
import { getConfiguredPortalUrl } from './vaultStorage';

export type MobileEmailEventType =
  | 'proposal_submitted'
  | 'proposal_returned'
  | 'proposal_rejected'
  | 'proposal_terminated'
  | 'expense_submitted'
  | 'document_uploaded'
  | 'termination_requested'
  | 'stage_advanced';

interface EmailNotificationConfigRow {
  enabled?: boolean;
  brevoApiKey?: string;
  senderName?: string;
  senderEmail?: string;
  recipientEmails?: string[];
  notifyOnProposal?: boolean;
  notifyOnExpense?: boolean;
  notifyOnDocument?: boolean;
  notifyOnTermination?: boolean;
}

const DEFAULT_MOBILE_BREVO_API_KEY = (process.env.EXPO_PUBLIC_BREVO_API_KEY || '').trim();
const DEFAULT_SENDER_EMAIL = 'lunapos.novafresh@gmail.com';

async function postOptionalPortal(
  path: string,
  sessionToken: string | null | undefined,
  body: Record<string, unknown>
): Promise<boolean> {
  if (!sessionToken) return false;
  const base = await getConfiguredPortalUrl();
  if (!base) return false;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3000);
  try {
    const res = await fetch(`${base}${path}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${sessionToken}`,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export async function sendMobileDirectSms(params: {
  sessionToken?: string | null;
  triggerEvent: SmsTriggerEvent;
  templateId: SmsTemplateId;
  recipients: Array<{ phone: string; name?: string | null }>;
  vars?: SmsTemplateVars;
  customText?: string;
  messageType?: 0 | 1;
  triggeredBy: string;
  actorId?: string | null;
  actorRole?: string | null;
  entityId?: string | null;
  isAutoTrigger?: boolean;
}): Promise<void> {
  try {
    // Use optional portal if explicitly configured and reachable; otherwise send directly over HTTPS
    const handledByPortal = await postOptionalPortal('/api/sms/send', params.sessionToken, {
      triggerEvent: params.triggerEvent,
      templateId: params.templateId,
      recipients: params.recipients,
      vars: params.vars,
      customText: params.customText,
      messageType: params.messageType,
      entityId: params.entityId,
      isAutoTrigger: params.isAutoTrigger,
    });
    if (handledByPortal) return;

    const { data } = await supabaseMobile
      .from('system_settings')
      .select('value')
      .eq('key', 'sms_gateway_config')
      .maybeSingle();

    const saved = (data?.value || {}) as Partial<SmsGatewayConfig>;
    const config: SmsGatewayConfig = {
      ...DEFAULT_SMS_GATEWAY_CONFIG,
      ...saved,
      senderAlias: (saved.senderAlias || DEFAULT_SMS_GATEWAY_CONFIG.senderAlias || 'NovaGreen').slice(0, 11),
      forceNonPromotional:
        saved.forceNonPromotional ?? DEFAULT_SMS_GATEWAY_CONFIG.forceNonPromotional ?? true,
    };

    if (params.isAutoTrigger) {
      if (!config.enabled) return;
      if (params.triggerEvent === 'client_created' && !config.autoOnClientCreate) return;
      if (params.triggerEvent === 'investment_created' && !config.autoOnInvestmentCreate) return;
      if (params.triggerEvent === 'investment_approved' && !config.autoOnInvestmentApprove) return;
      if (params.triggerEvent === 'benefit_paid' && !config.autoOnBenefitPaid) return;
    }

    const normalizedMap = new Map<string, string>();
    for (const r of params.recipients) {
      const norm = normalizeSriLankaPhone(r.phone);
      if (norm) normalizedMap.set(norm, (r.name || norm).trim());
    }
    const phones = Array.from(normalizedMap.keys());
    const names = Array.from(normalizedMap.values());
    const messageText = renderSmsTemplate(params.templateId, params.vars, params.customText).trim();
    if (phones.length === 0 || !messageText) return;

    const msgType: 0 | 1 =
      config.forceNonPromotional !== false
        ? 0
        : params.messageType ??
          (params.triggerEvent === 'birthday_wish' || params.triggerEvent === 'custom_broadcast' ? 1 : 0);

    let status: 'sent' | 'failed' | 'unconfigured' = 'unconfigured';
    let gatewayCode: number | undefined;
    let gatewayMessage = 'Mobitel mSMS Enterprise credentials not yet configured in Settings > SMS Gateway.';

    if (config.username && config.password) {
      try {
        const useMultilang = containsNonAscii(messageText);
        const endpoint = useMultilang
          ? config.multilangApiUrl || DEFAULT_SMS_GATEWAY_CONFIG.multilangApiUrl
          : config.apiUrl || DEFAULT_SMS_GATEWAY_CONFIG.apiUrl;

        const res = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            username: config.username,
            password: config.password,
            from: (config.senderAlias || 'NovaGreen').slice(0, 11),
            to: phones.join(','),
            text: messageText,
            mesageType: msgType,
            messageType: msgType,
          }),
        });
        const rawText = (await res.text()).trim();
        const match = rawText.match(/\b(\d{3})\b/);
        gatewayCode = match ? Number(match[1]) : res.ok ? 200 : res.status;
        if (gatewayCode === 200) {
          status = 'sent';
          gatewayMessage = MOBITEL_SMS_STATUS_CODES[200];
        } else {
          status = 'failed';
          gatewayMessage = MOBITEL_SMS_STATUS_CODES[gatewayCode] || rawText || `Gateway HTTP ${res.status}`;
        }
      } catch (err) {
        status = 'failed';
        gatewayMessage = err instanceof Error ? err.message : 'Network error calling Mobitel mSMS API';
      }
    }

    await supabaseMobile.from('audit_logs').insert({
      actor_id: params.actorId || null,
      actor_name: params.triggeredBy,
      actor_role: params.actorRole || 'mobile',
      action:
        status === 'sent'
          ? 'SMS_SENT'
          : status === 'failed'
          ? 'SMS_FAILED'
          : 'SMS_QUEUED_UNCONFIGURED',
      entity_type: 'sms_gateway',
      entity_id: params.entityId || null,
      details: {
        triggerEvent: params.triggerEvent,
        templateId: params.templateId,
        recipients: phones,
        recipientNames: names,
        messageText,
        senderAlias: config.senderAlias,
        messageType: msgType,
        status,
        gatewayCode: gatewayCode ?? null,
        gatewayMessage,
        triggeredBy: params.triggeredBy,
        entityId: params.entityId || null,
      },
    });
  } catch {
    // Non-blocking background SMS dispatch
  }
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export async function sendMobileDirectEmail(params: {
  sessionToken?: string | null;
  eventType: MobileEmailEventType;
  title: string;
  submittedByName: string;
  submittedByRole?: string | null;
  referenceNo?: string | null;
  investorOrVendor?: string | null;
  amount?: number | string | null;
  documentName?: string | null;
  notes?: string | null;
  overrideRecipients?: string[];
  sendSms?: boolean;
}): Promise<void> {
  try {
    // Prefer configured portal if reachable (supports custom SMTP relay when available);
    // otherwise send directly over Brevo HTTPS REST API from mobile!
    if (!params.overrideRecipients?.length) {
      const handledByPortal = await postOptionalPortal(
        '/api/notifications/approval-email',
        params.sessionToken,
        {
          eventType: params.eventType,
          title: params.title,
          referenceNo: params.referenceNo,
          investorOrVendor: params.investorOrVendor,
          amount: params.amount,
          documentName: params.documentName,
          notes: params.notes,
          sendSms: params.sendSms,
        }
      );
      if (handledByPortal) return;

      const smsMap: Partial<Record<MobileEmailEventType, AdminSmsAlertEventType>> = {
        proposal_submitted: 'proposal_submitted',
        stage_advanced: 'stage_advanced',
        expense_submitted: 'expense_submitted',
        document_uploaded: 'document_uploaded',
        termination_requested: 'termination_requested',
      };
      const smsEv = params.sendSms !== false ? smsMap[params.eventType] : undefined;
      if (smsEv) {
        void sendMobileAdminSmsAlert({
          eventType: smsEv,
          referenceNo: params.referenceNo,
          investorOrVendor: params.investorOrVendor || params.title,
          amount: params.amount,
          submittedByName: params.submittedByName,
          notes: params.notes,
        });
      }
    }

    const { data } = await supabaseMobile
      .from('system_settings')
      .select('value')
      .eq('key', 'email_notification_config')
      .maybeSingle();

    const cfg = (data?.value || {}) as EmailNotificationConfigRow;
    if (cfg.enabled === false) return;
    if (params.eventType === 'proposal_submitted' && cfg.notifyOnProposal === false) return;
    if (params.eventType === 'expense_submitted' && cfg.notifyOnExpense === false) return;
    if (params.eventType === 'document_uploaded' && cfg.notifyOnDocument === false) return;
    if (params.eventType === 'termination_requested' && cfg.notifyOnTermination === false) return;

    const brevoApiKey = (cfg.brevoApiKey || '').trim() || DEFAULT_MOBILE_BREVO_API_KEY;
    if (!brevoApiKey) return;

    const normalizeList = (list?: string[]) =>
      Array.from(
        new Set(
          (list || [])
            .map((e) => String(e || '').trim().toLowerCase())
            .filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e))
        )
      );

    let recipients = normalizeList(params.overrideRecipients);
    if (recipients.length === 0) recipients = normalizeList(cfg.recipientEmails);
    if (recipients.length === 0) {
      const { data: admins } = await supabaseMobile
        .from('user_profiles')
        .select('email')
        .eq('role', 'super_admin')
        .eq('is_active', true);
      recipients = normalizeList((admins || []).map((a) => a.email));
    }
    if (recipients.length === 0) return;

    const badgeMap: Record<MobileEmailEventType, string> = {
      proposal_submitted: 'PROPOSAL APPROVAL NEEDED',
      proposal_returned: 'ACTION REQUIRED: PROPOSAL RETURNED FOR RE-DO',
      proposal_rejected: 'PROPOSAL REJECTED',
      proposal_terminated: 'AGREEMENT TERMINATED / REFUND PROCESSED',
      stage_advanced: 'WORKFLOW STAGE READY FOR APPROVAL',
      expense_submitted: 'EXPENSE VOUCHER APPROVAL NEEDED',
      document_uploaded: 'NEW DOCUMENT / KYC RECORD SUBMITTED',
      termination_requested: 'AGREEMENT TERMINATION REQUEST',
    };

    const badge = badgeMap[params.eventType] || 'WORKFLOW NOTIFICATION';
    const subject = `[Nova Green Zest] ${badge}: ${params.title}${params.referenceNo ? ` (${params.referenceNo})` : ''}`;
    const isBdoOutcome =
      params.eventType === 'proposal_returned' ||
      params.eventType === 'proposal_rejected' ||
      params.eventType === 'proposal_terminated';

    const rows: Array<[string, string]> = [
      ['Action Type', badge],
      ['Item / Title', params.title],
      ['Reference No', params.referenceNo || '—'],
      [
        isBdoOutcome ? 'Reviewed By' : 'Submitted By',
        `${params.submittedByName}${params.submittedByRole ? ` (${params.submittedByRole.replace(/_/g, ' ').toUpperCase()})` : ''}`,
      ],
      ['Investor / Payee', params.investorOrVendor || '—'],
      ['Amount (LKR)', params.amount !== undefined && params.amount !== null ? formatLKR(params.amount) : '—'],
      ['Attached File', params.documentName || '—'],
      ['Remarks / Notes', params.notes || 'Pending Review'],
      ['Timestamp', new Date().toLocaleString('en-LK', { timeZone: 'Asia/Colombo' })],
    ];

    const htmlRows = rows
      .map(
        ([k, v]) =>
          `<tr><td style="padding:8px 12px;border-bottom:1px solid #E2E8F0;font-weight:700;color:#0D4A1F;width:160px;font-size:12px;">${escapeHtml(k)}</td><td style="padding:8px 12px;border-bottom:1px solid #E2E8F0;color:#1F2937;font-size:12.5px;">${escapeHtml(v)}</td></tr>`
      )
      .join('');

    const senderEmail =
      cfg.senderEmail && !cfg.senderEmail.toLowerCase().endsWith('@smtp-brevo.com')
        ? cfg.senderEmail.trim()
        : DEFAULT_SENDER_EMAIL;

    await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        accept: 'application/json',
        'api-key': brevoApiKey,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        sender: { name: (cfg.senderName || 'Nova Green Zest').trim(), email: senderEmail },
        to: recipients.map((email) => ({ email })),
        subject,
        htmlContent: `<!doctype html><html><body style="margin:0;padding:20px;background:#F8FAFC;font-family:Segoe UI,Arial,sans-serif;"><div style="max-width:620px;margin:0 auto;background:#FFFFFF;border-radius:16px;overflow:hidden;border:1px solid #E2E8F0;"><div style="background:#0D4A1F;padding:20px 24px;border-bottom:4px solid #C4E344;"><div style="display:inline-block;background:#C4E344;color:#0D4A1F;font-weight:800;font-size:11px;padding:4px 10px;border-radius:999px;">${escapeHtml(badge)}</div><h2 style="margin:10px 0 4px;color:#FFFFFF;font-size:18px;">Nova Green Zest (Pvt) Ltd</h2></div><div style="padding:20px 24px;"><table style="width:100%;border-collapse:collapse;background:#F8FAFC;border:1px solid #E2E8F0;">${htmlRows}</table></div></div></body></html>`,
        textContent: [`NOVA GREEN ZEST — ${badge}`, ...rows.map(([k, v]) => `${k}: ${v}`)].join('\n'),
      }),
    });
  } catch {
    // Non-blocking background email dispatch
  }
}

export async function sendMobileAdminSmsAlert(params: {
  eventType: AdminSmsAlertEventType;
  referenceNo?: string | null;
  investorOrVendor?: string | null;
  amount?: number | string | null;
  submittedByName?: string | null;
  notes?: string | null;
  entityId?: string | null;
  customTextOverride?: string;
}): Promise<{ ok: boolean; recipients: string[]; message: string }> {
  try {
    const { data } = await supabaseMobile
      .from('system_settings')
      .select('value')
      .eq('key', 'sms_gateway_config')
      .maybeSingle();

    const saved = (data?.value || {}) as Partial<SmsGatewayConfig>;
    if (saved.enabled === false) {
      return { ok: false, recipients: [], message: 'SMS Gateway disabled in Settings.' };
    }
    if (params.eventType === 'proposal_approved' && saved.autoAdminOnApproved === false) {
      return { ok: false, recipients: [], message: 'Admin approval confirmation SMS disabled.' };
    }
    if (
      params.eventType !== 'proposal_approved' &&
      params.eventType !== 'reminder_digest' &&
      params.eventType !== 'test' &&
      saved.autoAdminOnApprovalNeeded === false
    ) {
      return { ok: false, recipients: [], message: 'Admin approval alert SMS disabled.' };
    }

    const phones = parsePhoneList(Array.isArray(saved.adminAlertPhones) ? saved.adminAlertPhones.join(',') : '');
    if (phones.length === 0 || !saved.username || !saved.password) {
      return {
        ok: false,
        recipients: [],
        message: phones.length === 0 ? 'No Admin SMS phone numbers configured.' : 'Mobitel credentials missing.',
      };
    }

    const msgText =
      params.customTextOverride ||
      buildAdminAlertSmsText({
        eventType: params.eventType,
        referenceNo: params.referenceNo,
        investorOrVendor: params.investorOrVendor,
        amount: params.amount,
        submittedByName: params.submittedByName,
        notes: params.notes,
      });

    const endpoint = containsNonAscii(msgText)
      ? saved.multilangApiUrl || DEFAULT_SMS_GATEWAY_CONFIG.multilangApiUrl
      : saved.apiUrl || DEFAULT_SMS_GATEWAY_CONFIG.apiUrl;

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: saved.username,
        password: saved.password,
        from: (saved.senderAlias || DEFAULT_SMS_GATEWAY_CONFIG.senderAlias || 'NovaGreen').slice(0, 11),
        to: phones.join(','),
        text: msgText,
        mesageType: 0,
        messageType: 0,
      }),
    });
    const rawText = (await res.text()).trim();
    const match = rawText.match(/\b(\d{3})\b/);
    const code = match ? Number(match[1]) : res.ok ? 200 : res.status;
    const ok = code === 200;

    await supabaseMobile.from('audit_logs').insert({
      actor_name: params.submittedByName || 'Mobile System',
      actor_role: 'mobile',
      action: ok ? 'SMS_SENT' : 'SMS_FAILED',
      entity_type: 'sms_gateway',
      entity_id: params.entityId || null,
      details: {
        triggerEvent: params.eventType === 'reminder_digest' ? 'admin_reminder' : 'admin_approval_alert',
        templateId: 'custom',
        recipients: phones,
        recipientNames: phones.map((_, i) => `Admin #${i + 1}`),
        messageText: msgText,
        senderAlias: (saved.senderAlias || 'NovaGreen').slice(0, 11),
        messageType: 0,
        status: ok ? 'sent' : 'failed',
        gatewayCode: code,
        gatewayMessage: MOBITEL_SMS_STATUS_CODES[code] || rawText,
        triggeredBy: params.submittedByName || 'Mobile App',
      },
    });

    return {
      ok,
      recipients: phones,
      message: ok ? `Sent to ${phones.join(', ')}` : MOBITEL_SMS_STATUS_CODES[code] || rawText,
    };
  } catch (err) {
    return { ok: false, recipients: [], message: err instanceof Error ? err.message : 'SMS send failed' };
  }
}

export async function sendMobileAdminReminderDigestSms(params: {
  sessionToken?: string | null;
  triggeredBy?: string;
}): Promise<{ ok: boolean; recipients: string[]; message: string }> {
  const handled = await postOptionalPortal('/api/sms/reminders', params.sessionToken, { mode: 'digest' });
  if (handled) {
    return { ok: true, recipients: ['Configured Admin Numbers'], message: 'Reminder SMS dispatched via server.' };
  }

  const nowMs = Date.now();
  const slDateFormatter = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Colombo' });
  const todayColombo = slDateFormatter.format(new Date(nowMs));
  const plus7Colombo = slDateFormatter.format(new Date(nowMs + 7 * 86400000));

  const [{ data: pendingProps }, { data: pendingExps }, { data: unpaidPayouts }] = await Promise.all([
    supabaseMobile
      .from('proposals')
      .select('id')
      .in('status', ['pending_admin', 'pending_branch', 'pending_region', 'pending_zone']),
    supabaseMobile.from('expenses').select('id').eq('status', 'pending'),
    supabaseMobile.from('investor_payouts').select('id, due_date, amount, status').neq('status', 'paid'),
  ]);

  const overdue = (unpaidPayouts || []).filter((p) => String(p.due_date || '') < todayColombo);
  const dueSoon = (unpaidPayouts || []).filter((p) => {
    const d = String(p.due_date || '');
    return d >= todayColombo && d <= plus7Colombo;
  });

  const digestText = buildAdminReminderDigestSmsText({
    pendingProposals: (pendingProps || []).length,
    pendingExpenses: (pendingExps || []).length,
    overduePayouts: overdue.length,
    overdueAmount: overdue.reduce((s, p) => s + Number(p.amount || 0), 0),
    dueSoonPayouts: dueSoon.length,
    dueSoonAmount: dueSoon.reduce((s, p) => s + Number(p.amount || 0), 0),
  });

  return sendMobileAdminSmsAlert({
    eventType: 'reminder_digest',
    submittedByName: params.triggeredBy || 'Mobile Admin',
    customTextOverride: digestText,
  });
}
