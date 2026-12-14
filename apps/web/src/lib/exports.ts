'use client';

import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import QRCode from 'qrcode';
import { PDFDocument } from 'pdf-lib';
import { appendOfficialSinhalaAgreementPages } from './agreementPdfTemplate';
import { generateExactProposalPdfBytes, type ProposalTemplateFillParams } from './proposalPdfTemplate';
import {
  formatLKR,
  normalizeAgreementProductName,
  numberToWordsLKR,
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
    params.investorName
      .trim()
      .split(/\s+/)
      .map((p, idx, arr) => (idx === arr.length - 1 ? p : `${p[0].toUpperCase()}.`))
      .join(' ');
  const beneficiaryLine =
    params.beneficiaryText || `${params.nomineeName || '—'} (NIC – ${params.nomineeNic || '—'})`;

  let y = 304;
  const lh = 16;
  const drawClauseLine = (label: string, value: string, indent = 70, valX = 225) => {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.setTextColor(15, 23, 42);
    doc.text(label, indent, y);
    if (value) {
      const wrapped = doc.splitTextToSize(`: ${value}`, pw - 74 - valX) as string[];
      doc.text(wrapped, valX, y);
      y += Math.max(1, wrapped.length) * lh;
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
    const wrapped = doc.splitTextToSize(full, pw - 144) as string[];
    doc.text(wrapped, 70, y);
    y += wrapped.length * lh + 1;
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

/**
 * Executive Official Payment Receipt / Invoice (Upgraded from Receipt Format.pdf)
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
  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
  const pw = doc.internal.pageSize.getWidth();
  const ph = doc.internal.pageSize.getHeight();
  const logoUrl = await fetchNgzLogoDataUrl();
  drawPdfWatermark(doc, logoUrl, 310);

  // Executive Emerald Top Band + Zest Lime Rule
  doc.setFillColor(13, 74, 31);
  doc.rect(0, 0, pw, 102, 'F');
  doc.setFillColor(196, 227, 68);
  doc.rect(0, 102, pw, 4, 'F');

  if (logoUrl) {
    doc.setFillColor(255, 255, 255);
    doc.roundedRect(36, 18, 66, 66, 10, 10, 'F');
    doc.addImage(logoUrl, 'PNG', 40, 22, 58, 58);
  }

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16.5);
  doc.text('NOVA GREEN ZEST (PVT) LTD.', 116, 36);

  doc.setTextColor(196, 227, 68);
  doc.setFontSize(8.5);
  doc.text('Be Today Be Nature   |   Company Reg No : PV 00349123', 116, 51);

  doc.setTextColor(226, 232, 240);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.text('Head Office: No.86/C/1/1, Barns Rathwaththa Mawatha, Balangoda', 116, 66);
  doc.text('Hotline: +94 45 228 9814   •   info@novagreenzest.com   •   www.novagreenzest.com', 116, 79);

  // Right Invoice / Receipt Badge
  const isPaid = params.status === 'paid';
  doc.setFillColor(196, 227, 68);
  doc.roundedRect(pw - 188, 22, 152, 22, 4, 4, 'F');
  doc.setTextColor(13, 74, 31);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text(isPaid ? 'OFFICIAL PAYMENT RECEIPT' : 'PAYMENT VOUCHER / INVOICE', pw - 112, 36, { align: 'center' });

  doc.setTextColor(255, 255, 255);
  doc.setFontSize(8.5);
  doc.text(`Ref No : ${params.receiptNo}`, pw - 36, 60, { align: 'right' });
  const dateObj = params.paidAt ? new Date(params.paidAt) : new Date();
  doc.text(`Date   : ${dateObj.toISOString().slice(0, 10)}   Time : ${dateObj.toTimeString().slice(0, 5)}`, pw - 36, 74, {
    align: 'right',
  });

  // 2-Column Clean Summary Cards (Investor Particulars + Settlement Snapshot)
  const cardY = 122;
  doc.setDrawColor(226, 232, 240);
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(36, cardY, (pw - 84) * 0.58, 92, 6, 6, 'FD');
  doc.roundedRect(36 + (pw - 84) * 0.58 + 12, cardY, (pw - 84) * 0.42, 92, 6, 6, 'FD');

  doc.setTextColor(13, 74, 31);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.2);
  doc.text('ISSUED TO / INVESTOR DETAILS', 48, cardY + 16);

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(10.5);
  doc.text(params.investorName, 48, cardY + 32);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.3);
  doc.setTextColor(51, 65, 85);
  doc.text(`NIC / ID : ${params.nicOrPassport}   •   Tel : ${params.phone || '—'}`, 48, cardY + 46);
  doc.text(doc.splitTextToSize(`Address  : ${params.address || 'Registered on file'}`, (pw - 84) * 0.54), 48, cardY + 60);

  const rightX = 36 + (pw - 84) * 0.58 + 24;
  doc.setTextColor(13, 74, 31);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.2);
  doc.text('AGREEMENT & STATUS', rightX, cardY + 16);
  doc.setTextColor(15, 23, 42);
  doc.setFontSize(8.8);
  doc.text(`Agreement No : ${params.agreementNo}`, rightX, cardY + 33);
  doc.text(`Proposal Ref : ${params.proposalNo}`, rightX, cardY + 47);
  doc.text(`Plan         : ${params.planName.slice(0, 24)}`, rightX, cardY + 61);

  doc.setFillColor(isPaid ? 22 : 217, isPaid ? 163 : 119, isPaid ? 74 : 6);
  doc.roundedRect(rightX, cardY + 69, 96, 16, 3, 3, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(7.8);
  doc.text(isPaid ? 'STATUS : SETTLED' : `STATUS : ${params.status.toUpperCase()}`, rightX + 48, cardY + 80, {
    align: 'center',
  });

  // Main Itemized Financial Table (Matching & upgrading Receipt Format.pdf fields)
  const wht = Number(params.whtDeducted || 0);
  const businessAmt = Number(params.businessAmount || 0);
  const balanceRemaining = Number(params.balanceDue || 0);

  const tableRows: Array<[string, string]> = [
    ['Purpose of Payment', `Short-Term Crop Harvest / Benefit Settlement — Inst #${params.installmentNo} (${params.payoutType.replace(/_/g, ' ').toUpperCase()})`],
    ['Payment Reference / Bank Ref', params.bankReference || 'Scheduled Settlement'],
    ['Scheduled Date / Settlement Date', `${params.dueDate}   →   ${params.paidAt ? params.paidAt.slice(0, 10) : 'Pending Disbursement'}`],
    ['Credited Bank & Account No', `${params.bankName || 'Nominated Bank'} (${params.bankBranch || 'Main'}) — Acc: ${params.bankAccountNo || 'KYC Mandate'}`],
    ...(businessAmt > 0 ? [['Contract Business / Principal Amount', formatLKR(businessAmt)] as [string, string]] : []),
    ['Gross Benefit Amount', formatLKR(params.grossAmount)],
    ['Statutory Tax / WHT Deducted', formatLKR(wht)],
    ['NET PAYMENT DISBURSED / RECEIVED', formatLKR(params.netPaidAmount)],
    ...(params.balanceDue !== undefined ? [['Remaining Contract Balance Due', formatLKR(balanceRemaining)] as [string, string]] : []),
  ];

  autoTable(doc, {
    startY: cardY + 108,
    head: [['Transaction & Settlement Particulars', 'Verified Details']],
    body: tableRows,
    theme: 'grid',
    headStyles: { fillColor: [13, 74, 31], textColor: [196, 227, 68], fontStyle: 'bold' },
    styles: { fontSize: 9, cellPadding: 6.5, textColor: [15, 23, 42] },
    columnStyles: { 0: { cellWidth: 205, fontStyle: 'bold' } },
    margin: { left: 36, right: 36 },
  });

  let yPos = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 16;

  // Payment Method Strip (Upgrading Cash / Cheque / Other from Receipt Format.pdf)
  doc.setDrawColor(226, 232, 240);
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(36, yPos, pw - 72, 30, 5, 5, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(13, 74, 31);
  doc.text('Payment Method :', 48, yPos + 18);
  const pm = params.paymentMethod || (params.bankReference ? 'Bank Transfer' : 'Cash');
  drawCheckOption(doc, 148, yPos + 18, 'Bank Transfer / SLIPS', pm === 'Bank Transfer');
  drawCheckOption(doc, 290, yPos + 18, 'Cash', pm === 'Cash');
  drawCheckOption(doc, 355, yPos + 18, 'Cheque', pm === 'Cheque');
  drawCheckOption(doc, 430, yPos + 18, 'Other', pm === 'Other');

  yPos += 40;

  if (params.amountInWords) {
    doc.setFillColor(240, 253, 244);
    doc.roundedRect(36, yPos, pw - 72, 32, 5, 5, 'F');
    doc.setFontSize(8.5);
    doc.setTextColor(13, 74, 31);
    doc.setFont('helvetica', 'bold');
    doc.text(`AMOUNT IN WORDS : ${params.amountInWords.toUpperCase()}`, 48, yPos + 20);
    yPos += 48;
  }

  const signY = Math.max(yPos + 34, ph - 132);
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text('.................................................', 40, signY);
  doc.setFont('helvetica', 'bold');
  doc.text('Checked By / Authorised Finance Officer', 40, signY + 14);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.text(`Prepared by: ${params.issuedBy || 'Nova Green Zest Treasury'}`, 40, signY + 26);

  doc.setFontSize(9);
  doc.text('.................................................', pw - 210, signY);
  doc.setFont('helvetica', 'bold');
  doc.text('Customer / Receiver Acknowledgment', pw - 210, signY + 14);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.text(`${params.investorName}`, pw - 210, signY + 26);

  doc.setDrawColor(226, 232, 240);
  doc.line(36, ph - 48, pw - 36, ph - 48);
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text(
    'Nova Green Zest (Pvt) Ltd. • Official A4 Payment Receipt (Reg: PV 00349123) • info@novagreenzest.com • www.novagreenzest.com',
    pw / 2,
    ph - 32,
    { align: 'center' }
  );

  doc.save(`NGZ_Benefit_Receipt_A4_${params.receiptNo}.pdf`);
}

/**
 * Official Cultivation Investment Payment Receipt / Invoice (Luxury Wealth Edition)
 * Implements customer-approved template with top-left NGZ logo, double emerald/gold border,
 * Investor Details, Proposal Ref / Agreement No, Description of Payment, Company Seal, and scannable QR Code.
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
  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
  const pw = doc.internal.pageSize.getWidth();
  const ph = doc.internal.pageSize.getHeight();
  const logoUrl = await fetchNgzLogoDataUrl();

  const isHandover = params.receiptKind === 'capital_handover';
  const dt = params.paidAt ? new Date(params.paidAt) : new Date();
  const dateStr = dt.toISOString().slice(0, 10);
  const timeStr = dt.toTimeString().slice(0, 5);

  const fmtLkrExact = (val: number) =>
    `Rs. ${Number(val || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  // Double Luxury Frame: Outer Dark Emerald (#143627) + Inner Gold (#b4924c)
  const outerPad = 24;
  const innerPad = outerPad + 5;
  doc.setFillColor(252, 251, 247); // Subtle warm cream top tint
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

  // HEADER: Official NGZ Logo Top-Left (per customer markup) + Centered Company Block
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

  // Gold Header Divider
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
  doc.setFontSize(11.5);
  doc.setTextColor(243, 229, 192);
  doc.text(
    isHandover ? 'CULTIVATION CAPITAL HANDOVER RECEIPT' : 'CULTIVATION INVESTMENT PAYMENT RECEIPT',
    contentX + 14,
    bannerY + 24
  );

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(255, 255, 255);
  const rcpWidth = doc.getTextWidth(params.receiptNo);
  doc.text('Receipt No: ', contentX + contentW - 14 - rcpWidth, bannerY + 16, { align: 'right' });
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(243, 229, 192);
  doc.text(params.receiptNo, contentX + contentW - 12, bannerY + 16, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setTextColor(226, 232, 240);
  doc.text(`Date: ${dateStr}  •  ${timeStr}`, contentX + contentW - 12, bannerY + 30, { align: 'right' });

  // TWO-COLUMN DETAILS GRID
  const gridY = bannerY + bannerH + 20;
  const colGap = 24;
  const colW = (contentW - colGap) / 2;
  const rightColX = contentX + colW + colGap;

  // Left heading: INVESTOR DETAILS (per customer markup; right heading intentionally omitted)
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
  ly += drawKvRow(contentX, colW, ly, 'Investor Name:', params.investorName) * 14 + 2;
  ly += drawKvRow(contentX, colW, ly, 'NIC / Passport:', params.nicOrPassport || '—') * 14 + 2;
  ly += drawKvRow(contentX, colW, ly, 'Telephone:', params.phone || '—') * 14 + 2;
  ly += drawKvRow(contentX, colW, ly, 'Address:', params.address || '—') * 14 + 2;

  // Right column: Proposal Ref FIRST, Agreement No SECOND (per customer arrow markup)
  let ry = gridY + 20;
  const payStatusText = isHandover
    ? 'CAPITAL HANDOVER'
    : params.balanceDue <= 0.01
    ? 'PAID IN FULL'
    : 'PARTIAL INSTALLMENT';
  ry += drawKvRow(rightColX, colW, ry, 'Proposal Ref:', params.proposalNo || '—') * 14 + 2;
  ry += drawKvRow(rightColX, colW, ry, 'Agreement No:', params.agreementNo || '—') * 14 + 2;
  ry += drawKvRow(rightColX, colW, ry, 'Investment Plan:', params.planName || 'Short Term Crop Cultivation') * 14 + 2;
  ry += drawKvRow(rightColX, colW, ry, 'Payment Status:', payStatusText) * 14 + 2;

  // FINANCIAL STATEMENT TABLE
  const tableStartY = Math.max(ly, ry) + 14;
  const cleanPurpose =
    !params.purposeOfPayment ||
    /direct counter|treasury|cultivation investment capital payment/i.test(params.purposeOfPayment)
      ? 'Short Term Crop Harvest'
      : params.purposeOfPayment;

  autoTable(doc, {
    startY: tableStartY,
    margin: { left: contentX, right: contentX },
    head: [['DESCRIPTION OF PAYMENT', 'AMOUNT (LKR)']],
    body: [
      [`Purpose: ${cleanPurpose}`, '—'],
      ['Total Cultivation Investment Value', fmtLkrExact(params.businessAmount)],
      ['Less: Cumulative Amount Previously Paid', fmtLkrExact(params.previouslyPaid)],
      [
        isHandover ? 'CURRENT CAPITAL HANDOVER' : 'CURRENT PAYMENT RECEIVED',
        fmtLkrExact(params.currentAmount),
      ],
      ['REMAINING BALANCE DUE', fmtLkrExact(params.balanceDue)],
    ],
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
      fontSize: 9.5,
      textColor: [28, 25, 23],
      cellPadding: { top: 9, bottom: 9, left: 10, right: 10 },
      lineColor: [231, 229, 228],
      lineWidth: { bottom: 0.7, top: 0, left: 0, right: 0 },
    },
    columnStyles: {
      0: { cellWidth: contentW * 0.68 },
      1: { cellWidth: contentW * 0.32, halign: 'right' },
    },
    didParseCell: (hookData) => {
      if (hookData.section === 'head' && hookData.column.index === 1) {
        hookData.cell.styles.halign = 'right';
      }
      if (hookData.section === 'body' && hookData.row.index === 3) {
        hookData.cell.styles.fillColor = [20, 54, 39];
        hookData.cell.styles.textColor = [243, 229, 192];
        hookData.cell.styles.fontStyle = 'bold';
        hookData.cell.styles.fontSize = 10.5;
        hookData.cell.styles.lineWidth = 0;
      }
      if (hookData.section === 'body' && hookData.row.index === 4) {
        hookData.cell.styles.fillColor = [250, 250, 249];
        hookData.cell.styles.fontStyle = 'bold';
        hookData.cell.styles.lineColor = [20, 54, 39];
        hookData.cell.styles.lineWidth = { bottom: 1.5, top: 0, left: 0, right: 0 };
      }
    },
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let yPos = ((doc as any).lastAutoTable?.finalY || tableStartY + 170) + 16;

  // PAYMENT METHOD & AMOUNT IN WORDS BOX
  const payBoxH = params.referenceNo ? 68 : 56;
  doc.setFillColor(250, 250, 249);
  doc.setDrawColor(214, 211, 209);
  doc.setLineWidth(0.8);
  doc.rect(contentX, yPos, contentW, payBoxH, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(28, 25, 23);
  doc.text('Payment Method:', contentX + 12, yPos + 18);

  const methods: Array<{ key: typeof params.paymentMethod; label: string }> = [
    { key: 'Cash', label: 'CASH' },
    { key: 'Bank Transfer', label: 'Bank Transfer' },
    { key: 'Cheque', label: 'Cheque' },
    { key: 'Other', label: 'Other' },
  ];
  let mx = contentX + 104;
  for (const m of methods) {
    const active = params.paymentMethod === m.key;
    const boxY = yPos + 10.5;
    const boxS = 8.5;
    if (active) {
      doc.setDrawColor(20, 54, 39);
      doc.setLineWidth(1.1);
      doc.rect(mx, boxY, boxS, boxS, 'S');
      // Crisp vector checkmark tick inside checkbox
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

  const words = numberToWordsLKR(params.currentAmount);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.8);
  doc.setTextColor(87, 83, 78);
  doc.text('Amount in Words:', contentX + 12, yPos + 44);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(28, 25, 23);
  doc.text(`${words.toUpperCase()}`, contentX + 96, yPos + 44, { maxWidth: contentW - 108 });

  if (params.referenceNo) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(87, 83, 78);
    doc.text(`Bank / Cheque Reference: ${params.referenceNo}`, contentX + 12, yPos + 59);
  }

  yPos += payBoxH + 14;

  // LEGAL CLAUSE
  doc.setFont('helvetica', 'italic');
  doc.setFontSize(8.2);
  doc.setTextColor(87, 83, 78);
  doc.text(
    'Issued subject to realization of cheques/transfers and governed by the Nova Green Zest (Pvt) Ltd. Cultivation Investment Agreement.',
    contentX,
    yPos,
    { maxWidth: contentW }
  );

  // BOTTOM 3-COLUMN SECTION: Authorised Signatory | Low-Opacity Seal Guide Circle | Scannable QR Code
  const footerLineY = ph - innerPad - 28;
  const sigBaseY = Math.min(footerLineY - 26, Math.max(yPos + 74, ph - 138));

  // Left Column: Authorised Signatory ONLY (no Treasury & Compliance Officer subtitle)
  doc.setDrawColor(28, 25, 23);
  doc.setLineWidth(0.9);
  doc.line(contentX, sigBaseY, contentX + 160, sigBaseY);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(28, 25, 23);
  doc.text('Authorised Signatory', contentX + 80, sigBaseY + 14, { align: 'center' });

  // Center Column: Low-opacity guide circle ONLY (no text inside so physical stamp stays clean)
  const sealCx = pw / 2;
  const sealCy = sigBaseY - 12;
  doc.saveGraphicsState();
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const GStateCtor = (doc as any).GState || (jsPDF as any).GState;
    if (GStateCtor) doc.setGState(new GStateCtor({ opacity: 0.28 }));
  } catch {
    // Fallback uses pale draw color below
  }
  doc.setDrawColor(196, 178, 134);
  doc.setLineWidth(0.8);
  doc.circle(sealCx, sealCy, 32, 'S');
  doc.setLineWidth(0.45);
  doc.circle(sealCx, sealCy, 28, 'S');
  doc.restoreGraphicsState();

  // Right Column: Scannable Live Verification QR Code (Cloudflare Pages Portal)
  try {
    const verifyBase = (
      process.env.NEXT_PUBLIC_VERIFY_BASE_URL || 'https://ngz-verify.pages.dev'
    ).replace(/\/+$/, '');
    const qrPayload = `${verifyBase}/?r=${encodeURIComponent(params.receiptNo)}&p=${encodeURIComponent(params.proposalNo)}`;
    const qrDataUrl = await QRCode.toDataURL(qrPayload, {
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
    doc.text('Scan to Verify Receipt', qrX + qrSize / 2, qrY + qrSize + 9, { align: 'center' });
  } catch {
    // Non-fatal fallback if QR canvas fails
  }

  // FOOTER
  doc.setDrawColor(231, 229, 228);
  doc.setLineWidth(0.7);
  doc.line(contentX, footerLineY, contentX + contentW, footerLineY);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(120, 113, 108);
  doc.text(
    'Nova Green Zest (Pvt) Ltd. (Reg: PV 00349123)  •  Official System-Generated Legal Receipt',
    pw / 2,
    footerLineY + 14,
    { align: 'center' }
  );

  doc.save(`NGZ_Official_Receipt_${params.receiptNo}.pdf`);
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
      head: [['Agreement / Proposal', 'Plan', 'Term (Start → Maturity)', 'Principal (LKR)', 'Rate / Freq', 'Sign-Off / Status']],
      body:
        invProposals.length > 0
          ? invProposals.map((p) => {
              const plan = plans.find((pl) => pl.id === p.plan_id);
              const approver = users.find((u) => u.id === p.approved_by)?.full_name;
              const agrNo = `AGR-${p.proposal_no.replace(/^PROP-/, '')}`;
              return [
                `${agrNo}\n(${p.proposal_no})`,
                plan?.name || 'Custom Plan',
                `${p.start_date} → ${p.maturity_date}`,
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

export async function exportEmployeePayslipPdf(params: {
  payrollMonth: string;
  monthLabel: string;
  status: string;
  employeeName: string;
  employeeCode: string;
  designation: string;
  branchOrTerritory: string;
  mobile?: string | null;
  earnings: Array<{ label: string; amount: number }>;
  deductions: Array<{ label: string; amount: number }>;
  grossEarnings: number;
  totalDeductions: number;
  netSalary: number;
  notes?: string;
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
  doc.text('Official Employee Monthly Payslip & Compensation Statement', 98, 52);
  doc.text('Head Office: No. 86/C/1/1, Barns Rathwaththa Mawatha, Balangoda', 98, 66);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(196, 227, 68);
  doc.text(params.monthLabel.toUpperCase(), pw - 32, 38, { align: 'right' });
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(8.5);
  doc.text(`Employee ID: ${params.employeeCode}`, pw - 32, 54, { align: 'right' });
  doc.text(`Status: ${params.status.toUpperCase()}`, pw - 32, 68, { align: 'right' });

  autoTable(doc, {
    startY: 108,
    head: [['Employee Details', '']],
    body: [
      ['Full Name', params.employeeName],
      ['Designation / Role', params.designation],
      ['Territory / Branch', params.branchOrTerritory],
      ['Mobile Number', params.mobile || '—'],
    ],
    theme: 'grid',
    styles: { fontSize: 9, cellPadding: 5.5 },
    headStyles: { fillColor: [13, 74, 31], textColor: [255, 255, 255], fontStyle: 'bold' },
    columnStyles: { 0: { cellWidth: 155, fontStyle: 'bold' } },
  });

  const afterInfoY = ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || 220) + 14;
  const maxRows = Math.max(params.earnings.length, params.deductions.length, 1);
  const compRows: Array<[string, string, string, string]> = [];
  for (let i = 0; i < maxRows; i++) {
    const e = params.earnings[i];
    const d = params.deductions[i];
    compRows.push([
      e ? e.label : '',
      e ? formatLKR(e.amount) : '',
      d ? d.label : '',
      d ? formatLKR(d.amount) : '',
    ]);
  }
  compRows.push([
    'TOTAL GROSS EARNINGS',
    formatLKR(params.grossEarnings),
    'TOTAL DEDUCTIONS',
    formatLKR(params.totalDeductions),
  ]);

  autoTable(doc, {
    startY: afterInfoY,
    head: [['Earnings / Allowances & Bonuses', 'Amount (LKR)', 'Deductions & Recoveries', 'Amount (LKR)']],
    body: compRows,
    theme: 'grid',
    styles: { fontSize: 8.8, cellPadding: 6 },
    headStyles: { fillColor: [13, 74, 31], textColor: [255, 255, 255], fontStyle: 'bold' },
    columnStyles: {
      1: { halign: 'right' },
      3: { halign: 'right' },
    },
  });

  const afterCompY = ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || 420) + 14;
  autoTable(doc, {
    startY: afterCompY,
    head: [['Net Salary Summary', 'Amount / Details']],
    body: [
      ['Net Payable Salary (LKR)', formatLKR(params.netSalary)],
      ['Net Amount in Words', numberToWordsLKR(Math.max(0, params.netSalary))],
      ...(params.notes ? [['Payroll Notes', params.notes]] : []),
    ],
    theme: 'grid',
    styles: { fontSize: 9.2, cellPadding: 6.5 },
    headStyles: { fillColor: [22, 163, 74], textColor: [255, 255, 255], fontStyle: 'bold' },
    columnStyles: { 0: { cellWidth: 165, fontStyle: 'bold' }, 1: { fontStyle: 'bold' } },
  });

  const sigY = ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || 560) + 52;
  doc.setDrawColor(148, 163, 184);
  doc.line(36, sigY, 205, sigY);
  doc.line(pw - 205, sigY, pw - 36, sigY);
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text('Authorized Finance / Director', 36, sigY + 14);
  doc.text('Employee Acknowledgement Signature', pw - 205, sigY + 14);

  const safeName = params.employeeName.replace(/[^a-zA-Z0-9_-]+/g, '_');
  doc.save(`NGZ_Payslip_${params.payrollMonth}_${safeName}.pdf`);
}
