import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';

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

type FontKind = 'si' | 'en' | 'enB';

interface InlineRun {
  text: string;
  kind?: FontKind;
}

const SINHALA_MONTHS = [
  'ckjdß',      // January
  'fmnrjdß',    // February
  'ud¾;=',      // March
  'wm%S,a',     // April
  'uehs',       // May
  'cQks',       // June
  'cQ,s',       // July
  'wf.daia;=',  // August
  'iema;eïn¾',  // September
  'Tlaf;dan¾',  // October
  'fkdjeïn¾',  // November
  'foieïn¾',    // December
];

function buildSinhalaDateRuns(isoDate: string): InlineRun[] {
  const clean = (isoDate || '').slice(0, 10);
  const parts = clean.split('-').map(Number);
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) {
    return [{ text: isoDate || '—', kind: 'enB' }];
  }
  const year = String(parts[0]);
  const month = SINHALA_MONTHS[parts[1] - 1] || '';
  const day = String(parts[2]).padStart(2, '0');
  return [
    { text: year, kind: 'en' },
    { text: ' ', kind: 'en' },
    { text: month, kind: 'si' },
    { text: ' ', kind: 'en' },
    { text: day, kind: 'en' },
  ];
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

/**
 * Splits a 4u_Ganganee_x Sinhala string so sentence-ending ASCII `.` (which renders
 * as 'ග' in 4u_Ganganee_x) uses Helvetica `.`, while preserving 'ග' in `fnda.` / `tl.`
 * and mid-word `ග` characters.
 */
