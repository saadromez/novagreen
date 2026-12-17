import QRCode from 'qrcode';
import {
  buildOfficialSinhalaAgreementContent,
  DISTRICT_BY_CODE,
  expandSinhalaRuns,
  formatAgreementLongDate,
  formatLKR,
  normalizeAgreementProductName,
  numberToWordsLKR,
  type Branch,
  type InvestmentPlan,
  type Investor,
  type Proposal,
  type SinhalaAgreementRun,
  type UserProfile,
} from '@novagreen/shared';

const VERIFY_BASE_URL = 'https://ngz-verify.pages.dev';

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

function formatRsEquals(amount: number): string {
  return `Rs.${Math.round(Number(amount || 0)).toLocaleString('en-US')}/=`;
}

function formatLkrExact(val: number): string {
  return `Rs. ${Number(val || 0).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

async function generateQrSvg(url: string): Promise<string> {
  try {
    return await QRCode.toString(url, {
      type: 'svg',
      margin: 1,
      errorCorrectionLevel: 'M',
      color: { dark: '#143627', light: '#FFFFFF' },
    });
  } catch {
    return '';
  }
}

function renderRunsHtml(rawRuns: SinhalaAgreementRun[]): string {
  const runs = expandSinhalaRuns(rawRuns);
  return runs
    .map((r) => {
      const safe = esc(r.text);
      if (r.kind === 'enB') return `<strong class="en">${safe}</strong>`;
      if (r.kind === 'en') return `<span class="en">${safe}</span>`;
      if (r.kind === 'siUniB') return `<strong class="si-uni">${safe}</strong>`;
      if (r.kind === 'siUni') return `<span class="si-uni">${safe}</span>`;
      return `<span class="si">${safe}</span>`;
    })
    .join('');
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
    <tr><th>Chosen Plan</th><td>${esc(plan?.name || 'Privilege Plan')}</td><th>Principal Amount</th><td><strong>${esc(formatLKR(proposal.principal_amount))}</strong></td></tr>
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

/**
 * Generates the exact 4-page official Nova Green Zest Legal Agreement (Legal 8.5" x 14")
 * matching Web/Desktop: luxury double emerald/gold border frame on every page,
 * corner verification QR code on every page, Schedule (Page 1), and Sinhala Legal Clauses (Pages 2–4).
 */
export async function buildMobilePreSignAgreementHtml(params: {
  proposal: Proposal;
  investor?: Investor;
  nominees: MobileNomineeRow[];
  plan?: InvestmentPlan;
  branch?: Branch;
  bdo?: UserProfile;
  agreementNo?: string;
  arbitrationDistrict?: string;
  executionTown?: string;
  signatures?: MobilePreSignSignatures;
}): Promise<string> {
  const { proposal, investor, nominees, plan, branch, agreementNo, arbitrationDistrict, executionTown, signatures } = params;
  const principal = Number(proposal.principal_amount || 0);
  const annualRate = Number(proposal.annual_interest_rate || 0);
  const tenureMonths = Math.max(1, Number(proposal.tenure_months || 12));
  const freq = proposal.payout_frequency || 'monthly';
  const startDate = (proposal.start_date || proposal.created_at || new Date().toISOString()).slice(0, 10);
  const maturityDate = (proposal.maturity_date || startDate).slice(0, 10);

  const totalInterest = principal * (annualRate / 100) * (tenureMonths / 12);
  const isAtMaturity = freq === 'at_maturity';
  const isMonthly = freq === 'monthly';
  const isQuarterly = freq === 'quarterly';
  const isBiAnnual = freq === 'bi_annual';
  const isAnnual = freq === 'annual';

  const endValue = isAtMaturity ? principal + totalInterest : principal;
  const monthlyIncome = isAtMaturity ? 0 : totalInterest / Math.max(1, tenureMonths);

  const periodicLabel = isAtMaturity
    ? 'Harvest Income<br/>(At Maturity)'
    : isQuarterly
    ? 'Quarterly<br/>Harvest Income'
    : isBiAnnual
    ? 'Bi-Annual<br/>Harvest Income'
    : isAnnual
    ? 'Annual<br/>Harvest Income'
    : 'Monthly Average<br/>Harvest Income';

  const periodicBenefitAmount = isAtMaturity
    ? totalInterest
    : isQuarterly
    ? monthlyIncome * 3
    : isBiAnnual
    ? monthlyIncome * 6
    : isAnnual
    ? monthlyIncome * 12
    : monthlyIncome;

  const dayNum = Number(startDate.slice(8, 10)) || 1;
  const dayPadded = String(dayNum).padStart(2, '0');
  const daySuffix =
    dayNum % 10 === 1 && dayNum !== 11
      ? 'st'
      : dayNum % 10 === 2 && dayNum !== 12
      ? 'nd'
      : dayNum % 10 === 3 && dayNum !== 13
      ? 'rd'
      : 'th';
  const dueDay = isAtMaturity
    ? `At Maturity (${formatAgreementLongDate(maturityDate)})`
    : `${dayPadded}${daySuffix} Day of The Month`;

  const yearsFloat = tenureMonths / 12;
  const termLabel = Number.isInteger(yearsFloat)
    ? `${yearsFloat} Year${yearsFloat === 1 ? '' : 's'}`
    : `${yearsFloat.toFixed(1)} Years`;

  const modeLabel = isAtMaturity
    ? 'Single (At Maturity)'
    : freq.replace('_', ' ').replace(/\b\w/g, (c) => c.toUpperCase());

  const invName = (investor?.full_name || 'Investor').trim();
  const initialsName = invName
    .split(/\s+/)
    .map((p, idx, arr) => (idx === arr.length - 1 ? p : `${p[0].toUpperCase()}.`))
    .join(' ');

  const primaryNominee =
    nominees[0] ||
    (investor?.nominee_name
      ? {
          full_name: investor.nominee_name,
          nic_or_dob: (investor as unknown as { nominee_nic?: string | null }).nominee_nic || null,
        }
      : null);
  const beneficiaryLine = primaryNominee
    ? `${primaryNominee.full_name} (NIC – ${primaryNominee.nic_or_dob || '—'})`
    : '—';

  const finalAgrNo = agreementNo || proposal.proposal_no;
  const normalizedProduct = normalizeAgreementProductName(plan?.name);
  const addr = investor?.residential_address || '—';
  const nic = investor?.nic_or_passport || '—';

  const incomeItem07Label = isAtMaturity
    ? '07. Harvest Income Benefit :'
    : isMonthly
    ? '07. Monthly Average Harvest Income :'
    : `07. ${periodicLabel.replace('<br/>', ' ')} :`;
  const incomeItem07Value = isAtMaturity
    ? `Paid at Maturity — ${formatRsEquals(totalInterest)} (${numberToWordsLKR(totalInterest)})`
    : `${formatRsEquals(periodicBenefitAmount)} (${numberToWordsLKR(periodicBenefitAmount)})`;

  const dueItem08Label = isAtMaturity
    ? '08. Harvest Income Due Date:'
    : isMonthly
    ? '08. Monthly Average Harvest Income Due Date:'
    : `08. ${periodicLabel.replace('<br/>', ' ')} Due Date:`;

  const siContent = buildOfficialSinhalaAgreementContent({
    address: addr,
    nicOrPassport: nic,
    investorName: invName,
    startDate,
    tenureMonths,
    arbitrationDistrict: arbitrationDistrict || undefined,
    executionTown: executionTown || undefined,
  });

  const sigSlotHtml = signatures?.investorSvg
    ? `<div class="sig-inline">${signatures.investorSvg}</div>`
    : '';

  const verifyUrl = `${VERIFY_BASE_URL}/?a=${encodeURIComponent(finalAgrNo)}${
    proposal.proposal_no ? `&p=${encodeURIComponent(proposal.proposal_no)}` : ''
  }`;
  const qrSvg = await generateQrSvg(verifyUrl);
  const cornerQrHtml = qrSvg
    ? `<div class="qr-corner">${qrSvg}<div class="qr-lbl">Verify</div></div>`
    : '';

  const frameHtml = `
    <div class="frame-outer"></div>
    <div class="frame-inner"></div>
    ${cornerQrHtml}
  `;

  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<style>
  @font-face {
    font-family: 'GanganeeSi';
    src: url('fonts/4u_Ganganee_x.ttf') format('truetype');
    font-weight: normal;
    font-style: normal;
  }
  @page {
    size: legal;
    margin: 0;
  }
  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    background: #ffffff;
    color: #0f172a;
    font-family: Arial, Helvetica, sans-serif;
  }
  .page {
    position: relative;
    width: 612pt;
    height: 1004pt;
    padding: 58pt 64pt 62pt 64pt;
    overflow: hidden;
    page-break-after: always;
    break-after: page;
  }
  .page:last-child {
    page-break-after: auto;
    break-after: auto;
  }
  /* Double Luxury Border Frame matching Receipt */
  .frame-outer {
    position: absolute;
    left: 24pt;
    top: 24pt;
    right: 24pt;
    bottom: 24pt;
    border: 2pt solid #143627;
    pointer-events: none;
    z-index: 2;
  }
  .frame-inner {
    position: absolute;
    left: 29pt;
    top: 29pt;
    right: 29pt;
    bottom: 29pt;
    border: 1pt solid #b4924c;
    pointer-events: none;
    z-index: 2;
  }
  .p1-cream-band {
    position: absolute;
    left: 29pt;
    top: 29pt;
    right: 29pt;
    height: 154pt;
    background: #fcfbf7;
    z-index: 0;
  }
  .wm {
    position: absolute;
    left: 50%;
    top: 50%;
    transform: translate(-50%, -50%);
    width: 360pt;
    height: 360pt;
    opacity: 0.11;
    pointer-events: none;
    z-index: 0;
  }
  .page-content {
    position: relative;
    z-index: 1;
  }
  .qr-corner {
    position: absolute;
    right: 40pt;
    bottom: 42pt;
    width: 44pt;
    text-align: center;
    z-index: 3;
    background: #ffffff;
  }
  .qr-corner svg {
    width: 44pt;
    height: 44pt;
    display: block;
  }
  .qr-lbl {
    font-size: 6.2pt;
    color: #78716c;
    margin-top: 1.5pt;
  }
  .page-footer {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 38pt;
    text-align: center;
    font-size: 8.2pt;
    color: #78716c;
    z-index: 3;
  }

  /* Page 1: Schedule */
  .p1-header {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
  }
  .co-title {
    font-size: 15.5pt;
    font-weight: 700;
    color: #165c24;
    margin-bottom: 5pt;
  }
  .co-meta {
    font-size: 9.8pt;
    line-height: 1.48;
    color: #0f172a;
  }
  .co-link { color: #2563eb; }
  .logo-top {
    width: 88pt;
    height: 88pt;
    object-fit: contain;
  }
  .sched-bar {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-top: 38pt;
    font-size: 10.5pt;
    font-weight: 700;
  }
  .prod-title {
    margin-top: 30pt;
    margin-bottom: 14pt;
    font-size: 10.5pt;
    font-weight: 700;
  }
  .sec-line {
    font-size: 10pt;
    line-height: 1.55;
    margin-bottom: 4pt;
  }
  .kv-sub {
    display: flex;
    font-size: 10pt;
    line-height: 1.5;
    padding-left: 18pt;
  }
  .kv-sub .lbl { width: 120pt; flex-shrink: 0; }
  .kv-sub-long .lbl { width: 224pt; flex-shrink: 0; }
  .kv-sub .val { flex: 1; }
  table.pay-struct {
    margin-left: 126pt;
    margin-top: 6pt;
    width: calc(100% - 126pt);
    border-collapse: collapse;
    font-size: 9.2pt;
  }
  table.pay-struct th, table.pay-struct td {
    border: 0.75pt solid #1e293b;
    padding: 6pt 5pt;
    text-align: center;
    vertical-align: middle;
    font-weight: 400;
    background: transparent;
  }
  .p1-sigs {
    position: absolute;
    left: 64pt;
    right: 108pt;
    bottom: 92pt;
    display: flex;
    justify-content: space-between;
    font-size: 9.8pt;
    align-items: flex-end;
    z-index: 3;
  }
  .sig-inline {
    display: inline-block;
    width: 86pt;
    height: 26pt;
    vertical-align: middle;
    margin-left: 4pt;
  }
  .sig-inline svg { width: 100%; height: 100%; }

  /* Pages 2-4: Sinhala Legal Agreement */
  .si { font-family: 'GanganeeSi', serif; }
  .si-uni { font-family: 'Noto Sans Sinhala', 'Iskoola Pota', 'Abhaya Libre', sans-serif; }
  .en { font-family: Arial, Helvetica, sans-serif; }
  .si-hdr-right {
    text-align: right;
    font-size: 10.5pt;
    margin-bottom: 12pt;
  }
  .si-title {
    text-align: center;
    font-size: 15.5pt;
    margin-bottom: 14pt;
  }
  .si-p {
    font-size: 10.2pt;
    line-height: 1.44;
    margin-bottom: 8pt;
    text-align: justify;
  }
  .si-saha {
    text-align: center;
    font-size: 10.2pt;
    margin: 5pt 0;
  }
  .clause-row {
    display: flex;
    align-items: flex-start;
    font-size: 10.2pt;
    line-height: 1.42;
    margin-bottom: 7pt;
  }
  .clause-num {
    width: 20pt;
    flex-shrink: 0;
    font-family: Arial, Helvetica, sans-serif;
  }
  .clause-body {
    flex: 1;
    text-align: justify;
  }
  .p4-party-sigs {
    margin-top: 76pt;
    display: flex;
    justify-content: space-between;
    padding-right: 42pt;
    font-size: 10.5pt;
  }
  .p4-witnesses {
    margin-top: 84pt;
    display: flex;
    justify-content: space-between;
    padding-right: 16pt;
    font-size: 10pt;
  }
  .w-col { width: 46%; }
  .w-row { display: flex; align-items: baseline; margin-bottom: 13pt; }
  .w-lbl { width: 46pt; flex-shrink: 0; }
  .w-sep { font-family: Arial, Helvetica, sans-serif; }
</style>
</head>
<body>

  <!-- PAGE 1: SCHEDULE -->
  <div class="page">
    <div class="p1-cream-band"></div>
    <img src="ngz-logo.png" class="wm" style="top: 46%;" />
    ${frameHtml}
    <div class="page-content">
      <div class="p1-header">
        <div>
          <div class="co-title">NOVA GREEN ZEST (PVT) – LTD</div>
          <div class="co-meta">
            Register No : PV 00349123<br/>
            Head Office : No.86/C/1/1, Barns Rathwaththa Mawatha, Balangoda.<br/>
            Hot Line &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;: +94-452289814<br/>
            <span class="co-link">Email &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;: info@novagreenzest.com</span><br/>
            <span class="co-link">Web &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;: www.novagreenzest.com</span>
          </div>
        </div>
        <img src="ngz-logo.png" class="logo-top" />
      </div>

      <div class="sched-bar">
        <span>SCHEDULE</span>
        <span>AGREEMENT NO : ${esc(finalAgrNo)}</span>
      </div>

      <div class="prod-title">PRODUCT – ${esc(normalizedProduct)}</div>

      <div class="sec-line">01. Personal details for the “Purchaser”</div>
      <div class="kv-sub"><span class="lbl">i. &nbsp;&nbsp;Full Name</span><span class="val">: ${esc(invName)}</span></div>
      <div class="kv-sub"><span class="lbl">ii. &nbsp;Name with Initials</span><span class="val">: ${esc(initialsName)}</span></div>
      <div class="kv-sub"><span class="lbl">iii. Address</span><span class="val">: ${esc(addr)}</span></div>
      <div class="kv-sub"><span class="lbl">iv. &nbsp;NIC No</span><span class="val">: ${esc(nic)}</span></div>
      <div class="kv-sub"><span class="lbl">v. &nbsp;&nbsp;Name of Beneficiary</span><span class="val">: ${esc(beneficiaryLine)}</span></div>

      <div class="sec-line" style="margin-top:10pt;">02. Duration of the Agreement</div>
      <div class="kv-sub kv-sub-long"><span class="lbl">i. &nbsp;&nbsp;Date of commencement of this agreement</span><span class="val">: ${esc(formatAgreementLongDate(startDate))}</span></div>
      <div class="kv-sub kv-sub-long"><span class="lbl">ii. &nbsp;Date of termination of this agreement</span><span class="val">: ${esc(formatAgreementLongDate(maturityDate))}</span></div>
      <div class="kv-sub"><span class="lbl">iii.</span><span class="val"></span></div>

      <div class="sec-line" style="margin-top:4pt;">03. Total Contribution for Period : ${esc(formatRsEquals(principal))} (${esc(numberToWordsLKR(principal))})</div>
      <div class="sec-line">04. Cultivation Term : ${esc(termLabel)}</div>
      <div class="sec-line">05. Mode of Payment : ${esc(modeLabel)}</div>
      <div class="sec-line">06. Average Total Investment Value at the End of the Agreement : ${esc(formatRsEquals(endValue))} (${esc(numberToWordsLKR(endValue))})</div>
      <div class="sec-line">${esc(incomeItem07Label)} ${esc(incomeItem07Value)}</div>
      <div class="sec-line">${esc(dueItem08Label)} ${esc(dueDay)}</div>
      <div class="sec-line">09. Allocated extent of the Land/Trees : -</div>
      <div class="sec-line">10. Security – Land as security will be provided based on the total payment amount (as per the agreement No.11)</div>

      <div class="sec-line" style="margin-top:8pt;">11. Payment Structure</div>
      <table class="pay-struct">
        <tr>
          <th style="width:14%">Year</th>
          <th style="width:28%">Total<br/>Contribution for<br/>Period</th>
          <th style="width:28%">${periodicLabel}</th>
          <th style="width:30%">Investment Value<br/>at the End of the<br/>Agreement</th>
        </tr>
        <tr>
          <td>1</td>
          <td>${esc(formatRsEquals(principal))}</td>
          <td>${esc(formatRsEquals(periodicBenefitAmount))}</td>
          <td>${esc(formatRsEquals(endValue))}</td>
        </tr>
      </table>
    </div>
    <div class="p1-sigs">
      <div>12. Vendor Signature : .............................</div>
      <div>Purchaser Signature : ${sigSlotHtml || '...............................'}</div>
    </div>
    <div class="page-footer">Agreement: ${esc(finalAgrNo)} &nbsp;&nbsp;•&nbsp;&nbsp; Page 1 of 4</div>
  </div>

  <!-- PAGE 2: SINHALA AGREEMENT (CLAUSES 1-7) -->
  <div class="page">
    <img src="ngz-logo.png" class="wm" style="top: 50%;" />
    ${frameHtml}
    <div class="page-content">
      <div class="si-hdr-right">
        <span class="si">${esc(siContent.headerLabelSi)}</span><strong class="en">: ${esc(finalAgrNo)}</strong>
      </div>
      <div class="si-title si">${esc(siContent.titleSi)}</div>

      <div class="si-p">${renderRunsHtml(siContent.party1Runs)}</div>
      <div class="si-saha si">${esc(siContent.sahaText)}</div>
      <div class="si-p">${renderRunsHtml(siContent.party2Runs)}</div>
      <div class="si-p">${renderRunsHtml(siContent.introRuns)}</div>
      <div class="si-p">${renderRunsHtml(siContent.clausesLeadRuns)}</div>

      ${siContent.page2Clauses
        .map(
          (cl) =>
            `<div class="clause-row"><span class="clause-num">${esc(cl.num)}</span><div class="clause-body">${renderRunsHtml(cl.runs)}</div></div>`
        )
        .join('')}
    </div>
    <div class="page-footer">Agreement: ${esc(finalAgrNo)} &nbsp;&nbsp;•&nbsp;&nbsp; Page 2 of 4</div>
  </div>

  <!-- PAGE 3: SINHALA AGREEMENT (CLAUSES 8-17) -->
  <div class="page">
    <img src="ngz-logo.png" class="wm" style="top: 50%;" />
    ${frameHtml}
    <div class="page-content">
      <div class="clause-row">
        <span class="clause-num"></span>
        <div class="clause-body">${renderRunsHtml(siContent.page3ContinuationRuns)}</div>
      </div>
      ${siContent.page3Clauses
        .map(
          (cl) =>
            `<div class="clause-row"><span class="clause-num">${esc(cl.num)}</span><div class="clause-body">${renderRunsHtml(cl.runs)}</div></div>`
        )
        .join('')}
    </div>
    <div class="page-footer">Agreement: ${esc(finalAgrNo)} &nbsp;&nbsp;•&nbsp;&nbsp; Page 3 of 4</div>
  </div>

  <!-- PAGE 4: SINHALA AGREEMENT (CLAUSES 18-20 + SIGNATURES & WITNESSES) -->
  <div class="page">
    <img src="ngz-logo.png" class="wm" style="top: 57%;" />
    ${frameHtml}
    <div class="page-content">
      ${siContent.page4Clauses
        .map(
          (cl) =>
            `<div class="clause-row" style="margin-bottom:10pt;"><span class="clause-num">${esc(cl.num)}</span><div class="clause-body">${renderRunsHtml(cl.runs)}</div></div>`
        )
        .join('')}

      <div class="si-p" style="margin-top:6pt;">${renderRunsHtml(siContent.executionRuns)}</div>

      <div class="p4-party-sigs">
        <div>
          <div class="en">………………………………</div>
          <div class="si" style="margin-top:5pt;">${esc(siContent.lessorSignLabel)}</div>
        </div>
        <div>
          ${sigSlotHtml ? `<div>${sigSlotHtml}</div>` : '<div class="en">………………………………</div>'}
          <div class="si" style="margin-top:5pt;">${esc(siContent.purchaserSignLabel)}</div>
        </div>
      </div>

      <div class="p4-witnesses">
        ${[0, 1]
          .map(
            () => `<div class="w-col">
              ${siContent.witnessLabels
                .map(
                  (lblRuns) =>
                    `<div class="w-row"><span class="w-lbl">${renderRunsHtml(lblRuns)}</span><span class="w-sep"> :- ………………………………</span></div>`
                )
                .join('')}
              <div class="si" style="padding-left:46pt; margin-top:4pt;">${esc(siContent.witnessTitleLabel)}</div>
            </div>`
          )
          .join('')}
      </div>
    </div>
    <div class="page-footer">Agreement: ${esc(finalAgrNo)} &nbsp;&nbsp;•&nbsp;&nbsp; Page 4 of 4</div>
  </div>

</body>
</html>`;
}

