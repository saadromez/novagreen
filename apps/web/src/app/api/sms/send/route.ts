import { NextResponse } from 'next/server';
import { authenticateApiRequest } from '@/lib/supabase';
import { fetchSmsHistory, loadSmsGatewayConfig, sendAndLogSms } from '@/lib/smsServer';
import type {
  SmsTemplateId,
  SmsTemplateVars,
  SmsTriggerEvent,
} from '@novagreen/shared';

export async function GET(req: Request) {
  try {
    const auth = await authenticateApiRequest(req);
    if (!auth) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const [logs, config] = await Promise.all([
      fetchSmsHistory(auth.supabaseAdmin, 300),
      loadSmsGatewayConfig(auth.supabaseAdmin),
    ]);

    return NextResponse.json({
      logs,
      configured: Boolean(config.username && config.password),
      senderAlias: config.senderAlias,
      enabled: config.enabled,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to load SMS logs' },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  try {
    const auth = await authenticateApiRequest(req);
    if (!auth) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const body = (await req.json()) as {
      triggerEvent?: SmsTriggerEvent;
      templateId?: SmsTemplateId;
      recipients?: Array<{ phone: string; name?: string | null; vars?: SmsTemplateVars }>;
      vars?: SmsTemplateVars;
      customText?: string;
      messageType?: 0 | 1;
      entityId?: string | null;
      isAutoTrigger?: boolean;
      perRecipientRender?: boolean;
    };

    const recipients = body.recipients || [];
    const templateId: SmsTemplateId = body.templateId || 'custom';
    const triggerEvent: SmsTriggerEvent = body.triggerEvent || 'custom_broadcast';

    // When each recipient needs individual interpolation (e.g., Thero / Staff birthday wishes),
    // dispatch individually so {fullName} resolves accurately for each recipient.
    if (body.perRecipientRender && recipients.length > 1) {
      const results = [];
      for (const r of recipients) {
        const res = await sendAndLogSms({
          supabaseAdmin: auth.supabaseAdmin,
          triggerEvent,
          templateId,
          recipients: [{ phone: r.phone, name: r.name }],
          vars: { ...(body.vars || {}), ...(r.vars || {}), fullName: r.name || body.vars?.fullName },
          customText: body.customText,
          messageType: body.messageType,
          triggeredBy: auth.profile.full_name,
          actorId: auth.userId,
          actorRole: auth.profile.role,
          entityId: body.entityId,
          isAutoTrigger: body.isAutoTrigger,
        });
        results.push(res);
      }
      const sentCount = results.filter((x) => x.ok).length;
      return NextResponse.json({
        ok: sentCount > 0,
        batchCount: results.length,
        sentCount,
        results,
      });
    }

    const result = await sendAndLogSms({
      supabaseAdmin: auth.supabaseAdmin,
      triggerEvent,
      templateId,
      recipients,
      vars: body.vars,
      customText: body.customText,
      messageType: body.messageType,
      triggeredBy: auth.profile.full_name,
      actorId: auth.userId,
      actorRole: auth.profile.role,
      entityId: body.entityId,
      isAutoTrigger: body.isAutoTrigger,
    });

    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to dispatch SMS' },
      { status: 500 }
    );
  }
}
