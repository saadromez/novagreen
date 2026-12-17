/**
 * Shared builders & Sinhala font-run utilities for Nova Green Zest (Pvt) Ltd.
 * 4-page official Legal Investment Agreement (`Schedule + බෝග වගා ආයෝජන ගිවිසුම`).
 * Both Web/Desktop PDF (`agreementPdfTemplate.ts`) and Mobile Print/PDF (`preSignDocuments.ts`)
 * consume this single source of truth.
 */

export type SinhalaAgreementFontKind = 'si' | 'en' | 'enB' | 'siUni' | 'siUniB';

export interface SinhalaAgreementRun {
  text: string;
  kind?: SinhalaAgreementFontKind;
}

export function hasSinhalaUnicode(text?: string | null): boolean {
  return /[\u0D80-\u0DFF]/.test(String(text || ''));
}

export const SRI_LANKA_DISTRICT_SINHALA: Record<string, string> = {
  colombo: 'කොළඹ',
  gampaha: 'ගම්පහ',
  kalutara: 'කළුතර',
  kandy: 'මහනුවර',
  matale: 'මාතලේ',
  'nuwara eliya': 'නුවරඑළිය',
  galle: 'ගාල්ල',
  matara: 'මාතර',
  hambantota: 'හම්බන්තොට',
  jaffna: 'යාපනය',
  kilinochchi: 'කිලිනොච්චි',
  mannar: 'මන්නාරම',
  vavuniya: 'වවුනියාව',
  mullaitivu: 'මුලතිව්',
  batticaloa: 'මඩකලපුව',
  ampara: 'අම්පාර',
  trincomalee: 'ත්‍රිකුණාමලය',
  kurunegala: 'කුරුණෑගල',
  puttalam: 'පුත්තලම',
  anuradhapura: 'අනුරාධපුර',
  polonnaruwa: 'පොළොන්නරුව',
  badulla: 'බදුල්ල',
  moneragala: 'මොණරාගල',
  monaragala: 'මොණරාගල',
  ratnapura: 'රත්නපුර',
  rathnapura: 'රත්නපුර',
  kegalle: 'කෑගල්ල',
};

export interface SinhalaAgreementClause {
  num: string;
  runs: SinhalaAgreementRun[];
}