interface MobileLuxuryReceiptSpec {
  bannerTitle: string;
  receiptNo: string;
  dateStr: string;
  timeStr: string;
  investorName: string;
  nicOrPassport: string;
  phone?: string;
  address?: string;
  rightFields: Array<[string, string]>;
  tableHead: [string, string];
  tableRows: Array<{ label: string; value: string; rowClass?: 'hi' | 'bal' }>;
  paymentMethod: string;
  amountForWords: number;
  referenceNo?: string | null;
  referenceLabel: string;
  legalNote: string;
  qrVerifyUrl: string;
  qrCaption: string;
  footerText: string;
}

async function renderMobileLuxuryReceiptHtml(spec: MobileLuxuryReceiptSpec): Promise<string> {
  const qrSvg = await generateQrSvg(spec.qrVerifyUrl);

  const methods: Array<{ key: string; label: string }> = [
    { key: 'Cash', label: 'CASH' },
    { key: 'Bank Transfer', label: 'Bank Transfer' },
    { key: 'Cheque', label: 'Cheque' },
    { key: 'Other', label: 'Other' },
  ];

  const methodCheckSvg = `<svg viewBox="0 0 12 12" style="width:9pt;height:9pt;display:block;"><path d="M2 6.3 L4.8 9.2 L10.2 2.8" stroke="#143627" stroke-width="1.8" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

  const methodsHtml = methods
    .map((m) => {
      const active = (spec.paymentMethod || '').toLowerCase() === m.key.toLowerCase();
      return `<span class="pm-opt ${active ? 'active' : ''}">
        <span class="pm-box">${active ? methodCheckSvg : ''}</span>
        <span>${esc(m.label)}</span>
      </span>`;
    })
    .join('');

  const rightFieldsHtml = spec.rightFields
    .map(([k, v]) => `<div class="kv"><span class="kv-l">${esc(k)}</span><span class="kv-v">${esc(v)}</span></div>`)
    .join('\n        ');

  const rowsHtml = spec.tableRows
    .map(
      (r) =>
        `<tr${r.rowClass ? ` class="${r.rowClass}"` : ''}><td>${esc(r.label)}</td><td style="text-align:right">${esc(
          r.value
        )}</td></tr>`
    )
    .join('\n        ');

  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<style>
  @page { size: A4; margin: 0; }
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; background: #ffffff; color: #1c1917; font-family: Arial, Helvetica, sans-serif; }
  .sheet {
    position: relative;
    width: 595pt;
    height: 840pt;
    overflow: hidden;
    padding: 46pt 52pt 40pt;
  }
  .cream-top {
    position: absolute; left: 29pt; top: 29pt; right: 29pt; height: 165pt; background: #fcfbf7; z-index: 0;
  }
  .frame-outer {
    position: absolute; left: 24pt; top: 24pt; right: 24pt; bottom: 24pt; border: 2pt solid #143627; z-index: 2; pointer-events: none;
  }
  .frame-inner {
    position: absolute; left: 29pt; top: 29pt; right: 29pt; bottom: 29pt; border: 1pt solid #b4924c; z-index: 2; pointer-events: none;
  }
  .wm {
    position: absolute; left: 50%; top: 52%; transform: translate(-50%, -50%); width: 280pt; height: 280pt; opacity: 0.08; z-index: 0; pointer-events: none;
  }
  .content { position: relative; z-index: 1; }
  .hdr { display: flex; align-items: center; gap: 16pt; padding-bottom: 14pt; border-bottom: 1.2pt solid #b4924c; }
  .logo { width: 68pt; height: 68pt; object-fit: contain; }
  .hdr-text { flex: 1; text-align: center; padding-right: 40pt; }
  .co-name { font-family: Georgia, "Times New Roman", serif; font-size: 17pt; font-weight: 700; color: #143627; }
  .co-tag { font-size: 8.2pt; font-weight: 700; letter-spacing: 2.6pt; color: #9a7b3c; margin-top: 3pt; }
  .co-addr { font-size: 8pt; color: #57534e; margin-top: 4pt; line-height: 1.45; }
  .banner {
    margin-top: 14pt; background: #143627; padding: 10pt 14pt; display: flex; justify-content: space-between; align-items: center;
  }
  .banner-title { font-family: Georgia, serif; font-size: 11.2pt; font-weight: 700; color: #f3e5c0; }
  .banner-meta { text-align: right; font-size: 8.5pt; color: #ffffff; line-height: 1.45; }
  .banner-meta strong { color: #f3e5c0; }
  .grid { display: flex; gap: 22pt; margin-top: 18pt; }
  .col { flex: 1; }
  .col-hd { font-size: 8.2pt; font-weight: 700; color: #9a7b3c; letter-spacing: 0.6pt; padding-bottom: 4pt; border-bottom: 0.8pt solid #e7e5e4; margin-bottom: 8pt; }
  .kv { display: flex; justify-content: space-between; gap: 10pt; font-size: 8.8pt; margin-bottom: 5pt; }
  .kv-l { color: #57534e; flex-shrink: 0; }
  .kv-v { font-weight: 700; color: #1c1917; text-align: right; }
  table.fin { width: 100%; border-collapse: collapse; margin-top: 16pt; }
  table.fin th {
    background: #f5f5f4; color: #143627; font-size: 8.6pt; font-weight: 700; padding: 8pt 10pt;
    border-top: 1.5pt solid #143627; border-bottom: 1.5pt solid #143627; text-align: left;
  }
  table.fin td {
    font-size: 9pt; padding: 8pt 10pt; border-bottom: 0.7pt solid #e7e5e4; color: #1c1917;
  }
  table.fin tr.hi td {
    background: #143627; color: #f3e5c0; font-weight: 700; font-size: 10pt; border: none;
  }
  table.fin tr.bal td {
    background: #fafaf9; font-weight: 700; border-bottom: 1.5pt solid #143627;
  }
  .paybox {
    margin-top: 14pt; background: #fafaf9; border: 0.8pt solid #d6d3d1; padding: 10pt 12pt;
  }
  .pm-row { display: flex; align-items: center; gap: 16pt; font-size: 8.6pt; padding-bottom: 8pt; border-bottom: 0.7pt solid #e7e5e4; }
  .pm-opt { display: inline-flex; align-items: center; gap: 5pt; color: #78716c; }
  .pm-opt.active { color: #143627; font-weight: 700; }
  .pm-box {
    width: 9.5pt; height: 9.5pt; border: 0.8pt solid #78716c; display: inline-flex; align-items: center; justify-content: center;
  }
  .pm-opt.active .pm-box { border: 1.2pt solid #143627; }
  .words-row { padding-top: 8pt; font-size: 8.6pt; color: #57534e; }
  .words-row strong { color: #1c1917; margin-left: 6pt; }
  .legal { margin-top: 12pt; font-size: 8pt; font-style: italic; color: #57534e; }
  .bottom {
    position: absolute; left: 52pt; right: 52pt; bottom: 72pt; display: flex; align-items: flex-end; justify-content: space-between; z-index: 3;
  }
  .sig-col { width: 155pt; text-align: center; }
  .sig-line { border-top: 0.9pt solid #1c1917; padding-top: 5pt; font-size: 9pt; font-weight: 700; }
  .seal-guide {
    width: 64pt; height: 64pt; border-radius: 50%; border: 0.8pt solid rgba(180, 146, 76, 0.28);
    display: flex; align-items: center; justify-content: center; margin-bottom: 4pt;
  }
  .seal-guide-inner {
    width: 55pt; height: 55pt; border-radius: 50%; border: 0.5pt solid rgba(180, 146, 76, 0.25);
  }
  .qr-col { text-align: center; width: 68pt; }
  .qr-col svg { width: 64pt; height: 64pt; display: block; margin: 0 auto; }
  .qr-cap { font-size: 6.8pt; color: #78716c; margin-top: 3pt; }
  .footer {
    position: absolute; left: 52pt; right: 52pt; bottom: 38pt; border-top: 0.7pt solid #e7e5e4;
    padding-top: 7pt; text-align: center; font-size: 7.8pt; color: #78716c; z-index: 3;
  }
</style>
</head>
<body>
<div class="sheet">
  <div class="cream-top"></div>
  <img src="ngz-logo.png" class="wm" />
  <div class="frame-outer"></div>
  <div class="frame-inner"></div>
  <div class="content">
    <div class="hdr">
      <img src="ngz-logo.png" class="logo" />
      <div class="hdr-text">
        <div class="co-name">NOVA GREEN ZEST (PVT) LTD.</div>
        <div class="co-tag">BE TODAY • BE NATURE</div>
        <div class="co-addr">
          No. 86/C/1/1, Barns Rathwaththa Mawatha, Balangoda • Reg No: PV 00349123<br/>
          Tel: +94 45 228 9814 • info@novagreenzest.com • www.novagreenzest.com
        </div>
      </div>
    </div>

    <div class="banner">
      <div class="banner-title">${esc(spec.bannerTitle)}</div>
      <div class="banner-meta">
        Receipt No: <strong>${esc(spec.receiptNo)}</strong><br/>
        Date: ${esc(spec.dateStr)} • ${esc(spec.timeStr)}
      </div>
    </div>

    <div class="grid">
      <div class="col">
        <div class="col-hd">INVESTOR DETAILS</div>
        <div class="kv"><span class="kv-l">Investor Name:</span><span class="kv-v">${esc(spec.investorName)}</span></div>
        <div class="kv"><span class="kv-l">NIC / Passport:</span><span class="kv-v">${esc(spec.nicOrPassport)}</span></div>
        <div class="kv"><span class="kv-l">Telephone:</span><span class="kv-v">${esc(spec.phone)}</span></div>
        <div class="kv"><span class="kv-l">Address:</span><span class="kv-v">${esc(spec.address)}</span></div>
      </div>
      <div class="col" style="padding-top:16pt;">
        ${rightFieldsHtml}
      </div>
    </div>

    <table class="fin">
      <thead>
        <tr>
          <th style="width:62%">${esc(spec.tableHead[0])}</th>
          <th style="width:38%;text-align:right">${esc(spec.tableHead[1])}</th>
        </tr>
      </thead>
      <tbody>
        ${rowsHtml}
      </tbody>
    </table>

    <div class="paybox">
      <div class="pm-row">
        <strong style="color:#1c1917;">Payment Method:</strong>
        ${methodsHtml}
      </div>
      <div class="words-row">
        Amount in Words: <strong>${esc(numberToWordsLKR(spec.amountForWords).toUpperCase())}</strong>
        ${spec.referenceNo ? `<div style="margin-top:4pt;font-size:8pt;">${esc(spec.referenceLabel)}: ${esc(spec.referenceNo)}</div>` : ''}
      </div>
    </div>

    <div class="legal">
      ${esc(spec.legalNote)}
    </div>
  </div>

  <div class="bottom">
    <div class="sig-col"><div class="sig-line">Authorised Signatory</div></div>
    <div class="seal-guide"><div class="seal-guide-inner"></div></div>
    <div class="qr-col">${qrSvg}<div class="qr-cap">${esc(spec.qrCaption)}</div></div>
  </div>

  <div class="footer">
    ${esc(spec.footerText)}
  </div>
</div>
</body>
</html>`;
}

