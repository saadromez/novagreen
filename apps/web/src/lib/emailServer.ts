import nodemailer from 'nodemailer';
import type { SupabaseClient } from '@supabase/supabase-js';
import { formatLKR } from '@novagreen/shared';

export type ApprovalEmailEventType =
  | 'proposal_submitted'
  | 'proposal_returned'
  | 'proposal_rejected'
  | 'proposal_terminated'
  | 'expense_submitted'
  | 'document_uploaded'
  | 'termination_requested'
  | 'stage_advanced'
  | 'test';

export interface AdminEmailNotificationConfig {
  enabled: boolean;
  brevoApiKey: string;
  smtpHost: string;
  smtpPort: number;
  smtpUser: string;
  smtpPass: string;
  senderName: string;
  senderEmail: string;
  recipientEmails: string[];
  notifyOnProposal: boolean;
  notifyOnExpense: boolean;
  notifyOnDocument: boolean;
  notifyOnTermination: boolean;
}

const DEFAULT_BREVO_SMTP_KEY = process.env.SMTP_PASS || '';

const DEFAULT_BREVO_API_KEY = process.env.BREVO_API_KEY || '';

const VERIFIED_DEFAULT_SENDER_EMAIL =
  process.env.SMTP_FROM_EMAIL || 'lunapos.novafresh@gmail.com';

export const DEFAULT_ADMIN_EMAIL_CONFIG: AdminEmailNotificationConfig = {
  enabled: true,
  brevoApiKey: '',
  smtpHost: process.env.SMTP_HOST || 'smtp-relay.brevo.com',
  smtpPort: Number(process.env.SMTP_PORT || 587),
  smtpUser: process.env.SMTP_USER || 'c6d346001@smtp-brevo.com',
  smtpPass: '',
  senderName: 'Nova Green Zest',
  senderEmail: VERIFIED_DEFAULT_SENDER_EMAIL,
  recipientEmails: [],
  notifyOnProposal: true,
  notifyOnExpense: true,
  notifyOnDocument: true,
  notifyOnTermination: true,
};

export function normalizeRecipientEmailList(input: unknown): string[] {
  const rawItems: string[] = Array.isArray(input)
    ? input.map((v) => String(v || ''))
    : typeof input === 'string'
    ? input.split(/[\s,;]+/)
    : [];

  const seen = new Set<string>();
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  for (const item of rawItems) {
    const clean = item.trim().toLowerCase();
    if (clean && emailRegex.test(clean)) {
      seen.add(clean);
    }
  }
  return Array.from(seen);
}

export function sanitizeSenderEmail(raw: string | undefined | null): string {
  const trimmed = (raw || '').trim();
  if (!trimmed || trimmed.toLowerCase().endsWith('@smtp-brevo.com')) {
    return VERIFIED_DEFAULT_SENDER_EMAIL;
  }
  return trimmed;
}

