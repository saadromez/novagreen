import type { SupabaseClient } from '@supabase/supabase-js';
import {
  DEFAULT_SMS_GATEWAY_CONFIG,
  MOBITEL_SMS_STATUS_CODES,
  buildAdminAlertSmsText,
  buildAdminReminderDigestSmsText,
  containsNonAscii,
  normalizeSriLankaPhone,
  parsePhoneList,
  renderSmsTemplate,
  type AdminSmsAlertEventType,
  type SmsDispatchResult,
  type SmsGatewayConfig,
  type SmsLogRecord,
  type SmsTemplateId,
  type SmsTemplateVars,
  type SmsTriggerEvent,
} from '@novagreen/shared';

export async function loadSmsGatewayConfig(supabaseAdmin: SupabaseClient): Promise<SmsGatewayConfig> {
  const { data } = await supabaseAdmin
    .from('system_settings')
    .select('value')
    .eq('key', 'sms_gateway_config')
    .maybeSingle();

  const saved = (data?.value || {}) as Partial<SmsGatewayConfig>;
  return {
    ...DEFAULT_SMS_GATEWAY_CONFIG,
    ...saved,
    username: saved.username || process.env.MOBITEL_SMS_USERNAME || '',
    password: saved.password || process.env.MOBITEL_SMS_PASSWORD || '',
    senderAlias: (saved.senderAlias || process.env.MOBITEL_SMS_ALIAS || 'NovaGreen').slice(0, 11),
    adminAlertPhones: parsePhoneList(
      Array.isArray(saved.adminAlertPhones) ? saved.adminAlertPhones.join(',') : ''
    ),
    autoAdminOnApprovalNeeded: saved.autoAdminOnApprovalNeeded ?? DEFAULT_SMS_GATEWAY_CONFIG.autoAdminOnApprovalNeeded ?? true,
    autoAdminOnApproved: saved.autoAdminOnApproved ?? DEFAULT_SMS_GATEWAY_CONFIG.autoAdminOnApproved ?? true,
    autoAdminOnReminders: saved.autoAdminOnReminders ?? DEFAULT_SMS_GATEWAY_CONFIG.autoAdminOnReminders ?? true,
    forceNonPromotional: saved.forceNonPromotional ?? DEFAULT_SMS_GATEWAY_CONFIG.forceNonPromotional ?? true,
  };
}