/**
 * Generates the Luxury Wealth Edition Benefit Payout Receipt / Voucher (A4)
 * for Android Print / Save PDF, matching Desktop exportBenefitPayoutReceiptPdf 1:1.
 */
export async function buildMobileBenefitPayoutReceiptHtml(params: {
  receiptNo: string;
  agreementNo: string;
  proposalNo: string;
  planName: string;
  investorName: string;
  nicOrPassport: string;
  address?: string;
  phone?: string;
  installmentNo: number;
  payoutType: string;
  dueDate: string;
  paidAt?: string | null;
  status: string;
  bankReference?: string | null;
  bankName?: string | null;
  bankBranch?: string | null;
  bankAccountNo?: string | null;
  grossAmount: number;
  whtDeducted?: number;
  netPaidAmount: number;
  businessAmount?: number;
  balanceDue?: number;
  paymentMethod?: 'Cash' | 'Bank Transfer' | 'Cheque' | 'Other';
}): Promise<string> {
  const isPaid = params.status === 'paid';
  const dt = params.paidAt ? new Date(params.paidAt) : new Date();
  const dateStr = Number.isNaN(dt.getTime()) ? String(params.dueDate || '').slice(0, 10) : dt.toISOString().slice(0, 10);
  const timeStr = Number.isNaN(dt.getTime()) ? '00:00' : dt.toTimeString().slice(0, 5);
  const wht = Number(params.whtDeducted || 0);
  const businessAmt = Number(params.businessAmount || 0);
  const payoutLabel = (params.payoutType || 'BENEFIT').replace(/_/g, ' ').toUpperCase();

  const tableRows: MobileLuxuryReceiptSpec['tableRows'] = [
    { label: `Purpose: Crop Harvest Benefit (Inst #${params.installmentNo} - ${payoutLabel})`, value: '—' },
    {
      label: 'Scheduled Date  |  Settlement Date',
      value: `${params.dueDate || '—'}  |  ${params.paidAt ? params.paidAt.slice(0, 10) : 'Pending Disbursement'}`,
    },
    {
      label: 'Credited Bank & Account No',
      value: `${params.bankName || 'Nominated Bank'}${params.bankBranch ? ` (${params.bankBranch})` : ''} - Acc: ${params.bankAccountNo || 'On File'}`,
    },
  ];
  if (businessAmt > 0) {
    tableRows.push({ label: 'Contract Investment Value', value: formatLkrExact(businessAmt) });
  }
  tableRows.push({ label: 'Gross Benefit Amount', value: formatLkrExact(params.grossAmount) });
  if (wht > 0) {
    tableRows.push({ label: 'Less: Statutory WHT / AIT Deducted', value: formatLkrExact(wht) });
  }
  tableRows.push({
    label: isPaid ? 'NET BENEFIT DISBURSED' : 'NET BENEFIT PAYABLE',
    value: formatLkrExact(params.netPaidAmount),
    rowClass: 'hi',
  });
  if (params.balanceDue !== undefined) {
    tableRows.push({
      label: 'REMAINING CONTRACT BALANCE DUE',
      value: formatLkrExact(params.balanceDue),
      rowClass: 'bal',
    });
  }

  return renderMobileLuxuryReceiptHtml({
    bannerTitle: isPaid ? 'CULTIVATION BENEFIT PAYOUT RECEIPT' : 'CULTIVATION BENEFIT PAYMENT VOUCHER',
    receiptNo: params.receiptNo,
    dateStr,
    timeStr,
    investorName: params.investorName,
    nicOrPassport: params.nicOrPassport,
    phone: params.phone,
    address: params.address,
    rightFields: [
      ['Proposal Ref:', params.proposalNo || '—'],
      ['Agreement No:', params.agreementNo || '—'],
      ['Investment Plan:', params.planName || 'Privilege Plan'],
      ['Payout Status:', isPaid ? `SETTLED (#${params.installmentNo})` : `${params.status.toUpperCase()} (#${params.installmentNo})`],
    ],
    tableHead: ['DESCRIPTION OF BENEFIT PAYMENT', 'AMOUNT (LKR)'],
    tableRows,
    paymentMethod: params.paymentMethod || 'Bank Transfer',
    amountForWords: params.netPaidAmount,
    referenceNo: params.bankReference || null,
    referenceLabel: 'Bank Settlement / SLIPS Ref',
    legalNote:
      'Issued subject to bank clearance and governed by the Nova Green Zest (Pvt) Ltd. Cultivation Investment Agreement.',
    qrVerifyUrl: `${VERIFY_BASE_URL}/?a=${encodeURIComponent(params.agreementNo)}&p=${encodeURIComponent(params.proposalNo)}&i=${encodeURIComponent(params.installmentNo)}`,
    qrCaption: 'Scan to Verify Benefit',
    footerText: 'Nova Green Zest (Pvt) Ltd. (Reg: PV 00349123) • Official System-Generated Benefit Receipt',
  });
}

