import { NextResponse } from 'next/server';
import { authenticateApiRequest } from '@/lib/supabase';
import {
  normalizeRecipientEmailList,
  sendAdminApprovalEmail,
  type ApprovalEmailEventType,
} from '@/lib/emailServer';

export async function POST(req: Request) {
  try {
    const auth = await authenticateApiRequest(req);
    if (!auth) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = (await req.json()) as {
      eventType?: ApprovalEmailEventType;
      title?: string;
      referenceNo?: string;
      investorOrVendor?: string;
      amount?: number | string | null;
      documentName?: string;
      notes?: string;
      testRecipient?: string;
    };

    const eventType: ApprovalEmailEventType = body.eventType || 'document_uploaded';
    const overrideRecipients = body.testRecipient
      ? normalizeRecipientEmailList(body.testRecipient)
      : undefined;

    const result = await sendAdminApprovalEmail({
      supabaseAdmin: auth.supabaseAdmin,
      eventType,
      title: body.title || 'Submission Pending Admin Approval',
      submittedByName: auth.profile.full_name,
      submittedByRole: auth.profile.role,
      referenceNo: body.referenceNo,
      investorOrVendor: body.investorOrVendor,
      amount: body.amount,
      documentName: body.documentName,
      notes: body.notes,
      overrideRecipients,
      forceSend: eventType === 'test',
    });

    if (!result.ok && eventType === 'test') {
      return NextResponse.json(
        { error: result.error || result.skippedReason || 'Unable to send test email' },
        { status: 400 }
      );
    }

    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Email notification failed' },
      { status: 500 }
    );
  }
}
