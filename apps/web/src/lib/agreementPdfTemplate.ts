import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import {
  buildOfficialSinhalaAgreementContent,
  containsSinhalaUnicode,
  expandSinhalaRuns,
  splitMixedSinhalaSegments,
  type SinhalaAgreementFontKind as FontKind,
  type SinhalaAgreementRun as InlineRun,
} from '@novagreen/shared';

export interface SinhalaAgreementFillParams {
  agreementNo: string;
  investorName: string;
  address: string;
  nicOrPassport: string;
  startDate: string;
  tenureMonths: number;
  arbitrationDistrict?: string;
  executionTown?: string;
  logoDataUrl?: string | null;
  qrDataUrl?: string | null;
}

function sanitizeForWinAnsi(text: string): string {
  return String(text || '')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\u00A0/g, ' ')
    .replace(/[^\x00-\xFF]/g, '');
}

function dataUrlToUint8Array(dataUrl: string): Uint8Array | null {
  try {
    const base64 = dataUrl.split(',')[1];
    if (!base64) return null;
    const bin = atob(base64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  } catch {
    return null;
  }
}

interface WordCluster {
  parts: Array<{ text: string; font: PDFFont; width: number }>;
  width: number;
  isSpace: boolean;
}

function drawWrappedRuns(opts: {
  page: PDFPage;
  runs: InlineRun[];
  x: number;
  y: number;
  maxWidth: number;
  size: number;
  lineHeight: number;
  fonts: { si: PDFFont; en: PDFFont; enB: PDFFont };
  color?: ReturnType<typeof rgb>;
  justify?: boolean;
}): number {
  const { page, x, maxWidth, size, lineHeight, fonts } = opts;
  const shouldJustify = opts.justify !== false;
  const color = opts.color ?? rgb(0.08, 0.1, 0.14);
  const expanded = expandSinhalaRuns(opts.runs);

  // Convert any Sinhala Unicode run into 4u_Ganganee_x (si) + Helvetica (en/enB) sub-runs
  // so @pdf-lib/fontkit never invokes its buggy IndicShaper.
  const runs: Array<{ text: string; font: PDFFont }> = [];
  for (const run of expanded) {
    const kind = (run.kind || 'si') as FontKind;
    if (containsSinhalaUnicode(run.text)) {
      const enFallback = kind === 'enB' || kind === 'siUniB' ? fonts.enB : fonts.en;
      for (const seg of splitMixedSinhalaSegments(run.text)) {
        const clean = seg.isSinhala ? seg.text : sanitizeForWinAnsi(seg.text);
        if (clean) runs.push({ text: clean, font: seg.isSinhala ? fonts.si : enFallback });
      }
    } else if (kind === 'si') {
      runs.push({ text: run.text, font: fonts.si });
    } else {
      const f = kind === 'enB' || kind === 'siUniB' ? fonts.enB : fonts.en;
      const clean = sanitizeForWinAnsi(run.text);
      if (clean) runs.push({ text: clean, font: f });
    }
  }

  // Build indivisible word clusters separated by whitespace so punctuation like `.`
  // or suffixes like `ys` stay attached to their preceding token when line-wrapping.
  const clusters: WordCluster[] = [];
  let activeWord: WordCluster | null = null;

  for (const run of runs) {
    const parts = run.text.split(/(\s+)/);
    for (const part of parts) {
      if (!part) continue;
      const font = run.font;
      const width = font.widthOfTextAtSize(part, size);
      if (/^\s+$/.test(part)) {
        if (activeWord) {
          clusters.push(activeWord);
          activeWord = null;
        }
        clusters.push({ parts: [{ text: part, font, width }], width, isSpace: true });
      } else {
        if (!activeWord) activeWord = { parts: [], width: 0, isSpace: false };
        activeWord.parts.push({ text: part, font, width });
        activeWord.width += width;
      }
    }
  }
  if (activeWord) clusters.push(activeWord);

  const lines: WordCluster[][] = [];
  let current: WordCluster[] = [];
  let curW = 0;

  for (const tok of clusters) {
    if (current.length === 0 && tok.isSpace) continue;
    if (curW + tok.width > maxWidth && current.length > 0 && !tok.isSpace) {
      while (current.length > 0 && current[current.length - 1].isSpace) {
        current.pop();
      }
      lines.push(current);
      current = [tok];
      curW = tok.width;
    } else {
      current.push(tok);
      curW += tok.width;
    }
  }
  if (current.length > 0) {
    while (current.length > 0 && current[current.length - 1].isSpace) {
      current.pop();
    }
    if (current.length > 0) lines.push(current);
  }

  let cursorY = opts.y;
  for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
    const line = lines[lineIdx];
    const isLastLine = lineIdx === lines.length - 1;
    let extraPerSpace = 0;
    if (shouldJustify && !isLastLine) {
      let naturalW = 0;
      let spaceCount = 0;
      for (const c of line) {
        naturalW += c.width;
        if (c.isSpace) spaceCount++;
      }
      const gap = maxWidth - naturalW;
      if (spaceCount > 0 && gap > 0 && gap < maxWidth * 0.45) {
        extraPerSpace = gap / spaceCount;
      }
    }

    let cursorX = x;
    for (const cluster of line) {
      if (cluster.isSpace) {
        cursorX += cluster.width + extraPerSpace;
        continue;
      }
      for (const seg of cluster.parts) {
        page.drawText(seg.text, {
          x: cursorX,
          y: cursorY,
          size,
          font: seg.font,
          color,
        });
        cursorX += seg.width;
      }
    }
    cursorY -= lineHeight;
  }

  return cursorY;
}

