import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import {
  buildOfficialSinhalaAgreementContent,
  expandSinhalaRuns,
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
  executionTown?: string;
  logoDataUrl?: string | null;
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
}): number {
  const { page, x, maxWidth, size, lineHeight, fonts } = opts;
  const color = opts.color ?? rgb(0.08, 0.1, 0.14);
  const runs = expandSinhalaRuns(opts.runs);

  // Build indivisible word clusters separated by whitespace so punctuation like `.`
  // or suffixes like `ys` stay attached to their preceding token when line-wrapping.
  const clusters: WordCluster[] = [];
  let activeWord: WordCluster | null = null;

  for (const run of runs) {
    const font = fonts[(run.kind || 'si') as FontKind];
    const parts = run.text.split(/(\s+)/);
    for (const part of parts) {
      if (!part) continue;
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
  for (const line of lines) {
    let cursorX = x;
    for (const cluster of line) {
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
 * with all dynamic purchaser/agreement fields cleanly filled inline.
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
    executionTown: params.executionTown,
  });

  const PW = 612;
  const PH = 1008;
  const ML = 64;
  const MR = 64;
  const MAX_W = PW - ML - MR;
  const BODY_SIZE = 10.2;
  const LH = 14.5;

  const p2 = outPdf.addPage([PW, PH]);
  const p3 = outPdf.addPage([PW, PH]);
  const p4 = outPdf.addPage([PW, PH]);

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

  p2.drawText('2', { x: PW - MR, y: 46, size: 9.5, font: enFont, color: rgb(0.08, 0.1, 0.14) });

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

  p3.drawText('3', { x: PW - MR, y: 46, size: 9.5, font: enFont, color: rgb(0.08, 0.1, 0.14) });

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
    drawWrappedRuns({ page: p4, x: ML, y: wy, maxWidth: 46, size: 10, lineHeight: 12, fonts, runs: labelRuns });
    p4.drawText(' :- ………………………………', { x: ML + 46, y: wy, size: 10, font: enFont, color: rgb(0.08, 0.1, 0.14) });

    drawWrappedRuns({ page: p4, x: 360, y: wy, maxWidth: 46, size: 10, lineHeight: 12, fonts, runs: labelRuns });
    p4.drawText(' :- ………………………………', { x: 360 + 46, y: wy, size: 10, font: enFont, color: rgb(0.08, 0.1, 0.14) });
    wy -= 26;
  }

  p4.drawText(content.witnessTitleLabel, { x: ML + 46, y: wy - 2, size: 10, font: siFont, color: rgb(0.08, 0.1, 0.14) });
  p4.drawText(content.witnessTitleLabel, { x: 360 + 46, y: wy - 2, size: 10, font: siFont, color: rgb(0.08, 0.1, 0.14) });

  p4.drawText('4', { x: PW - MR, y: 46, size: 9.5, font: enFont, color: rgb(0.08, 0.1, 0.14) });
}