export async function sendAndLogSms(params: {
  supabaseAdmin: SupabaseClient;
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
}): Promise<SmsDispatchResult> {
  const config = await loadSmsGatewayConfig(params.supabaseAdmin);

  // Check trigger toggles when fired automatically by business actions
  if (params.isAutoTrigger) {
    if (!config.enabled) {
      return {
        ok: false,
        status: 'unconfigured',
        gatewayMessage: 'SMS Gateway auto-dispatch is disabled in Settings.',
        recipients: [],
        renderedMessage: '',
      };
    }
    if (params.triggerEvent === 'client_created' && !config.autoOnClientCreate) {
      return { ok: false, status: 'unconfigured', gatewayMessage: 'Client creation SMS toggle disabled.', recipients: [], renderedMessage: '' };
    }
    if (params.triggerEvent === 'investment_created' && !config.autoOnInvestmentCreate) {
      return { ok: false, status: 'unconfigured', gatewayMessage: 'Investment creation SMS toggle disabled.', recipients: [], renderedMessage: '' };
    }
    if (params.triggerEvent === 'investment_approved' && !config.autoOnInvestmentApprove) {
      return { ok: false, status: 'unconfigured', gatewayMessage: 'Investment approval SMS toggle disabled.', recipients: [], renderedMessage: '' };
    }
    if (params.triggerEvent === 'benefit_paid' && !config.autoOnBenefitPaid) {
      return { ok: false, status: 'unconfigured', gatewayMessage: 'Benefit payout SMS toggle disabled.', recipients: [], renderedMessage: '' };
    }
  }

  const normalizedMap = new Map<string, string>();
  for (const r of params.recipients) {
    const norm = normalizeSriLankaPhone(r.phone);
    if (norm) {
      normalizedMap.set(norm, (r.name || norm).trim());
    }
  }

  const phones = Array.from(normalizedMap.keys());
  const names = Array.from(normalizedMap.values());
  const messageText = renderSmsTemplate(params.templateId, params.vars, params.customText).trim();
  const msgType: 0 | 1 =
    config.forceNonPromotional !== false
      ? 0
      : params.messageType ?? (params.triggerEvent === 'birthday_wish' || params.triggerEvent === 'custom_broadcast' ? 1 : 0);

  if (phones.length === 0) {
    return {
      ok: false,
      status: 'failed',
      gatewayCode: 165,
      gatewayMessage: MOBITEL_SMS_STATUS_CODES[165],
      recipients: [],
      renderedMessage: messageText,
    };
  }

  if (!messageText) {
    return {
      ok: false,
      status: 'failed',
      gatewayCode: 160,
      gatewayMessage: MOBITEL_SMS_STATUS_CODES[160],
      recipients: phones,
      renderedMessage: '',
    };
  }

  let status: 'sent' | 'failed' | 'unconfigured' = 'unconfigured';
  let gatewayCode: number | undefined;
  let gatewayMessage = 'Mobitel mSMS Enterprise credentials not yet configured in Settings > SMS Gateway.';

  if (config.username && config.password) {
    try {
      const useMultilang = containsNonAscii(messageText);
      const endpoint = useMultilang
        ? config.multilangApiUrl || DEFAULT_SMS_GATEWAY_CONFIG.multilangApiUrl
        : config.apiUrl || DEFAULT_SMS_GATEWAY_CONFIG.apiUrl;

      const payload = {
        username: config.username,
        password: config.password,
        from: (config.senderAlias || 'NovaGreen').slice(0, 11),
        to: phones.join(','),
        text: messageText,
        mesageType: msgType, // Official Mobitel PDF JSON field name
        messageType: msgType,
      };

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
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
      gatewayMessage = err instanceof Error ? err.message : 'Network error calling Mobitel mSMS Enterprise API';
    }
  }

  const logPayload = {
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
  };

  let logId: string | undefined;
  try {
    const { data: logRow } = await params.supabaseAdmin
      .from('audit_logs')
      .insert({
        actor_id: params.actorId || null,
        actor_name: params.triggeredBy,
        actor_role: params.actorRole || 'system',
        action:
          status === 'sent'
            ? 'SMS_SENT'
            : status === 'failed'
            ? 'SMS_FAILED'
            : 'SMS_QUEUED_UNCONFIGURED',
        entity_type: 'sms_gateway',
        entity_id: params.entityId || null,
        details: logPayload,
      })
      .select('id')
      .single();
    logId = logRow?.id;
  } catch {
    // Non-blocking audit logging
  }

  return {
    ok: status === 'sent',
    status,
    gatewayCode,
    gatewayMessage,
    recipients: phones,
    renderedMessage: messageText,
    logId,
  };
}

export async function fetchSmsHistory(
  supabaseAdmin: SupabaseClient,
  limit = 250
): Promise<SmsLogRecord[]> {
  const { data } = await supabaseAdmin
    .from('audit_logs')
    .select('id, actor_name, entity_id, details, created_at')
    .eq('entity_type', 'sms_gateway')
    .order('created_at', { ascending: false })
    .limit(limit);

  if (!data) return [];

  return data.map((row) => {
    const d = (row.details || {}) as Record<string, unknown>;
    return {
      id: row.id,
      createdAt: row.created_at,
      triggerEvent: (d.triggerEvent as SmsTriggerEvent) || 'custom_broadcast',
      templateId: (d.templateId as SmsTemplateId) || 'custom',
      recipients: Array.isArray(d.recipients) ? (d.recipients as string[]) : [],
      recipientNames: Array.isArray(d.recipientNames) ? (d.recipientNames as string[]) : [],
      messageText: String(d.messageText || ''),
      senderAlias: String(d.senderAlias || 'NovaGreen'),
      messageType: d.messageType === 0 ? 0 : 1,
      status:
        d.status === 'sent'
          ? 'sent'
          : d.status === 'failed'
          ? 'failed'
          : 'unconfigured',
      gatewayCode: typeof d.gatewayCode === 'number' ? d.gatewayCode : undefined,
      gatewayMessage: String(d.gatewayMessage || ''),
      triggeredBy: String(d.triggeredBy || row.actor_name || 'System'),
      entityId: row.entity_id,
    };
  });
}

