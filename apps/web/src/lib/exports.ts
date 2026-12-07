'use client';

import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import {
  formatLKR,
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

export async function exportNGZProposalPdf(params: {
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
}) {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
  const pw = doc.internal.pageSize.getWidth();
  const logoUrl = await fetchNgzLogoDataUrl();
  drawPdfWatermark(doc, logoUrl, 310);

  // PAGE 1 — Matches official "Proposal__Final _.pdf" structure
  if (logoUrl) {
    doc.addImage(logoUrl, 'PNG', 34, 24, 64, 64);
  }

  doc.setTextColor(13, 74, 31);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text('NOVA GREEN ZEST (PVT) - LTD', 110, 38);

  doc.setTextColor(51, 65, 85);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text('Head Office : No.86/C/1/1, Barns Rathwaththa Mawatha, Balangoda.', 110, 52);
  doc.text('Hot Line    : +94 452289814', 110, 64);
  doc.text('Email       : info@novagreenzest.com   |   Web : www.novagreenzest.com', 110, 76);

  // Right slate-blue header box (Register No, Proposal No, Agreement No)
  doc.setFillColor(148, 179, 206);
  doc.rect(pw - 178, 22, 144, 68, 'F');
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.2);
  doc.text('Register No : PV 00349123', pw - 106, 36, { align: 'center' });
  doc.setFillColor(255, 255, 255);
  doc.rect(pw - 170, 41, 128, 15, 'F');
  doc.rect(pw - 170, 68, 128, 15, 'F');
  doc.setFontSize(7.5);
  doc.text(`Proposal No : ${params.proposalNo}`, pw - 166, 51);
  doc.text(
    `Agreement No : ${params.agreementNo || params.proposalNo.replace('PROP', 'NGZ')}`,
    pw - 166,
    78
  );

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('Cultivation Investment Proposal Form', pw / 2, 108, { align: 'center' });

  const initialsName = params.investorName
    .trim()
    .split(/\s+/)
    .map((p, idx, arr) => (idx === arr.length - 1 ? p : `${p[0].toUpperCase()}.`))
    .join(' ');

  // 01. Details of Proposer
  autoTable(doc, {
    startY: 120,
    head: [['01. Details of Proposer', 'Recorded Particulars']],
    body: [
      ['1.1  Full Name', params.investorName.toUpperCase()],
      ['1.2  Name with Initials', initialsName.toUpperCase()],
      ['1.3  Residential Address', params.address],
      ['1.4  Phone No', `${params.phone}     |     1.5 Date of Birth : ${params.dob || '—'}`],
      ['1.6  NIC / Driving License / Passport', params.nicOrPassport],
      ['1.7  Occupation', params.occupation || '—'],
    ],
    theme: 'grid',
    headStyles: { fillColor: [197, 224, 180], textColor: [15, 23, 42], fontStyle: 'bold' },
    styles: { fontSize: 8.6, cellPadding: 5.5, textColor: [15, 23, 42] },
    columnStyles: { 0: { cellWidth: 168, fontStyle: 'bold' } },
    margin: { left: 34, right: 34 },
  });

  // 02. Details of Nominee
  autoTable(doc, {
    startY: (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 12,
    head: [['02. Details of Nominee (Full Name)', 'ID No / Date of Birth', 'Relationship', '%']],
    body: [
      [params.nomineeName || '—', params.nomineeNic || '—', params.nomineeRelationship || '—', params.nomineeName ? '100%' : '—'],
      ['', '', '', ''],
      ['', '', '', ''],
    ],
    theme: 'grid',
    headStyles: { fillColor: [197, 224, 180], textColor: [15, 23, 42], fontStyle: 'bold' },
    styles: { fontSize: 8.5, cellPadding: 5.5, minCellHeight: 18 },
    columnStyles: { 3: { halign: 'center', cellWidth: 42 } },
    margin: { left: 34, right: 34 },
  });

  // 03. Details of Cultivation Investment Header Strip
  let yCur = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 14;
  doc.setFillColor(197, 224, 180);
  doc.rect(34, yCur, pw - 68, 20, 'F');
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text('03. Details of Cultivation Investment', 42, yCur + 13);

  yCur += 36;
  const pnLower = (params.planName || '').toLowerCase();
  const isAgar = pnLower.includes('agar');
  const isPriv1 = pnLower.includes('01') || pnLower.includes('priv') && !pnLower.includes('02');
  const isPriv2 = pnLower.includes('02');
  const isGold = pnLower.includes('gold');
  const isOther = !isAgar && !isPriv1 && !isPriv2 && !isGold;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.8);
  doc.text('3.1  Investment Type :', 36, yCur);
  drawCheckOption(doc, 165, yCur, 'Agarwood Plan', isAgar);
  drawCheckOption(doc, 325, yCur, 'Golden Harvest Plan', isGold);
  drawCheckOption(doc, 165, yCur + 18, 'Privilege Plan 01', isPriv1);
  drawCheckOption(doc, 325, yCur + 18, `Other (${isOther ? params.planName : '—'})`, isOther);
  drawCheckOption(doc, 165, yCur + 36, 'Privilege Plan 02', isPriv2);

  yCur += 62;
  doc.setFont('helvetica', 'bold');
  doc.text(`3.2  Investment Period : ${(params.tenureMonths / 12).toFixed(1)} Year(s) (${params.tenureMonths} Months)`, 36, yCur);
  doc.text('3.3  Payment Method :', 300, yCur);
  drawCheckOption(doc, 405, yCur, 'Cash / Transfer', true);
  drawCheckOption(doc, 495, yCur, 'Cheque', false);

  yCur += 24;
  doc.text('3.4  Investment Method :', 36, yCur);
  drawCheckOption(doc, 165, yCur, 'Single Installment', true);
  doc.text(`Commencement Date : ${params.startDate}`, 325, yCur);

  // PAGE 2 — Investment Financials, Bank Details & Head Office Sign-Off
  doc.addPage();
  drawPdfWatermark(doc, logoUrl, 310);

  const totalInterest = params.principalAmount * (params.annualInterestRate / 100) * (params.tenureMonths / 12);
  const benefitMonthly = totalInterest / Math.max(1, params.tenureMonths);
  const periodicAmount =
    params.payoutFrequency === 'annual'
      ? benefitMonthly * 12
      : params.payoutFrequency === 'at_maturity'
      ? totalInterest
      : benefitMonthly;

  let y2 = 42;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.2);
  doc.setTextColor(15, 23, 42);
  doc.text('3.5  Investment Amount (Rs.) :', 36, y2);
  doc.setDrawColor(100, 116, 139);
  doc.rect(195, y2 - 12, 220, 18);
  doc.text(formatLKR(params.principalAmount), 204, y2);

  y2 += 30;
  doc.text('3.6  Benefit Method :', 36, y2);
  drawCheckOption(doc, 150, y2, 'Monthly', params.payoutFrequency === 'monthly');
  drawCheckOption(doc, 150, y2 + 18, 'Annually / Quarterly', params.payoutFrequency === 'annual' || params.payoutFrequency === 'quarterly');
  drawCheckOption(doc, 150, y2 + 36, 'At Maturity', params.payoutFrequency === 'at_maturity');
  doc.setFont('helvetica', 'bold');
  doc.text(`3.7  Benefit Date : ${params.startDate.slice(8, 10)} Day of Month`, 335, y2);

  y2 += 60;
  doc.text('3.8  Benefit Amount :', 36, y2);
  doc.rect(195, y2 - 12, 220, 18);
  doc.text(formatLKR(periodicAmount), 204, y2);

  y2 += 28;
  doc.text('3.9  Investment Maturity Date :', 36, y2);
  doc.rect(195, y2 - 12, 220, 18);
  doc.text(params.maturityDate, 204, y2);

  y2 += 28;
  doc.text('3.10 Investment Maturity Benefits :', 36, y2);
  doc.rect(195, y2 - 12, 220, 18);
  doc.text(formatLKR(params.principalAmount + totalInterest), 204, y2);

  autoTable(doc, {
    startY: y2 + 24,
    head: [['04. Bank Details (Copy of Passbook / Statement Required)', 'Account Information']],
    body: [
      ['Account Holder Name', params.bankHolder || params.investorName],
      ['Bank Name', params.bankName || '—'],
      ['Bank Account No', params.bankAccountNo || '—'],
      ['Bank Branch', params.bankBranch || '—'],
    ],
    theme: 'grid',
    headStyles: { fillColor: [197, 224, 180], textColor: [15, 23, 42], fontStyle: 'bold' },
    styles: { fontSize: 8.8, cellPadding: 6 },
    columnStyles: { 0: { cellWidth: 195, fontStyle: 'bold' } },
    margin: { left: 34, right: 34 },
  });

  const declY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 18;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(51, 65, 85);
  doc.text(
    'I hereby declare that the particulars given above are true and accurate, and confirm that I have read, understood, and accepted the terms and conditions prior to signing.',
    36,
    declY,
    { maxWidth: pw - 72 }
  );

  doc.setFontSize(8.8);
  doc.setTextColor(15, 23, 42);
  doc.text('.................................................', 44, declY + 46);
  doc.setFont('helvetica', 'bold');
  doc.text('Signature of Applicant', 44, declY + 60);
  doc.text('.................................................', pw - 196, declY + 46);
  doc.text('Date', pw - 196, declY + 60);

  // Advisor Details Box (Left) + FOR HEAD OFFICE USE ONLY Box (Right)
  const boxY = declY + 88;
  doc.setFillColor(197, 224, 180);
  doc.rect(34, boxY, 310, 18, 'F');
  doc.setFontSize(8.8);
  doc.text('Advisor Details', 42, boxY + 12);
  doc.setDrawColor(148, 163, 184);
  doc.rect(34, boxY, 310, 154);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.3);
  doc.text(`Advisor Name   : ${params.advisorName || '—'}`, 42, boxY + 34);
  doc.text(`Advisor Code   : ${params.advisorCode || '—'}`, 42, boxY + 50);
  doc.text(`Advisor Branch : ${params.advisorBranch || '—'}`, 42, boxY + 66);
  doc.text(`Advisor Region : ${params.advisorRegion || '—'}`, 42, boxY + 82);
  doc.text(`Advisor Zone   : ${params.advisorZone || '—'}`, 42, boxY + 98);
  doc.text('Date : ..................   Signature : ........................', 42, boxY + 122);
  doc.text('Signature of ZM / RM : ....................................', 42, boxY + 142);

  doc.setFillColor(148, 179, 206);
  doc.rect(356, boxY, pw - 390, 154, 'F');
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.8);
  const hoCenterX = 356 + (pw - 390) / 2;
  doc.text('FOR HEAD OFFICE USE ONLY', hoCenterX, boxY + 18, { align: 'center' });

  doc.setFontSize(8);
  doc.text('Data Checked', hoCenterX, boxY + 38, { align: 'center' });
  doc.setFillColor(255, 255, 255);
  doc.rect(372, boxY + 43, pw - 422, 18, 'F');

  doc.text('Data Entered', hoCenterX, boxY + 76, { align: 'center' });
  doc.rect(372, boxY + 81, pw - 422, 18, 'F');

  doc.text('Proposal Approved', hoCenterX, boxY + 114, { align: 'center' });
  doc.rect(372, boxY + 119, pw - 422, 18, 'F');
  if (params.status === 'approved') {
    doc.setTextColor(13, 74, 31);
    doc.text('APPROVED & SCHEDULED', hoCenterX, boxY + 131, { align: 'center' });
  }

  doc.save(`NGZ_Proposal_Form_${params.proposalNo}.pdf`);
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
  drawPdfWatermark(doc, logoUrl, 390);

  // Header matching Agreement.pdf Page 1
  doc.setTextColor(22, 92, 36);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15.5);
  doc.text('NOVA GREEN ZEST (PVT) – LTD', 70, 88);

  if (logoUrl) {
    doc.addImage(logoUrl, 'PNG', pw - 148, 66, 92, 92);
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

  doc.setFontSize(10.5);
  doc.text(`PRODUCT – ${params.planName.toUpperCase()}`, 70, 276);

  const totalInterest = params.principalAmount * (params.annualInterestRate / 100) * (params.tenureMonths / 12);
  const endValue = params.endValueOverride ?? params.principalAmount + totalInterest;
  const monthlyIncome = params.monthlyIncomeOverride ?? totalInterest / Math.max(1, params.tenureMonths);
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
  const dueDay = params.dueDayLabel || `${dayPadded}${daySuffix} Day of The Month`;
  const yearsFloat = Number(params.tenureMonths) / 12;
  const yearsLabel = Number.isInteger(yearsFloat) ? `${yearsFloat} Year${yearsFloat === 1 ? '' : 's'}` : `${yearsFloat.toFixed(1)} Years`;
  const termLabel = params.cultivationTermLabel || yearsLabel;
  const modeLabel =
    params.modeOfPayment ||
    (params.payoutFrequency === 'at_maturity'
      ? 'Single'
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
    '07. Monthly Average Harvest Income :',
    `${formatRsEquals(monthlyIncome)} (${numberToWordsLKR(monthlyIncome)})`
  );
  drawSingleRow('08. Monthly Average Harvest Income Due Date:', dueDay);
  drawSingleRow('09. Allocated extent of the Land/Trees :', params.allocatedExtent || '-');
  drawSingleRow(
    '10. Security –',
    params.securityText || 'Land as security will be provided based on the total payment amount (as per the agreement No.11)'
  );

  y += 10;
  doc.text('11. Payment Structure', 70, y);

  const yearsCount = Math.max(1, Math.ceil(params.tenureMonths / 12));
  const yearRows = Array.from({ length: yearsCount }, (_, idx) => [
    String(idx + 1),
    formatRsEquals(params.principalAmount),
    formatRsEquals(monthlyIncome),
    idx === yearsCount - 1 ? formatRsEquals(endValue) : formatRsEquals(params.principalAmount),
  ]);

  autoTable(doc, {
    startY: y + 4,
    head: [['Year', 'Total\nContribution for\nPeriod', 'Monthly Average\nHarvest Income', 'Investment Value\nat the End of the\nAgreement']],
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

  const sig1Y = Math.max((doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 90, ph - 98);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  doc.text('12. Vendor Signature : ..................................', 70, sig1Y);
  doc.text('Purchaser Signature : ....................................', 306, sig1Y);
  doc.setFontSize(9.5);
  doc.text('1', pw - 74, ph - 48, { align: 'right' });

  // Merge exact Sinhala Legal Pages 2, 3, 4 from /templates/Agreement.pdf via pdf-lib
  try {
    const res = await fetch('/templates/Agreement.pdf');
    if (!res.ok) throw new Error('Template fetch failed');
    const tplBytes = await res.arrayBuffer();
    const page1Bytes = doc.output('arraybuffer');

    const outPdf = await PDFDocument.load(page1Bytes);
    const tplPdf = await PDFDocument.load(tplBytes);
    const copiedPages = await outPdf.copyPages(tplPdf, [1, 2, 3]);
    copiedPages.forEach((p) => outPdf.addPage(p));

    // Overlay dynamic Agreement No, Address, NIC - Full Name, and Date on Page 2
    const p2 = outPdf.getPage(1);
    const fontReg = await outPdf.embedFont(StandardFonts.Helvetica);
    const fontBold = await outPdf.embedFont(StandardFonts.HelveticaBold);

    // 1. Agreement No (top right of page 2)
    p2.drawRectangle({ x: 453, y: 920, width: 92, height: 16, color: rgb(1, 1, 1) });
    p2.drawText(params.agreementNo, { x: 456, y: 924, size: 9.5, font: fontBold, color: rgb(0.06, 0.09, 0.16) });

    // 2. Purchaser Address
    p2.drawRectangle({ x: 344, y: 774, width: 54, height: 13, color: rgb(1, 1, 1) });
    const shortAddr = (params.address || '').slice(0, 18);
    p2.drawText(shortAddr, { x: 344, y: 777, size: 6.5, font: fontBold, color: rgb(0.06, 0.09, 0.16) });

    // 3. NIC NO - FULL NAME
    p2.drawRectangle({ x: 175, y: 755, width: 120, height: 14, color: rgb(1, 1, 1) });
    const nicName = `${params.nicOrPassport} - ${params.investorName}`.slice(0, 30);
    p2.drawText(nicName, { x: 176, y: 758, size: 7, font: fontBold, color: rgb(0.06, 0.09, 0.16) });

    // 4. Commencement Date
    p2.drawRectangle({ x: 341, y: 737, width: 96, height: 14, color: rgb(1, 1, 1) });
    p2.drawText((params.startDate || '').slice(0, 10), { x: 346, y: 740, size: 8.5, font: fontReg, color: rgb(0.06, 0.09, 0.16) });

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
    // Fallback if template is unreachable: save Page 1 cleanly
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