function expandSinhalaRuns(runs: InlineRun[]): InlineRun[] {
  const out: InlineRun[] = [];
  for (const run of runs) {
    if ((run.kind || 'si') !== 'si') {
      out.push(run);
      continue;
    }
    const text = run.text;
    let buf = '';
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      const next = text[i + 1];
      const atBoundary = next === undefined || /\s/.test(next);
      if (ch === '.' && atBoundary) {
        const before = text.slice(0, i);
        if (before.endsWith('fnda') || before.endsWith('tl')) {
          buf += ch;
        } else {
          if (buf) {
            out.push({ text: buf, kind: 'si' });
            buf = '';
          }
          out.push({ text: '.', kind: 'en' });
        }
      } else {
        buf += ch;
      }
    }
    if (buf) out.push({ text: buf, kind: 'si' });
  }
  return out;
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
    const font = fonts[run.kind || 'si'];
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

  // Draw subtle NGZ watermark on Pages 2, 3, and 4 matching Agreement.pdf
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
  // Top-right Agreement No
  const agrLabelSi = '.súiqï wxl ';
  const agrColon = ': ';
  const agrNo = params.agreementNo || '';
  const totalHdrW =
    siFont.widthOfTextAtSize(agrLabelSi, 10.5) +
    enBoldFont.widthOfTextAtSize(agrColon + agrNo, 10.5);
  let hx = PW - MR - totalHdrW;
  p2.drawText(agrLabelSi, { x: hx, y: 942, size: 10.5, font: siFont, color: rgb(0.08, 0.1, 0.14) });
  hx += siFont.widthOfTextAtSize(agrLabelSi, 10.5);
  p2.drawText(agrColon + agrNo, { x: hx, y: 942, size: 10.5, font: enBoldFont, color: rgb(0.08, 0.1, 0.14) });

  // Title
  const titleText = 'fnda. j.d wdfhdack .súiqu';
  const titleW = siFont.widthOfTextAtSize(titleText, 15.5);
  p2.drawText(titleText, {
    x: (PW - titleW) / 2,
    y: 912,
    size: 15.5,
    font: siFont,
    color: rgb(0.06, 0.09, 0.14),
  });

  let y2 = 882;

  // Party 1 (Vendor / Lessor)
  y2 = drawWrappedRuns({
    page: p2,
    x: ML,
    y: y2,
    maxWidth: MAX_W,
    size: BODY_SIZE,
    lineHeight: LH,
    fonts,
    runs: [
      {
        text: 'fuys ñkau;= nÿ §ukdlre hkqfjk a y÷kajkq ,nk wxl ',
        kind: 'si',
      },
      { text: '86/C/1/1', kind: 'en' },
      {
        text: '" ndkaia r;aj;a; udj;" n,xf.dv" orK ia:dkfha ish ,shdmÈxÑ ld¾hd,h mj;ajdf.k hkq ,nk j¾I ',
        kind: 'si',
      },
      { text: '2007', kind: 'en' },
      { text: ' wxl ', kind: 'si' },
      { text: '7', kind: 'en' },
      { text: ' orK iud.ï mk; hgf;a ksis mßÈ ixia:dmkh lrk ,o ', kind: 'si' },
      { text: 'Nova Green Zest (Pvt) Ltd', kind: 'enB' },
      { text: ' ^iud.fï ,shdmÈxÑ wxl ', kind: 'si' },
      { text: 'PV 00349123', kind: 'enB' },
      { text: '& wjia:dfkdaÑ;j tys ks, wkqm%dma;slhska we;=,;aj ˜nÿ §ukdlre˜ f,i y÷kajkq ,nk tla md¾Yjhlg o"', kind: 'si' },
    ],
  });

  y2 -= 6;
  const sahaW = siFont.widthOfTextAtSize('iy', BODY_SIZE);
  p2.drawText('iy', { x: (PW - sahaW) / 2, y: y2, size: BODY_SIZE, font: siFont, color: rgb(0.08, 0.1, 0.14) });
  y2 -= LH + 6;

  // Party 2 (Purchaser — dynamic Address, NIC, Full Name, Date)
  y2 = drawWrappedRuns({
    page: p2,
    x: ML,
    y: y2,
    maxWidth: MAX_W,
    size: BODY_SIZE,
    lineHeight: LH,
    fonts,
    runs: [
      { text: 'fuys ñkau;= wdfhdacklre$nÿ .eKqïlre hkqfjk a y÷kajkq ,nk ', kind: 'si' },
      { text: params.address || '—', kind: 'enB' },
      { text: ' orK ia:dkfhys mÈxÑ cd;sl ye÷kqïm;a wxl ', kind: 'si' },
      { text: `${params.nicOrPassport || '—'} - ${params.investorName || '—'}`, kind: 'enB' },
      { text: ' ^wjia:dfkdaÑ;j Tyqf.a$wehf.a Wreuldr" fmd,auldr" woaAdminia;%disldrd§kao'.replace('woaAdminia;%disldrd§kao', 'woañksia;%disldrd§kao') + ' we;=,;aj& hk wh wfkla md¾Yjhgo" ne£ j¾I ', kind: 'si' },
      ...buildSinhalaDateRuns(params.startDate),
      { text: ' Èk § we;slr .kakd ,o .súiqfï j.kï', kind: 'si' },
    ],
  });

  y2 -= 8;
  y2 = drawWrappedRuns({
    page: p2,
    x: ML,
    y: y2,
    maxWidth: MAX_W,
    size: BODY_SIZE,
    lineHeight: LH,
    fonts,
    runs: [
      {
        text: 'fulS .súiqu we;s lr .ekSfï uQ,sl mrud¾:h fuys by; Wmf,aLkfha úia;r lrkq ,nk" nÿ §ukdlre iy wdfhdacklre $ nÿ .eKqïlre úiska fnda. j.d wdfhdackh iïnkaOj we;s lr .kq ,nk fuu .súiqfï m%ldrj nÿ §ukdlre úiska fnda. ksIamdokh ioyd nÿ §ukdlreg wh;a bvï j, by; i|yka wdfhdacklre $ nÿ .eKqïlre fjkqfjk a j.d lrkq ,nhs.',
        kind: 'si',
      },
    ],
  });

  y2 -= 6;
  y2 = drawWrappedRuns({
    page: p2,
    x: ML,
    y: y2,
    maxWidth: MAX_W,
    size: BODY_SIZE,
    lineHeight: LH,
    fonts,
    runs: [
      {
        text: 'by; lS ldrKh idlaId;a lr.kq jia by; lS nÿ §ukdlre iy by; lS wdfhdacklre$nÿ .eKqïlre w;r we;s lr.kakd ,o .súiqfuys kshuhka yd fldkafoais ljf¾o h;a(',
        kind: 'si',
      },
    ],
  });

  y2 -= 8;
  const page2Clauses: Array<{ num: string; runs: InlineRun[] }> = [
    {
      num: '1.',
      runs: [
        {
          text: 'nÿ §ukdlre úiska fnda. ksIamdokh ioyd nÿ §ukdlreg wh;a bvï j, by; lS wdfhdacklre$nÿ .eKqïlre fjkqfjk a j.d lrkq ,nk w;r" tfia j.d lrkq ,nk fnda. kv;a;= lsÍu;a M, fk,d tu M, foaYSh yd úfoaYSh fjf<| fmd< fj; wf,ú lrñka nÿ .eKqïlreg ysñ m%;s,dN ,nd§u lrkq ,nhs.',
          kind: 'si',
        },
      ],
    },
    {
      num: '2.',
      runs: [
        {
          text: 'ta wkqj fnda. ksishdldrj j¾Okh jQ miq wiajekak nÿ §ukdlre úiska wiajkq fk,Sug iqÿiq ld,fha§ isÿ lrkq ,nk w;r wiajekak wf,ú lsÍu $ wmkhkh lsÍfuka miq Wmf,aLK wxl ',
          kind: 'si',
        },
        { text: '6', kind: 'en' },
        { text: ' ys ioyka wfmalaIs; wdodhu m%ldrj nÿ §ukdlre úiska wdfhdacklreg $ nÿ .eKqïlreg m%;s,dN f.jkq ,nhs.', kind: 'si' },
      ],
    },
    {
      num: '3.',
      runs: [
        { text: 'nÿ §ukdlre úiska wf,úfhka $ wmkhkfhk a ,nd.;a wdodhu ;=,ska Wmf,aLK whs;u wxl ', kind: 'si' },
        { text: '6', kind: 'en' },
        { text: ' ys ioyka uqo, fuu .súiqu wdrïN Èk isg udi ', kind: 'si' },
        { text: String(params.tenureMonths || 12), kind: 'en' },
        { text: 'l ld,hla ;=, iEu uilu Wmf,aLK whs;u wxl ', kind: 'si' },
        { text: '08', kind: 'en' },
        { text: 'ys ioyka Èk Wmf,aLK whs;u wxl ', kind: 'si' },
        { text: '07', kind: 'en' },
        { text: 'ys ioyka udisl wdodhï uqo, nÿ §ukdlre úiska f.jkq ,nk w;r" wjika jdßlh iu. Wmf,aLK whs;u wxl ', kind: 'si' },
        { text: '03', kind: 'en' },
        { text: ' hgf;a ioyka uq¿ uqo, f.ùug nÿ §ukdlre jeäÿrg;a tl. fõ.', kind: 'si' },
      ],
    },
    {
      num: '4.',
      runs: [
        { text: 'fuu .súiqfï j,x.= .súiqï ld, iSudj Wmf,aLKfha whs;u wxl ', kind: 'si' },
        { text: '02 ', kind: 'en' },
        { text: '^', kind: 'si' },
        { text: 'i', kind: 'en' },
        { text: '&', kind: 'si' },
        { text: ' yd ', kind: 'si' },
        { text: '02 ', kind: 'en' },
        { text: '^', kind: 'si' },
        { text: 'ii', kind: 'en' },
        { text: '&', kind: 'si' },
        {
          text: ' ioyka fõ. kuq;a tlS .súiqï ld, iSudj ;=, hï wdldrhl nÿ §ukdlref.a md,kfhka f;drj iajNdúlj fyda rch úiska iuia: Y%S ,xldjgu fyda hï fldgilg mkjk kS;s Í;s ksid jkakkd jQ w,dN ydk s fjkqfjk a ta yd iudk w;sf¾l ld,hla fuu .súiqug tl;= fõ. flfia fj;;a fuu w;sf¾l ld,h n,mdkafkak udi ',
          kind: 'si',
        },
        { text: '6', kind: 'en' },
        { text: ' lg jvd ld,hla by; iso aëka mej;=kfyd;a mu‚.', kind: 'si' },
      ],
    },
    {
      num: '5.',
      runs: [
        {
          text: 'nÿ .eKqïlre úiska f.jkq ,nk uq¿ uqo, nÿ §ukdlre fj;u ,enqKq njg nÿ §ukdlre úiska nÿ .eKqïlreg ,ÿm;la ksl=;a lsÍu u.ska oekúh hq;= w;r tlS ,ÿm; úoHq;a ;eme,a ud¾.fhka fyda fjk;a wka;¾cd, myiqlï ud¾.fhka isÿ l, yels w;r nÿ .eKqïlreg nÿ §ukdlref.a .sKqug uqo,a ;eïm;a lrk ,o ,ÿm; ,. ;nd .; yelsh. nÿ §ukdlre úiska by; ioyka lreKq iïnkaOfhk a ksl=;a lrkq ,nk ,ÿm; muKla uqo,a Ndr.;a njg isÿ lrkq ,nk oekqï §ula fõ.',
          kind: 'si',
        },
      ],
    },
    {
      num: '6.',
      runs: [
        {
          text: 'fuu .súiqu m%ldrj nÿ .eKqïlre úiska f.jk ,o uqo,a .súiqu j,x.= ld, iSudj ;=, .súiqu wj,x.= lsÍul§ nÿ .eKqïlre úiska nÿ §ukdlre fj;ska kej; b,a,d isàug nÿ .eKqïlreg lsisÿ ysñlula fkdue;s nj nÿ .eKqïlre wjfndaOfhk a hq;=j ms<s.kS.',
          kind: 'si',
        },
      ],
    },
    {
      num: '7.',
      runs: [
        { text: 'nÿ .eKqïlre úiska fuu .súiqug wod< wdfhdackh isÿ lrk ,o Èkfha isg udi ', kind: 'si' },
        { text: '06', kind: 'en' },
        { text: ' l ld,hla we;=,; tlS wdfhdackhg wdrlaIKhla f,i Wmf,aLK whs;u wxl ', kind: 'si' },
        { text: '09', kind: 'en' },
        { text: ' hgf;a ioyka bvï m%udKh', kind: 'si' },
      ],
    },
  ];

  for (const cl of page2Clauses) {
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
    runs: [
      {
        text: '^fuh oS¾> ld,Sk wdfhdack ioyd muKla j,x.= fõ& nÿ Tmamqjla u.ska nÿ .eKqïlre fj; .súiqï ld, iSudjg hg;aj fkdñf,a mjrd §ug nÿ §ukdlre fuhska jeäÿrg;a tl. fõ.',
        kind: 'si',
      },
    ],
  });
  y3 -= 9;

  const page3Clauses: Array<{ num: string; runs: InlineRun[] }> = [
    {
      num: '8.',
      runs: [
        { text: 'nÿ .eKqïlre úiska fuys Wmf,aLKfha whs;u wxl ', kind: 'si' },
        { text: '09', kind: 'en' },
        { text: ' hgf;a olajd we;s bvï m%udKh ioyd Wmf,aLKfha whs;u wxl ', kind: 'si' },
        { text: '03', kind: 'en' },
        { text: ' ioyka uqo, f.jd j.d wdfhdackhla lsÍug tl. jk w;r tlS bvï fldgfia fnda. j.d lr kv;a;= lr wf,ú lrñka by; .súiqï wxl ', kind: 'si' },
        { text: '06', kind: 'en' },
        { text: ' ys ioyka wdldrhg nÿ §ukdlre úiska nÿ .eKqïlreg f.ùug tl. fõ.', kind: 'si' },
      ],
    },
    {
      num: '9.',
      runs: [
        {
          text: 'fuu .súiqu hgf;a lrkq ,nk wdfhdack ioyd wdrlaIKhla f,i mjrd fokq ,nk bvu ioyd ,shd iy;sl lrkq ,nk nÿ Tmamqj ioyd fuu .súiqfï ioyka hï fldkafoaishla$fldkafoais we;=,;a lsÍug nÿ §ukdlreg ysñlula we;s nj nÿ .eKqïlre m%ldYs;j ms<s.kS.',
          kind: 'si',
        },
      ],
    },
    {
      num: '10.',
      runs: [
        {
          text: ';jo iajNdúl úm;a we;=¨ nÿ §ukdlref.a md,kfhka f;dr fya;= ksid j.djg isÿ jk ydks ioyd nÿ §ukdlre j.lshkq fkd,efnk nj fomd¾Yjhu wjfndaOfhk a hq;=j ms<s.kS. tu wjia:d j,§ nÿ §ukdlre úiska kej; j.d fldg w,dNh mQ¾K;ajhg m;a lsÍug tl. fõ.',
          kind: 'si',
        },
      ],
    },
    {
      num: '11.',
      runs: [
        {
          text: 'mi yd nqla;sh iïnkaO ysñlu u; whs;sjdislï fkdlshk njg nÿ .eKqïlre fuhska tl. fõ. ;jo nÿ .eKqïlre fj; wdrlaIKhla f,i mjrk ,o bvfï msysá .ia yd je,a nÿ §ukdlreg ysñ fia ie,lsh hq;= w;r tu ish¨ M,odj bj;a lsÍu fyda ta iïnkaO ´kEu lghq;a;la isÿ lsÍfï iïmQ¾K ysñlu nÿ §ukdlre i;= jk njg nÿ .eKqïlre ms<s.kS.',
          kind: 'si',
        },
      ],
    },
    {
      num: '12.',
      runs: [
        {
          text: 'fuu .súiqu hgf;a mjrd fok bvu nÿ .eKqïlref.a wdrlaIKhl a f,i wdfhdack ld,h ;=, muKla mjrd § we;s neúka .súiqï ld, iSudj ;=, lsisÿ wdldrfha iaÒr fyda ;djld,sl f.dvke.s,a,la bÈ fkdlsÍu;a" fkajdisl fyda fjk;a ndysr wruqKla ioyd fhdod fkd.ekSug;a nÿ .eKqïlre tl.jk w;r nÿ §ukdlre úiska w;=re fnda. iy j.d lghq;= ioyd muKla bvu ;=, hï fjkialï isÿ lrkq ,nk nj nÿ .eKqïlre úiska ms<s.kS.',
          kind: 'si',
        },
      ],
    },
    {
      num: '13.',
      runs: [
        {
          text: 'nÿ §ukdlref.a mQ¾j ,sÅ; wkque;shlska f;drj f;jk md¾Yjhla fj; .ia je,a fyda bvu mejÍug nÿ §u Wlia lsÍu lemSu fyda ydks lsÍu hkdÈh isÿ fkdlsÍug nÿ .eKqïlre fuhska jeäÿrg;a tl. fõ. hï fyhslska nÿ §ukdlref.a ,sÅ; wkque;shlska f;drj by; ioyka l%shd isÿ l,fyd;a fuu .súiqu wj,x.= fyda n, rys; jk w;r fuu .súiqfï ioyka uQ,Hu fyda fjk;a lsisÿ wdldrfha j.lSula nÿ §ukdlre yg fkdue;s njg nÿ .eKqïlre jeäÿrg;a tl. fõ. ;jo fuu l%shdj jl%dldrj fyda wkHdldrhlska isÿ fkdlsÍug nÿ .eKqïlre úiska tl. fõ.',
          kind: 'si',
        },
      ],
    },
    {
      num: '14.',
      runs: [
        { text: 'by; .súiqï wxl ', kind: 'si' },
        { text: '12', kind: 'en' },
        { text: ' iy ', kind: 'si' },
        { text: '13', kind: 'en' },
        {
          text: ' fldkafoaiskag mgyeksj nÿ .eKqïlre úiska bvu ;=, hï wlghq;a;la isÿ l< fyd;a fyda fuys wfkl=;a fldkafoais lvl< fyd;a wêlrK l%shdud¾.hk a hgf;a nÿ .eKqïlre fj; lsisÿ uQ,Huh f.ùï lsÍulska f;drj bvu kej; mjrd .ekSug nÿ §ukdlreg whs;sjdislula mj;S. tfiau f;jk md¾Yjh fj; mejrE wjia:djl§ bvu kej; mjrd .ekSug yd ta ioyd jehjkakdjQ ish¨ úhoï ,nd .ekSug nÿ §ukdlreg whs;shla mj;sk njg nÿ .eKqïlre ms<s.kS. fï ioyd wêlrK l%shdj,shlg hdug nÿ §ukdlreg iïmQ¾K whs;sh r|jd .kq ,nk nj nÿ .eKqïlre ms<s.kS.',
          kind: 'si',
        },
      ],
    },
    {
      num: '15.',
      runs: [
        {
          text: 'fjka l, bvu yd j.dj mÍlaId lsÍfï wruqK iys;j nÿ .eKqïlre fyda Tyq$weh úiska n,h mjrkq ,nk ksfhdað;fhl= nÿ §ukdlre fj; Èk mylg fmr lrkq ,nk mQ¾K oekqï §ulska wk;=rej tu fjka l, bvu yd j.djg we;=,aùug ysñlula ,efnk w;r" tjeks wjia:djl§ nÿ §ukdlref.a kS;Hdkql+, ksfhdað;fhl=f.a iyfhda.h hgf;a wod, mÍlaIdj lsÍug wjYH myiqlï nÿ §ukdlre úiska nÿ .eKqïlreg ,nd§ug tl. fõ.',
          kind: 'si',
        },
      ],
    },
    {
      num: '16.',
      runs: [
        {
          text: 'hï fyhslska iajNdúlj fyda nÿ §ukdlref.a md,kfhka f;drj fuu bvfï fjka l, fnda. fyda j.djka ioyd hï ydks hla isÿjqjfyd;a kej; th h:d;;ajhg m;a lsÍu ioyd ld,hla wjYH neúka tu ld,h w;sf¾l kv;a;= ld,h f,i yeÈkafjk w;r fuu w;sf¾l kv;a;= ld,h fomd¾Yjfha wfkdakH wjfndaOh mßÈ fuu .súiqu m%ldrj tl. fõ. tlS —w;sf¾l ld,h˜ ioyd oeßh hq;= w;sf¾l kv;a;= msßjeh nÿ §ukdlre úiska orkq ,nk w;r wiajekak nÿ §ukdlre úiska fk,Su yd wf,ú lsÍfuka miq .súiqï wxl ',
          kind: 'si',
        },
        { text: '06', kind: 'en' },
        { text: ' ys ioyka m%;s,dN nÿ .eKqïlre fj; f.jkq ,nhs.', kind: 'si' },
      ],
    },
    {
      num: '17.',
      runs: [
        {
          text: 'kv;a;= ld, iSudj ;=, wjYH wjia:d j,§ j.djg fmdfydr fh§u" j,a kdYl fh§u" j,a lmamdÿ lsÍu" c, iïmdokh yd wdrlaIdj iemhSu wfkl=;a uQ,sl kv;a;= ld¾hhka bgq lsÍug nÿ §ukdlre fuhska tl. fõ.',
          kind: 'si',
        },
      ],
    },
  ];

  for (const cl of page3Clauses) {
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
  const page4Clauses: Array<{ num: string; runs: InlineRun[] }> = [
    {
      num: '18.',
      runs: [
        {
          text: 'fuu .súiqfï nÿ .eKqïlre úiska ioyka lrkq ,nk m%;s,dNshd nÿ §ukdlre úiska ms<s.kq ,nk w;r nÿ .eKqïlre ñhf.dia we;s wjia:djl§ muKla m%;s,dNshd yg wdodhu f.jkq ,nhs.',
          kind: 'si',
        },
      ],
    },
    {
      num: '19.',
      runs: [
        {
          text: 'nÿ .eKqïlre úiska nÿ §ukdlre fj; hjkq ,nk ish¨ oekaùï tys ,shdmÈxÑ ld¾hd,h msysá Y%S ,xldj n,xf.dv" ndkaia r;aj;a; udj;" ',
          kind: 'si',
        },
        { text: '86/C/1/1', kind: 'en' },
        {
          text: ' orK ,smskhg ,shdmÈxÑ ;emEf,ka fyda w;ska Ndr§ug nÿ .eKqïlre úiska tl. fõ. nÿ §ukdlre úiska" nÿ .eKqïlre fj; lrkq ,nk ish¨ oekaùï ',
          kind: 'si',
        },
        { text: params.address || '—', kind: 'enB' },
        {
          text: ' ,smskhg ,shdmÈxÑ ;emEf,ka o l, hq;=j we;. ;j o nÿ §ukdlref.a ,smskh fjkia ù we;akï nÿ §ukdlre úiska Èkm;d m,jk mqj;am;a oekaùula u.ska NdId ;%s;ajfhka u m%isoaêhg m;a lrkq ,nk w;r th nÿ .eKqïlre fj; kj ,smskh oekqï §u ioyd Ndú;d lrkq ,nk j,x.= f,aLKhla f,i ie,lsh hq;= w;r nÿ .eKqïlref.a ',
          kind: 'si',
        },
        { text: params.address || '—', kind: 'enB' },
        {
          text: ' ,smskhg nÿ §ukdlre úiska ,smshlska o oekqï §ula isÿ lrkq ,nhs. nÿ .eKqïlref.a ,smskh fjkia ù we;akï ta nj nÿ §ukdlre fj; ,sÅ;j oekqï Èh hq;=h. ta wkqj oekajQ kj ,smskhg ish¨ ,sms heúh hq;= njg fomd¾Yjhu fuhska m%ldYs;j tl. fõ. ;j o nÿ §ukdlre úiska .súiqug wod<j ,nd § we;s ,smskhg nÿ .eKqïlre fj; lrkq ,nk oekaùï nÿ §ukdlre úiska ksis mßÈ lrkq ,nk oekaùï njg idlaIshla fõ.',
          kind: 'si',
        },
      ],
    },
    {
      num: '20.',
      runs: [
        {
          text: 'fomd¾Yjh úiska we;s lr .kq ,nk fuu .súiqu fyda tys wka;¾.;h fyda Bg wkqYdx.sl l=uk fyda lreKla iïnkaOfhka .súiqfï ld, iSudj ;=, fyda .súiqu wjika jQ miq hï wdrjq,la mek ke.=Kfyd;a w.;shg m; jQ md¾Yjh úiska th Y%S ,xldfõ kS;shg wkqj fíreïlrKh ioyd fhduq l, hq;= w;r th r;akmqr Èia;%slalfha fyda fld<U Èia;%slalfha meje;aúh hq;= njg jeäÿrg;a tl. fõ.',
          kind: 'si',
        },
      ],
    },
  ];

  for (const cl of page4Clauses) {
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
  const customTown = params.executionTown?.trim();
  const isDefaultSinhalaTown = !customTown || customTown === 'Moratuwa / Balangoda';
  y4 = drawWrappedRuns({
    page: p4,
    x: ML,
    y: y4,
    maxWidth: MAX_W,
    size: BODY_SIZE,
    lineHeight: LH,
    fonts,
    runs: [
      {
        text: 'fuu .súiqu Y%S ,xldfõ kS;shg wkqj n,meje;aúh hq;= njg fomd¾Yjh úiska tl. fõ. by; ioyka ish¨u fldkafoais ioyd fomd¾Yjhu talu;slj tl. ù ',
        kind: 'si',
      },
      ...(isDefaultSinhalaTown
        ? [{ text: 'fudrgqj', kind: 'si' as const }]
        : [{ text: customTown, kind: 'enB' as const }]),
      {
        text: ' § fuu .súiqug;a fï yd iudk ;j;a ,shú,a,lg;a w;aika lrk ,È.',
        kind: 'si',
      },
    ],
  });

  // Signatures & Witnesses block at bottom of Page 4
  const sigY = 470;
  p4.drawText('………………………………', { x: ML, y: sigY, size: 10.5, font: enFont, color: rgb(0.08, 0.1, 0.14) });
  p4.drawText('nÿ §ukdlre', { x: ML, y: sigY - 18, size: 10.5, font: siFont, color: rgb(0.08, 0.1, 0.14) });

  p4.drawText('………………………………', { x: 380, y: sigY, size: 10.5, font: enFont, color: rgb(0.08, 0.1, 0.14) });
  p4.drawText('nÿ .eKqïlre', { x: 380, y: sigY - 18, size: 10.5, font: siFont, color: rgb(0.08, 0.1, 0.14) });

  let wy = 320;
  const witnessLabels: Array<{ runs: InlineRun[]; sep: string }> = [
    { runs: [{ text: 'ku', kind: 'si' }], sep: ' :- ………………………………' },
    {
      runs: [
        { text: 'Pd', kind: 'si' },
        { text: '.', kind: 'en' },
        { text: 'ye', kind: 'si' },
        { text: '.', kind: 'en' },
        { text: 'w', kind: 'si' },
        { text: '.', kind: 'en' },
      ],
      sep: ' :- ………………………………',
    },
    { runs: [{ text: ',smskh', kind: 'si' }], sep: ' :- ………………………………' },
    { runs: [{ text: 'w;aika', kind: 'si' }], sep: ' :- ………………………………' },
  ];
  for (const row of witnessLabels) {
    drawWrappedRuns({ page: p4, x: ML, y: wy, maxWidth: 46, size: 10, lineHeight: 12, fonts, runs: row.runs });
    p4.drawText(row.sep, { x: ML + 46, y: wy, size: 10, font: enFont, color: rgb(0.08, 0.1, 0.14) });

    drawWrappedRuns({ page: p4, x: 360, y: wy, maxWidth: 46, size: 10, lineHeight: 12, fonts, runs: row.runs });
    p4.drawText(row.sep, { x: 360 + 46, y: wy, size: 10, font: enFont, color: rgb(0.08, 0.1, 0.14) });
    wy -= 26;
  }

  p4.drawText('idlaIs', { x: ML + 46, y: wy - 2, size: 10, font: siFont, color: rgb(0.08, 0.1, 0.14) });
  p4.drawText('idlaIs', { x: 360 + 46, y: wy - 2, size: 10, font: siFont, color: rgb(0.08, 0.1, 0.14) });

  p4.drawText('4', { x: PW - MR, y: 46, size: 9.5, font: enFont, color: rgb(0.08, 0.1, 0.14) });
}