export async function sendAdminSmsAlert(params: {
  supabaseAdmin: SupabaseClient;
  eventType: AdminSmsAlertEventType;
  referenceNo?: string | null;
  investorOrVendor?: string | null;
  amount?: number | string | null;
  submittedByName?: string | null;
  notes?: string | null;
  actorId?: string | null;
  actorRole?: string | null;
  entityId?: string | null;
  overridePhones?: string[];
  forceSend?: boolean;
}): Promise<SmsDispatchResult & { skippedReason?: string }> {
  const cfg = await loadSmsGatewayConfig(params.supabaseAdmin);

  if (!params.forceSend) {
    if (!cfg.enabled) {
      return {
        ok: false,
        status: 'unconfigured',
        gatewayMessage: 'Mobitel SMS Gateway is disabled in Settings.',
        skippedReason: 'SMS Gateway is disabled.',
        recipients: [],
        renderedMessage: '',
      };
    }
    if (params.eventType === 'proposal_approved' && cfg.autoAdminOnApproved === false) {
      return {
        ok: false,
        status: 'unconfigured',
        gatewayMessage: 'Admin approval confirmation SMS toggle is disabled.',
        skippedReason: 'Admin final approval SMS toggle is disabled.',
        recipients: [],
        renderedMessage: '',
      };
    }
    if (
      params.eventType !== 'proposal_approved' &&
      params.eventType !== 'reminder_digest' &&
      params.eventType !== 'test' &&
      cfg.autoAdminOnApprovalNeeded === false
    ) {
      return {
        ok: false,
        status: 'unconfigured',
        gatewayMessage: 'Admin approval alert SMS toggle is disabled.',
        skippedReason: 'Admin approval alert SMS toggle is disabled.',
        recipients: [],
        renderedMessage: '',
      };
    }
    if (params.eventType === 'reminder_digest' && cfg.autoAdminOnReminders === false) {
      return {
        ok: false,
        status: 'unconfigured',
        gatewayMessage: 'Admin reminder SMS toggle is disabled.',
        skippedReason: 'Admin reminder SMS toggle is disabled.',
        recipients: [],
        renderedMessage: '',
      };
    }
  }

  const targetPhones = parsePhoneList(
    (params.overridePhones && params.overridePhones.length > 0
      ? params.overridePhones
      : cfg.adminAlertPhones || []
    ).join(',')
  );

  if (targetPhones.length === 0) {
    return {
      ok: false,
      status: 'unconfigured',
      gatewayMessage: 'No Admin alert phone numbers configured in Settings > Admin Alerts.',
      skippedReason: 'No Admin alert phone numbers configured in Settings.',
      recipients: [],
      renderedMessage: '',
    };
  }

  const customText = buildAdminAlertSmsText({
    eventType: params.eventType,
    referenceNo: params.referenceNo,
    investorOrVendor: params.investorOrVendor,
    amount: params.amount,
    submittedByName: params.submittedByName,
    notes: params.notes,
  });

  return sendAndLogSms({
    supabaseAdmin: params.supabaseAdmin,
    triggerEvent: params.eventType === 'reminder_digest' ? 'admin_reminder' : 'admin_approval_alert',
    templateId: 'custom',
    recipients: targetPhones.map((phone, idx) => ({ phone, name: `Admin #${idx + 1}` })),
    customText,
    messageType: 0,
    triggeredBy: params.submittedByName || 'System',
    actorId: params.actorId,
    actorRole: params.actorRole,
    entityId: params.entityId,
    isAutoTrigger: false,
  });
}

export async function sendAdminReminderDigestSms(params: {
  supabaseAdmin: SupabaseClient;
  triggeredBy?: string;
  actorId?: string | null;
  actorRole?: string | null;
  autoDaily?: boolean;
}): Promise<
  SmsDispatchResult & {
    alreadySentToday?: boolean;
    skippedReason?: string;
    counts?: {
      pendingProposals: number;
      pendingExpenses: number;
      overduePayouts: number;
      dueSoonPayouts: number;
    };
  }
