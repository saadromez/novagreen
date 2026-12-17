import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import { containsSinhalaUnicode, splitMixedSinhalaSegments } from '@novagreen/shared';

export interface ProposalTemplateFillParams {
  proposalNo: string;
  agreementNo?: string;
  planName: string;
  principalAmount: number;
  annualInterestRate: number;
  tenureMonths: number;
  payoutFrequency: string;
  startDate: string;
  maturityDate: string;
  investorName: string;
  nicOrPassport: string;
  dob?: string | null;
  phone: string;
  address: string;
  occupation?: string | null;
  nomineeName?: string | null;
  nomineeNic?: string | null;
  nomineeRelationship?: string | null;
  bankHolder?: string | null;
  bankName?: string | null;
  bankAccountNo?: string | null;
  bankBranch?: string | null;
  advisorName?: string;
  advisorCode?: string;
  advisorBranch?: string;
  advisorRegion?: string;
  advisorZone?: string;
  status?: string;
  paymentMethod?: 'Cash' | 'Cheque';
  zmRmSignatureNote?: string;
  dataCheckedBy?: string;
  dataEnteredBy?: string;
  approvedByName?: string;
}

const INK = rgb(0.06, 0.1, 0.16);
const FOREST = rgb(0.05, 0.29, 0.12);

function sanitizeWinAnsi(text: string): string {
  return String(text || '')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\u00A0/g, ' ')
    .replace(/[^\x00-\xFF]/g, '');
}

function measureMixedWidth(text: string, size: number, enFont: PDFFont, siFont: PDFFont): number {
  let total = 0;
  for (const seg of splitMixedSinhalaSegments(text)) {
    const clean = seg.isSinhala ? seg.text : sanitizeWinAnsi(seg.text);
    if (!clean) continue;
    total += (seg.isSinhala ? siFont : enFont).widthOfTextAtSize(clean, size);
  }
  return total;
}

function drawMixedPdfText(opts: {
  page: PDFPage;
  text: string;
  x: number;
  y: number;
  size: number;
  maxWidth?: number;
  enFont: PDFFont;
  siFont: PDFFont;
  color?: ReturnType<typeof rgb>;
  alignCenter?: boolean;
}) {
  const raw = (opts.text || '').trim();
  if (!raw) return;
  let size = opts.size;
  if (opts.maxWidth && opts.maxWidth > 0) {
    while (size > 6.0 && measureMixedWidth(raw, size, opts.enFont, opts.siFont) > opts.maxWidth) {
      size -= 0.4;
    }
  }
  const totalW = measureMixedWidth(raw, size, opts.enFont, opts.siFont);
  let cx = opts.alignCenter ? opts.x - totalW / 2 : opts.x;
  const color = opts.color ?? INK;
  for (const seg of splitMixedSinhalaSegments(raw)) {
    const clean = seg.isSinhala ? seg.text : sanitizeWinAnsi(seg.text);
    if (!clean) continue;
    const f = seg.isSinhala ? opts.siFont : opts.enFont;
    opts.page.drawText(clean, { x: cx, y: opts.y, size, font: f, color });
    cx += f.widthOfTextAtSize(clean, size);
  }
}

function drawCharGrid(opts: {
  page: PDFPage;
  text: string;
  startX: number;
  boxW: number;
  cols: number;
  y: number;
  font: PDFFont;
  siFont?: PDFFont;
  size?: number;
}) {
  const { page, text, startX, boxW, cols, y, font, siFont, size = 9.5 } = opts;
  const clean = (text || '').trim();
  if (!clean) return;
  if (containsSinhalaUnicode(clean) && siFont) {
    page.drawRectangle({
      x: startX + 1.5,
      y: y - 3,
      width: boxW * cols - 3,
      height: 13.5,
      color: rgb(1, 1, 1),
    });
    drawMixedPdfText({
      page,
      text: clean,
      x: startX + 4,
      y,
      size: size + 0.5,
      maxWidth: boxW * cols - 8,
      enFont: font,
      siFont,
      color: INK,
    });
    return;
  }
  const ascii = sanitizeWinAnsi(clean);
  const chars = ascii.slice(0, cols).split('');
  chars.forEach((ch, idx) => {
    if (!ch || ch === ' ') return;
    const w = font.widthOfTextAtSize(ch, size);
    const cx = startX + idx * boxW + (boxW - w) / 2;
    page.drawText(ch, { x: cx, y, size, font, color: INK });
  });
}

