import type { SupabaseClient } from '@supabase/supabase-js';
import {
  DEFAULT_SMS_GATEWAY_CONFIG,
  MOBITEL_SMS_STATUS_CODES,
  containsNonAscii,
  normalizeSriLankaPhone,
  renderSmsTemplate,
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
  const msgType: 0 | 1 = params.messageType ?? (params.triggerEvent === 'birthday_wish' || params.triggerEvent === 'custom_broadcast' ? 1 : 0);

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
