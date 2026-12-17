'use client';

import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import QRCode from 'qrcode';
import { PDFDocument } from 'pdf-lib';
import { appendOfficialSinhalaAgreementPages } from './agreementPdfTemplate';
import { generateExactProposalPdfBytes, type ProposalTemplateFillParams } from './proposalPdfTemplate';
import {
  containsSinhalaUnicode,
  formatLKR,
  normalizeAgreementProductName,
  numberToWordsLKR,
  splitMixedSinhalaSegments,
  type InvestmentPlan,
  type Investor,
  type InvestorDocument,
  type InvestorPayout,
  type Proposal,
  type UserProfile,
  type WhtScheduleRow,
} from '@novagreen/shared';

export interface ExcelFormulaCell {
  cell: string;
  formula: string;
  value?: number;
}

export interface ExcelSheetConfig {
  sheetName: string;
  rows: Array<Record<string, string | number | boolean | null | undefined>>;
  formulaCells?: ExcelFormulaCell[];
}

export function exportMultiSheetExcel(sheets: ExcelSheetConfig[], filename: string) {
  const wb = XLSX.utils.book_new();
  for (const s of sheets) {
    const safeName = s.sheetName.slice(0, 31).replace(/[\\/?*[\]]/g, '_');
    const ws = XLSX.utils.json_to_sheet(
      s.rows.length > 0 ? s.rows : [{ Info: 'No records available' }]
    );

    if (s.formulaCells && s.formulaCells.length > 0) {
      for (const fc of s.formulaCells) {
        ws[fc.cell] = {
          t: 'n',
          f: fc.formula.startsWith('=') ? fc.formula.slice(1) : fc.formula,
          v: fc.value ?? 0,
        };
      }
      // Expand sheet !ref range if any formula cell lands beyond auto range
      if (ws['!ref']) {
        const range = XLSX.utils.decode_range(ws['!ref']);
        for (const fc of s.formulaCells) {
          const decoded = XLSX.utils.decode_cell(fc.cell);
          if (decoded.r > range.e.r) range.e.r = decoded.r;
          if (decoded.c > range.e.c) range.e.c = decoded.c;
        }
        ws['!ref'] = XLSX.utils.encode_range(range);
      }
    }

    // Auto-size columns reasonably for auditor readability
    if (s.rows.length > 0) {
      const headers = Object.keys(s.rows[0]);
      ws['!cols'] = headers.map((h) => ({ wch: Math.min(36, Math.max(h.length + 4, 16)) }));
    }

    XLSX.utils.book_append_sheet(wb, ws, safeName);
  }
  XLSX.writeFile(wb, filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`);
}

export function exportCsvFile(
  rows: Array<Record<string, unknown>>,
  filename: string
) {
  if (!rows || rows.length === 0) {
    const blob = new Blob(['No records available\n'], { type: 'text/csv;charset=utf-8;' });
    triggerBlobDownload(blob, filename.endsWith('.csv') ? filename : `${filename}.csv`);
    return;
  }
  const headers = Object.keys(rows[0]);
  const escape = (val: unknown) => {
    const s = val === null || val === undefined ? '' : String(val);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [
    headers.map(escape).join(','),
    ...rows.map((r) => headers.map((h) => escape(r[h])).join(',')),
  ];
  const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  triggerBlobDownload(blob, filename.endsWith('.csv') ? filename : `${filename}.csv`);
}

export function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export interface PdfReportConfig {
  title: string;
  subtitle?: string;
  summaryCards?: Array<{ label: string; value: string }>;
  columns: string[];
  rows: Array<Array<string | number>>;
  filename: string;
  orientation?: 'portrait' | 'landscape';
}

export async function exportBrandedPdf(config: PdfReportConfig) {
  const doc = new jsPDF({
    orientation: config.orientation || 'landscape',
    unit: 'pt',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const logoUrl = await fetchNgzLogoDataUrl();
  drawPdfWatermark(doc, logoUrl, 260);

  doc.setFillColor(13, 74, 31);
  doc.rect(0, 0, pageWidth, 64, 'F');
  doc.setFillColor(196, 227, 68);
  doc.rect(0, 62, pageWidth, 4, 'F');

  if (logoUrl) {
    doc.setFillColor(255, 255, 255);
    doc.roundedRect(24, 10, 44, 44, 6, 6, 'F');
    doc.addImage(logoUrl, 'PNG', 26, 12, 40, 40);
  }

  doc.setTextColor(255, 255, 255);
  doc.setFontSize(16);
  doc.setFont('helvetica', 'bold');
  doc.text('NOVA GREEN ZEST (PVT) LTD — ENTERPRISE ACCOUNTING', logoUrl ? 78 : 32, 28);

  doc.setTextColor(196, 227, 68);
  doc.setFontSize(11);
  doc.text(config.title, logoUrl ? 78 : 32, 48);

  doc.setTextColor(210, 232, 218);
  doc.setFontSize(9);
  doc.setFont('helvetica', 'normal');
  doc.text(`Generated: ${new Date().toLocaleString('en-LK')}`, pageWidth - 32, 28, { align: 'right' });
  if (config.subtitle) {
    doc.text(config.subtitle, pageWidth - 32, 48, { align: 'right' });
  }

  let currentY = 84;

  if (config.summaryCards && config.summaryCards.length > 0) {
    const cards = config.summaryCards.slice(0, 5);
    const cardW = (pageWidth - 64 - (cards.length - 1) * 10) / cards.length;
    cards.forEach((c, idx) => {
      const x = 32 + idx * (cardW + 10);
      doc.setFillColor(244, 250, 246);
      doc.roundedRect(x, currentY, cardW, 44, 6, 6, 'F');
      doc.setTextColor(100, 116, 139);
      doc.setFontSize(8);
      doc.setFont('helvetica', 'normal');
      doc.text(c.label.toUpperCase(), x + 10, currentY + 16);
      doc.setTextColor(13, 74, 31);
      doc.setFontSize(11);
      doc.setFont('helvetica', 'bold');
      doc.text(c.value, x + 10, currentY + 34);
    });
    currentY += 60;
  }

  autoTable(doc, {
    startY: currentY,
    head: [config.columns],
    body: config.rows,
    theme: 'grid',
    styles: {
      fontSize: 8.5,
      cellPadding: 6,
      textColor: [30, 41, 59],
    },
    headStyles: {
      fillColor: [13, 74, 31],
      textColor: [196, 227, 68],
      fontStyle: 'bold',
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
    margin: { left: 32, right: 32 },
  });

  doc.save(config.filename.endsWith('.pdf') ? config.filename : `${config.filename}.pdf`);
}

export async function exportWhtCertificatePdf(row: WhtScheduleRow, companyName = 'Nova Green Zest (Pvt) Ltd.') {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
  const pw = doc.internal.pageSize.getWidth();
  const logoUrl = await fetchNgzLogoDataUrl();
  drawPdfWatermark(doc, logoUrl, 300);

  doc.setFillColor(13, 74, 31);
  doc.rect(0, 0, pw, 82, 'F');
  doc.setFillColor(196, 227, 68);
  doc.rect(0, 80, pw, 4, 'F');

  if (logoUrl) {
    doc.setFillColor(255, 255, 255);
    doc.roundedRect(32, 16, 50, 50, 8, 8, 'F');
    doc.addImage(logoUrl, 'PNG', 35, 19, 44, 44);
  }

  doc.setTextColor(255, 255, 255);
  doc.setFontSize(16);
  doc.setFont('helvetica', 'bold');
  doc.text(companyName.toUpperCase(), logoUrl ? 94 : 36, 34);

  doc.setTextColor(196, 227, 68);
  doc.setFontSize(11);
  doc.text('CERTIFICATE OF ADVANCE INCOME / WITHHOLDING TAX (WHT / AIT)', logoUrl ? 94 : 36, 58);

  doc.setTextColor(30, 41, 59);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.text(`Issue Date: ${new Date().toLocaleDateString('en-LK')}`, 36, 112);
  doc.text(`Certificate Ref: WHT-${row.proposalNo}-${row.payoutId.slice(0, 6).toUpperCase()}`, pw - 36, 112, {
    align: 'right',
  });

  autoTable(doc, {
    startY: 132,
    head: [['Particulars', 'Details']],
    body: [
      ['Investor Full Name', row.investorName],
      ['Investor Code', row.investorCode || 'N/A'],
      ['NIC / Passport / TIN', row.nicOrTin],
      ['Investment Proposal Ref', row.proposalNo],
      ['Payout Due Date / Paid Date', `${row.dueDate}${row.paidDate ? ` (Settled ${row.paidDate})` : ''}`],
      ['Bank Settlement Reference', row.bankReference || 'Scheduled'],
      ['Gross Interest Amount (LKR)', formatLKR(row.grossInterest)],
      ['Applied WHT / AIT Rate', `${row.whtRatePct}%`],
      ['Tax Deducted at Source (LKR)', formatLKR(row.whtDeducted)],
      ['Net Interest Disbursed (LKR)', formatLKR(row.netPayable)],
    ],
    theme: 'grid',
    headStyles: { fillColor: [13, 74, 31], textColor: [196, 227, 68] },
    styles: { fontSize: 10, cellPadding: 8 },
    margin: { left: 36, right: 36 },
  });

  doc.setFontSize(8.5);
  doc.setTextColor(100, 116, 139);
  doc.text(
    'Note: This system-generated statement supports Inland Revenue Department (IRD) RAMIS WHT schedules. Official statutory audit sign-off remains the responsibility of the Company Chartered Accountant.',
    36,
    520,
    { maxWidth: pw - 72 }
  );

  doc.save(`WHT_Certificate_${row.investorName.replace(/\s+/g, '_')}_${row.proposalNo}.pdf`);
}

async function fetchNgzLogoDataUrl(): Promise<string | null> {
  if (typeof window === 'undefined') return null;
  try {
    const res = await fetch('/ngz-logo.png');
    if (!res.ok) return null;
    const blob = await res.blob();
    return await new Promise((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(typeof reader.result === 'string' ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

function drawPdfWatermark(doc: jsPDF, logoUrl: string | null, size = 300) {
  if (!logoUrl) return;
  const pw = doc.internal.pageSize.getWidth();
  const ph = doc.internal.pageSize.getHeight();
  const x = (pw - size) / 2;
  const y = (ph - size) / 2;
  try {
    const anyDoc = doc as unknown as {
      saveGraphicsState?: () => void;
      restoreGraphicsState?: () => void;
      setGState?: (g: unknown) => void;
      GState?: new (opts: { opacity: number }) => unknown;
    };
    if (anyDoc.saveGraphicsState && anyDoc.setGState && anyDoc.GState && anyDoc.restoreGraphicsState) {
      anyDoc.saveGraphicsState();
      anyDoc.setGState(new anyDoc.GState({ opacity: 0.08 }));
      doc.addImage(logoUrl, 'PNG', x, y, size, size);
      anyDoc.restoreGraphicsState();
      return;
    }
  } catch {
    // Fallback below if graphics state unavailable
  }
  doc.addImage(logoUrl, 'PNG', x, y, size, size);
}

function drawCheckOption(doc: jsPDF, x: number, y: number, label: string, checked: boolean) {
  doc.setDrawColor(100, 116, 139);
  doc.setLineWidth(0.8);
  doc.rect(x, y - 8, 9, 9);
  if (checked) {
    doc.setFillColor(13, 74, 31);
    doc.rect(x + 1.5, y - 6.5, 6, 6, 'F');
  }
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', checked ? 'bold' : 'normal');
  doc.setFontSize(8.5);
  doc.text(label, x + 13, y);
}

export async function exportNGZProposalPdf(params: ProposalTemplateFillParams) {
  const bytes = await generateExactProposalPdfBytes(params);
  const blob = new Blob([bytes.buffer as ArrayBuffer], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `NGZ_Proposal_Form_${params.proposalNo}.pdf`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

function formatAgreementLongDate(isoDate: string): string {
  const clean = (isoDate || '').slice(0, 10);
  const parts = clean.split('-').map(Number);
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) return isoDate || '—';
  const months = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
  ];
  const day = String(parts[2]).padStart(2, '0');
  const suffix =
    parts[2] % 10 === 1 && parts[2] !== 11
      ? 'st'
      : parts[2] % 10 === 2 && parts[2] !== 12
      ? 'nd'
      : parts[2] % 10 === 3 && parts[2] !== 13
      ? 'rd'
      : 'th';
  return `${day}${suffix} ${months[parts[1] - 1] || ''} ${parts[0]}`;
}

function formatRsEquals(amount: number): string {
  return `Rs.${Math.round(Number(amount || 0)).toLocaleString('en-US')}/=`;
}

export async function exportNGZAgreementSchedulePdf(params: {
  agreementNo: string;
  proposalNo?: string;
  planName: string;
  investorName: string;
  nameWithInitials?: string;
  address: string;
  nicOrPassport: string;
  nomineeName?: string | null;
  nomineeNic?: string | null;
  beneficiaryText?: string;
  startDate: string;
  maturityDate: string;
  principalAmount: number;
  annualInterestRate: number;
  tenureMonths: number;
  payoutFrequency: string;
  cultivationTermLabel?: string;
  modeOfPayment?: string;
  endValueOverride?: number;
  monthlyIncomeOverride?: number;
  dueDayLabel?: string;
  allocatedExtent?: string;
  securityText?: string;
  arbitrationDistrict?: string;
  executionTown?: string;
}) {
  // Legal Size Document: 8.5" x 14" (612 x 1008 pt) — exact match to Agreement.pdf
  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'legal' });
  const pw = doc.internal.pageSize.getWidth();
  const ph = doc.internal.pageSize.getHeight();
  const logoUrl = await fetchNgzLogoDataUrl();

  // Double Luxury Frame matching Receipt: Outer Dark Emerald (#143627) + Inner Gold (#b4924c)
  const outerPad = 24;
  const innerPad = outerPad + 5;
  doc.setFillColor(252, 251, 247); // Subtle warm cream header tint
  doc.rect(innerPad, innerPad, pw - innerPad * 2, 156, 'F');
  drawPdfWatermark(doc, logoUrl, 390);
  doc.setDrawColor(20, 54, 39);
  doc.setLineWidth(2);
  doc.rect(outerPad, outerPad, pw - outerPad * 2, ph - outerPad * 2, 'S');
  doc.setDrawColor(180, 146, 76);
  doc.setLineWidth(1);
  doc.rect(innerPad, innerPad, pw - innerPad * 2, ph - innerPad * 2, 'S');

  // Generate verification QR code once for all 4 Agreement pages
  let agreementQrUrl: string | null = null;
  try {
    const verifyBase = (
      process.env.NEXT_PUBLIC_VERIFY_BASE_URL || 'https://ngz-verify.pages.dev'
    ).replace(/\/+$/, '');
    const qrTarget = `${verifyBase}/?a=${encodeURIComponent(params.agreementNo)}${
      params.proposalNo ? `&p=${encodeURIComponent(params.proposalNo)}` : ''
    }`;
    agreementQrUrl = await QRCode.toDataURL(qrTarget, {
      width: 200,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: { dark: '#143627', light: '#FFFFFF' },
    });
  } catch {
    agreementQrUrl = null;
  }

  // Header matching Agreement.pdf Page 1 (comfortably inside luxury border)
  doc.setTextColor(22, 92, 36);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15.5);
  doc.text('NOVA GREEN ZEST (PVT) – LTD', 70, 88);

  if (logoUrl) {
    doc.addImage(logoUrl, 'PNG', pw - 148, 62, 90, 90);
  }

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.text('Register No : PV 00349123', 70, 106);
  doc.text('Head Office : No.86/C/1/1, Barns Rathwaththa Mawatha, Balangoda.', 70, 121);
  doc.text('Hot Line      : +94-452289814', 70, 136);
  doc.setTextColor(37, 99, 235);
  doc.text('Email          : info@novagreenzest.com', 70, 151);
  doc.text('Web            : www.novagreenzest.com', 70, 166);

  // Schedule & Agreement No row
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.text('SCHEDULE', 70, 226);
  doc.text(`AGREEMENT NO : ${params.agreementNo}`, pw - 74, 226, { align: 'right' });

  const normalizedProduct = normalizeAgreementProductName(params.planName);

  doc.setFontSize(10.5);
  doc.text(`PRODUCT – ${normalizedProduct}`, 70, 276);

  const totalInterest = params.principalAmount * (params.annualInterestRate / 100) * (params.tenureMonths / 12);
  const isAtMaturity = params.payoutFrequency === 'at_maturity';
  const isMonthly = params.payoutFrequency === 'monthly';
  const isQuarterly = params.payoutFrequency === 'quarterly';
  const isBiAnnual = params.payoutFrequency === 'bi_annual';
  const isAnnual = params.payoutFrequency === 'annual';

  const endValue =
    params.endValueOverride ??
    (isAtMaturity ? params.principalAmount + totalInterest : params.principalAmount);

  const monthlyIncome =
    params.monthlyIncomeOverride ??
    (isAtMaturity ? 0 : totalInterest / Math.max(1, params.tenureMonths));

  const periodicLabel = isAtMaturity
    ? 'Harvest Income\n(At Maturity)'
    : isQuarterly
    ? 'Quarterly\nHarvest Income'
    : isBiAnnual
    ? 'Bi-Annual\nHarvest Income'
    : isAnnual
    ? 'Annual\nHarvest Income'
    : 'Monthly Average\nHarvest Income';

  const periodicBenefitAmount = isAtMaturity
    ? totalInterest
    : isQuarterly
    ? monthlyIncome * 3
    : isBiAnnual
    ? monthlyIncome * 6
    : isAnnual
    ? monthlyIncome * 12
    : monthlyIncome;

  const dayNum = Number((params.startDate || '').slice(8, 10)) || 1;
  const dayPadded = String(dayNum).padStart(2, '0');
  const daySuffix =
    dayNum % 10 === 1 && dayNum !== 11
      ? 'st'
      : dayNum % 10 === 2 && dayNum !== 12
      ? 'nd'
      : dayNum % 10 === 3 && dayNum !== 13
      ? 'rd'
      : 'th';
  const dueDay =
    params.dueDayLabel ||
    (isAtMaturity
      ? `At Maturity (${formatAgreementLongDate(params.maturityDate)})`
      : `${dayPadded}${daySuffix} Day of The Month`);
  const yearsFloat = Number(params.tenureMonths) / 12;
  const yearsLabel = Number.isInteger(yearsFloat) ? `${yearsFloat} Year${yearsFloat === 1 ? '' : 's'}` : `${yearsFloat.toFixed(1)} Years`;
  const termLabel = params.cultivationTermLabel || yearsLabel;
  const modeLabel =
    params.modeOfPayment ||
    (isAtMaturity
      ? 'Single (At Maturity)'
      : params.payoutFrequency.replace('_', ' ').replace(/\b\w/g, (c) => c.toUpperCase()));
  const initialsName =
    params.nameWithInitials ||
    (containsSinhalaUnicode(params.investorName)
      ? params.investorName.trim()
      : params.investorName
          .trim()
          .split(/\s+/)
          .map((p, idx, arr) => (idx === arr.length - 1 ? p : `${p[0].toUpperCase()}.`))
          .join(' '));
  const beneficiaryLine =
    params.beneficiaryText || `${params.nomineeName || '—'} (NIC – ${params.nomineeNic || '—'})`;

  // Load 4u_Ganganee_x.ttf into jsPDF if any Page 1 field contains Sinhala Unicode
  let hasSiPage1Font = false;
  const page1Combined = [
    params.investorName,
    initialsName,
    params.address,
    params.nicOrPassport,
    beneficiaryLine,
    params.allocatedExtent,
    params.securityText,
    termLabel,
    modeLabel,
    dueDay,
  ].join(' ');
  if (containsSinhalaUnicode(page1Combined)) {
    try {
      const fRes = await fetch('/fonts/4u_Ganganee_x.ttf');
      if (fRes.ok) {
        const buf = new Uint8Array(await fRes.arrayBuffer());
        let bin = '';
        for (let i = 0; i < buf.length; i++) bin += String.fromCharCode(buf[i]);
        const b64 = btoa(bin);
        doc.addFileToVFS('4u_Ganganee_x.ttf', b64);
        doc.addFont('4u_Ganganee_x.ttf', '4u_Ganganee_x', 'normal');
        hasSiPage1Font = true;
      }
    } catch {
      hasSiPage1Font = false;
    }
  }

  let y = 304;
  const lh = 16;

  const drawMixedJsPdfWrapped = (text: string, startX: number, maxW: number): number => {
    if (!hasSiPage1Font || !containsSinhalaUnicode(text)) {
      doc.setFont('helvetica', 'normal');
      const wrapped = doc.splitTextToSize(text, maxW) as string[];
      doc.text(wrapped, startX, y);
      return Math.max(1, wrapped.length);
    }
    const tokens = text.split(/(\s+)/).filter(Boolean);
    const lines: Array<Array<{ text: string; isSi: boolean; w: number }>> = [];
    let curLine: Array<{ text: string; isSi: boolean; w: number }> = [];
    let curW = 0;
    for (const tok of tokens) {
      const segs = splitMixedSinhalaSegments(tok).map((s) => {
        doc.setFont(s.isSinhala ? '4u_Ganganee_x' : 'helvetica', 'normal');
        doc.setFontSize(s.isSinhala ? 10.5 : 10);
        return { text: s.text, isSi: s.isSinhala, w: doc.getTextWidth(s.text) };
      });
      const tokW = segs.reduce((sum, s) => sum + s.w, 0);
      const isSpace = /^\s+$/.test(tok);
      if (!isSpace && curW + tokW > maxW && curLine.length > 0) {
        lines.push(curLine);
        curLine = segs;
        curW = tokW;
      } else {
        if (curLine.length === 0 && isSpace) continue;
        curLine.push(...segs);
        curW += tokW;
      }
    }
    if (curLine.length > 0) lines.push(curLine);
    lines.forEach((ln, idx) => {
      let cx = startX;
      const ly = y + idx * lh;
      for (const s of ln) {
        doc.setFont(s.isSi ? '4u_Ganganee_x' : 'helvetica', 'normal');
        doc.setFontSize(s.isSi ? 10.5 : 10);
        doc.text(s.text, cx, ly);
        cx += s.w;
      }
    });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    return Math.max(1, lines.length);
  };

  const drawClauseLine = (label: string, value: string, indent = 70, valX = 225) => {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.setTextColor(15, 23, 42);
    doc.text(label, indent, y);
    if (value) {
      const lineCount = drawMixedJsPdfWrapped(`: ${value}`, valX, pw - 74 - valX);
      y += lineCount * lh;
    } else {
      y += lh;
    }
  };

  // 01. Personal details for the “Purchaser”
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.text('01. Personal details for the “Purchaser”', 70, y);
  y += lh + 2;
  drawClauseLine('i.   Full Name', params.investorName, 90, 214);
  drawClauseLine('ii.  Name with Initials', initialsName, 90, 214);
  drawClauseLine('iii. Address', params.address, 90, 214);
  drawClauseLine('iv.  NIC No', params.nicOrPassport, 90, 214);
  drawClauseLine('v.   Name of Beneficiary', beneficiaryLine, 90, 214);

  y += 8;
  doc.text('02. Duration of the Agreement', 70, y);
  y += lh + 2;
  drawClauseLine('i.   Date of commencement of this agreement', formatAgreementLongDate(params.startDate), 90, 322);
  drawClauseLine('ii.  Date of termination of this agreement', formatAgreementLongDate(params.maturityDate), 90, 322);
  doc.text('iii.', 90, y);
  y += lh + 2;

  const drawSingleRow = (textPrefix: string, valueText: string) => {
    const full = `${textPrefix} ${valueText}`;
    const lineCount = drawMixedJsPdfWrapped(full, 70, pw - 144);
    y += lineCount * lh + 1;
  };

  drawSingleRow(
    '03. Total Contribution for Period :',
    `${formatRsEquals(params.principalAmount)} (${numberToWordsLKR(params.principalAmount)})`
  );
  drawSingleRow('04. Cultivation Term :', termLabel);
  drawSingleRow('05. Mode of Payment :', modeLabel);
  drawSingleRow(
    '06. Average Total Investment Value at the End of the Agreement :',
    `${formatRsEquals(endValue)} (${numberToWordsLKR(endValue)})`
  );
  drawSingleRow(
    isAtMaturity
      ? '07. Harvest Income Benefit :'
      : isMonthly
      ? '07. Monthly Average Harvest Income :'
      : `07. ${periodicLabel.replace('\n', ' ')} :`,
    isAtMaturity
      ? `Paid at Maturity — ${formatRsEquals(totalInterest)} (${numberToWordsLKR(totalInterest)})`
      : `${formatRsEquals(periodicBenefitAmount)} (${numberToWordsLKR(periodicBenefitAmount)})`
  );
  drawSingleRow(
    isAtMaturity
      ? '08. Harvest Income Due Date:'
      : isMonthly
      ? '08. Monthly Average Harvest Income Due Date:'
      : `08. ${periodicLabel.replace('\n', ' ')} Due Date:`,
    dueDay
  );
  drawSingleRow('09. Allocated extent of the Land/Trees :', params.allocatedExtent || '-');
  drawSingleRow(
    '10. Security –',
    params.securityText || 'Land as security will be provided based on the total payment amount (as per the agreement No.11)'
  );

  y += 10;
  doc.text('11. Payment Structure', 70, y);

  // Payment Structure must be rendered as a single consolidated schedule row
  const yearRows = [
    [
      '1',
      formatRsEquals(params.principalAmount),
      isAtMaturity ? formatRsEquals(totalInterest) : formatRsEquals(periodicBenefitAmount),
      formatRsEquals(endValue),
    ],
  ];

  autoTable(doc, {
    startY: y + 4,
    head: [['Year', 'Total\nContribution for\nPeriod', periodicLabel, 'Investment Value\nat the End of the\nAgreement']],
    body: yearRows,
    theme: 'grid',
    headStyles: {
      fillColor: [255, 255, 255],
      textColor: [15, 23, 42],
      fontStyle: 'normal',
      lineColor: [30, 41, 59],
      lineWidth: 0.75,
      halign: 'center',
      valign: 'middle',
    },
    styles: {
      fontSize: 9.5,
      halign: 'center',
      valign: 'middle',
      cellPadding: 6,
      textColor: [15, 23, 42],
      lineColor: [30, 41, 59],
      lineWidth: 0.75,
      fillColor: [255, 255, 255],
    },
    columnStyles: {
      0: { cellWidth: 52 },
      1: { cellWidth: 96 },
      2: { cellWidth: 96 },
      3: { cellWidth: 98 },
    },
    margin: { left: 196, right: 74 },
  });

  // Signatures kept well clear of bottom-right corner QR code
  const sig1Y = Math.min(ph - innerPad - 64, Math.max((doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 64, ph - 114));
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.8);
  doc.setTextColor(15, 23, 42);
  doc.text('12. Vendor Signature : .............................', 66, sig1Y);
  doc.text('Purchaser Signature : ...............................', 274, sig1Y);

  // Page 1 Bottom-Right QR Code
  if (agreementQrUrl) {
    const qrSize = 44;
    const qrX = pw - innerPad - qrSize - 12;
    const qrY = ph - innerPad - qrSize - 14;
    doc.addImage(agreementQrUrl, 'PNG', qrX, qrY, qrSize, qrSize);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.2);
    doc.setTextColor(120, 113, 108);
    doc.text('Verify', qrX + qrSize / 2, qrY + qrSize + 7.5, { align: 'center' });
  }

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(120, 113, 108);
  doc.text(`Agreement: ${params.agreementNo || ''}   •   Page 1 of 4`, pw / 2, ph - innerPad - 12, { align: 'center' });

  // Render dynamic Sinhala Legal Pages 2, 3, and 4 using 4u_Ganganee_x.ttf
  try {
    const page1Bytes = doc.output('arraybuffer');
    const outPdf = await PDFDocument.load(page1Bytes);

    await appendOfficialSinhalaAgreementPages(outPdf, {
      agreementNo: params.agreementNo,
      investorName: params.investorName,
      address: params.address,
      nicOrPassport: params.nicOrPassport,
      startDate: params.startDate,
      tenureMonths: params.tenureMonths,
      arbitrationDistrict: params.arbitrationDistrict,
      executionTown: params.executionTown,
      logoDataUrl: logoUrl,
      qrDataUrl: agreementQrUrl,
    });

    const finalBytes = await outPdf.save();
    const blob = new Blob([new Uint8Array(finalBytes)], { type: 'application/pdf' });
    const blobUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = `NGZ_Legal_Agreement_${params.agreementNo}.pdf`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(blobUrl), 5000);
    return;
  } catch {
    // Fallback if font asset is unreachable: save Page 1 cleanly
    doc.save(`NGZ_Legal_Agreement_${params.agreementNo}.pdf`);
  }
}

export async function exportTerminationSettlementPdf(params: {
  agreementNo: string;
  proposalNo: string;
  investorName: string;
  nicOrPassport: string;
  terminatedAt: string;
  terminatedBy: string;
  principalAmount: number;
  penaltyPct: number;
  penaltyAmount: number;
  benefitsAlreadyPaid: number;
  commissionsDeducted: number;
  adminFeeLkr: number;
  netRefundable: number;
  reason: string;
  amountInWords?: string;
}) {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
  const pw = doc.internal.pageSize.getWidth();
  const ph = doc.internal.pageSize.getHeight();
  const logoUrl = await fetchNgzLogoDataUrl();
  drawPdfWatermark(doc, logoUrl, 300);

  doc.setFillColor(127, 29, 29);
  doc.rect(0, 0, pw, 88, 'F');
  doc.setFillColor(13, 74, 31);
  doc.rect(0, 88, pw, 4, 'F');

  if (logoUrl) {
    doc.setFillColor(255, 255, 255);
    doc.roundedRect(36, 16, 56, 56, 8, 8, 'F');
    doc.addImage(logoUrl, 'PNG', 40, 20, 48, 48);
  }

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.text('NOVA GREEN ZEST (PVT) LTD.', 106, 36);
  doc.setFontSize(9.5);
  doc.setTextColor(254, 202, 202);
  doc.text('EARLY AGREEMENT CANCELLATION & PENALTY SETTLEMENT STATEMENT', 106, 54);
  doc.setFontSize(8);
  doc.text(`Clause 06 Termination Accounting  |  Agreement: ${params.agreementNo}`, 106, 68);

  autoTable(doc, {
    startY: 112,
    head: [['Agreement & Purchaser Identification', 'Details']],
    body: [
      ['Agreement No / Proposal No', `${params.agreementNo}   (Ref: ${params.proposalNo})`],
      ['Purchaser / Investor Name', `${params.investorName}   (NIC: ${params.nicOrPassport})`],
      ['Termination Date & Authorised By', `${params.terminatedAt.slice(0, 10)}   |   ${params.terminatedBy}`],
      ['Termination Grounds / Mutual Note', params.reason],
    ],
    theme: 'grid',
    headStyles: { fillColor: [13, 74, 31], textColor: [196, 227, 68] },
    styles: { fontSize: 9, cellPadding: 6 },
    columnStyles: { 0: { cellWidth: 190, fontStyle: 'bold' } },
    margin: { left: 36, right: 36 },
  });

  autoTable(doc, {
    startY: (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 14,
    head: [['Settlement Line Item', 'Calculation / Basis', 'Amount (LKR)']],
    body: [
      ['Original Principal Contributed', 'Clause 03 Contribution', formatLKR(params.principalAmount)],
      [`Less: Early Termination Penalty (${params.penaltyPct}%)`, 'Clause 06 Cancellation Penalty', `- ${formatLKR(params.penaltyAmount)}`],
      ['Less: Harvest Benefits Already Paid', 'Recovery of Paid Monthly Returns', `- ${formatLKR(params.benefitsAlreadyPaid)}`],
      ['Less: Commission Recovery Deduction', 'Agent Payout Recovery', `- ${formatLKR(params.commissionsDeducted)}`],
      ['Less: Legal & Administrative Fee', 'Contract Closure Processing Fee', `- ${formatLKR(params.adminFeeLkr)}`],
      ['NET REFUNDABLE SETTLEMENT PAYABLE', 'Final Full & Final Discharge', formatLKR(params.netRefundable)],
    ],
    theme: 'grid',
    headStyles: { fillColor: [127, 29, 29], textColor: [255, 255, 255] },
    styles: { fontSize: 9.5, cellPadding: 7 },
    columnStyles: { 2: { halign: 'right', fontStyle: 'bold' } },
    margin: { left: 36, right: 36 },
  });

  let yPos = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 18;
  if (params.amountInWords) {
    doc.setFontSize(8.5);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    doc.text(`NET SETTLEMENT IN WORDS : ${params.amountInWords.toUpperCase()}`, 36, yPos);
    yPos += 28;
  }

  const signY = Math.max(yPos + 24, ph - 125);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text('.................................................', 40, signY);
  doc.text('Director / Legal Officer (NGZ)', 40, signY + 14);
  doc.text('.................................................', pw - 215, signY);
  doc.text(`Purchaser Discharge : ${params.investorName}`, pw - 215, signY + 14);

  doc.save(`NGZ_Termination_Settlement_A4_${params.agreementNo}.pdf`);
}

interface LuxuryReceiptRenderSpec {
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
  tableRows: Array<[string, string]>;
  highlightRowIndex: number;
  balanceRowIndex?: number;
  paymentMethod: 'Cash' | 'Bank Transfer' | 'Cheque' | 'Other';
  amountForWords: number;
  referenceNo?: string | null;
  referenceLabel?: string;
  legalNote: string;
  qrVerifyUrl: string;
  qrCaption: string;
  footerText: string;
  filename: string;
}

const fmtLkrExact = (val: number) =>
  `Rs. ${Number(val || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/**
 * Renders the shared Luxury Wealth Edition official A4 receipt/voucher
 * (double emerald/gold frame, top-left NGZ logo, serif header, tick-only payment checkboxes,
 * low-opacity empty guide seal circle, and live scannable Verification QR code).
 */
async function renderLuxuryReceiptPdf(spec: LuxuryReceiptRenderSpec) {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
  const pw = doc.internal.pageSize.getWidth();
  const ph = doc.internal.pageSize.getHeight();
  const logoUrl = await fetchNgzLogoDataUrl();

  const outerPad = 24;
  const innerPad = outerPad + 5;
  doc.setFillColor(252, 251, 247);
  doc.rect(innerPad, innerPad, pw - innerPad * 2, 165, 'F');
  drawPdfWatermark(doc, logoUrl, 280);

  doc.setDrawColor(20, 54, 39);
  doc.setLineWidth(2);
  doc.rect(outerPad, outerPad, pw - outerPad * 2, ph - outerPad * 2, 'S');
  doc.setDrawColor(180, 146, 76);
  doc.setLineWidth(1);
  doc.rect(innerPad, innerPad, pw - innerPad * 2, ph - innerPad * 2, 'S');

  const contentX = innerPad + 24;
  const contentW = pw - contentX * 2;

  if (logoUrl) {
    doc.addImage(logoUrl, 'PNG', contentX, innerPad + 14, 72, 72);
  }

  doc.setFont('times', 'bold');
  doc.setFontSize(17.5);
  doc.setTextColor(20, 54, 39);
  doc.text('NOVA GREEN ZEST (PVT) LTD.', pw / 2 + 16, innerPad + 36, { align: 'center' });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(154, 123, 60);
  doc.text('B E   T O D A Y   •   B E   N A T U R E', pw / 2 + 16, innerPad + 51, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(87, 83, 78);
  doc.text(
    'No. 86/C/1/1, Barns Rathwaththa Mawatha, Balangoda  •  Reg No: PV 00349123',
    pw / 2 + 16,
    innerPad + 66,
    { align: 'center' }
  );
  doc.text(
    'Tel: +94 45 228 9814  •  info@novagreenzest.com  •  www.novagreenzest.com',
    pw / 2 + 16,
    innerPad + 78,
    { align: 'center' }
  );

  const headerBottomY = innerPad + 96;
  doc.setDrawColor(180, 146, 76);
  doc.setLineWidth(1.2);
  doc.line(contentX, headerBottomY, contentX + contentW, headerBottomY);

  // TITLE BANNER STRIP (#143627)
  const bannerY = headerBottomY + 14;
  const bannerH = 40;
  doc.setFillColor(20, 54, 39);
  doc.rect(contentX, bannerY, contentW, bannerH, 'F');

  doc.setFont('times', 'bold');
  doc.setFontSize(11.2);
  doc.setTextColor(243, 229, 192);
  doc.text(spec.bannerTitle, contentX + 14, bannerY + 24);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(255, 255, 255);
  const rcpWidth = doc.getTextWidth(spec.receiptNo);
  doc.text('Receipt No: ', contentX + contentW - 14 - rcpWidth, bannerY + 16, { align: 'right' });
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(243, 229, 192);
  doc.text(spec.receiptNo, contentX + contentW - 12, bannerY + 16, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setTextColor(226, 232, 240);
  doc.text(`Date: ${spec.dateStr}  •  ${spec.timeStr}`, contentX + contentW - 12, bannerY + 30, { align: 'right' });

  // TWO-COLUMN DETAILS GRID
  const gridY = bannerY + bannerH + 20;
  const colGap = 24;
  const colW = (contentW - colGap) / 2;
  const rightColX = contentX + colW + colGap;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(154, 123, 60);
  doc.text('INVESTOR DETAILS', contentX, gridY);
  doc.setDrawColor(231, 229, 228);
  doc.setLineWidth(0.8);
  doc.line(contentX, gridY + 5, contentX + colW, gridY + 5);

  const drawKvRow = (x: number, w: number, y: number, label: string, value: string) => {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(87, 83, 78);
    doc.text(label, x, y);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(28, 25, 23);
    const valLines = doc.splitTextToSize(value || '—', w * 0.62);
    doc.text(valLines, x + w, y, { align: 'right' });
    return Math.max(1, valLines.length);
  };

  let ly = gridY + 20;
  ly += drawKvRow(contentX, colW, ly, 'Investor Name:', spec.investorName) * 14 + 2;
  ly += drawKvRow(contentX, colW, ly, 'NIC / Passport:', spec.nicOrPassport || '—') * 14 + 2;
  ly += drawKvRow(contentX, colW, ly, 'Telephone:', spec.phone || '—') * 14 + 2;
  ly += drawKvRow(contentX, colW, ly, 'Address:', spec.address || '—') * 14 + 2;

  let ry = gridY + 20;
  for (const [label, val] of spec.rightFields) {
    ry += drawKvRow(rightColX, colW, ry, label, val) * 14 + 2;
  }

  const tableStartY = Math.max(ly, ry) + 14;
  autoTable(doc, {
    startY: tableStartY,
    margin: { left: contentX, right: contentX },
    head: [spec.tableHead],
    body: spec.tableRows,
    theme: 'plain',
    headStyles: {
      fillColor: [245, 245, 244],
      textColor: [20, 54, 39],
      fontStyle: 'bold',
      fontSize: 8.8,
      cellPadding: { top: 8, bottom: 8, left: 10, right: 10 },
      lineColor: [20, 54, 39],
      lineWidth: { top: 1.5, bottom: 1.5, left: 0, right: 0 },
    },
    styles: {
      fontSize: 9.2,
      textColor: [28, 25, 23],
      cellPadding: { top: 8.5, bottom: 8.5, left: 10, right: 10 },
      lineColor: [231, 229, 228],
      lineWidth: { bottom: 0.7, top: 0, left: 0, right: 0 },
    },
    columnStyles: {
      0: { cellWidth: contentW * 0.62 },
      1: { cellWidth: contentW * 0.38, halign: 'right' },
    },
    didParseCell: (hookData) => {
      if (hookData.section === 'head' && hookData.column.index === 1) {
        hookData.cell.styles.halign = 'right';
      }
      if (hookData.section === 'body' && hookData.row.index === spec.highlightRowIndex) {
        hookData.cell.styles.fillColor = [20, 54, 39];
        hookData.cell.styles.textColor = [243, 229, 192];
        hookData.cell.styles.fontStyle = 'bold';
        hookData.cell.styles.fontSize = 10.2;
        hookData.cell.styles.lineWidth = 0;
      }
      if (
        spec.balanceRowIndex !== undefined &&
        hookData.section === 'body' &&
        hookData.row.index === spec.balanceRowIndex
      ) {
        hookData.cell.styles.fillColor = [250, 250, 249];
        hookData.cell.styles.fontStyle = 'bold';
        hookData.cell.styles.lineColor = [20, 54, 39];
        hookData.cell.styles.lineWidth = { bottom: 1.5, top: 0, left: 0, right: 0 };
      }
    },
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let yPos = ((doc as any).lastAutoTable?.finalY || tableStartY + 170) + 14;

  // PAYMENT METHOD & AMOUNT IN WORDS BOX
  const payBoxH = spec.referenceNo ? 68 : 56;
  doc.setFillColor(250, 250, 249);
  doc.setDrawColor(214, 211, 209);
  doc.setLineWidth(0.8);
  doc.rect(contentX, yPos, contentW, payBoxH, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(28, 25, 23);
  doc.text('Payment Method:', contentX + 12, yPos + 18);

  const methods: Array<{ key: LuxuryReceiptRenderSpec['paymentMethod']; label: string }> = [
    { key: 'Cash', label: 'CASH' },
    { key: 'Bank Transfer', label: 'Bank Transfer' },
    { key: 'Cheque', label: 'Cheque' },
    { key: 'Other', label: 'Other' },
  ];
  let mx = contentX + 104;
  for (const m of methods) {
    const active = spec.paymentMethod === m.key;
    const boxY = yPos + 10.5;
    const boxS = 8.5;
    if (active) {
      doc.setDrawColor(20, 54, 39);
      doc.setLineWidth(1.1);
      doc.rect(mx, boxY, boxS, boxS, 'S');
      doc.setLineWidth(1.3);
      doc.line(mx + 1.8, boxY + 4.5, mx + 3.7, boxY + 6.7);
      doc.line(mx + 3.7, boxY + 6.7, mx + 7.2, boxY + 2.0);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.setTextColor(20, 54, 39);
      doc.text(m.label, mx + 12.5, yPos + 18);
    } else {
      doc.setDrawColor(120, 113, 108);
      doc.setLineWidth(0.7);
      doc.rect(mx, boxY, boxS, boxS, 'S');
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      doc.setTextColor(120, 113, 108);
      doc.text(m.label, mx + 12.5, yPos + 18);
    }
    mx += doc.getTextWidth(m.label) + 28;
  }

  doc.setDrawColor(231, 229, 228);
  doc.setLineWidth(0.7);
  doc.line(contentX + 12, yPos + 29, contentX + contentW - 12, yPos + 29);

  const words = numberToWordsLKR(spec.amountForWords);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.8);
  doc.setTextColor(87, 83, 78);
  doc.text('Amount in Words:', contentX + 12, yPos + 44);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(28, 25, 23);
  doc.text(`${words.toUpperCase()}`, contentX + 96, yPos + 44, { maxWidth: contentW - 108 });

  if (spec.referenceNo) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(87, 83, 78);
    doc.text(`${spec.referenceLabel || 'Bank / Cheque Reference'}: ${spec.referenceNo}`, contentX + 12, yPos + 59);
  }

  yPos += payBoxH + 14;

  doc.setFont('helvetica', 'italic');
  doc.setFontSize(8.2);
  doc.setTextColor(87, 83, 78);
  doc.text(spec.legalNote, contentX, yPos, { maxWidth: contentW });

  // BOTTOM 3-COLUMN SECTION: Authorised Signatory | Low-Opacity Seal Guide Circle | Scannable QR Code
  const footerLineY = ph - innerPad - 28;
  const sigBaseY = Math.min(footerLineY - 26, Math.max(yPos + 64, ph - 138));

  doc.setDrawColor(28, 25, 23);
  doc.setLineWidth(0.9);
  doc.line(contentX, sigBaseY, contentX + 160, sigBaseY);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(28, 25, 23);
  doc.text('Authorised Signatory', contentX + 80, sigBaseY + 14, { align: 'center' });

  const sealCx = pw / 2;
  const sealCy = sigBaseY - 12;
  doc.saveGraphicsState();
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const GStateCtor = (doc as any).GState || (jsPDF as any).GState;
    if (GStateCtor) doc.setGState(new GStateCtor({ opacity: 0.28 }));
  } catch {
    // Fallback uses pale draw color
  }
  doc.setDrawColor(196, 178, 134);
  doc.setLineWidth(0.8);
  doc.circle(sealCx, sealCy, 32, 'S');
  doc.setLineWidth(0.45);
  doc.circle(sealCx, sealCy, 28, 'S');
  doc.restoreGraphicsState();

  try {
    const qrDataUrl = await QRCode.toDataURL(spec.qrVerifyUrl, {
      width: 220,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: { dark: '#143627', light: '#FFFFFF' },
    });
    const qrSize = 68;
    const qrX = contentX + contentW - qrSize - 8;
    const qrY = sigBaseY - qrSize + 10;
    doc.addImage(qrDataUrl, 'PNG', qrX, qrY, qrSize, qrSize);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(120, 113, 108);
    doc.text(spec.qrCaption, qrX + qrSize / 2, qrY + qrSize + 9, { align: 'center' });
  } catch {
    // Non-fatal fallback
  }

  doc.setDrawColor(231, 229, 228);
  doc.setLineWidth(0.7);
  doc.line(contentX, footerLineY, contentX + contentW, footerLineY);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(120, 113, 108);
  doc.text(spec.footerText, pw / 2, footerLineY + 14, { align: 'center' });

  doc.save(spec.filename);
}

/**
 * Benefit Payout Receipt / Voucher (Luxury Wealth Edition matching Official Receipt)
 */
export async function exportBenefitPayoutReceiptPdf(params: {
  receiptNo: string;
  agreementNo: string;
  proposalNo: string;
  planName: string;
  investorName: string;
  investorCode?: string;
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
  amountInWords?: string;
  issuedBy?: string;
}) {
  const isPaid = params.status === 'paid';
  const dateObj = params.paidAt ? new Date(params.paidAt) : new Date();
  const dateStr = Number.isNaN(dateObj.getTime()) ? params.dueDate : dateObj.toISOString().slice(0, 10);
  const timeStr = Number.isNaN(dateObj.getTime()) ? '00:00' : dateObj.toTimeString().slice(0, 5);
  const wht = Number(params.whtDeducted || 0);
  const businessAmt = Number(params.businessAmount || 0);
  const payoutLabel = params.payoutType.replace(/_/g, ' ').toUpperCase();
  const verifyBase = (
    process.env.NEXT_PUBLIC_VERIFY_BASE_URL || 'https://ngz-verify.pages.dev'
  ).replace(/\/+$/, '');

  const tableRows: Array<[string, string]> = [
    [`Purpose: Crop Harvest Benefit (Inst #${params.installmentNo} - ${payoutLabel})`, '—'],
    ['Scheduled Date  |  Settlement Date', `${params.dueDate}  |  ${params.paidAt ? params.paidAt.slice(0, 10) : 'Pending Disbursement'}`],
    [
      'Credited Bank & Account No',
      `${params.bankName || 'Nominated Bank'}${params.bankBranch ? ` (${params.bankBranch})` : ''} - Acc: ${params.bankAccountNo || 'On File'}`,
    ],
  ];
  if (businessAmt > 0) {
    tableRows.push(['Contract Investment Value', fmtLkrExact(businessAmt)]);
  }
  tableRows.push(['Gross Benefit Amount', fmtLkrExact(params.grossAmount)]);
  if (wht > 0) {
    tableRows.push(['Less: Statutory WHT / AIT Deducted', fmtLkrExact(wht)]);
  }
  const highlightRowIndex = tableRows.length;
  tableRows.push([isPaid ? 'NET BENEFIT DISBURSED' : 'NET BENEFIT PAYABLE', fmtLkrExact(params.netPaidAmount)]);
  let balanceRowIndex: number | undefined;
  if (params.balanceDue !== undefined) {
    balanceRowIndex = tableRows.length;
    tableRows.push(['REMAINING CONTRACT BALANCE DUE', fmtLkrExact(params.balanceDue)]);
  }

  await renderLuxuryReceiptPdf({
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
    highlightRowIndex,
    balanceRowIndex,
    paymentMethod: params.paymentMethod || (params.bankReference ? 'Bank Transfer' : 'Bank Transfer'),
    amountForWords: params.netPaidAmount,
    referenceNo: params.bankReference || null,
    referenceLabel: 'Bank Settlement / SLIPS Ref',
    legalNote:
      'Issued subject to bank clearance and governed by the Nova Green Zest (Pvt) Ltd. Cultivation Investment Agreement.',
    qrVerifyUrl: `${verifyBase}/?a=${encodeURIComponent(params.agreementNo)}&p=${encodeURIComponent(params.proposalNo)}&i=${encodeURIComponent(params.installmentNo)}`,
    qrCaption: 'Scan to Verify Benefit',
    footerText: 'Nova Green Zest (Pvt) Ltd. (Reg: PV 00349123)  •  Official System-Generated Benefit Receipt',
    filename: `NGZ_Benefit_Receipt_A4_${params.receiptNo}.pdf`,
  });
}

/**
 * Official Cultivation Investment Payment Receipt / Invoice (Luxury Wealth Edition)
 */
export async function exportOfficialLegalReceiptPdf(params: {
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
  paymentMethod: 'Cash' | 'Bank Transfer' | 'Cheque' | 'Other';
  referenceNo?: string | null;
  paidAt: string;
  checkedBy: string;
  notes?: string | null;
}) {
  const isHandover = params.receiptKind === 'capital_handover';
  const dt = params.paidAt ? new Date(params.paidAt) : new Date();
  const dateStr = dt.toISOString().slice(0, 10);
  const timeStr = dt.toTimeString().slice(0, 5);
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

  const verifyBase = (
    process.env.NEXT_PUBLIC_VERIFY_BASE_URL || 'https://ngz-verify.pages.dev'
  ).replace(/\/+$/, '');

  await renderLuxuryReceiptPdf({
    bannerTitle: isHandover ? 'CULTIVATION CAPITAL HANDOVER RECEIPT' : 'CULTIVATION INVESTMENT PAYMENT RECEIPT',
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
      ['Payment Status:', payStatusText],
    ],
    tableHead: ['DESCRIPTION OF PAYMENT', 'AMOUNT (LKR)'],
    tableRows: [
      [`Purpose: ${cleanPurpose}`, '—'],
      ['Total Cultivation Investment Value', fmtLkrExact(params.businessAmount)],
      ['Less: Cumulative Amount Previously Paid', fmtLkrExact(params.previouslyPaid)],
      [isHandover ? 'CURRENT CAPITAL HANDOVER' : 'CURRENT PAYMENT RECEIVED', fmtLkrExact(params.currentAmount)],
      ['REMAINING BALANCE DUE', fmtLkrExact(params.balanceDue)],
    ],
    highlightRowIndex: 3,
    balanceRowIndex: 4,
    paymentMethod: params.paymentMethod,
    amountForWords: params.currentAmount,
    referenceNo: params.referenceNo,
    referenceLabel: 'Bank / Cheque Reference',
    legalNote:
      'Issued subject to realization of cheques/transfers and governed by the Nova Green Zest (Pvt) Ltd. Cultivation Investment Agreement.',
    qrVerifyUrl: `${verifyBase}/?r=${encodeURIComponent(params.receiptNo)}&p=${encodeURIComponent(params.proposalNo)}`,
    qrCaption: 'Scan to Verify Receipt',
    footerText: 'Nova Green Zest (Pvt) Ltd. (Reg: PV 00349123)  •  Official System-Generated Legal Receipt',
    filename: `NGZ_Official_Receipt_${params.receiptNo}.pdf`,
  });
}

export interface SavedPrinterConfig {
  mode: 'thermal_80' | 'thermal_58' | 'a4';
  printerName: string;
  silentPrint: boolean;
  autoPrintOnApproval: boolean;
  headerTitle: string;
  headerSub: string;
  regNumber: string;
  footerNote: string;
  showQrVerification: boolean;
  cashDrawerEnabled: boolean;
  scannerMode: 'hid_keyboard' | 'disabled';
}

export const DEFAULT_PRINTER_CONFIG: SavedPrinterConfig = {
  mode: 'thermal_80',
  printerName: '',
  silentPrint: true,
  autoPrintOnApproval: false,
  headerTitle: 'Nova Green Zest (Pvt) Ltd.',
  headerSub: 'No.86/C/1/1, Barns Rathwaththa Mawatha, Balangoda • +94 45 228 9814',
  regNumber: 'PV 00349123',
  footerNote: 'info@novagreenzest.com • www.novagreenzest.com • Thank you for investing with Nova Green Zest.',
  showQrVerification: true,
  cashDrawerEnabled: false,
  scannerMode: 'hid_keyboard',
};

export function loadPrinterConfig(): SavedPrinterConfig {
  if (typeof window === 'undefined') return DEFAULT_PRINTER_CONFIG;
  try {
    const raw = localStorage.getItem('ng_device_printer_config');
    return raw ? { ...DEFAULT_PRINTER_CONFIG, ...JSON.parse(raw) } : DEFAULT_PRINTER_CONFIG;
  } catch {
    return DEFAULT_PRINTER_CONFIG;
  }
}

export function savePrinterConfig(cfg: SavedPrinterConfig) {
  if (typeof window === 'undefined') return;
  localStorage.setItem('ng_device_printer_config', JSON.stringify(cfg));
}

export async function printFormattedHtml(params: {
  html: string;
  title: string;
  config?: SavedPrinterConfig;
}): Promise<{ ok: boolean; error?: string }> {
  const cfg = params.config || loadPrinterConfig();
  const paperWidthMm = cfg.mode === 'thermal_58' ? 58 : cfg.mode === 'thermal_80' ? 80 : 210;

  const desktopBridge = (
    window as unknown as {
      novagreenDesktop?: {
        printHtml?: (arg: {
          html: string;
          printerName?: string;
          silent?: boolean;
          paperWidthMm?: number;
        }) => Promise<{ ok: boolean; error?: string }>;
      };
    }
  ).novagreenDesktop;

  if (desktopBridge?.printHtml) {
    return desktopBridge.printHtml({
      html: params.html,
      printerName: cfg.printerName || undefined,
      silent: cfg.silentPrint,
      paperWidthMm,
    });
  }

  // Web browser print fallback
  const win = window.open('', '_blank', 'width=460,height=680');
  if (!win) return { ok: false, error: 'Allow pop-ups to open print preview window.' };
  win.document.write(params.html);
  win.document.close();
  win.focus();
  setTimeout(() => win.print(), 250);
  return { ok: true };
}

export function fmtPdfMoney(n: number | string | null | undefined): string {
  return formatLKR(n);
}

export async function exportInvestorStatementPdf(params: {
  investor: Investor;
  proposals: Proposal[];
  payouts: InvestorPayout[];
  plans?: InvestmentPlan[];
  documents?: InvestorDocument[];
  users?: UserProfile[];
  scope?: 'all' | 'investments_only' | 'payouts_paid_only' | 'payouts_due_only';
}) {
  const {
    investor,
    proposals,
    payouts,
    plans = [],
    documents = [],
    users = [],
    scope = 'all',
  } = params;
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'pt',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const logoUrl = await fetchNgzLogoDataUrl();
  drawPdfWatermark(doc, logoUrl, 300);

  const invProposals = proposals.filter((p) => p.investor_id === investor.id);
  const allInvPayouts = payouts
    .filter((pay) => pay.investor_id === investor.id)
    .sort((a, b) => a.due_date.localeCompare(b.due_date));
  const invDocs = documents.filter(
    (d) => d.investor_id === investor.id && !d.file_name.startsWith('[PAYOUT_RECEIPT:')
  );

  const scopedPayouts =
    scope === 'payouts_paid_only'
      ? allInvPayouts.filter((p) => p.status === 'paid')
      : scope === 'payouts_due_only'
      ? allInvPayouts.filter((p) => p.status !== 'paid')
      : allInvPayouts;

  const totalActivePrincipal = invProposals
    .filter((p) => p.status === 'approved')
    .reduce((s, p) => s + Number(p.principal_amount || 0), 0);
  const totalBenefitsPaid = allInvPayouts
    .filter((p) => p.status === 'paid' && p.payout_type !== 'principal')
    .reduce((s, p) => s + Number(p.amount || 0), 0);
  const totalUpcomingDue = allInvPayouts
    .filter((p) => p.status !== 'paid')
    .reduce((s, p) => s + Number(p.amount || 0), 0);

  const subtitleByScope: Record<typeof scope, string> = {
    all: 'INVESTOR 360° PORTFOLIO, PLANS & FULL TRANSACTION STATEMENT (A4)',
    investments_only: 'INVESTOR CAPITAL & INVESTMENT AGREEMENTS STATEMENT (A4)',
    payouts_paid_only: 'BENEFITS & PAYOUTS DISBURSED RECORD (A4)',
    payouts_due_only: 'REMAINING PAYOUT OBLIGATIONS SCHEDULE (A4)',
  };

  // Header Banner (novagreenzest.com Botanical Forest & Zest Lime)
  doc.setFillColor(13, 74, 31);
  doc.rect(0, 0, pageWidth, 74, 'F');
  doc.setFillColor(196, 227, 68);
  doc.rect(0, 72, pageWidth, 4, 'F');

  if (logoUrl) {
    doc.setFillColor(255, 255, 255);
    doc.roundedRect(26, 12, 50, 50, 7, 7, 'F');
    doc.addImage(logoUrl, 'PNG', 29, 15, 44, 44);
  }

  doc.setTextColor(255, 255, 255);
  doc.setFontSize(15);
  doc.setFont('helvetica', 'bold');
  doc.text('NOVA GREEN ZEST (PVT) LTD', logoUrl ? 86 : 32, 28);
  doc.setTextColor(196, 227, 68);
  doc.setFontSize(10);
  doc.text(subtitleByScope[scope], logoUrl ? 86 : 32, 48);
  doc.setTextColor(220, 238, 224);
  doc.setFontSize(8.5);
  doc.setFont('helvetica', 'normal');
  doc.text(`Reg: PV 00349123 • Generated: ${new Date().toLocaleDateString('en-LK')}`, pageWidth - 32, 28, {
    align: 'right',
  });
  doc.text(`Investor Code: ${investor.investor_code}`, pageWidth - 32, 48, { align: 'right' });

  // Investor Particulars Box
  let y = 90;
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(32, y, pageWidth - 64, 78, 6, 6, 'F');
  doc.setTextColor(13, 74, 31);
  doc.setFontSize(11);
  doc.setFont('helvetica', 'bold');
  doc.text(investor.full_name, 44, y + 18);
  doc.setFontSize(8.5);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(51, 65, 85);
  doc.text(
    `NIC / Passport / License: ${investor.nic_or_passport}  •  Phone: ${investor.phone}  •  Email: ${investor.email || 'On file'}`,
    44,
    y + 34
  );
  doc.text(`Address: ${investor.residential_address || 'On file'}`, 44, y + 48);
  doc.text(
    `Bank: ${investor.bank_name || 'N/A'} (${investor.bank_account_no || 'N/A'})  •  Nominee: ${investor.nominee_name || 'None recorded'}`,
    44,
    y + 62
  );
  y += 92;

  // 3 Summary Cards
  const cards = [
    { label: 'Total Invested (Principal)', val: formatLKR(totalActivePrincipal) },
    { label: 'Benefits Paid To Date', val: formatLKR(totalBenefitsPaid) },
    { label: 'Balance Left To Pay', val: formatLKR(totalUpcomingDue) },
  ];
  const cw = (pageWidth - 64 - 20) / 3;
  cards.forEach((c, idx) => {
    const x = 32 + idx * (cw + 10);
    doc.setDrawColor(226, 232, 240);
    doc.setFillColor(255, 255, 255);
    doc.roundedRect(x, y, cw, 44, 5, 5, 'FD');
    doc.setTextColor(90, 109, 94);
    doc.setFontSize(7.5);
    doc.text(c.label.toUpperCase(), x + 10, y + 15);
    doc.setTextColor(13, 74, 31);
    doc.setFontSize(10.5);
    doc.setFont('helvetica', 'bold');
    doc.text(c.val, x + 10, y + 33);
  });
  y += 58;

  if (scope === 'all' || scope === 'investments_only') {
    doc.setTextColor(13, 74, 31);
    doc.setFontSize(10);
    doc.setFont('helvetica', 'bold');
    doc.text(`Investment Plans & Agreements (${invProposals.length})`, 32, y);
    y += 8;

    autoTable(doc, {
      startY: y,
      head: [['Agreement / Proposal', 'Plan', 'Term (Start - Maturity)', 'Principal (LKR)', 'Rate / Freq', 'Sign-Off / Status']],
      body:
        invProposals.length > 0
          ? invProposals.map((p) => {
              const plan = plans.find((pl) => pl.id === p.plan_id);
              const approver = users.find((u) => u.id === p.approved_by)?.full_name;
              const agrNo = `AGR-${p.proposal_no.replace(/^PROP-/, '')}`;
              return [
                `${agrNo}\n(${p.proposal_no})`,
                plan?.name || 'Custom Plan',
                `${p.start_date} to ${p.maturity_date}`,
                formatLKR(p.principal_amount),
                `${p.annual_interest_rate}% • ${p.tenure_months}M (${p.payout_frequency})`,
                approver ? `${p.status.toUpperCase()}\nBy: ${approver}` : p.status.replace(/_/g, ' ').toUpperCase(),
              ];
            })
          : [['—', 'No investment agreements recorded', '', '', '', '']],
      theme: 'grid',
      styles: { fontSize: 7.8, cellPadding: 4.5 },
      headStyles: { fillColor: [13, 74, 31], textColor: [255, 255, 255], fontStyle: 'bold' },
    });

    y = ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || y + 40) + 18;
  }

  if (scope !== 'investments_only') {
    doc.setTextColor(13, 74, 31);
    doc.setFontSize(10);
    doc.setFont('helvetica', 'bold');
    const ledgerLabel =
      scope === 'payouts_paid_only'
        ? `Benefits & Payouts Paid (${scopedPayouts.length})`
        : scope === 'payouts_due_only'
        ? `Remaining Scheduled Payouts (${scopedPayouts.length})`
        : `Complete Transaction & Payout Ledger (${scopedPayouts.length})`;
    doc.text(ledgerLabel, 32, y);

    autoTable(doc, {
      startY: y + 8,
      head: [['Due Date', 'Proposal', 'Inst #', 'Type', 'Amount (LKR)', 'Status', 'Paid Date / Bank Ref']],
      body:
        scopedPayouts.length > 0
          ? scopedPayouts.slice(0, 80).map((pay) => {
              const prop = invProposals.find((pr) => pr.id === pay.proposal_id);
              return [
                pay.due_date,
                prop?.proposal_no || '—',
                `#${pay.installment_no}`,
                pay.payout_type.toUpperCase(),
                formatLKR(pay.amount),
                pay.status.toUpperCase(),
                pay.paid_at ? `${pay.paid_at.slice(0, 10)} (${pay.bank_reference || 'Settled'})` : 'Pending',
              ];
            })
          : [['—', '—', '—', 'No matching transactions', '—', '—', '—']],
      theme: 'grid',
      styles: { fontSize: 7.8, cellPadding: 4.5 },
      headStyles: { fillColor: [21, 94, 42], textColor: [255, 255, 255], fontStyle: 'bold' },
    });

    y = ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || y + 40) + 16;
  }

  if (scope === 'all' && invDocs.length > 0) {
    doc.setTextColor(13, 74, 31);
    doc.setFontSize(9.5);
    doc.setFont('helvetica', 'bold');
    doc.text(`Verified KYC, Agreement & Signature Vault (${invDocs.length} Documents on File)`, 32, y);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(75, 94, 80);
    const formattedDocs = invDocs.map((d, idx) => {
      const tagMatch = d.file_name.match(/^\[(SIGNATURE|DRIVING_LICENSE|[^\]]+)\]\s*(.*)$/);
      const rawTag = tagMatch?.[1];
      const strippedName = (tagMatch ? tagMatch[2] : d.file_name).trim();
      const label =
        rawTag === 'SIGNATURE'
          ? 'SIGNATURE SPECIMEN'
          : rawTag === 'DRIVING_LICENSE'
          ? 'DRIVING LICENSE'
          : d.doc_type.replace(/_/g, ' ').toUpperCase();
      const isAutoGenerated =
        /^signed_agreement_\d+\./i.test(strippedName) ||
        /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(strippedName) ||
        /^image_\d+\./i.test(strippedName);
      const dateSuffix = d.created_at ? `Verified ${d.created_at.slice(0, 10)}` : `On File #${idx + 1}`;
      return `${label}: ${isAutoGenerated ? dateSuffix : strippedName}`;
    });
    doc.text(formattedDocs.join('  |  '), 32, y + 13, { maxWidth: pageWidth - 64 });
  }

  const fileTag = scope === 'all' ? 'Full_Statement' : scope;
  doc.save(`Investor_${fileTag}_${investor.investor_code}_${new Date().toISOString().slice(0, 10)}.pdf`);
}

export async function exportExpenseVoucherPdf(params: {
  expenseCode: string;
  expenseDate: string;
  scope: string;
  targetLabel: string;
  category: string;
  title: string;
  vendorName?: string | null;
  description?: string | null;
  amount: number;
  status: string;
  submittedByName?: string;
  approvedByName?: string;
  hasReceiptAttachment?: boolean;
}) {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
  const pw = doc.internal.pageSize.getWidth();
  const logoUrl = await fetchNgzLogoDataUrl();
  drawPdfWatermark(doc, logoUrl, 300);

  doc.setFillColor(13, 74, 31);
  doc.rect(0, 0, pw, 86, 'F');
  doc.setFillColor(196, 227, 68);
  doc.rect(0, 86, pw, 4, 'F');

  if (logoUrl) {
    doc.setFillColor(255, 255, 255);
    doc.roundedRect(30, 14, 56, 56, 8, 8, 'F');
    doc.addImage(logoUrl, 'PNG', 34, 18, 48, 48);
  }

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.text('NOVA GREEN ZEST (PVT) LTD', 98, 36);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text('Official Expense Payment & Accounting Voucher (A4)', 98, 52);
  doc.text('Head Office: No. 86/C/1/1, Barns Rathwaththa Mawatha, Balangoda', 98, 66);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(196, 227, 68);
  doc.text(params.expenseCode, pw - 32, 38, { align: 'right' });
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(8.5);
  doc.text(`Date: ${params.expenseDate}`, pw - 32, 54, { align: 'right' });
  doc.text(`Status: ${params.status.toUpperCase()}`, pw - 32, 68, { align: 'right' });

  autoTable(doc, {
    startY: 112,
    head: [['Voucher Field', 'Recorded Details']],
    body: [
      ['Voucher Reference', params.expenseCode],
      ['Expense Date', params.expenseDate],
      ['Cost Center / Scope', `${params.scope.toUpperCase()} — ${params.targetLabel}`],
      ['Expense Category', params.category],
      ['Expense Title', params.title],
      ['Payee / Vendor', params.vendorName || '—'],
      ['Description / Notes', params.description || '—'],
      ['Voucher Amount (LKR)', formatLKR(params.amount)],
      ['Amount in Words', numberToWordsLKR(params.amount)],
      ['Supporting Receipt', params.hasReceiptAttachment ? 'Digital Receipt Attached (WebP / PDF on File)' : 'No digital image attached'],
      ['Submitted By', params.submittedByName || 'Treasury / Staff Officer'],
      ['Approved By', params.approvedByName || (params.status === 'approved' ? 'Authorized Admin' : 'Pending Approval')],
    ],
    theme: 'grid',
    styles: { fontSize: 9.2, cellPadding: 7 },
    headStyles: { fillColor: [13, 74, 31], textColor: [255, 255, 255], fontStyle: 'bold' },
    columnStyles: { 0: { cellWidth: 165, fontStyle: 'bold' } },
  });

  const finalY = ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || 420) + 64;
  doc.setDrawColor(148, 163, 184);
  doc.line(36, finalY, 200, finalY);
  doc.line(pw - 200, finalY, pw - 36, finalY);
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text('Prepared / Submitted By', 36, finalY + 14);
  doc.text('Authorized Approver / Finance Officer', pw - 200, finalY + 14);

  doc.save(`NGZ_Expense_Voucher_${params.expenseCode}.pdf`);
}

function formatPaySheetAmount(val: number): string {
  const num = Number(val || 0);
  return num.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function formatShortPayrollMonth(ym: string, fallback: string): string {
  const m = /^(\d{4})-(\d{2})$/.exec((ym || '').trim());
  if (!m) return fallback;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const mo = months[Number(m[2]) - 1];
  if (!mo) return fallback;
  return `${mo}-${m[1].slice(-2)}`;
}

export async function exportEmployeePayslipPdf(params: {
  payrollMonth: string;
  monthLabel: string;
  status: string;
  employeeName: string;
  employeeCode: string;
  designation: string;
  branchOrTerritory: string;
  mobile?: string | null;
  epfNumber?: string | null;
  earnings: Array<{ label: string; amount: number }>;
  deductions: Array<{ label: string; amount: number }>;
  grossEarnings: number;
  totalDeductions: number;
  netSalary: number;
  employerEpf12?: number;
  employerEtf3?: number;
  signatoryTitle?: string;
  notes?: string;
}) {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
  const pw = doc.internal.pageSize.getWidth();
  const logoUrl = await fetchNgzLogoDataUrl();

  const ML = 71;
  const MR = 55;
  const CW = pw - ML - MR; // 469.28 pt
  const RIGHT_X = ML + CW;

  // 1. Header: Logo on left + Company Title & Contact on right (exact match to Imanthi_Aug.pdf)
  if (logoUrl) {
    doc.addImage(logoUrl, 'PNG', 39, 72, 88, 88);
  }

  doc.setTextColor(62, 92, 34); // #3E5C22 olive-forest title
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(26);
  doc.text('NOVA GREEN ZEST (PVT) LTD', 132, 106);

  doc.setTextColor(34, 34, 34);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text('Head Office: No. 86/C/1/1, Barns Rathwaththa Mawatha, Balangoda.', 136, 125);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.2);
  doc.text('Hotline: +94 452289814', 136, 138);
  doc.text('Email: info@novagreenzest.com', 136, 150);
  doc.text('Web: www.novagreenzest.com', 136, 162);

  // 2. Title Band: Light sage-green bar with centered dark green "EMPLOYEE PAY SHEET"
  const titleY = 186;
  const titleH = 25;
  doc.setFillColor(226, 237, 229); // #E2EDE5
  doc.rect(ML, titleY, CW, titleH, 'F');
  doc.setTextColor(30, 107, 56); // #1E6B38
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13.5);
  doc.text('EMPLOYEE PAY SHEET', ML + CW / 2, titleY + 17.5, { align: 'center' });

  // 3. Employee Info Grid (2 rows x 4 columns)
  const colL1 = ML + 6;
  const colL2 = ML + 151;
  const colR1 = ML + 247;
  const colR2 = ML + 391;
  const leftValMaxW = colR1 - colL2 - 8;

  let curY = titleY + titleH + 14;
  const nameLines = doc.splitTextToSize(params.employeeName || '—', leftValMaxW) as string[];
  const row1H = Math.max(22, nameLines.length * 13 + 8);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.8);
  doc.setTextColor(30, 107, 56);
  doc.text('Employee Name', colL1, curY + 13);
  doc.text('Month', colR1, curY + 13);

  doc.setFont('helvetica', 'normal');
  doc.setTextColor(17, 24, 39);
  doc.text(nameLines, colL2, curY + 13);
  doc.text(formatShortPayrollMonth(params.payrollMonth, params.monthLabel), colR2, curY + 13);

  curY += row1H;
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.6);
  doc.line(ML, curY, RIGHT_X, curY);

  // Row 2: Designation & EPF Number
  const row2H = 23;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.8);
  doc.setTextColor(30, 107, 56);
  doc.text('Designation', colL1, curY + 15);
  doc.text('EPF Number', colR1, curY + 15);

  doc.setFont('helvetica', 'normal');
  doc.setTextColor(17, 24, 39);
  doc.text(params.designation || '—', colL2, curY + 15);
  doc.text(params.epfNumber?.trim() || params.employeeCode || '—', colR2, curY + 15);

  curY += row2H;
  doc.line(ML, curY, RIGHT_X, curY);

  // 4. Main EARNINGS & DEDUCTIONS Table
  curY += 20;
  const hdrH = 22;
  doc.setFillColor(31, 107, 59); // #1F6B3B
  doc.rect(ML, curY, CW, hdrH, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text('EARNINGS', colL1, curY + 14.5);
  doc.text('DEDUCTIONS', colR1, curY + 14.5);
  curY += hdrH;

  const rowH = 22.5;
  const maxRows = Math.max(params.earnings.length, params.deductions.length, 7);
  const leftAmtRightX = ML + 237;
  const rightAmtRightX = RIGHT_X - 6;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.6);
  doc.setTextColor(17, 24, 39);
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.6);

  for (let i = 0; i < maxRows; i++) {
    const e = params.earnings[i];
    const d = params.deductions[i];
    const textY = curY + 15;
    if (e) {
      doc.text(e.label, colL1, textY);
      doc.text(formatPaySheetAmount(e.amount), leftAmtRightX, textY, { align: 'right' });
    }
    if (d) {
      doc.text(d.label, colR1, textY);
      doc.text(formatPaySheetAmount(d.amount), rightAmtRightX, textY, { align: 'right' });
    }
    curY += rowH;
    doc.line(ML, curY, RIGHT_X, curY);
  }

  // Thick forest-green divider above GROSS PAY / TOTAL DEDUCTIONS
  doc.setDrawColor(31, 107, 59);
  doc.setLineWidth(1.2);
  doc.line(ML, curY, RIGHT_X, curY);

  // Summary Row 1: GROSS PAY | TOTAL DEDUCTIONS (light sage with clean white column gutters matching template)
  const sumH = 22.5;
  const gap1X = ML + 145;
  const gap1W = 14;
  const gap2X = ML + 385;
  const gap2W = 14;

  doc.setFillColor(226, 237, 229);
  doc.rect(ML, curY, CW, sumH, 'F');
  doc.setFillColor(255, 255, 255);
  doc.rect(gap1X, curY + 0.6, gap1W, sumH - 1.2, 'F');
  doc.rect(gap2X, curY + 0.6, gap2W, sumH - 1.2, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.8);
  doc.setTextColor(31, 107, 59);
  doc.text('GROSS PAY', colL1, curY + 15);
  doc.text(formatPaySheetAmount(params.grossEarnings), leftAmtRightX, curY + 15, { align: 'right' });
  doc.text('TOTAL DEDUCTIONS', colR1, curY + 15);
  doc.text(formatPaySheetAmount(params.totalDeductions), rightAmtRightX, curY + 15, { align: 'right' });
  curY += sumH;

  // Summary Row 2: NET PAY | PAYABLE AMOUNT (solid forest green with white text)
  const netH = 23.5;
  doc.setFillColor(31, 107, 59);
  doc.rect(ML, curY, CW, netH, 'F');
  doc.setFillColor(255, 255, 255);
  doc.rect(gap1X, curY, gap1W, netH, 'F');
  doc.rect(gap2X, curY, gap2W, netH, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.8);
  doc.setTextColor(255, 255, 255);
  doc.text('NET PAY', colL1, curY + 15.5);
  doc.text(formatPaySheetAmount(params.netSalary), leftAmtRightX, curY + 15.5, { align: 'right' });
  doc.text('PAYABLE AMOUNT', colR1, curY + 15.5);
  doc.text(formatPaySheetAmount(params.netSalary), rightAmtRightX, curY + 15.5, { align: 'right' });
  curY += netH;

  // 5. EMPLOYER CONTRIBUTIONS Table (Steel Blue Header #4472C4)
  curY += 44;
  const empHdrH = 27;
  doc.setFillColor(68, 114, 196); // #4472C4
  doc.rect(ML, curY, CW, empHdrH, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(255, 255, 255);
  doc.text('EMPLOYER CONTRIBUTIONS', colL1, curY + 17.5);
  curY += empHdrH;

  const empRowH = 23;
  const epf12 = params.employerEpf12 ?? 0;
  const etf3 = params.employerEtf3 ?? 0;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.6);
  doc.setTextColor(17, 24, 39);
  doc.text('EPF (12%)', colL1, curY + 15.5);
  doc.text(formatPaySheetAmount(epf12), leftAmtRightX, curY + 15.5, { align: 'right' });
  doc.text('ETF (3%)', colR1, curY + 15.5);
  doc.text(formatPaySheetAmount(etf3), rightAmtRightX, curY + 15.5, { align: 'right' });
  curY += empRowH;
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.6);
  doc.line(ML, curY, RIGHT_X, curY);

  // 6. Centered Dotted Signature Line + Human Resources Assistant
  const sigY = Math.min(curY + 78, 760);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10.5);
  doc.setTextColor(17, 24, 39);
  doc.text('..................................................', pw / 2, sigY, { align: 'center' });
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text(params.signatoryTitle || 'Human Resources Assistant', pw / 2, sigY + 20, { align: 'center' });

  const safeName = params.employeeName.replace(/[^a-zA-Z0-9_-]+/g, '_');
  doc.save(`NGZ_Pay_Sheet_${params.payrollMonth}_${safeName}.pdf`);
}