function drawCheckMark(page: PDFPage, x: number, y: number, font: PDFFont) {
  // Draw a crisp checkmark squarely centered inside a 13x13 box
  page.drawLine({
    start: { x: x + 2.5, y: y + 1.2 },
    end: { x: x + 5.2, y: y - 1.8 },
    thickness: 1.6,
    color: FOREST,
  });
  page.drawLine({
    start: { x: x + 5.2, y: y - 1.8 },
    end: { x: x + 10.5, y: y + 4.8 },
    thickness: 1.6,
    color: FOREST,
  });
  void font;
}

function drawDateBoxes(opts: {
  page: PDFPage;
  isoDate?: string | null;
  ddX: number;
  mmX: number;
  yyyyX: number;
  boxW: number;
  y: number;
  font: PDFFont;
}) {
  const clean = (opts.isoDate || '').slice(0, 10);
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(clean);
  if (!m) return;
  const [, yyyy, mm, dd] = m;
  drawCharGrid({ page: opts.page, text: dd, startX: opts.ddX, boxW: opts.boxW, cols: 2, y: opts.y, font: opts.font });
  drawCharGrid({ page: opts.page, text: mm, startX: opts.mmX, boxW: opts.boxW, cols: 2, y: opts.y, font: opts.font });
  drawCharGrid({ page: opts.page, text: yyyy, startX: opts.yyyyX, boxW: opts.boxW, cols: 4, y: opts.y, font: opts.font });
}

function drawSmartBoxValue(opts: {
  page: PDFPage;
  text: string;
  startX: number;
  boxW: number;
  cols: number;
  y: number;
  font: PDFFont;
  siFont?: PDFFont;
}) {
  const clean = (opts.text || '').trim();
  if (!clean) return;
  const hasSi = containsSinhalaUnicode(clean) && Boolean(opts.siFont);
  if (!hasSi && clean.length <= opts.cols) {
    drawCharGrid({
      page: opts.page,
      text: clean,
      startX: opts.startX,
      boxW: opts.boxW,
      cols: opts.cols,
      y: opts.y,
      font: opts.font,
      siFont: opts.siFont,
    });
  } else {
    opts.page.drawRectangle({
      x: opts.startX + 1.5,
      y: opts.y - 3,
      width: opts.boxW * opts.cols - 3,
      height: 13.5,
      color: rgb(1, 1, 1),
    });
    drawMixedPdfText({
      page: opts.page,
      text: clean,
      x: opts.startX + 4,
      y: opts.y,
      size: hasSi ? 9.5 : 9,
      maxWidth: opts.boxW * opts.cols - 8,
      enFont: opts.font,
      siFont: opts.siFont || opts.font,
      color: INK,
    });
  }
}