export const SINHALA_MONTHS = [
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

/** Normalizes legacy or numbered Privilege plan names for official Legal Agreement headers. */
export function normalizeAgreementProductName(planName?: string | null): string {
  const raw = (planName || '').trim();
  if (!raw || /novagreen\s*(agro|plantation|mutual)|privilege\s*plan/i.test(raw)) {
    return 'PRIVILEGE PLAN';
  }
  return raw.toUpperCase();
}

export function formatAgreementLongDate(isoDate: string): string {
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

export function buildSinhalaDateRuns(isoDate: string): SinhalaAgreementRun[] {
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

/**
 * Splits 4u_Ganganee_x legacy Sinhala text so sentence-ending ASCII `.` (which renders
 * as 'ග' in 4u_Ganganee_x) uses a standard `.` (`en`), while preserving 'ග' in
 * `fnda.` (`බෝග`), `tl.` (`එකඟ`), and mid-word `ග` characters.
 */
export function expandSinhalaRuns(runs: SinhalaAgreementRun[]): SinhalaAgreementRun[] {
  const out: SinhalaAgreementRun[] = [];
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

export interface OfficialSinhalaAgreementContent {
  headerLabelSi: string;
  titleSi: string;
  party1Runs: SinhalaAgreementRun[];
  sahaText: string;
  party2Runs: SinhalaAgreementRun[];
  introRuns: SinhalaAgreementRun[];
  clausesLeadRuns: SinhalaAgreementRun[];
  page2Clauses: SinhalaAgreementClause[];
  page3ContinuationRuns: SinhalaAgreementRun[];
  page3Clauses: SinhalaAgreementClause[];
  page4Clauses: SinhalaAgreementClause[];
  executionRuns: SinhalaAgreementRun[];
  lessorSignLabel: string;
  purchaserSignLabel: string;
  witnessLabels: SinhalaAgreementRun[][];
  witnessTitleLabel: string;
}

export function buildOfficialSinhalaAgreementContent(params: {
  address: string;
  nicOrPassport: string;
  investorName: string;
  startDate: string;
  tenureMonths: number;
  arbitrationDistrict?: string;
  executionTown?: string;
}): OfficialSinhalaAgreementContent {
  const addr = params.address || '—';
  const nic = params.nicOrPassport || '—';
  const invName = params.investorName || '—';
  const dynamicKind = (val: string): SinhalaAgreementFontKind =>
    hasSinhalaUnicode(val) ? 'siUniB' : 'enB';
  const customTown = params.executionTown?.trim();
  const isDefaultSinhalaTown =
    !customTown || customTown === 'Moratuwa / Balangoda' || /^moratuwa$/i.test(customTown);

  // Clause 20 rule: Ratnapura District is mandatory.
  // - If investor is from Ratnapura (or 2nd district is left blank / "Ratnapura" / "රත්නපුර"): only "රත්නපුර දිස්ත්‍රික්කයේ".
  // - Otherwise: "රත්නපුර දිස්ත්‍රික්කයේ හෝ <2nd District> දිස්ත්‍රික්කයේ" (supports Sinhala Unicode & English districts).
  const rawDistrictStr = (params.arbitrationDistrict || '').trim();
  const buildClause20DistrictRuns = (): SinhalaAgreementRun[] => {
    if (!rawDistrictStr) {
      return [{ text: 'r;akmqr Èia;%slalfha', kind: 'si' }];
    }
    // If legacy "Ratnapura / X" pair was saved, take the non-Ratnapura 2nd district cleanly
    const parts = rawDistrictStr
      .split(/\s*(?:\/|,|\bor\b)\s*/i)
      .map((s) => s.trim().replace(/\s+district$/i, '').replace(/දිස්ත්‍රික්කය(ේ)?$/u, '').trim())
      .filter(Boolean);
    const second = parts.find((p) => !/^(ratnapura|rathnapura|රත්නපුර)$/iu.test(p));
    if (!second) {
      return [{ text: 'r;akmqr Èia;%slalfha', kind: 'si' }];
    }
    if (/^(colombo|කොළඹ)$/iu.test(second)) {
      return [{ text: 'r;akmqr Èia;%slalfha fyda fld<U Èia;%slalfha', kind: 'si' }];
    }
    const mappedSi = SRI_LANKA_DISTRICT_SINHALA[second.toLowerCase()];
    const displaySecond = mappedSi || second;
    return [
      { text: 'r;akmqr Èia;%slalfha fyda ', kind: 'si' },
      { text: displaySecond, kind: hasSinhalaUnicode(displaySecond) ? 'siUni' : 'enB' },
      { text: ' Èia;%slalfha', kind: 'si' },
    ];
  };

  return {
    headerLabelSi: '.súiqï wxl ',
    titleSi: 'fnda. j.d wdfhdack .súiqu',
    party1Runs: [
      { text: 'fuys ñkau;= nÿ §ukdlre hkqfjk a y÷kajkq ,nk wxl ', kind: 'si' },
      { text: '86/C/1/1', kind: 'en' },
      { text: '" ndkaia r;aj;a; udj;" n,xf.dv" orK ia:dkfha ish ,shdmÈxÑ ld¾hd,h mj;ajdf.k hkq ,nk j¾I ', kind: 'si' },
      { text: '2007', kind: 'en' },
      { text: ' wxl ', kind: 'si' },
      { text: '7', kind: 'en' },
      { text: ' orK iud.ï mk; hgf;a ksis mßÈ ixia:dmkh lrk ,o ', kind: 'si' },
      { text: 'Nova Green Zest (Pvt) Ltd', kind: 'enB' },
      { text: ' ^iud.fï ,shdmÈxÑ wxl ', kind: 'si' },
      { text: 'PV 00349123', kind: 'enB' },
      { text: '& wjia:dfkdaÑ;j tys ks, wkqm%dma;slhska we;=,;aj ˜nÿ §ukdlre˜ f,i y÷kajkq ,nk tla md¾Yjhlg o"', kind: 'si' },
    ],
    sahaText: 'iy',
    party2Runs: [
      { text: 'fuys ñkau;= wdfhdacklre$nÿ .eKqïlre hkqfjk a y÷kajkq ,nk ', kind: 'si' },
      { text: addr, kind: dynamicKind(addr) },
      { text: ' orK ia:dkfhys mÈxÑ cd;sl ye÷kqïm;a wxl ', kind: 'si' },
      { text: `${nic} - ${invName}`, kind: dynamicKind(`${nic} - ${invName}`) },
      { text: ' ^wjia:dfkdaÑ;j Tyqf.a$wehf.a Wreuldr" fmd,auldr" woaAdminia;%disldrd§kao'.replace('woaAdminia;%disldrd§kao', 'woañksia;%disldrd§kao') + ' we;=,;aj& hk wh wfkla md¾Yjhgo" ne£ j¾I ', kind: 'si' },
      ...buildSinhalaDateRuns(params.startDate),
      { text: ' Èk § we;slr .kakd ,o .súiqfï j.kï', kind: 'si' },
    ],
    introRuns: [
      {
        text: 'fulS .súiqu we;s lr .ekSfï uQ,sl mrud¾:h fuys by; Wmf,aLkfha úia;r lrkq ,nk" nÿ §ukdlre iy wdfhdacklre $ nÿ .eKqïlre úiska fnda. j.d wdfhdackh iïnkaOj we;s lr .kq ,nk fuu .súiqfï m%ldrj nÿ §ukdlre úiska fnda. ksIamdokh ioyd nÿ §ukdlreg wh;a bvï j, by; i|yka wdfhdacklre $ nÿ .eKqïlre fjkqfjk a j.d lrkq ,nhs.',
        kind: 'si',
      },
    ],
    clausesLeadRuns: [
      {
        text: 'by; lS ldrKh idlaId;a lr.kq jia by; lS nÿ §ukdlre iy by; lS wdfhdacklre$nÿ .eKqïlre w;r we;s lr.kakd ,o .súiqfuys kshuhka yd fldkafoais ljf¾o h;a(',
        kind: 'si',
      },
    ],
    page2Clauses: [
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
          { text: 'ta wkqj fnda. ksishdldrj j¾Okh jQ miq wiajekak nÿ §ukdlre úiska wiajkq fk,Sug iqÿiq ld,fha§ isÿ lrkq ,nk w;r wiajekak wf,ú lsÍu $ wmkhkh lsÍfuka miq Wmf,aLK wxl ', kind: 'si' },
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
          { text: ' ioyka fõ. kuq;a tlS .súiqï ld, iSudj ;=, hï wdldrhl nÿ §ukdlref.a md,kfhka f;drj iajNdúlj fyda rch úiska iuia: Y%S ,xldjgu fyda hï fldgilg mkjk kS;s Í;s ksid jkakkd jQ w,dN ydk s fjkqfjk a ta yd iudk w;sf¾l ld,hla fuu .súiqug tl;= fõ. flfia fj;;a fuu w;sf¾l ld,h n,mdkafkak udi ', kind: 'si' },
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
    ],
    page3ContinuationRuns: [
      {
        text: '^fuh oS¾> ld,Sk wdfhdack ioyd muKla j,x.= fõ& nÿ Tmamqjla u.ska nÿ .eKqïlre fj; .súiqï ld, iSudjg hg;aj fkdñf,a mjrd §ug nÿ §ukdlre fuhska jeäÿrg;a tl. fõ.',
        kind: 'si',
      },
    ],
    page3Clauses: [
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
    ],
    page4Clauses: [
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
          { text: 'nÿ .eKqïlre úiska nÿ §ukdlre fj; hjkq ,nk ish¨ oekaùï tys ,shdmÈxÑ ld¾hd,h msysá Y%S ,xldj n,xf.dv" ndkaia r;aj;a; udj;" ', kind: 'si' },
          { text: '86/C/1/1', kind: 'en' },
          { text: ' orK ,smskhg ,shdmÈxÑ ;emEf,ka fyda w;ska Ndr§ug nÿ .eKqïlre úiska tl. fõ. nÿ §ukdlre úiska" nÿ .eKqïlre fj; lrkq ,nk ish¨ oekaùï ', kind: 'si' },
          { text: addr, kind: dynamicKind(addr) },
          { text: ' ,smskhg ,shdmÈxÑ ;emEf,ka o l, hq;=j we;. ;j o nÿ §ukdlref.a ,smskh fjkia ù we;akï nÿ §ukdlre úiska Èkm;d m,jk mqj;am;a oekaùula u.ska NdId ;%s;ajfhka u m%isoaêhg m;a lrkq ,nk w;r th nÿ .eKqïlre fj; kj ,smskh oekqï §u ioyd Ndú;d lrkq ,nk j,x.= f,aLKhla f,i ie,lsh hq;= w;r nÿ .eKqïlref.a ', kind: 'si' },
          { text: addr, kind: dynamicKind(addr) },
          { text: ' ,smskhg nÿ §ukdlre úiska ,smshlska o oekqï §ula isÿ lrkq ,nhs. nÿ .eKqïlref.a ,smskh fjkia ù we;akï ta nj nÿ §ukdlre fj; ,sÅ;j oekqï Èh hq;=h. ta wkqj oekajQ kj ,smskhg ish¨ ,sms heúh hq;= njg fomd¾Yjhu fuhska m%ldYs;j tl. fõ. ;j o nÿ §ukdlre úiska .súiqug wod<j ,nd § we;s ,smskhg nÿ .eKqïlre fj; lrkq ,nk oekaùï nÿ §ukdlre úiska ksis mßÈ lrkq ,nk oekaùï njg idlaIshla fõ.', kind: 'si' },
        ],
      },
      {
        num: '20.',
        runs: [
          {
            text: 'fomd¾Yjh úiska we;s lr .kq ,nk fuu .súiqu fyda tys wka;¾.;h fyda Bg wkqYdx.sl l=uk fyda lreKla iïnkaOfhka .súiqfï ld, iSudj ;=, fyda .súiqu wjika jQ miq hï wdrjq,la mek ke.=Kfyd;a w.;shg m; jQ md¾Yjh úiska th Y%S ,xldfõ kS;shg wkqj fíreïlrKh ioyd fhduq l, hq;= w;r th ',
            kind: 'si',
          },
          ...buildClause20DistrictRuns(),
          {
            text: ' meje;aúh hq;= njg jeäÿrg;a tl. fõ.',
            kind: 'si',
          },
        ],
      },
    ],
    executionRuns: [
      {
        text: 'fuu .súiqu Y%S ,xldfõ kS;shg wkqj n,meje;aúh hq;= njg fomd¾Yjh úiska tl. fõ. by; ioyka ish¨u fldkafoais ioyd fomd¾Yjhu talu;slj tl. ù ',
        kind: 'si',
      },
      ...(isDefaultSinhalaTown
        ? [{ text: 'fudrgqj', kind: 'si' as const }]
        : [{ text: customTown, kind: dynamicKind(customTown) }]),
      {
        text: ' § fuu .súiqug;a fï yd iudk ;j;a ,shú,a,lg;a w;aika lrk ,È.',
        kind: 'si',
      },
    ],
    lessorSignLabel: 'nÿ §ukdlre',
    purchaserSignLabel: 'nÿ .eKqïlre',
    witnessLabels: [
      [{ text: 'ku', kind: 'si' }],
      [
        { text: 'Pd', kind: 'si' },
        { text: '.', kind: 'en' },
        { text: 'ye', kind: 'si' },
        { text: '.', kind: 'en' },
        { text: 'w', kind: 'si' },
        { text: '.', kind: 'en' },
      ],
      [{ text: ',smskh', kind: 'si' }],
      [{ text: 'w;aika', kind: 'si' }],
    ],
    witnessTitleLabel: 'idlaIs',
  };
}
