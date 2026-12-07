import { NextResponse } from 'next/server';
import { authenticateApiRequest, getSupabaseAdmin } from '@/lib/supabase';
import { canPerform } from '@novagreen/shared';
import { sendAdminReminderDigestSms, sendAdminSmsAlert } from '@/lib/smsServer';

function isAdminUser(auth: NonNullable<Awaited<ReturnType<typeof authenticateApiRequest>>>) {
  return (
    auth.profile.role === 'super_admin' ||
    canPerform(auth.permissions, 'admin', 'manage_users') ||
    canPerform(auth.permissions, 'admin', 'manage_hierarchy') ||
    canPerform(auth.permissions, 'proposals', 'approve_admin')
  );
}

export async function GET(req: Request) {
  const cronSecret = (process.env.CRON_SECRET || '').trim();
  const authHeader = req.headers.get('authorization') || '';
  if (cronSecret && authHeader === `Bearer ${cronSecret}`) {
    const supabaseAdmin = getSupabaseAdmin();
    const res = await sendAdminReminderDigestSms({
      supabaseAdmin,
      triggeredBy: 'Scheduled Daily Reminder',
      autoDaily: true,
    });
    return NextResponse.json(res);
  }

  const auth = await authenticateApiRequest(req);
  if (!auth) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!isAdminUser(auth)) {
    return NextResponse.json({ error: 'Admin permission required' }, { status: 403 });
  }

  const res = await sendAdminReminderDigestSms({
    supabaseAdmin: auth.supabaseAdmin,
    triggeredBy: auth.profile.full_name,
    actorId: auth.userId,
    actorRole: auth.profile.role,
    autoDaily: true,
  });
  return NextResponse.json(res);
}

export async function POST(req: Request) {
  try {
    const auth = await authenticateApiRequest(req);
    if (!auth) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const body = (await req.json().catch(() => ({}))) as {
      mode?: 'test' | 'digest' | 'auto_daily';
      overridePhones?: string[];
      notes?: string;
    };

    const mode = body.mode || 'digest';

    if (mode !== 'auto_daily' && !isAdminUser(auth)) {
      return NextResponse.json({ error: 'Admin permission required' }, { status: 403 });
    }

    if (mode === 'test') {
      const res = await sendAdminSmsAlert({
        supabaseAdmin: auth.supabaseAdmin,
        eventType: 'test',
        referenceNo: `TEST-${new Date().toISOString().slice(5, 10)}`,
        investorOrVendor: 'Admin Alert Check',
        submittedByName: auth.profile.full_name,
        notes: body.notes || 'Admin approval & reminder SMS verified OK',
        actorId: auth.userId,
        actorRole: auth.profile.role,
        overridePhones: body.overridePhones,
        forceSend: true,
      });
      if (!res.ok) {
        return NextResponse.json(
          { error: res.gatewayMessage || res.skippedReason || 'Unable to send Admin test SMS', ...res },
          { status: 400 }
        );
      }
      return NextResponse.json(res);
    }

    const res = await sendAdminReminderDigestSms({
      supabaseAdmin: auth.supabaseAdmin,
      triggeredBy: auth.profile.full_name,
      actorId: auth.userId,
      actorRole: auth.profile.role,
      autoDaily: mode === 'auto_daily',
    });

    if (!res.ok && mode !== 'auto_daily') {
      return NextResponse.json(
        { error: res.gatewayMessage || res.skippedReason || 'Unable to send reminder SMS', ...res },
        { status: 400 }
      );
    }

    return NextResponse.json(res);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Admin reminder SMS failed' },
      { status: 500 }
    );
  }
}