export async function generateExactProposalPdfBytes(
  params: ProposalTemplateFillParams
): Promise<Uint8Array> {
  const tplRes = await fetch('/templates/NGZ_Proposal_Template.pdf');
  if (!tplRes.ok) {
    throw new Error('Unable to load official Proposal_Template.pdf');
  }
  const tplBytes = await tplRes.arrayBuffer();
  const pdfDoc = await PDFDocument.load(tplBytes);
  pdfDoc.registerFontkit(fontkit);
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const boldFont = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  const allValues = Object.values(params).map((v) => String(v ?? '')).join(' ');
  let siFont: PDFFont = font;
  if (containsSinhalaUnicode(allValues)) {
    const siRes = await fetch('/fonts/4u_Ganganee_x.ttf').catch(() => null);
    if (siRes && siRes.ok) {
      siFont = await pdfDoc.embedFont(await siRes.arrayBuffer());
    }
  }

  const pages = pdfDoc.getPages();
  const p1 = pages[0];
  const p2 = pages[1];

  // ========== PAGE 1 ==========
  const agrNo = params.agreementNo || params.proposalNo.replace('PROP', 'NGZ');
  p1.drawText(sanitizeWinAnsi(params.proposalNo || ''), { x: 477, y: 763, size: 8.8, font: boldFont, color: INK });
  p1.drawText(sanitizeWinAnsi(agrNo), { x: 477, y: 727, size: 8.8, font: boldFont, color: INK });

  const rawInvName = (params.investorName || '').trim();
  const fullUpper = containsSinhalaUnicode(rawInvName) ? rawInvName : rawInvName.toUpperCase();
  const colW = (583.5 - 132.5) / 27; // 16.7037
  // 1.1 Full Name (2 rows x 27 chars, or Sinhala single line)
  if (containsSinhalaUnicode(rawInvName)) {
    drawCharGrid({ page: p1, text: rawInvName, startX: 132.5, boxW: colW, cols: 27, y: 667, font: boldFont, siFont });
  } else {
    drawCharGrid({ page: p1, text: fullUpper.slice(0, 27), startX: 132.5, boxW: colW, cols: 27, y: 667, font: boldFont, siFont });
    if (fullUpper.length > 27) {
      drawCharGrid({ page: p1, text: fullUpper.slice(27, 54), startX: 132.5, boxW: colW, cols: 27, y: 650, font: boldFont, siFont });
    }
  }

  // 1.2 Name with Initials
  const initialsName = containsSinhalaUnicode(rawInvName)
    ? rawInvName
    : rawInvName
        .split(/\s+/)
        .filter(Boolean)
        .map((p, idx, arr) => (idx === arr.length - 1 ? p : `${p[0].toUpperCase()}.`))
        .join(' ')
        .toUpperCase();
  drawCharGrid({ page: p1, text: initialsName, startX: 132.5, boxW: colW, cols: 27, y: 594, font: boldFont, siFont });

  // 1.3 Address (2 rows x 27 chars, or compact wrap if > 54 or Sinhala Unicode)
  const rawAddr = (params.address || '').trim();
  const addrUpper = containsSinhalaUnicode(rawAddr) ? rawAddr : rawAddr.toUpperCase();
  if (!containsSinhalaUnicode(rawAddr) && addrUpper.length <= 54) {
    drawCharGrid({ page: p1, text: addrUpper.slice(0, 27), startX: 132.5, boxW: colW, cols: 27, y: 555, font, siFont });
    if (addrUpper.length > 27) {
      drawCharGrid({ page: p1, text: addrUpper.slice(27, 54), startX: 132.5, boxW: colW, cols: 27, y: 538, font, siFont });
    }
  } else {
    if (containsSinhalaUnicode(rawAddr)) {
      p1.drawRectangle({ x: 134, y: 552, width: 448, height: 13.5, color: rgb(1, 1, 1) });
      p1.drawRectangle({ x: 134, y: 535, width: 448, height: 13.5, color: rgb(1, 1, 1) });
    }
    const line1 = addrUpper.slice(0, 62);
    const line2 = addrUpper.slice(62, 124);
    drawMixedPdfText({ page: p1, text: line1, x: 137, y: 555, size: 9.2, maxWidth: 442, enFont: font, siFont, color: INK });
    if (line2) {
      drawMixedPdfText({ page: p1, text: line2, x: 137, y: 538, size: 9.2, maxWidth: 442, enFont: font, siFont, color: INK });
    }
  }

  // 1.4 Phone No (10 boxes)
  const cleanPhone = (params.phone || '').replace(/\s+/g, '').replace(/^\+?94/, '0');
  drawCharGrid({ page: p1, text: cleanPhone, startX: 132.5, boxW: colW, cols: 10, y: 503, font: boldFont, siFont });

  // 1.5 Date of Birth
  drawDateBoxes({
    page: p1,
    isoDate: params.dob,
    ddX: 437,
    mmX: 480,
    yyyyX: 521,
    boxW: 16.5,
    y: 504,
    font: boldFont,
  });

  // 1.6 NIC / DL / Passport (12-box grid starting at x=204)
  drawSmartBoxValue({
    page: p1,
    text: (params.nicOrPassport || '').toUpperCase(),
    startX: 204,
    boxW: 16.0,
    cols: 12,
    y: 452,
    font: boldFont,
    siFont,
  });

  // 1.7 Occupation
  if (params.occupation) {
    const occTxt = containsSinhalaUnicode(params.occupation) ? params.occupation : params.occupation.toUpperCase();
    drawMixedPdfText({ page: p1, text: occTxt, x: 150, y: 404, size: 9.2, maxWidth: 420, enFont: font, siFont, color: INK });
  }

  // 02. Details of Nominee (Row 1)
  if (params.nomineeName) {
    const nName = containsSinhalaUnicode(params.nomineeName) ? params.nomineeName : params.nomineeName.toUpperCase();
    const nNic = (params.nomineeNic || '-').toUpperCase();
    const nRel = containsSinhalaUnicode(params.nomineeRelationship)
      ? params.nomineeRelationship || '-'
      : (params.nomineeRelationship || '-').toUpperCase();
    drawMixedPdfText({ page: p1, text: nName.slice(0, 44), x: 38, y: 298, size: 8.8, maxWidth: 278, enFont: boldFont, siFont, color: INK });
    drawMixedPdfText({ page: p1, text: nNic, x: 324, y: 298, size: 8.8, maxWidth: 120, enFont: font, siFont, color: INK });
    drawMixedPdfText({ page: p1, text: nRel, x: 452, y: 298, size: 8.8, maxWidth: 88, enFont: font, siFont, color: INK });
    p1.drawText('100%', { x: 547, y: 298, size: 8.8, font: boldFont, color: INK });
  }

  // 03. Details of Cultivation Investment
  const pnLower = (params.planName || '').toLowerCase();
  const isAgar = pnLower.includes('agar');
  const isPriv1 = pnLower.includes('01') || (pnLower.includes('priv') && !pnLower.includes('02'));
  const isPriv2 = pnLower.includes('02');
  const isGold = pnLower.includes('gold');
  const isOther = !isAgar && !isPriv1 && !isPriv2 && !isGold;

  if (isAgar) drawCheckMark(p1, 288, 193, boldFont);
  if (isPriv1) drawCheckMark(p1, 288, 171, boldFont);
  if (isPriv2) drawCheckMark(p1, 288, 149, boldFont);
  if (isGold) drawCheckMark(p1, 511, 193, boldFont);
  if (isOther) {
    drawCheckMark(p1, 511, 171, boldFont);
    const otherTxt = (params.planName || '').slice(0, 22);
    drawMixedPdfText({ page: p1, text: otherTxt, x: 416, y: 170, size: 7.4, maxWidth: 90, enFont: boldFont, siFont, color: INK });
  }

  // 3.2 Investment Period (Years)
  const yearsStr =
    params.tenureMonths % 12 === 0
      ? String(params.tenureMonths / 12)
      : (params.tenureMonths / 12).toFixed(1);
  p1.drawText(yearsStr, { x: 229, y: 119, size: 9.5, font: boldFont, color: INK });

  // 3.3 Payment Method & 3.4 Single Installment
  if (params.paymentMethod === 'Cheque') {
    drawCheckMark(p1, 511, 105, boldFont);
  } else {
    drawCheckMark(p1, 511, 127, boldFont);
  }
  drawCheckMark(p1, 288, 80, boldFont);

  // ========== PAGE 2 ==========
  const totalInterest =
    params.principalAmount * (params.annualInterestRate / 100) * (params.tenureMonths / 12);
  const benefitMonthly = totalInterest / Math.max(1, params.tenureMonths);
  const periodicAmount =
    params.payoutFrequency === 'annual'
      ? benefitMonthly * 12
      : params.payoutFrequency === 'at_maturity'
      ? totalInterest
      : benefitMonthly;

  const box12W = (346 - 140) / 12; // 17.166
  // 3.5 Investment Amount
  const principalStr = Math.round(params.principalAmount).toLocaleString('en-US');
  drawCharGrid({ page: p2, text: principalStr, startX: 140, boxW: box12W, cols: 12, y: 819, font: boldFont });

  // 3.6 Benefit Method
  if (params.payoutFrequency === 'monthly') drawCheckMark(p2, 220, 768, boldFont);
  else if (params.payoutFrequency === 'annual' || params.payoutFrequency === 'quarterly') drawCheckMark(p2, 220, 745, boldFont);
  else drawCheckMark(p2, 220, 719, boldFont);

  // 3.7 Benefit Date (day of month)
  const benefitDay = (params.startDate || '').slice(8, 10);
  drawCharGrid({ page: p2, text: benefitDay, startX: 429, boxW: 17.5, cols: 2, y: 772, font: boldFont });

  // 3.8 Benefit Amount
  const benefitStr = Math.round(periodicAmount).toLocaleString('en-US');
  drawCharGrid({ page: p2, text: benefitStr, startX: 140, boxW: box12W, cols: 12, y: 681, font: boldFont });

  // 3.9 Investment Maturity Date
  drawDateBoxes({
    page: p2,
    isoDate: params.maturityDate,
    ddX: 194,
    mmX: 238,
    yyyyX: 281,
    boxW: 17.3,
    y: 621,
    font: boldFont,
  });

  // 3.10 Investment Maturity Benefits
  const maturityTotalStr = Math.round(params.principalAmount + totalInterest).toLocaleString('en-US');
  const bankBoxW = (399 - 194) / 12; // 17.083
  drawCharGrid({ page: p2, text: maturityTotalStr, startX: 194, boxW: bankBoxW, cols: 12, y: 563, font: boldFont });

  // 04. Bank Details
  drawSmartBoxValue({
    page: p2,
    text: containsSinhalaUnicode(params.bankHolder || params.investorName)
      ? (params.bankHolder || params.investorName || '').trim()
      : (params.bankHolder || params.investorName || '').toUpperCase(),
    startX: 194,
    boxW: bankBoxW,
    cols: 12,
    y: 477,
    font: boldFont,
    siFont,
  });
  drawSmartBoxValue({
    page: p2,
    text: containsSinhalaUnicode(params.bankName) ? (params.bankName || '').trim() : (params.bankName || '').toUpperCase(),
    startX: 194,
    boxW: bankBoxW,
    cols: 12,
    y: 446,
    font: boldFont,
    siFont,
  });
  drawSmartBoxValue({
    page: p2,
    text: (params.bankAccountNo || '').toUpperCase(),
    startX: 194,
    boxW: bankBoxW,
    cols: 12,
    y: 415,
    font: boldFont,
    siFont,
  });
  drawSmartBoxValue({
    page: p2,
    text: containsSinhalaUnicode(params.bankBranch) ? (params.bankBranch || '').trim() : (params.bankBranch || '').toUpperCase(),
    startX: 194,
    boxW: bankBoxW,
    cols: 12,
    y: 385,
    font: boldFont,
    siFont,
  });

  // Applicant Declaration Date
  p2.drawText((params.startDate || '').slice(0, 10), { x: 268, y: 320, size: 8.8, font: boldFont, color: INK });

  // Advisor Details
  const advName = containsSinhalaUnicode(params.advisorName) ? params.advisorName || '-' : (params.advisorName || '-').toUpperCase();
  const advCode = (params.advisorCode || '-').toUpperCase();
  const advBranch = containsSinhalaUnicode(params.advisorBranch) ? params.advisorBranch || '-' : (params.advisorBranch || '-').toUpperCase();
  const advRegion = containsSinhalaUnicode(params.advisorRegion) ? params.advisorRegion || '-' : (params.advisorRegion || '-').toUpperCase();
  const advZone = containsSinhalaUnicode(params.advisorZone) ? params.advisorZone || '-' : (params.advisorZone || '-').toUpperCase();
  drawMixedPdfText({ page: p2, text: advName, x: 132, y: 233, size: 8.5, maxWidth: 220, enFont: boldFont, siFont, color: INK });
  drawMixedPdfText({ page: p2, text: advCode, x: 132, y: 211, size: 8.5, maxWidth: 220, enFont: font, siFont, color: INK });
  drawMixedPdfText({ page: p2, text: advBranch, x: 132, y: 189, size: 8.5, maxWidth: 220, enFont: font, siFont, color: INK });
  drawMixedPdfText({ page: p2, text: advRegion, x: 132, y: 167, size: 8.5, maxWidth: 220, enFont: font, siFont, color: INK });
  drawMixedPdfText({ page: p2, text: advZone, x: 132, y: 145, size: 8.5, maxWidth: 220, enFont: font, siFont, color: INK });
  p2.drawText((params.startDate || '').slice(0, 10), { x: 42, y: 112, size: 8.2, font, color: INK });
  if (params.zmRmSignatureNote) {
    const zmNote = params.zmRmSignatureNote.slice(0, 34);
    drawMixedPdfText({ page: p2, text: zmNote, x: 184, y: 80, size: 8.0, maxWidth: 160, enFont: boldFont, siFont, color: FOREST });
  }

  // FOR HEAD OFFICE USE ONLY (display real staff names, auto-fitted cleanly inside each white box)
  const hoCenterX = 490;
  const hoMaxW = 122;
  const drawHoLabel = (rawTxt: string, y: number, color = FOREST) => {
    const txt = containsSinhalaUnicode(rawTxt) ? rawTxt.trim() : rawTxt.trim().toUpperCase();
    if (!txt) return;
    drawMixedPdfText({
      page: p2,
      text: txt,
      x: hoCenterX,
      y,
      size: 8.4,
      maxWidth: hoMaxW,
      enFont: boldFont,
      siFont,
      color,
      alignCenter: true,
    });
  };

  const enteredName = params.dataEnteredBy || params.advisorName || (params.status === 'approved' ? 'ENTERED' : '');
  const checkedName =
    params.dataCheckedBy || (params.status === 'approved' ? params.approvedByName || 'VERIFIED' : '');
  const approvedName =
    params.status === 'approved' ? params.approvedByName || 'APPROVED & SCHEDULED' : '';

  if (checkedName) drawHoLabel(checkedName, 200, INK);
  if (enteredName) drawHoLabel(enteredName, 150, INK);
  if (approvedName) drawHoLabel(approvedName, 96, FOREST);

  return await pdfDoc.save();
}