/**
 * Generates Pages 2, 3, and 4 of the official NGZ Sinhala Legal Agreement
 * (`බෝග වගා ආයෝජන ගිවිසුම`) using the embedded `4u_Ganganee_x.ttf` font
 * (converting any Sinhala Unicode user input to FM Abhaya glyphs cleanly),
 * with full-justified text, luxury double emerald/gold border frames, and corner QR codes.
 */
export async function appendOfficialSinhalaAgreementPages(
  outPdf: PDFDocument,
  params: SinhalaAgreementFillParams
): Promise<void> {
  outPdf.registerFontkit(fontkit);

  const fontRes = await fetch('/fonts/4u_Ganganee_x.ttf');
  if (!fontRes.ok) throw new Error('Unable to load 4u_Ganganee_x.ttf');
  const fontBytes = await fontRes.arrayBuffer();

  const siFont = await outPdf.embedFont(fontBytes);
  const enFont = await outPdf.embedFont(StandardFonts.Helvetica);
  const enBoldFont = await outPdf.embedFont(StandardFonts.HelveticaBold);
  const fonts = { si: siFont, en: enFont, enB: enBoldFont };

  const content = buildOfficialSinhalaAgreementContent({
    address: params.address,
    nicOrPassport: params.nicOrPassport,
    investorName: params.investorName,
    startDate: params.startDate,
    tenureMonths: params.tenureMonths,
    arbitrationDistrict: params.arbitrationDistrict,
    executionTown: params.executionTown,
  });

  const PW = 612;
  const PH = 1008;
  const ML = 64;
  const MR = 64;
  const MAX_W = PW - ML - MR;
  const BODY_SIZE = 10.2;
  const LH = 14.5;
  const OUTER_PAD = 24;
  const INNER_PAD = 29;
  const EMERALD = rgb(20 / 255, 54 / 255, 39 / 255);
  const GOLD = rgb(180 / 255, 146 / 255, 76 / 255);
  const MUTED = rgb(120 / 255, 113 / 255, 108 / 255);

  const p2 = outPdf.addPage([PW, PH]);
  const p3 = outPdf.addPage([PW, PH]);
  const p4 = outPdf.addPage([PW, PH]);

  // Draw double emerald & gold luxury border on Pages 2, 3, and 4 matching Receipt & Page 1
  for (const pg of [p2, p3, p4]) {
    pg.drawRectangle({
      x: OUTER_PAD,
      y: OUTER_PAD,
      width: PW - OUTER_PAD * 2,
      height: PH - OUTER_PAD * 2,
      borderColor: EMERALD,
      borderWidth: 2,
    });
    pg.drawRectangle({
      x: INNER_PAD,
      y: INNER_PAD,
      width: PW - INNER_PAD * 2,
      height: PH - INNER_PAD * 2,
      borderColor: GOLD,
      borderWidth: 1,
    });
  }

  if (params.logoDataUrl) {
    const pngBytes = dataUrlToUint8Array(params.logoDataUrl);
    if (pngBytes) {
      try {
        const logoImg = await outPdf.embedPng(pngBytes);
        const wmW = 360;
        const wmH = 360;
        for (const [pg, wmY] of [
          [p2, 320],
          [p3, 320],
          [p4, 230],
        ] as const) {
          pg.drawImage(logoImg, {
            x: (PW - wmW) / 2,
            y: wmY,
            width: wmW,
            height: wmH,
            opacity: 0.12,
          });
        }
      } catch {
        // Ignore watermark error
      }
    }
  }

  // Embed verification QR code cleanly in the bottom-right corner on Pages 2, 3, and 4
  if (params.qrDataUrl) {
    const qrBytes = dataUrlToUint8Array(params.qrDataUrl);
    if (qrBytes) {
      try {
        const qrImg = await outPdf.embedPng(qrBytes);
        const qrSize = 44;
        const qrX = PW - INNER_PAD - qrSize - 12;
        const qrY = INNER_PAD + 14;
        for (const pg of [p2, p3, p4]) {
          pg.drawImage(qrImg, { x: qrX, y: qrY, width: qrSize, height: qrSize });
          const lbl = 'Verify';
          const lblW = enFont.widthOfTextAtSize(lbl, 6.2);
          pg.drawText(lbl, {
            x: qrX + (qrSize - lblW) / 2,
            y: qrY - 7.5,
            size: 6.2,
            font: enFont,
            color: MUTED,
          });
        }
      } catch {
        // Non-fatal fallback
      }
    }
  }

  const drawPageFooter = (pg: PDFPage, pageNum: number) => {
    const txt = `Agreement: ${params.agreementNo || ''}   •   Page ${pageNum} of 4`;
    const w = enFont.widthOfTextAtSize(txt, 8.2);
    pg.drawText(txt, {
      x: (PW - w) / 2,
      y: INNER_PAD + 12,
      size: 8.2,
      font: enFont,
      color: MUTED,
    });
  };

  // ========== PAGE 2 ==========
  const agrColon = ': ';
  const agrNo = params.agreementNo || '';
  const totalHdrW =
    siFont.widthOfTextAtSize(content.headerLabelSi, 10.5) +
    enBoldFont.widthOfTextAtSize(agrColon + agrNo, 10.5);
  let hx = PW - MR - totalHdrW;
  p2.drawText(content.headerLabelSi, { x: hx, y: 942, size: 10.5, font: siFont, color: rgb(0.08, 0.1, 0.14) });
  hx += siFont.widthOfTextAtSize(content.headerLabelSi, 10.5);
  p2.drawText(agrColon + agrNo, { x: hx, y: 942, size: 10.5, font: enBoldFont, color: rgb(0.08, 0.1, 0.14) });

  const titleW = siFont.widthOfTextAtSize(content.titleSi, 15.5);
  p2.drawText(content.titleSi, {
    x: (PW - titleW) / 2,
    y: 912,
    size: 15.5,
    font: siFont,
    color: rgb(0.06, 0.09, 0.14),
  });

  let y2 = 882;
  y2 = drawWrappedRuns({ page: p2, x: ML, y: y2, maxWidth: MAX_W, size: BODY_SIZE, lineHeight: LH, fonts, runs: content.party1Runs });

  y2 -= 6;
  const sahaW = siFont.widthOfTextAtSize(content.sahaText, BODY_SIZE);
  p2.drawText(content.sahaText, { x: (PW - sahaW) / 2, y: y2, size: BODY_SIZE, font: siFont, color: rgb(0.08, 0.1, 0.14) });
  y2 -= LH + 6;

  y2 = drawWrappedRuns({ page: p2, x: ML, y: y2, maxWidth: MAX_W, size: BODY_SIZE, lineHeight: LH, fonts, runs: content.party2Runs });
  y2 -= 8;
  y2 = drawWrappedRuns({ page: p2, x: ML, y: y2, maxWidth: MAX_W, size: BODY_SIZE, lineHeight: LH, fonts, runs: content.introRuns });
  y2 -= 6;
  y2 = drawWrappedRuns({ page: p2, x: ML, y: y2, maxWidth: MAX_W, size: BODY_SIZE, lineHeight: LH, fonts, runs: content.clausesLeadRuns });
  y2 -= 8;

  for (const cl of content.page2Clauses) {
    p2.drawText(cl.num, { x: ML, y: y2, size: BODY_SIZE, font: enFont, color: rgb(0.08, 0.1, 0.14) });
    y2 = drawWrappedRuns({
      page: p2,
      x: ML + 18,
      y: y2,
      maxWidth: MAX_W - 18,
      size: BODY_SIZE,
      lineHeight: LH,
      fonts,
      runs: cl.runs,
    });
    y2 -= 7;
  }

  drawPageFooter(p2, 2);

  // ========== PAGE 3 ==========
  let y3 = 940;
  y3 = drawWrappedRuns({
    page: p3,
    x: ML + 18,
    y: y3,
    maxWidth: MAX_W - 18,
    size: BODY_SIZE,
    lineHeight: LH,
    fonts,
    runs: content.page3ContinuationRuns,
  });
  y3 -= 9;

  for (const cl of content.page3Clauses) {
    p3.drawText(cl.num, { x: ML, y: y3, size: BODY_SIZE, font: enFont, color: rgb(0.08, 0.1, 0.14) });
    y3 = drawWrappedRuns({
      page: p3,
      x: ML + 18,
      y: y3,
      maxWidth: MAX_W - 18,
      size: BODY_SIZE,
      lineHeight: LH,
      fonts,
      runs: cl.runs,
    });
    y3 -= 7;
  }

  drawPageFooter(p3, 3);

  // ========== PAGE 4 ==========
  let y4 = 932;
  for (const cl of content.page4Clauses) {
    p4.drawText(cl.num, { x: ML, y: y4, size: BODY_SIZE, font: enFont, color: rgb(0.08, 0.1, 0.14) });
    y4 = drawWrappedRuns({
      page: p4,
      x: ML + 18,
      y: y4,
      maxWidth: MAX_W - 18,
      size: BODY_SIZE,
      lineHeight: LH,
      fonts,
      runs: cl.runs,
    });
    y4 -= 10;
  }

  y4 -= 4;
  y4 = drawWrappedRuns({
    page: p4,
    x: ML,
    y: y4,
    maxWidth: MAX_W,
    size: BODY_SIZE,
    lineHeight: LH,
    fonts,
    runs: content.executionRuns,
  });

  const sigY = 470;
  p4.drawText('………………………………', { x: ML, y: sigY, size: 10.5, font: enFont, color: rgb(0.08, 0.1, 0.14) });
  p4.drawText(content.lessorSignLabel, { x: ML, y: sigY - 18, size: 10.5, font: siFont, color: rgb(0.08, 0.1, 0.14) });

  p4.drawText('………………………………', { x: 380, y: sigY, size: 10.5, font: enFont, color: rgb(0.08, 0.1, 0.14) });
  p4.drawText(content.purchaserSignLabel, { x: 380, y: sigY - 18, size: 10.5, font: siFont, color: rgb(0.08, 0.1, 0.14) });

  let wy = 320;
  for (const labelRuns of content.witnessLabels) {
    drawWrappedRuns({ page: p4, x: ML, y: wy, maxWidth: 46, size: 10, lineHeight: 12, fonts, runs: labelRuns, justify: false });
    p4.drawText(' :- ………………………………', { x: ML + 46, y: wy, size: 10, font: enFont, color: rgb(0.08, 0.1, 0.14) });

    drawWrappedRuns({ page: p4, x: 360, y: wy, maxWidth: 46, size: 10, lineHeight: 12, fonts, runs: labelRuns, justify: false });
    p4.drawText(' :- ………………………………', { x: 360 + 46, y: wy, size: 10, font: enFont, color: rgb(0.08, 0.1, 0.14) });
    wy -= 26;
  }

  p4.drawText(content.witnessTitleLabel, { x: ML + 46, y: wy - 2, size: 10, font: siFont, color: rgb(0.08, 0.1, 0.14) });
  p4.drawText(content.witnessTitleLabel, { x: 360 + 46, y: wy - 2, size: 10, font: siFont, color: rgb(0.08, 0.1, 0.14) });

  drawPageFooter(p4, 4);
}