export async function loadAdminEmailConfig(
  supabaseAdmin: SupabaseClient
): Promise<AdminEmailNotificationConfig> {
  const { data } = await supabaseAdmin
    .from('system_settings')
    .select('value')
    .eq('key', 'email_notification_config')
    .maybeSingle();

  const saved = (data?.value || {}) as Partial<AdminEmailNotificationConfig>;
  return {
    ...DEFAULT_ADMIN_EMAIL_CONFIG,
    ...saved,
    brevoApiKey: saved.brevoApiKey?.trim() || DEFAULT_BREVO_API_KEY,
    smtpHost: saved.smtpHost?.trim() || DEFAULT_ADMIN_EMAIL_CONFIG.smtpHost,
    smtpPort: Number(saved.smtpPort || DEFAULT_ADMIN_EMAIL_CONFIG.smtpPort),
    smtpUser: saved.smtpUser?.trim() || DEFAULT_ADMIN_EMAIL_CONFIG.smtpUser,
    smtpPass: saved.smtpPass?.trim() || DEFAULT_BREVO_SMTP_KEY,
    senderName: saved.senderName?.trim() || DEFAULT_ADMIN_EMAIL_CONFIG.senderName,
    senderEmail: sanitizeSenderEmail(saved.senderEmail),
    recipientEmails: normalizeRecipientEmailList(saved.recipientEmails),
  };
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export async function sendAdminApprovalEmail(params: {
  supabaseAdmin: SupabaseClient;
  eventType: ApprovalEmailEventType;
  title: string;
  submittedByName: string;
  submittedByRole?: string | null;
  referenceNo?: string | null;
  investorOrVendor?: string | null;
  amount?: number | string | null;
  documentName?: string | null;
  notes?: string | null;
  overrideRecipients?: string[];
  forceSend?: boolean;
}): Promise<{ ok: boolean; sentTo: string[]; transport?: string; messageId?: string; skippedReason?: string; error?: string }> {
  try {
    const cfg = await loadAdminEmailConfig(params.supabaseAdmin);

    if (!params.forceSend) {
      if (!cfg.enabled) {
        return { ok: false, sentTo: [], skippedReason: 'Approval email alerts are disabled in Settings.' };
      }
      if (params.eventType === 'proposal_submitted' && !cfg.notifyOnProposal) {
        return { ok: false, sentTo: [], skippedReason: 'Proposal email alerts disabled in Settings.' };
      }
      if (params.eventType === 'expense_submitted' && !cfg.notifyOnExpense) {
        return { ok: false, sentTo: [], skippedReason: 'Expense email alerts disabled in Settings.' };
      }
      if (params.eventType === 'document_uploaded' && !cfg.notifyOnDocument) {
        return { ok: false, sentTo: [], skippedReason: 'Document email alerts disabled in Settings.' };
      }
      if (params.eventType === 'termination_requested' && !cfg.notifyOnTermination) {
        return { ok: false, sentTo: [], skippedReason: 'Termination email alerts disabled in Settings.' };
      }
    }

    let recipients = normalizeRecipientEmailList(params.overrideRecipients);
    if (recipients.length === 0) {
      recipients = cfg.recipientEmails;
    }
    if (recipients.length === 0) {
      // Automatic fallback to active Super Admin emails if custom list is empty
      const { data: admins } = await params.supabaseAdmin
        .from('user_profiles')
        .select('email')
        .eq('role', 'super_admin')
        .eq('is_active', true);
      recipients = normalizeRecipientEmailList((admins || []).map((a) => a.email));
    }

    if (recipients.length === 0) {
      return {
        ok: false,
        sentTo: [],
        error: 'No Admin recipient email addresses configured. Add at least one in Settings > Admin Email Alerts.',
      };
    }

    const badgeMap: Record<ApprovalEmailEventType, string> = {
      proposal_submitted: 'PROPOSAL APPROVAL NEEDED',
      proposal_returned: 'ACTION REQUIRED: PROPOSAL RETURNED FOR RE-DO',
      proposal_rejected: 'PROPOSAL REJECTED',
      proposal_terminated: 'AGREEMENT TERMINATED / REFUND PROCESSED',
      stage_advanced: 'WORKFLOW STAGE READY FOR APPROVAL',
      expense_submitted: 'EXPENSE VOUCHER APPROVAL NEEDED',
      document_uploaded: 'NEW DOCUMENT / KYC RECORD SUBMITTED',
      termination_requested: 'AGREEMENT TERMINATION REQUEST',
      test: 'SMTP & BREVO API DIAGNOSTIC TEST',
    };

    const isBdoOutcome =
      params.eventType === 'proposal_returned' ||
      params.eventType === 'proposal_rejected' ||
      params.eventType === 'proposal_terminated';
    const badge = badgeMap[params.eventType] || 'APPROVAL NOTIFICATION';
    const subject = `[Nova Green Zest] ${badge}: ${params.title}${params.referenceNo ? ` (${params.referenceNo})` : ''}`;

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
      ['Remarks / Notes', params.notes || (isBdoOutcome ? 'See details inside the application' : 'Pending Admin Review & Sign-Off')],
      ['Timestamp', new Date().toLocaleString('en-LK', { timeZone: 'Asia/Colombo' })],
    ];

    const headerSubtitle = isBdoOutcome
      ? 'Proposal Workflow &amp; Settlement Notice'
      : 'Automated Head Office Approval &amp; Document Submission Alert';

    const introText =
      params.eventType === 'proposal_returned'
        ? 'Your proposal was returned for correction / re-upload. Review the remarks below, update any required details or documents, and resubmit for approval.'
        : params.eventType === 'proposal_rejected'
        ? 'Your proposal was rejected during review. See the reason below.'
        : params.eventType === 'proposal_terminated'
        ? 'An active agreement / proposal has been terminated and its refund settlement has been recorded.'
        : 'A staff officer has submitted an item that requires Admin review, verification, or approval in the Nova Green Zest management system.';

    const footerText = isBdoOutcome
      ? 'Sign in to the Nova Green Zest Web Portal, Windows Desktop App, or Android App to view this proposal and take action.'
      : 'Sign in to the Nova Green Zest Web Portal, Windows Desktop App, or Android Tablet/Phone App to review and take action.';

    const htmlRows = rows
      .map(
        ([k, v]) => `
        <tr>
          <td style="padding:8px 12px;border-bottom:1px solid #E2E8F0;font-weight:700;color:#0D4A1F;width:165px;font-size:12px;">${escapeHtml(k)}</td>
          <td style="padding:8px 12px;border-bottom:1px solid #E2E8F0;color:#1F2937;font-size:12.5px;">${escapeHtml(v)}</td>
        </tr>`
      )
      .join('');

    const html = `<!doctype html>
<html>
  <body style="margin:0;padding:20px;background:#F8FAFC;font-family:Segoe UI,Arial,sans-serif;">
    <div style="max-width:620px;margin:0 auto;background:#FFFFFF;border-radius:16px;overflow:hidden;border:1px solid #E2E8F0;">
      <div style="background:#0D4A1F;padding:20px 24px;border-bottom:4px solid #C4E344;">
        <div style="display:inline-block;background:#C4E344;color:#0D4A1F;font-weight:800;font-size:11px;padding:4px 10px;border-radius:999px;letter-spacing:0.6px;">
          ${escapeHtml(badge)}
        </div>
        <h2 style="margin:10px 0 4px;color:#FFFFFF;font-size:18px;">Nova Green Zest (Pvt) Ltd</h2>
        <p style="margin:0;color:#D1E7D6;font-size:12px;">${headerSubtitle}</p>
      </div>
      <div style="padding:20px 24px;">
        <p style="margin:0 0 14px;color:#334155;font-size:13px;line-height:1.5;">
          ${introText}
        </p>
        <table style="width:100%;border-collapse:collapse;background:#F8FAFC;border:1px solid #E2E8F0;border-radius:10px;">
          ${htmlRows}
        </table>
        <p style="margin:16px 0 0;color:#64748B;font-size:11.5px;">
          ${footerText}
        </p>
      </div>
    </div>
  </body>
</html>`;

    const text = [
      `NOVA GREEN ZEST — ${badge}`,
      ...rows.map(([k, v]) => `${k}: ${v}`),
      '',
      footerText,
    ].join('\n');

    // Primary transport: Brevo Transactional HTTP API (https://api.brevo.com/v3/smtp/email)
    let apiErrMsg: string | null = null;
    if (cfg.brevoApiKey) {
      try {
        const brevoRes = await fetch('https://api.brevo.com/v3/smtp/email', {
          method: 'POST',
          headers: {
            accept: 'application/json',
            'api-key': cfg.brevoApiKey,
            'content-type': 'application/json',
          },
          body: JSON.stringify({
            sender: { name: cfg.senderName, email: cfg.senderEmail },
            to: recipients.map((email) => ({ email })),
            subject,
            htmlContent: html,
            textContent: text,
          }),
        });
        const brevoJson = (await brevoRes.json().catch(() => ({}))) as { messageId?: string; message?: string };
        if (brevoRes.ok) {
          return {
            ok: true,
            sentTo: recipients,
            transport: 'brevo_api',
            messageId: brevoJson.messageId,
          };
        }
        apiErrMsg = brevoJson.message || `Brevo API HTTP ${brevoRes.status}`;
      } catch (e) {
        apiErrMsg = e instanceof Error ? e.message : 'Brevo API network error';
      }
    }

    // Fallback transport: Direct Nodemailer SMTP Relay (smtp-relay.brevo.com:587)
    try {
      const transporter = nodemailer.createTransport({
        host: cfg.smtpHost,
        port: cfg.smtpPort,
        secure: cfg.smtpPort === 465,
        auth: {
          user: cfg.smtpUser,
          pass: cfg.smtpPass,
        },
      });

      const info = await transporter.sendMail({
        from: `"${cfg.senderName}" <${cfg.senderEmail}>`,
        to: recipients.join(', '),
        subject,
        text,
        html,
      });

      return { ok: true, sentTo: recipients, transport: 'smtp_relay', messageId: info.messageId };
    } catch (smtpErr) {
      const smtpMsg = smtpErr instanceof Error ? smtpErr.message : 'SMTP delivery failed';
      return {
        ok: false,
        sentTo: [],
        error: apiErrMsg ? `${apiErrMsg} | SMTP fallback: ${smtpMsg}` : smtpMsg,
      };
    }
  } catch (err) {
    return {
      ok: false,
      sentTo: [],
      error: err instanceof Error ? err.message : 'Email notification failed',
    };
  }
}