> {
  const cfg = await loadSmsGatewayConfig(params.supabaseAdmin);
  const phones = parsePhoneList((cfg.adminAlertPhones || []).join(','));

  if (!cfg.enabled || (params.autoDaily && cfg.autoAdminOnReminders === false) || phones.length === 0) {
    return {
      ok: false,
      status: 'unconfigured',
      gatewayMessage: phones.length === 0 ? 'No Admin alert phone numbers configured.' : 'Admin reminder SMS disabled.',
      skippedReason: phones.length === 0 ? 'No Admin alert phone numbers configured.' : 'Admin reminder SMS disabled.',
      recipients: [],
      renderedMessage: '',
    };
  }

  const nowMs = Date.now();
  const slDateFormatter = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Colombo' });
  const todayColombo = slDateFormatter.format(new Date(nowMs));
  const plus7Colombo = slDateFormatter.format(new Date(nowMs + 7 * 86400000));

  if (params.autoDaily) {
    const startOfSlDayUtc = new Date(`${todayColombo}T00:00:00+05:30`).toISOString();
    const { data: recentLogs } = await params.supabaseAdmin
      .from('audit_logs')
      .select('details')
      .eq('entity_type', 'sms_gateway')
      .eq('action', 'SMS_SENT')
      .gte('created_at', startOfSlDayUtc)
      .limit(50);

    const alreadySent = (recentLogs || []).some(
      (r) => (r.details as Record<string, unknown> | null)?.triggerEvent === 'admin_reminder'
    );
    if (alreadySent) {
      return {
        ok: true,
        alreadySentToday: true,
        status: 'sent',
        gatewayMessage: 'Daily Admin reminder SMS already sent today.',
        recipients: phones,
        renderedMessage: '',
      };
    }
  }

  const [{ data: pendingProps }, { data: pendingExps }, { data: unpaidPayouts }] = await Promise.all([
    params.supabaseAdmin
      .from('proposals')
      .select('id, status')
      .in('status', ['pending_admin', 'pending_branch', 'pending_region', 'pending_zone']),
    params.supabaseAdmin.from('expenses').select('id').eq('status', 'pending'),
    params.supabaseAdmin.from('investor_payouts').select('id, due_date, amount, status').neq('status', 'paid'),
  ]);

  const overdue = (unpaidPayouts || []).filter((p) => String(p.due_date || '') < todayColombo);
  const dueSoon = (unpaidPayouts || []).filter((p) => {
    const d = String(p.due_date || '');
    return d >= todayColombo && d <= plus7Colombo;
  });

  const counts = {
    pendingProposals: (pendingProps || []).length,
    pendingExpenses: (pendingExps || []).length,
    overduePayouts: overdue.length,
    overdueAmount: overdue.reduce((s, p) => s + Number(p.amount || 0), 0),
    dueSoonPayouts: dueSoon.length,
    dueSoonAmount: dueSoon.reduce((s, p) => s + Number(p.amount || 0), 0),
  };

  if (
    params.autoDaily &&
    counts.pendingProposals === 0 &&
    counts.pendingExpenses === 0 &&
    counts.overduePayouts === 0 &&
    counts.dueSoonPayouts === 0
  ) {
    return {
      ok: true,
      status: 'sent',
      skippedReason: 'No pending approvals or due/overdue payouts today.',
      gatewayMessage: 'All approvals & payouts up to date.',
      recipients: [],
      renderedMessage: '',
      counts,
    };
  }

  const digestText = buildAdminReminderDigestSmsText(counts);
  const result = await sendAndLogSms({
    supabaseAdmin: params.supabaseAdmin,
    triggerEvent: 'admin_reminder',
    templateId: 'custom',
    recipients: phones.map((phone, idx) => ({ phone, name: `Admin #${idx + 1}` })),
    customText: digestText,
    messageType: 0,
    triggeredBy: params.triggeredBy || 'Daily Auto Reminder',
    actorId: params.actorId,
    actorRole: params.actorRole,
    isAutoTrigger: false,
  });

  return { ...result, counts };
}
