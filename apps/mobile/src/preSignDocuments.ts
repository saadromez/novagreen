import {
  formatLKR,
  type Branch,
  type InvestmentPlan,
  type Investor,
  type Proposal,
  type UserProfile,
} from '@novagreen/shared';

export interface MobileNomineeRow {
  id?: string;
  investor_id?: string;
  full_name: string;
  nic_or_dob?: string | null;
  relationship?: string | null;
  phone?: string | null;
}

function esc(v: unknown): string {
  return String(v ?? '—')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatFreqLabel(freq: string): string {
  switch (freq) {
    case 'monthly':
      return 'Monthly Interest Payout + Principal at Maturity';
    case 'quarterly':
      return 'Quarterly Interest Payout + Principal at Maturity';
    case 'bi_annual':
      return 'Bi-Annual Interest Payout + Principal at Maturity';
    case 'annual':
      return 'Annual Interest Payout + Principal at Maturity';
    case 'at_maturity':
    default:
      return 'Full Principal + Return Paid at Maturity';
  }
}

function computePaymentStructureSummary(proposal: Proposal): {
  totalInterest: number;
  totalMaturity: number;
  periodicInterest: number;
  periods: number;
  periodLabel: string;
  summaryLine: string;
} {
  const principal = Number(proposal.principal_amount || 0);
  const months = Math.max(1, Number(proposal.tenure_months || 12));
  const ratePct = Number(proposal.annual_interest_rate || 0);
  const totalInterest = Math.round(principal * (ratePct / 100) * (months / 12));
  const totalMaturity = principal + totalInterest;
  const freq = proposal.payout_frequency || 'at_maturity';

  if (freq === 'at_maturity') {
    return {
      totalInterest,
      totalMaturity,
      periodicInterest: totalInterest,
      periods: 1,
      periodLabel: 'At Maturity',
      summaryLine: `Lump-sum maturity payout of ${formatLKR(totalMaturity)} (Principal ${formatLKR(principal)} + Return ${formatLKR(totalInterest)}) after ${months} months.`,
    };
  }

  const stepMonths = freq === 'monthly' ? 1 : freq === 'quarterly' ? 3 : freq === 'bi_annual' ? 6 : 12;
  const periods = Math.max(1, Math.round(months / stepMonths));
  const periodicInterest = Math.round(totalInterest / periods);
  const periodLabel =
    freq === 'monthly' ? 'Monthly' : freq === 'quarterly' ? 'Quarterly' : freq === 'bi_annual' ? 'Bi-Annual' : 'Annual';

  return {
    totalInterest,
    totalMaturity,
    periodicInterest,
    periods,
    periodLabel,
    summaryLine: `${periods} × ${periodLabel} interest payouts of ${formatLKR(periodicInterest)} (Total Return ${formatLKR(totalInterest)}), plus Principal ${formatLKR(principal)} refunded at maturity (Total ${formatLKR(totalMaturity)}).`,
  };
}

export interface MobilePreSignSignatures {
  investorSvg?: string;
  bdoSvg?: string;
  managerSvg?: string;
}

export interface MobileProposalPaymentEntry {
  receiptNo?: string;
  amount: number;
  paymentKind?: string;
  paidAt?: string;
  paymentMethod?: string;
  referenceNo?: string | null;
}

export function buildMobilePreSignProposalHtml(params: {
  proposal: Proposal;
  investor?: Investor;
  nominees: MobileNomineeRow[];
  plan?: InvestmentPlan;
  branch?: Branch;
  bdo?: UserProfile;
  zmOrRm?: UserProfile;
  agreementNo?: string;
  signatures?: MobilePreSignSignatures;
  paymentRecords?: MobileProposalPaymentEntry[];
}): string {
  const { proposal, investor, nominees, plan, branch, bdo, zmOrRm, agreementNo, signatures, paymentRecords } = params;
  const ps = computePaymentStructureSummary(proposal);
  const invPayments = (paymentRecords || []).filter((r) => !r.paymentKind || r.paymentKind === 'investment_capital');
  const totalPaidNow = invPayments.reduce((s, r) => s + Number(r.amount || 0), 0);
  const principalAmt = Number(proposal.principal_amount || 0);
  const balanceRemaining = Math.max(0, principalAmt - totalPaidNow);
  const payStatusLabel =
    totalPaidNow <= 0
      ? 'Not Paid Yet (Payable at / after Approval)'
      : balanceRemaining <= 0
      ? 'Full Investment Amount Received'
      : 'Part Payment Received';
  const latestPay = invPayments[invPayments.length - 1];
  const effectiveNominees: MobileNomineeRow[] =
    nominees.length > 0
      ? nominees
      : investor?.nominee_name
      ? [
          {
            full_name: investor.nominee_name,
            nic_or_dob: (investor as unknown as { nominee_nic?: string | null }).nominee_nic || null,
            relationship: investor.nominee_relationship || null,
            phone: investor.nominee_phone || null,
          },
        ]
      : [];

  const invExt = investor as unknown as {
    dob?: string | null;
    occupation?: string | null;
    bank_account_holder?: string | null;
  };

  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<style>
  @page { size: A4; margin: 14mm; }
  body { font-family: Arial, Helvetica, sans-serif; color: #0f172a; font-size: 11.5px; line-height: 1.45; margin: 0; padding: 14px; }
  .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 3px solid #0D4A1F; padding-bottom: 10px; margin-bottom: 14px; }
  .brand { font-size: 18px; font-weight: 900; color: #0D4A1F; letter-spacing: 0.4px; }
  .sub { font-size: 10px; color: #475569; margin-top: 2px; }
  .badge { background: #0D4A1F; color: #C4E344; padding: 4px 10px; border-radius: 6px; font-weight: 800; font-size: 10.5px; }
  h2 { background: #ECFDF5; color: #0D4A1F; border-left: 4px solid #0D4A1F; padding: 5px 10px; font-size: 12px; margin: 14px 0 8px; text-transform: uppercase; letter-spacing: 0.5px; }
  table { width: 100%; border-collapse: collapse; margin-bottom: 8px; }
  td, th { border: 1px solid #cbd5e1; padding: 6px 8px; text-align: left; vertical-align: top; }
  th { background: #f8fafc; font-weight: 700; width: 28%; color: #334155; }
  .sigs { display: grid; grid-template-columns: 1fr 1fr; gap: 18px; margin-top: 22px; page-break-inside: avoid; }
  .sig-box { border: 1px solid #94a3b8; border-radius: 6px; padding: 10px 12px; min-height: 84px; }
  .sig-title { font-weight: 800; color: #0D4A1F; font-size: 11px; margin-bottom: 6px; }
  .sig-pad { min-height: 52px; display: flex; align-items: flex-end; }
  .sig-line { border-top: 1px dashed #64748b; padding-top: 4px; font-size: 10px; color: #475569; }
  .note { background: #FFFBEB; border: 1px solid #FDE68A; padding: 8px 10px; border-radius: 6px; font-size: 10.5px; color: #78350F; margin-top: 10px; }
</style>
</head>
<body>
  <div class="header">
    <div>
      <div class="brand">NOVA GREEN ZEST (PVT) LTD.</div>
      <div class="sub">PRE-SIGN INVESTMENT PROPOSAL FORM • PRINT, SIGN &amp; UPLOAD</div>
    </div>
    <div style="text-align:right">
      <div class="badge">PRE-SIGN PROPOSAL</div>
      <div class="sub" style="margin-top:4px;"><strong>Proposal No:</strong> ${esc(proposal.proposal_no)}</div>
      ${agreementNo ? `<div class="sub"><strong>Agreement Ref:</strong> ${esc(agreementNo)}</div>` : ''}
      <div class="sub"><strong>Date:</strong> ${esc((proposal.created_at || new Date().toISOString()).slice(0, 10))}</div>
    </div>
  </div>

  <h2>01. Proposer / Investor Details</h2>
  <table>
    <tr><th>Full Name</th><td>${esc(investor?.full_name)}</td><th>NIC / Passport No</th><td>${esc(investor?.nic_or_passport)}</td></tr>
    <tr><th>Date of Birth</th><td>${esc(invExt?.dob)}</td><th>Occupation</th><td>${esc(invExt?.occupation)}</td></tr>
    <tr><th>Mobile Phone</th><td>${esc(investor?.phone)}</td><th>Email</th><td>${esc(investor?.email)}</td></tr>
    <tr><th>Residential Address</th><td colspan="3">${esc(investor?.residential_address)}</td></tr>
  </table>

  <h2>02. Nominee Details</h2>
  <table>
    <tr><th style="width:32%">Nominee Full Name</th><th style="width:24%">NIC / Date of Birth</th><th style="width:22%">Relationship</th><th style="width:22%">Phone</th></tr>
    ${
      effectiveNominees.length > 0
        ? effectiveNominees
            .map(
              (n) =>
                `<tr><td>${esc(n.full_name)}</td><td>${esc(n.nic_or_dob)}</td><td>${esc(n.relationship)}</td><td>${esc(n.phone)}</td></tr>`
            )
            .join('')
        : '<tr><td colspan="4">No nominee recorded.</td></tr>'
    }
  </table>

  <h2>03. Investment Plan &amp; Payment Structure</h2>
  <table>
    <tr><th>Chosen Plan</th><td>${esc(plan?.name || 'Short Term Crop Cultivation')}</td><th>Principal Amount</th><td><strong>${esc(formatLKR(proposal.principal_amount))}</strong></td></tr>
    <tr><th>Tenure</th><td>${esc(proposal.tenure_months)} Months</td><th>Annual Rate</th><td>${esc(proposal.annual_interest_rate)}% p.a.</td></tr>
    <tr><th>Payout Schedule</th><td>${esc(formatFreqLabel(proposal.payout_frequency))}</td><th>Total Maturity Value</th><td><strong>${esc(formatLKR(ps.totalMaturity))}</strong></td></tr>
    <tr><th>Payment Structure</th><td colspan="3">${esc(ps.summaryLine)}</td></tr>
    <tr><th>Branch</th><td>${esc(branch?.name || 'Head Office')}</td><th>BDO / Officer</th><td>${esc(bdo?.full_name || '—')} (${esc(bdo?.employee_code || '—')})</td></tr>
  </table>

  <h2>04. Investor Bank Details (For Benefit / Maturity Payouts)</h2>
  <table>
    <tr><th>Account Holder Name</th><td>${esc(invExt?.bank_account_holder || investor?.full_name)}</td><th>Bank Name</th><td>${esc(investor?.bank_name)}</td></tr>
    <tr><th>Bank Branch</th><td>${esc(investor?.bank_branch)}</td><th>Account Number</th><td><strong>${esc(investor?.bank_account_no)}</strong></td></tr>
  </table>

  <h2>05. Investment Payment Details (At Proposal)</h2>
  <table>
    <tr><th>Payment Status</th><td><strong>${esc(payStatusLabel)}</strong></td><th>Payment Method</th><td>${esc(latestPay?.paymentMethod || '—')}</td></tr>
    <tr><th>Amount Paid Now</th><td><strong>${esc(formatLKR(totalPaidNow))}</strong></td><th>Balance Due</th><td><strong>${esc(formatLKR(balanceRemaining))}</strong></td></tr>
    <tr><th>Receipt / Ref No</th><td colspan="3">${esc(latestPay ? `${latestPay.receiptNo || '—'}${latestPay.referenceNo ? ` • Ref: ${latestPay.referenceNo}` : ''}` : 'No payment recorded yet')}</td></tr>
  </table>

  <div class="note">
    <strong>Declaration:</strong> I/We confirm that the above details are true and accurate and request Nova Green Zest (Pvt) Ltd. to process this Investment Proposal subject to Head Office verification and receipt of funds.
  </div>

  <div class="sigs">
    <div class="sig-box">
      <div class="sig-title">1. Proposer / Investor Signature</div>
      <div class="sig-pad">${signatures?.investorSvg || ''}</div>
      <div class="sig-line">Name: ${esc(investor?.full_name)} &nbsp;|&nbsp; Date: ____/____/20____</div>
    </div>
    <div class="sig-box">
      <div class="sig-title">2. Business Development Officer (BDO)</div>
      <div class="sig-pad">${signatures?.bdoSvg || ''}</div>
      <div class="sig-line">Name: ${esc(bdo?.full_name || '__________________')} &nbsp;|&nbsp; Date: ____/____/20____</div>
    </div>
    <div class="sig-box">
      <div class="sig-title">3. Zonal / Regional / Branch Manager Review</div>
      <div class="sig-pad">${signatures?.managerSvg || ''}</div>
      <div class="sig-line">Name: ${esc(zmOrRm?.full_name || '__________________')} &nbsp;|&nbsp; Date: ____/____/20____</div>
    </div>
    <div class="sig-box">
      <div class="sig-title">4. Head Office / Admin Approval &amp; Seal</div>
      <div class="sig-pad"></div>
      <div class="sig-line">Authorized Signatory &nbsp;|&nbsp; Date: ____/____/20____</div>
    </div>
  </div>
</body>
</html>`;
}

export function buildMobilePreSignAgreementHtml(params: {
  proposal: Proposal;
  investor?: Investor;
  nominees: MobileNomineeRow[];
  plan?: InvestmentPlan;
  branch?: Branch;
  bdo?: UserProfile;
  agreementNo?: string;
  signatures?: MobilePreSignSignatures;
}): string {
  const { proposal, investor, nominees, plan, branch, bdo, agreementNo, signatures } = params;
  const ps = computePaymentStructureSummary(proposal);
  const invExt = investor as unknown as {
    dob?: string | null;
    occupation?: string | null;
    bank_account_holder?: string | null;
  };
  const primaryNominee =
    nominees[0] ||
    (investor?.nominee_name
      ? {
          full_name: investor.nominee_name,
          nic_or_dob: (investor as unknown as { nominee_nic?: string | null }).nominee_nic || null,
          relationship: investor.nominee_relationship || null,
          phone: investor.nominee_phone || null,
        }
      : null);

  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<style>
  @page { size: A4; margin: 14mm; }
  body { font-family: Georgia, 'Times New Roman', serif; color: #0f172a; font-size: 11.5px; line-height: 1.5; margin: 0; padding: 14px; }
  .header { text-align: center; border-bottom: 3px double #0D4A1F; padding-bottom: 10px; margin-bottom: 14px; }
  .brand { font-size: 19px; font-weight: 900; color: #0D4A1F; letter-spacing: 0.6px; }
  .title { font-size: 14px; font-weight: 800; margin-top: 4px; text-transform: uppercase; }
  .meta { font-family: Arial, sans-serif; font-size: 10.5px; color: #475569; margin-top: 4px; }
  h3 { font-family: Arial, sans-serif; color: #0D4A1F; font-size: 12px; margin: 12px 0 6px; border-bottom: 1px solid #cbd5e1; padding-bottom: 3px; text-transform: uppercase; }
  table { width: 100%; border-collapse: collapse; font-family: Arial, sans-serif; font-size: 11px; margin-bottom: 10px; }
  td, th { border: 1px solid #cbd5e1; padding: 6px 8px; text-align: left; }
  th { background: #f8fafc; width: 32%; color: #334155; }
  .clause { margin-bottom: 8px; text-align: justify; }
  .sigs { display: grid; grid-template-columns: 1fr 1fr; gap: 18px; margin-top: 22px; font-family: Arial, sans-serif; page-break-inside: avoid; }
  .sig-box { border: 1px solid #94a3b8; border-radius: 6px; padding: 10px 12px; min-height: 86px; }
  .sig-title { font-weight: 800; color: #0D4A1F; font-size: 11px; margin-bottom: 6px; }
  .sig-pad { min-height: 52px; display: flex; align-items: flex-end; }
  .sig-line { border-top: 1px dashed #64748b; padding-top: 4px; font-size: 10px; color: #475569; }
</style>
</head>
<body>
  <div class="header">
    <div class="brand">NOVA GREEN ZEST (PVT) LTD.</div>
    <div class="title">PRE-SIGN INVESTMENT AGREEMENT</div>
    <div class="meta">
      <strong>Agreement No:</strong> ${esc(agreementNo || proposal.proposal_no)} &nbsp;|&nbsp;
      <strong>Proposal Ref:</strong> ${esc(proposal.proposal_no)} &nbsp;|&nbsp;
      <strong>Date:</strong> ${esc((proposal.start_date || proposal.created_at || new Date().toISOString()).slice(0, 10))}
    </div>
  </div>

  <p class="clause">
    This Investment Agreement is entered into between <strong>NOVA GREEN ZEST (PVT) LTD.</strong> (hereinafter referred to as the "Company") and
    <strong>${esc(investor?.full_name)}</strong> bearing NIC/Passport No. <strong>${esc(investor?.nic_or_passport)}</strong> of
    <strong>${esc(investor?.residential_address)}</strong> (hereinafter referred to as the "Investor").
  </p>

  <h3>Schedule of Investment &amp; Payment Structure</h3>
  <table>
    <tr><th>Investment Plan</th><td>${esc(plan?.name || 'Short Term Crop Cultivation')}</td></tr>
    <tr><th>Principal Capital</th><td><strong>${esc(formatLKR(proposal.principal_amount))}</strong></td></tr>
    <tr><th>Tenure &amp; Annual Rate</th><td>${esc(proposal.tenure_months)} Months @ ${esc(proposal.annual_interest_rate)}% p.a.</td></tr>
    <tr><th>11. Payment Structure</th><td><strong>${esc(ps.summaryLine)}</strong></td></tr>
    <tr><th>Total Estimated Return</th><td>${esc(formatLKR(ps.totalInterest))} (Total Maturity Payout: <strong>${esc(formatLKR(ps.totalMaturity))}</strong>)</td></tr>
    <tr><th>Investor Bank Account</th><td>${esc(invExt?.bank_account_holder || investor?.full_name)} — ${esc(investor?.bank_name)} (${esc(investor?.bank_branch)}) • A/C: <strong>${esc(investor?.bank_account_no)}</strong></td></tr>
    <tr><th>Primary Nominee</th><td>${primaryNominee ? `${esc(primaryNominee.full_name)} (${esc(primaryNominee.relationship)}) • NIC/DOB: ${esc(primaryNominee.nic_or_dob)} • Tel: ${esc(primaryNominee.phone)}` : '—'}</td></tr>
    <tr><th>Branch &amp; Officer</th><td>${esc(branch?.name || 'Head Office')} • BDO: ${esc(bdo?.full_name || '—')}</td></tr>
  </table>

  <h3>Key Terms &amp; Execution</h3>
  <p class="clause">1. The Company shall deploy the Investor's capital into its managed agricultural / commercial cultivation projects and disburse returns strictly in accordance with Section 11 (Payment Structure) above upon verification of cleared investment funds.</p>
  <p class="clause">2. All returns and principal repayments shall be remitted directly to the Investor's designated bank account specified above, or to the registered Nominee in accordance with applicable law.</p>
  <p class="clause">3. This Pre-Sign Agreement becomes legally binding upon signature by the Investor, verification by Branch/Zonal Management, and final execution &amp; Company Seal by Nova Green Zest (Pvt) Ltd.</p>

  <div class="sigs">
    <div class="sig-box">
      <div class="sig-title">Investor Signature</div>
      <div class="sig-pad">${signatures?.investorSvg || ''}</div>
      <div class="sig-line">Name: ${esc(investor?.full_name)} &nbsp;|&nbsp; NIC: ${esc(investor?.nic_or_passport)}</div>
    </div>
    <div class="sig-box">
      <div class="sig-title">For &amp; On Behalf of Nova Green Zest (Pvt) Ltd.</div>
      <div class="sig-pad"></div>
      <div class="sig-line">Authorized Director / Company Seal &nbsp;|&nbsp; Date: ____/____/20____</div>
    </div>
    <div class="sig-box">
      <div class="sig-title">Witness 1 (BDO / Branch Officer)</div>
      <div class="sig-pad">${signatures?.bdoSvg || ''}</div>
      <div class="sig-line">Name: ${esc(bdo?.full_name || '__________________')} &nbsp;|&nbsp; NIC: ________________</div>
    </div>
    <div class="sig-box">
      <div class="sig-title">Witness 2 (ZM / RM / BM)</div>
      <div class="sig-pad">${signatures?.managerSvg || ''}</div>
      <div class="sig-line">Name: __________________ &nbsp;|&nbsp; NIC: ________________</div>
    </div>
  </div>
</body>
</html>`;
}