/**
 * Generates the Luxury Wealth Edition Official Payment / Handover Receipt (A4)
 * for Android Print / Save PDF, matching Desktop 1:1:
 * - Tick-only checkbox on Payment Method
 * - Low-opacity empty double seal guide circle (no "COMPANY SEAL" words)
 * - Scannable Live Verification QR code
 */
export async function buildMobileOfficialReceiptHtml(params: {
  receiptNo: string;
  receiptKind: 'investment_capital' | 'capital_handover';
  agreementNo: string;
  proposalNo: string;
  planName: string;
  investorName: string;
  nicOrPassport: string;
  address?: string;
  phone?: string;
  purposeOfPayment: string;
  businessAmount: number;
  previouslyPaid: number;
  currentAmount: number;
  balanceDue: number;
  paymentMethod: string;
  referenceNo?: string | null;
  paidAt: string;
}): Promise<string> {
  const isHandover = params.receiptKind === 'capital_handover';
  const dt = params.paidAt ? new Date(params.paidAt) : new Date();
  const dateStr = Number.isNaN(dt.getTime()) ? String(params.paidAt || '').slice(0, 10) : dt.toISOString().slice(0, 10);
  const timeStr = Number.isNaN(dt.getTime()) ? '00:00' : dt.toTimeString().slice(0, 5);

  const payStatusText = isHandover
    ? 'CAPITAL HANDOVER'
    : params.balanceDue <= 0.01
    ? 'PAID IN FULL'
    : 'PARTIAL INSTALLMENT';

  const cleanPurpose =
    !params.purposeOfPayment ||
    /direct counter|treasury|cultivation investment capital payment/i.test(params.purposeOfPayment)
      ? 'Short Term Crop Harvest'
      : params.purposeOfPayment;

  return renderMobileLuxuryReceiptHtml({
    bannerTitle: isHandover ? 'CULTIVATION CAPITAL HANDOVER RECEIPT' : 'CULTIVATION INVESTMENT PAYMENT RECEIPT',
    receiptNo: params.receiptNo,
    dateStr,
    timeStr,
    investorName: params.investorName,
    nicOrPassport: params.nicOrPassport,
    phone: params.phone,
    address: params.address,
    rightFields: [
      ['Proposal Ref:', params.proposalNo],
      ['Agreement No:', params.agreementNo],
      ['Investment Plan:', params.planName],
      ['Payment Status:', payStatusText],
    ],
    tableHead: ['DESCRIPTION OF PAYMENT', 'AMOUNT (LKR)'],
    tableRows: [
      { label: `Purpose: ${cleanPurpose}`, value: '—' },
      { label: 'Total Cultivation Investment Value', value: formatLkrExact(params.businessAmount) },
      { label: 'Less: Cumulative Amount Previously Paid', value: formatLkrExact(params.previouslyPaid) },
      { label: isHandover ? 'CURRENT CAPITAL HANDOVER' : 'CURRENT PAYMENT RECEIVED', value: formatLkrExact(params.currentAmount), rowClass: 'hi' },
      { label: 'REMAINING BALANCE DUE', value: formatLkrExact(params.balanceDue), rowClass: 'bal' },
    ],
    paymentMethod: params.paymentMethod,
    amountForWords: params.currentAmount,
    referenceNo: params.referenceNo,
    referenceLabel: 'Bank / Cheque Reference',
    legalNote:
      'Issued subject to realization of cheques/transfers and governed by the Nova Green Zest (Pvt) Ltd. Cultivation Investment Agreement.',
    qrVerifyUrl: `${VERIFY_BASE_URL}/?r=${encodeURIComponent(params.receiptNo)}&p=${encodeURIComponent(params.proposalNo)}`,
    qrCaption: 'Scan to Verify Receipt',
    footerText: 'Nova Green Zest (Pvt) Ltd. (Reg: PV 00349123) • Official System-Generated Legal Receipt',
  });
}
