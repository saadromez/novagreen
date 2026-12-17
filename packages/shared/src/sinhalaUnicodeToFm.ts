/**
 * Deterministic Sinhala Unicode (U+0D80..U+0DFF) to FM Abhaya / 4u_Ganganee_x
 * legacy ASCII-encoded font converter.
 *
 * Used by Web/Desktop PDF generators (`pdf-lib` & `jsPDF`) so user-entered
 * Sinhala Unicode text (Iskoola Pota, Helakuru, Google Input, Windows Sinhala)
 * renders natively in vector `4u_Ganganee_x.ttf` without triggering
 * `@pdf-lib/fontkit`'s broken IndicShaper.
 */

export interface MixedFontSegment {
  text: string;
  isSinhala: boolean;
}

/** Returns true if the string contains any Sinhala Unicode codepoint (U+0D80–U+0DFF). */
export function containsSinhalaUnicode(text?: string | null): boolean {
  return /[\u0D80-\u0DFF]/.test(String(text || ''));
}

/**
 * Converts a pure Sinhala Unicode substring into FM Abhaya (`4u_Ganganee_x.ttf`)
 * glyph encoding. Based on the standard UCSC / Helakuru Unicode-to-FMAbhaya rules.
 */
export function sinhalaUnicodeToFmAbhaya(input: string): string {
  if (!input || !containsSinhalaUnicode(input)) return input;
  let text = input;

  // Normalize zero-width non-joiner (not needed in FM Abhaya visual encoding)
  text = text.replace(/\u200C/g, '');

  // ---- 1. Pre-base vowel reordering with Rakaransaya (් + ZWJ + ර) & Yansaya (් + ZWJ + ය) ----
  // Match consonant + (optional rakaransaya / yansaya) + kombuwa-based vowel sign
  // Kombuwa signs: ෙ (\u0DD9), ේ (\u0DDA), ෛ (\u0DDB), ො (\u0DDC), ෝ (\u0DDD), ෞ (\u0DDE)

  // Special combined vowel forms with Rakaransaya first (e.g., ක්‍රේ, ත්‍රෝ, ප්‍රො, ප්‍රෙ)
  text = text.replace(/([\u0D9A-\u0DC6])\u0DCA\u200D\u0DBB\u0DDD/g, 'f$1%da'); // C්‍රෝ
  text = text.replace(/([\u0D9A-\u0DC6])\u0DCA\u200D\u0DBB\u0DDC/g, 'f$1%d');  // C්‍රො
  text = text.replace(/([\u0D9A-\u0DC6])\u0DCA\u200D\u0DBB\u0DDA/g, 'f$1%a');  // C්‍රේ
  text = text.replace(/([\u0D9A-\u0DC6])\u0DCA\u200D\u0DBB\u0DDB/g, 'ff$1%');  // C්‍රෛ
  text = text.replace(/([\u0D9A-\u0DC6])\u0DCA\u200D\u0DBB\u0DD9/g, 'f$1%');   // C්‍රෙ
  text = text.replace(/([\u0D9A-\u0DC6])\u0DCA\u200D\u0DBB\u0DDE/g, 'f$1%D');  // C්‍රෞ

  // Special combined vowel forms with Yansaya (e.g., ක්‍යෝ, ව්‍යා)
  text = text.replace(/([\u0D9A-\u0DC6])\u0DCA\u200D\u0DBA\u0DDD/g, 'f$1Hda');
  text = text.replace(/([\u0D9A-\u0DC6])\u0DCA\u200D\u0DBA\u0DDC/g, 'f$1Hd');
  text = text.replace(/([\u0D9A-\u0DC6])\u0DCA\u200D\u0DBA\u0DDA/g, 'f$1Ha');
  text = text.replace(/([\u0D9A-\u0DC6])\u0DCA\u200D\u0DBA\u0DDB/g, 'ff$1H');
  text = text.replace(/([\u0D9A-\u0DC6])\u0DCA\u200D\u0DBA\u0DD9/g, 'f$1H');
  text = text.replace(/([\u0D9A-\u0DC6])\u0DCA\u200D\u0DBA\u0DDE/g, 'f$1HD');

  // Conjuncts with kombuwa: ක්ෂ (ක්‍ෂ)
  text = text.replace(/ක්\u200Dෂෝ/g, 'fCIda');
  text = text.replace(/ක්\u200Dෂො/g, 'fCId');
  text = text.replace(/ක්\u200Dෂේ/g, 'fCIa');
  text = text.replace(/ක්\u200Dෂෛ/g, 'ffCI');
  text = text.replace(/ක්\u200Dෂෙ/g, 'fCI');
  text = text.replace(/ක්\u200Dෂෞ/g, 'fCID');
  text = text.replace(/ක්\u200Dෂ/g, 'CI');

  // Repaya (ර + ් + ZWJ + C) -> place ` (repaya glyph) after C (or after vowel sign)
  text = text.replace(/ර\u0DCA\u200D([\u0D9A-\u0DC6])([\u0DCA-\u0DDF]?)/g, '$1$2`');

  // ---- 2. Special Consonant + Vowel Ligatures in FM Abhaya ----
  const specialCombos: Array<[string, string]> = [
    // Rakaransaya & Yansaya (without kombuwa)
    ['\u0DCA\u200Dරැ', '%e'],
    ['\u0DCA\u200Dරෑ', '%E'],
    ['\u0DCA\u200Dරි', '%s'],
    ['\u0DCA\u200Dරී', '%S'],
    ['\u0DCA\u200Dර', '%'],
    ['\u0DCA\u200Dය', 'H'],

    // Special consonant + al-lakuna (hal) forms that use flag/custom glyphs
    ['ක්', 'la'],
    ['ඛ්', 'L'],
    ['ග්', '.a'],
    ['ඝ්', '>a'],
    ['ඟ්', 'Õa'],
    ['ච්', 'pa'],
    ['ඡ්', 'Pa'],
    ['ජ්', 'ca'],
    ['ඣ්', 'Ca'],
    ['ඤ්', '[a'],
    ['ඥ්', '{a'],
    ['ට්', 'gA'],
    ['ඨ්', 'GA'],
    ['ඩ්', 'vA'],
    ['ඪ්', 'VA'],
    ['ණ්', 'Ka'],
    ['ඬ්', 'ËA'],
    ['ත්', ';a'],
    ['ථ්', ':a'],
    ['ද්', 'oa'],
    ['ධ්', 'Oa'],
    ['න්', 'ka'],
    ['ඳ්', '÷a'],
    ['ප්', 'ma'],
    ['ඵ්', 'Ma'],
    ['බ්', 'na'],
    ['භ්', 'Na'],
    ['ම්', 'ï'],
    ['ඹ්', 'U'],
    ['ය්', 'ha'],
    ['ර්', '¾'],
    ['ල්', ',a'],
    ['ව්', 'jA'],
    ['ශ්', 'Ya'],
    ['ෂ්', 'Ia'],
    ['ස්', 'ia'],
    ['හ්', 'ya'],
    ['ළ්', '<a'],
    ['ෆ්', 'Fa'],

    // Special consonant + kombuwa + al-lakuna (ේ) for flag-hal consonants
    ['ටේ', 'fgA'],
    ['ඨේ', 'fGA'],
    ['ඩේ', 'fvA'],
    ['ඪේ', 'fVA'],
    ['වේ', 'fjA'],
    ['මේ', 'fï'],
    ['රේ', 'f¾'],
    ['ඹේ', 'fU'],
    ['ඛේ', 'fL'],

    // Special ර (ra) vowel forms
    ['රැ', '/'],
    ['රෑ', '?'],
    ['රු', 're'],
    ['රූ', 'rE'],
    ['රි', 'ß'],
    ['රී', 'R'],

    // Special ළ (la) & ල (la) & ද (da) & ක (ka) & ත (ta) & ග (ga) + u / uu forms
    ['ලු', '¨'],
    ['ලූ', '¨E'],
    ['ළු', '¿'],
    ['දු', 'ÿ'],
    ['දූ', '¥'],
    ['කු', 'l='],
    ['කූ', 'l+'],
    ['ගු', '.='],
    ['ගූ', '.+'],
    ['තු', ';='],
    ['තූ', ';+'],
    ['භු', 'N='],
    ['භූ', 'N+'],
    ['ශු', 'Y='],
    ['ශූ', 'Y+'],
    ['හු', 'y='],
    ['හූ', 'y+'],
    ['ණු', 'K='],
    ['ණූ', 'K+'],
    ['නු', 'k='],
    ['නූ', 'k+'],
    ['මු', 'u='],
    ['මූ', 'u+'],
    ['යු', 'h='],
    ['යූ', 'h+'],
    ['වු', 'j='],
    ['වූ', 'j+'],
    ['සු', 'i='],
    ['සූ', 'i+'],
    ['පු', 'mq'],
    ['පූ', 'mQ'],
    ['බු', 'nq'],
    ['බූ', 'nQ'],
    ['ටු', 'gq'],
    ['ටූ', 'gQ'],
    ['ඩු', 'vq'],
    ['ඩූ', 'vQ'],
    ['ජු', 'cq'],
    ['ජූ', 'cQ'],
    ['චු', 'pq'],
    ['චූ', 'pQ'],
    ['ධු', 'Oq'],
    ['ධූ', 'OQ'],
    ['ෂු', 'Iq'],
    ['ෂූ', 'IQ'],
    ['ළු', '¿'],
    ['ඳු', '÷'],

    // Special consonant + ි / ී ligatures
    ['දි', 'os'],
    ['දී', 'oS'],
    ['ටි', 'á'],
    ['ටී', 'à'],
    ['ඩි', 'ä'],
    ['ඩී', 'ã'],
    ['මි', 'ñ'],
    ['මී', 'ó'],
    ['වි', 'ú'],
    ['වී', 'ù'],
    ['බි', 'ì'],
    ['බී', 'î'],
    ['ඛි', 'Ls'],
    ['ළි', '<s'],
    ['ළී', '<S'],
  ];

  for (const [uni, fm] of specialCombos) {
    if (text.includes(uni)) {
      text = text.split(uni).join(fm);
    }
  }

  // ---- 3. General Consonant + Pre-base Kombuwa Vowel Signs ----
  text = text.replace(/([\u0D9A-\u0DC6])\u0DDD/g, 'f$1da'); // ෝ
  text = text.replace(/([\u0D9A-\u0DC6])\u0DDC/g, 'f$1d');  // ො
  text = text.replace(/([\u0D9A-\u0DC6])\u0DDA/g, 'f$1a');  // ේ
  text = text.replace(/([\u0D9A-\u0DC6])\u0DDB/g, 'ff$1');  // ෛ
  text = text.replace(/([\u0D9A-\u0DC6])\u0DD9/g, 'f$1');   // ෙ
  text = text.replace(/([\u0D9A-\u0DC6])\u0DDE/g, 'f$1D');  // ෞ

  // ---- 4. Independent Vowels ----
  const vowels: Array<[string, string]> = [
    ['ඖ', 'T!'],
    ['ඕ', '´'],
    ['ඔ', 'T'],
    ['ඓ', 'ffT'],
    ['ඒ', 'ta'],
    ['එ', 't'],
    ['ඌ', 'W!'],
    ['උ', 'W'],
    ['ඊ', 'B'],
    ['ඉ', 'b'],
    ['ඈ', 'wE'],
    ['ඇ', 'we'],
    ['ආ', 'wd'],
    ['අ', 'w'],
    ['ඍ', 'RD'],
    ['ඎ', 'RDD'],
  ];
  for (const [uni, fm] of vowels) {
    if (text.includes(uni)) {
      text = text.split(uni).join(fm);
    }
  }

  // ---- 5. Consonants ----
  const consonants: Array<[string, string]> = [
    ['ක', 'l'],
    ['ඛ', 'L'],
    ['ග', '.'],
    ['ඝ', '>'],
    ['ඞ', 'Ù'],
    ['ඟ', 'Õ'],
    ['ච', 'p'],
    ['ඡ', 'P'],
    ['ජ', 'c'],
    ['ඣ', 'C'],
    ['ඤ', '['],
    ['ඥ', '{'],
    ['ඦ', 'Z'],
    ['ට', 'g'],
    ['ඨ', 'G'],
    ['ඩ', 'v'],
    ['ඪ', 'V'],
    ['ණ', 'K'],
    ['ඬ', 'Ë'],
    ['ත', ';'],
    ['ථ', ':'],
    ['ද', 'o'],
    ['ධ', 'O'],
    ['න', 'k'],
    ['ඳ', '÷'],
    ['ප', 'm'],
    ['ඵ', 'M'],
    ['බ', 'n'],
    ['භ', 'N'],
    ['ම', 'u'],
    ['ඹ', 'U'],
    ['ය', 'h'],
    ['ර', 'r'],
    ['ල', ','],
    ['ව', 'j'],
    ['ශ', 'Y'],
    ['ෂ', 'I'],
    ['ස', 'i'],
    ['හ', 'y'],
    ['ළ', '<'],
    ['ෆ', 'F'],
  ];
  for (const [uni, fm] of consonants) {
    if (text.includes(uni)) {
      text = text.split(uni).join(fm);
    }
  }

  // ---- 6. Remaining Dependent Vowel Signs & Diacritics ----
  const signs: Array<[string, string]> = [
    ['\u0DCA', 'a'], // ් (Al-lakuna)
    ['\u0DCF', 'd'], // ා (Aela-pilla)
    ['\u0DD0', 'e'], // ැ (Ketti Aeda-pilla)
    ['\u0DD1', 'E'], // ෑ (Diga Aeda-pilla)
    ['\u0DD2', 's'], // ි (Ketti Is-pilla)
    ['\u0DD3', 'S'], // ී (Diga Is-pilla)
    ['\u0DD4', 'q'], // ු (Ketti Paa-pilla)
    ['\u0DD6', 'Q'], // ූ (Diga Paa-pilla)
    ['\u0DD8', 'D'], // ෘ (Gaetta-pilla)
    ['\u0DF2', 'DD'], // ෲ (Diga Gaetta-pilla)
    ['\u0DDF', 'D'], // ෟ (Gayanukitta)
    ['\u0D82', 'x'], // ං (Anusvaraya / Binduwa)
    ['\u0D83', '#'], // ඃ (Visargaya)
    ['\u200D', ''],  // Strip any leftover ZWJ
  ];
  for (const [uni, fm] of signs) {
    if (text.includes(uni)) {
      text = text.split(uni).join(fm);
    }
  }

  return text;
}

/**
 * Splits a mixed English + Sinhala Unicode string into segments so English/numbers/punctuation
 * render in Helvetica and Sinhala Unicode renders in `4u_Ganganee_x.ttf` via FM Abhaya conversion.
 */
export function splitMixedSinhalaSegments(input: string): MixedFontSegment[] {
  const raw = String(input || '');
  if (!raw) return [];
  if (!containsSinhalaUnicode(raw)) {
    return [{ text: raw, isSinhala: false }];
  }
  const parts = raw.split(/([\u0D80-\u0DFF\u200C\u200D]+)/);
  const out: MixedFontSegment[] = [];
  for (const part of parts) {
    if (!part) continue;
    if (containsSinhalaUnicode(part)) {
      out.push({ text: sinhalaUnicodeToFmAbhaya(part), isSinhala: true });
    } else {
      out.push({ text: part, isSinhala: false });
    }
  }
  return out;
}
