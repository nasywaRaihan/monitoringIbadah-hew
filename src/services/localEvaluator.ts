import { RECITATION_AYAHS, RecitationAyah, AyahWord } from '../data/recitationVerses';

export interface DetectedTajweedRule {
  name: string;
  category:
    | 'Ghunnah'
    | 'Nun Sukun & Tanwin'
    | 'Mim Sukun'
    | 'Qalqalah'
    | 'Alif Lam'
    | 'Mad'
    | 'Tafkhim & Tarqiq'
    | 'Huruf Lin';
  description: string;
  colorClass: string;
}

export interface DetailKataEvaluasi {
  kata_target: string;
  kata_terbaca: string;
  status: 'benar' | 'salah' | 'terlewat';
  catatan_kesalahan: string;
  hukum_tajwid?: string;
  penjelasan_tajwid?: string;
  daftar_tajwid?: DetectedTajweedRule[];
}

export interface QuranEvaluationJSON {
  skor_akurasi: number;
  status_kelulusan: 'Lulus' | 'Perlu Perbaikan';
  detail_kata: DetailKataEvaluasi[];
  ringkasan_saran: string;
}

const IKHFA_LETTERS = new Set(['ت', 'ث', 'ج', 'د', 'ذ', 'ز', 'س', 'ش', 'ص', 'ض', 'ط', 'ظ', 'ف', 'ق', 'ك']);
const IDGHAM_BIGHUNNAH_LETTERS = new Set(['ي', 'ن', 'م', 'و']);
const IDGHAM_BILAGHUNNAH_LETTERS = new Set(['ل', 'ر']);
const IDZHAR_HALQI_LETTERS = new Set(['ء', 'أ', 'إ', 'آ', 'ه', 'ع', 'ح', 'غ', 'خ']);
const QALQALAH_LETTERS = new Set(['ق', 'ط', 'ب', 'ج', 'د']);
const SYAMSIYAH_LETTERS = new Set(['ت', 'ث', 'د', 'ذ', 'ر', 'ز', 'س', 'ش', 'ص', 'ض', 'ط', 'ظ', 'ل', 'ن']);
const QAMARIYAH_LETTERS = new Set(['ء', 'أ', 'إ', 'آ', 'ا', 'ب', 'ج', 'ح', 'خ', 'ع', 'غ', 'ف', 'ق', 'ك', 'م', 'و', 'ه', 'ي']);

interface ArabicLetterToken {
  char: string;
  marks: string;
}

/**
 * Tokenize an Uthmani Arabic word into base letters and their attached diacritic/orthographic marks.
 */
function tokenizeArabicWordLetters(word: string): ArabicLetterToken[] {
  const tokens: ArabicLetterToken[] = [];
  if (!word) return tokens;
  const cleaned = word.replace(/[\u0640\s]/g, '');
  for (const ch of cleaned) {
    if (/[\u0621-\u063A\u0641-\u064A\u066E-\u066F\u0671]/.test(ch)) {
      tokens.push({ char: ch, marks: '' });
    } else if (tokens.length > 0) {
      tokens[tokens.length - 1].marks += ch;
    }
  }
  return tokens;
}

function getFirstBaseArabicLetter(word?: string): string {
  if (!word) return '';
  const tokens = tokenizeArabicWordLetters(word);
  if (tokens.length === 0) return '';
  // If starts with Alif Wasl + Lam (ال / ٱل), return 'ل'
  if (
    tokens.length >= 3 &&
    (tokens[0].char === 'ا' || tokens[0].char === 'ٱ') &&
    tokens[1].char === 'ل'
  ) {
    return 'ل';
  }
  // If starts with bare Alif 'ا' that is NOT Alif Lam (e.g. انزل without hamzah), treat as Hamzah 'أ'
  if (tokens[0].char === 'ا') {
    return 'أ';
  }
  return tokens[0].char;
}

function doesWordEndWithKasrah(word?: string): boolean {
  if (!word) return false;
  const tokens = tokenizeArabicWordLetters(word);
  if (tokens.length === 0) return false;
  const last = tokens[tokens.length - 1];
  return last.marks.includes('\u0650') || last.marks.includes('\u064D');
}

function doesWordEndWithNunOrTanwin(word?: string): boolean {
  if (!word) return false;
  const tokens = tokenizeArabicWordLetters(word);
  if (tokens.length === 0) return false;
  const last = tokens[tokens.length - 1];
  const prev = tokens.length >= 2 ? tokens[tokens.length - 2] : null;
  const hasTanwin =
    /[\u064B\u064C\u064D\u08F0-\u08F2]/.test(last.marks) ||
    Boolean(
      prev &&
        (last.char === 'ا' || last.char === 'ى') &&
        /[\u064B\u064C\u064D\u08F0-\u08F2]/.test(prev.marks)
    );
  const hasNunSukun =
    last.char === 'ن' &&
    !/[\u064E\u064F\u0650\u064B\u064C\u064D\u0651\u0670\u0653]/.test(last.marks);
  return hasTanwin || hasNunSukun;
}

function doesWordEndWithMimSukun(word?: string): boolean {
  if (!word) return false;
  const tokens = tokenizeArabicWordLetters(word);
  if (tokens.length === 0) return false;
  const last = tokens[tokens.length - 1];
  return (
    last.char === 'م' &&
    !/[\u064E\u064F\u0650\u064B\u064C\u064D\u0651\u0670\u0653]/.test(last.marks)
  );
}

/**
 * Automatically detects Quranic Tajwid rules present in an Uthmani Arabic word
 * (considering previous word context, next word boundary, and waqaf at end of verse).
 */
export function detectWordTajweedRules(
  wordArabic: string,
  nextWordArabic?: string,
  isEndOfVerse: boolean = false,
  prevWordArabic?: string
): DetectedTajweedRule[] {
  if (!wordArabic) return [];
  const letters = tokenizeArabicWordLetters(wordArabic);
  if (letters.length === 0) return [];

  const rules: DetectedTajweedRule[] = [];
  const addRule = (rule: DetectedTajweedRule) => {
    if (!rules.some((r) => r.name === rule.name)) {
      rules.push(rule);
    }
  };

  // Check if word is Lafaz Jalalah (اللَّه / ٱللَّه / لِلَّهِ / بِاللَّهِ / وَاللَّهِ / فَاللَّهِ / تَاللَّهِ / اللَّهُمَّ)
  const strippedBase = letters.map((l) => l.char).join('');
  const isLafazJalalah =
    /^(?:[وفبتكآ]?[\u0627\u0671]لله(م)?|[وفب]?لله)$/.test(strippedBase) &&
    wordArabic.includes('\u0651');

  // 1. Hukum Lafaz Jalalah (Tafkhim / Tarqiq)
  if (isLafazJalalah) {
    const startsWithLiOrBi =
      (letters[0].char === 'ل' || letters[0].char === 'ب') &&
      letters[0].marks.includes('\u0650');
    const precededByKasrah = startsWithLiOrBi || doesWordEndWithKasrah(prevWordArabic);

    if (precededByKasrah) {
      addRule({
        name: 'Lam Jalalah Tarqiq (Tipis)',
        category: 'Tafkhim & Tarqiq',
        description:
          'Lafalkan Lam pada lafaz Allah secara Tarqiq (tipis/ringan) karena didahului oleh harakat kasrah.',
        colorClass: 'bg-sky-100 text-sky-900 border-sky-300'
      });
    } else {
      addRule({
        name: 'Lam Jalalah Tafkhim (Tebal)',
        category: 'Tafkhim & Tarqiq',
        description:
          'Lafalkan Lam pada lafaz Allah secara Tafkhim (tebal/menggema) karena berada di awal kalimat atau didahului harakat fathah/dhammah.',
        colorClass: 'bg-amber-100 text-amber-900 border-amber-300'
      });
    }
  }

  // 2. Alif Lam Syamsiyah & Alif Lam Qamariyah (excluding Lafaz Jalalah)
  let alifLamHandledIndex = -1;
  if (!isLafazJalalah && letters.length >= 3) {
    // Check optional proclitic (و, ف, ب, ك, ل) before ال / ٱل, OR لِ + لْ (as in لِّلْمُتَّقِينَ / لِلْعَالَمِينَ)
    let alStartIdx = -1;
    let lamIdx = -1;

    if (
      (letters[0].char === 'ا' || letters[0].char === 'ٱ') &&
      letters[1].char === 'ل'
    ) {
      alStartIdx = 0;
      lamIdx = 1;
    } else if (
      letters.length >= 4 &&
      ['و', 'ف', 'ب', 'ك', 'ل'].includes(letters[0].char) &&
      (letters[1].char === 'ا' || letters[1].char === 'ٱ') &&
      letters[2].char === 'ل'
    ) {
      alStartIdx = 1;
      lamIdx = 2;
    } else if (
      letters.length >= 4 &&
      ['و', 'ف'].includes(letters[0].char) &&
      ['ب', 'ل', 'ك'].includes(letters[1].char) &&
      (letters[2].char === 'ا' || letters[2].char === 'ٱ') &&
      letters[3].char === 'ل'
    ) {
      alStartIdx = 2;
      lamIdx = 3;
    } else if (
      letters[0].char === 'ل' &&
      letters[0].marks.includes('\u0650') &&
      letters[1].char === 'ل'
    ) {
      // e.g. لِّلْمُتَّقِينَ or لِلنَّاسِ
      alStartIdx = 0;
      lamIdx = 1;
    } else if (
      letters.length >= 4 &&
      ['و', 'ف'].includes(letters[0].char) &&
      letters[1].char === 'ل' &&
      letters[1].marks.includes('\u0650') &&
      letters[2].char === 'ل'
    ) {
      alStartIdx = 1;
      lamIdx = 2;
    }

    // Ensure the Alif is Alif Wasl (bare ا or ٱ without Fathah/Kasrah/Dhammah/Maddah)
    const isGenuineAlifWasl =
      alStartIdx >= 0 &&
      (alStartIdx === lamIdx - 1 && letters[alStartIdx].char === 'ل'
        ? true
        : !/[\u064E\u064F\u0650\u0653\u0652]/.test(letters[alStartIdx].marks));

    if (isGenuineAlifWasl && lamIdx > 0 && lamIdx + 1 < letters.length) {
      const lamTok = letters[lamIdx];
      const afterLamTok = letters[lamIdx + 1];

      // Case 2a: Isim Maushul (الَّذِي, ٱلَّذِينَ, الَّتِي) where Shaddah is placed directly on Lam
      if (lamTok.marks.includes('\u0651')) {
        alifLamHandledIndex = lamIdx;
        addRule({
          name: 'Alif Lam Syamsiyah (ل)',
          category: 'Alif Lam',
          description:
            'Idgham Syamsi: leburkan Alif Lam langsung ke huruf Lam bertasydid dengan tegas.',
          colorClass: 'bg-amber-100 text-amber-900 border-amber-300'
        });
      } else if (
        SYAMSIYAH_LETTERS.has(afterLamTok.char) &&
        (afterLamTok.marks.includes('\u0651') || !lamTok.marks.includes('\u0652'))
      ) {
        alifLamHandledIndex = lamIdx + 1;
        addRule({
          name: `Alif Lam Syamsiyah (${afterLamTok.char})`,
          category: 'Alif Lam',
          description: `Idgham Syamsi: leburkan bunyi Lam langsung ke huruf Syamsiyah "${afterLamTok.char}" yang bertasydid.`,
          colorClass: 'bg-amber-100 text-amber-900 border-amber-300'
        });
      } else if (
        lamTok.marks.includes('\u0652') &&
        QAMARIYAH_LETTERS.has(afterLamTok.char)
      ) {
        alifLamHandledIndex = lamIdx;
        addRule({
          name: `Alif Lam Qamariyah (${afterLamTok.char})`,
          category: 'Alif Lam',
          description: `Idzhar Qamari: lafalkan huruf Lam Sukun (لْ) secara jelas dan tegas sebelum huruf Qamariyah "${afterLamTok.char}".`,
          colorClass: 'bg-sky-100 text-sky-900 border-sky-300'
        });
      }
    }
  }

  // 3. Ghunnah Musyaddadah (نّ atau مّ)
  const prevEndsWithNunOrTanwin = doesWordEndWithNunOrTanwin(prevWordArabic);
  const prevEndsWithMimSukun = doesWordEndWithMimSukun(prevWordArabic);

  for (let i = 0; i < letters.length; i++) {
    const tok = letters[i];
    if (tok.char === 'ن' && tok.marks.includes('\u0651')) {
      // Skip if initial نّ is merely receiving Idgham Bighunnah from previous word's Nun/Tanwin
      if (i === 0 && prevEndsWithNunOrTanwin) continue;
      addRule({
        name: 'Ghunnah Musyaddadah (نّ)',
        category: 'Ghunnah',
        description:
          'Wajib ditahan dengung (ghunnah) pada huruf Nun bertasydid selama 2 harakat di pangkal hidung (khaisyum).',
        colorClass: 'bg-pink-100 text-pink-900 border-pink-300'
      });
    } else if (tok.char === 'م' && tok.marks.includes('\u0651')) {
      // Skip if initial مّ is merely receiving Idgham Bighunnah / Idgham Mimi from previous word
      if (i === 0 && (prevEndsWithNunOrTanwin || prevEndsWithMimSukun)) continue;
      addRule({
        name: 'Ghunnah Musyaddadah (مّ)',
        category: 'Ghunnah',
        description:
          'Wajib ditahan dengung (ghunnah) pada huruf Mim bertasydid selama 2 harakat dengan merapatkan kedua bibir.',
        colorClass: 'bg-pink-100 text-pink-900 border-pink-300'
      });
    }
  }

  // 4. Hukum Nun Sukun & Tanwin
  // 4a. Internal Nun Sukun (inside the same word, i > 0 and i < letters.length - 1)
  for (let i = 1; i < letters.length - 1; i++) {
    const tok = letters[i];
    if (
      tok.char === 'ن' &&
      !/[\u064E\u064F\u0650\u064B\u064C\u064D\u0651\u0670\u0653]/.test(tok.marks)
    ) {
      const nextChar = letters[i + 1].char;
      if (tok.marks.includes('\u06E2') || nextChar === 'ب') {
        addRule({
          name: 'Iqlab (نْ → ب)',
          category: 'Nun Sukun & Tanwin',
          description:
            'Ubah bunyi Nun Sukun menjadi Mim samar disertai dengung 2 harakat saat bertemu huruf Ba.',
          colorClass: 'bg-purple-100 text-purple-900 border-purple-300'
        });
      } else if (IKHFA_LETTERS.has(nextChar)) {
        addRule({
          name: `Ikhfa' Haqiqi (نْ → ${nextChar})`,
          category: 'Nun Sukun & Tanwin',
          description: `Samarkan bunyi Nun Sukun disertai dengung 2 harakat menuju makhraj huruf "${nextChar}".`,
          colorClass: 'bg-emerald-100 text-emerald-900 border-emerald-300'
        });
      } else if (IDZHAR_HALQI_LETTERS.has(nextChar)) {
        addRule({
          name: `Idzhar Halqi (نْ → ${nextChar})`,
          category: 'Nun Sukun & Tanwin',
          description: `Lafalkan Nun Sukun dengan jelas dan tegas tanpa dengung karena bertemu huruf halqi "${nextChar}".`,
          colorClass: 'bg-teal-100 text-teal-900 border-teal-300'
        });
      }
    }
  }

  // 4b. Across word boundary: word ends with Nun Sukun or Tanwin
  const lastTok = letters[letters.length - 1];
  const prevTok = letters.length >= 2 ? letters[letters.length - 2] : null;

  const hasTrailingTanwin =
    /[\u064B\u064C\u064D\u08F0-\u08F2]/.test(lastTok.marks) ||
    Boolean(
      prevTok &&
        (lastTok.char === 'ا' || lastTok.char === 'ى') &&
        /[\u064B\u064C\u064D\u08F0-\u08F2]/.test(prevTok.marks)
    );
  const hasTrailingNunSukun =
    lastTok.char === 'ن' &&
    !/[\u064E\u064F\u0650\u064B\u064C\u064D\u0651\u0670\u0653]/.test(lastTok.marks);
  const hasTrailingIqlabMark =
    lastTok.marks.includes('\u06E2') || Boolean(prevTok && prevTok.marks.includes('\u06E2'));

  if (
    !isEndOfVerse &&
    nextWordArabic &&
    (hasTrailingTanwin || hasTrailingNunSukun || hasTrailingIqlabMark)
  ) {
    const nextFirstLetter = getFirstBaseArabicLetter(nextWordArabic);
    const sourceLabel = hasTrailingTanwin ? 'Tanwin' : 'نْ';

    if (nextFirstLetter === 'ب' || hasTrailingIqlabMark) {
      addRule({
        name: `Iqlab (${sourceLabel} → ب)`,
        category: 'Nun Sukun & Tanwin',
        description: `Ubah bunyi ${sourceLabel} menjadi Mim samar disertai dengung 2 harakat karena bertemu huruf Ba.`,
        colorClass: 'bg-purple-100 text-purple-900 border-purple-300'
      });
    } else if (IKHFA_LETTERS.has(nextFirstLetter)) {
      addRule({
        name: `Ikhfa' Haqiqi (${sourceLabel} → ${nextFirstLetter})`,
        category: 'Nun Sukun & Tanwin',
        description: `Samarkan bunyi ${sourceLabel} disertai dengung 2 harakat saat bertemu huruf "${nextFirstLetter}".`,
        colorClass: 'bg-emerald-100 text-emerald-900 border-emerald-300'
      });
    } else if (IDGHAM_BIGHUNNAH_LETTERS.has(nextFirstLetter)) {
      addRule({
        name: `Idgham Bighunnah (${sourceLabel} → ${nextFirstLetter})`,
        category: 'Nun Sukun & Tanwin',
        description: `Leburkan bunyi ${sourceLabel} ke huruf "${nextFirstLetter}" disertai dengung (ghunnah) 2 harakat.`,
        colorClass: 'bg-rose-100 text-rose-900 border-rose-300'
      });
    } else if (IDGHAM_BILAGHUNNAH_LETTERS.has(nextFirstLetter)) {
      addRule({
        name: `Idgham Bilaghunnah (${sourceLabel} → ${nextFirstLetter})`,
        category: 'Nun Sukun & Tanwin',
        description: `Leburkan bunyi ${sourceLabel} ke huruf "${nextFirstLetter}" secara sempurna tanpa dengung.`,
        colorClass: 'bg-indigo-100 text-indigo-900 border-indigo-300'
      });
    } else if (IDZHAR_HALQI_LETTERS.has(nextFirstLetter)) {
      addRule({
        name: `Idzhar Halqi (${sourceLabel} → ${nextFirstLetter})`,
        category: 'Nun Sukun & Tanwin',
        description: `Baca ${sourceLabel} dengan jelas dan tegas tanpa dengung karena bertemu huruf tenggorokan "${nextFirstLetter}".`,
        colorClass: 'bg-teal-100 text-teal-900 border-teal-300'
      });
    }
  }

  // 5. Hukum Mim Sukun (مْ)
  // 5a. Internal Mim Sukun (e.g. الْحَمْدُ, أَنْعَمْتَ, أَمْوَالِهِمْ)
  for (let i = 1; i < letters.length - 1; i++) {
    const tok = letters[i];
    if (tok.char === 'م' && tok.marks.includes('\u0652')) {
      const nextChar = letters[i + 1].char;
      if (nextChar !== 'م' && nextChar !== 'ب') {
        addRule({
          name: `Idzhar Syafawi (مْ → ${nextChar})`,
          category: 'Mim Sukun',
          description: `Lafalkan Mim Sukun (مْ) dengan jelas di bibir tanpa dengung saat bertemu huruf "${nextChar}".`,
          colorClass: 'bg-cyan-100 text-cyan-900 border-cyan-300'
        });
      }
    }
  }

  // 5b. Trailing Mim Sukun across word boundary
  const hasTrailingMimSukun =
    lastTok.char === 'م' &&
    !/[\u064E\u064F\u0650\u064B\u064C\u064D\u0651\u0670\u0653]/.test(lastTok.marks);

  if (!isEndOfVerse && nextWordArabic && hasTrailingMimSukun) {
    const nextFirst = getFirstBaseArabicLetter(nextWordArabic);
    if (nextFirst === 'ب') {
      addRule({
        name: "Ikhfa' Syafawi (مْ → ب)",
        category: 'Mim Sukun',
        description:
          'Samarkan Mim Sukun dengan dengung 2 harakat di bibir saat bertemu huruf Ba.',
        colorClass: 'bg-fuchsia-100 text-fuchsia-900 border-fuchsia-300'
      });
    } else if (nextFirst === 'م') {
      addRule({
        name: 'Idgham Mimi (مْ → م)',
        category: 'Mim Sukun',
        description:
          'Leburkan Mim Sukun ke huruf Mim berikutnya disertai dengung 2 harakat.',
        colorClass: 'bg-pink-100 text-pink-900 border-pink-300'
      });
    } else if (nextFirst) {
      addRule({
        name: `Idzhar Syafawi (مْ → ${nextFirst})`,
        category: 'Mim Sukun',
        description: `Lafalkan Mim Sukun (مْ) dengan jelas di bibir tanpa dengung saat bertemu huruf "${nextFirst}".`,
        colorClass: 'bg-cyan-100 text-cyan-900 border-cyan-300'
      });
    }
  }

  // 6. Hukum Qalqalah (Sugra & Kubra pada قطبجد)
  for (let i = 0; i < letters.length; i++) {
    const tok = letters[i];
    if (QALQALAH_LETTERS.has(tok.char) && tok.marks.includes('\u0652')) {
      const isLastLetterAtEndOfVerse = i === letters.length - 1 && isEndOfVerse;
      if (!isLastLetterAtEndOfVerse) {
        addRule({
          name: `Qalqalah Sugra (${tok.char}ْ)`,
          category: 'Qalqalah',
          description: `Pantulkan bunyi huruf Qalqalah "${tok.char}" secara ringan di tengah bacaan.`,
          colorClass: 'bg-orange-100 text-orange-900 border-orange-300'
        });
      }
    }
  }

  if (isEndOfVerse) {
    // At end of verse (waqaf), check final consonant (unless word ends with Fathatan + Alif ـًا which becomes Mad 'Iwadh)
    const isMadIwadhEnding =
      (lastTok.char === 'ا' || lastTok.char === 'ى') &&
      Boolean(prevTok && /[\u064B\u08F0]/.test(prevTok.marks));
    if (!isMadIwadhEnding && QALQALAH_LETTERS.has(lastTok.char)) {
      addRule({
        name: `Qalqalah Kubra (${lastTok.char})`,
        category: 'Qalqalah',
        description: `Pantulkan huruf Qalqalah "${lastTok.char}" dengan pantulan kuat dan jelas karena disukunkan saat waqaf di akhir ayat.`,
        colorClass: 'bg-orange-100 text-orange-900 border-orange-300'
      });
    }
  }

  // 7. Hukum Ra' (Tafkhim & Tarqiq)
  for (let i = 0; i < letters.length; i++) {
    const tok = letters[i];
    if (tok.char !== 'ر') continue;
    const isFinalAtWaqaf = isEndOfVerse && i === letters.length - 1;

    if (isFinalAtWaqaf) {
      const beforeRa = i > 0 ? letters[i - 1] : null;
      const twoBeforeRa = i > 1 ? letters[i - 2] : null;
      const precededByYaOrKasrah =
        Boolean(
          beforeRa &&
            (beforeRa.char === 'ي' ||
              beforeRa.marks.includes('\u0650') ||
              (beforeRa.marks.includes('\u0652') &&
                twoBeforeRa &&
                twoBeforeRa.marks.includes('\u0650')))
        );
      if (precededByYaOrKasrah) {
        addRule({
          name: "Ra' Tarqiq (Tipis)",
          category: 'Tafkhim & Tarqiq',
          description:
            'Lafalkan huruf Ra secara tipis (Tarqiq) saat waqaf karena didahului Ya sukun atau kasrah.',
          colorClass: 'bg-sky-50 text-sky-900 border-sky-200'
        });
      } else {
        addRule({
          name: "Ra' Tafkhim (Tebal)",
          category: 'Tafkhim & Tarqiq',
          description:
            'Lafalkan huruf Ra secara tebal (Tafkhim) saat waqaf karena didahului fathah, dhammah, atau mad alif/waw.',
          colorClass: 'bg-amber-50 text-amber-900 border-amber-200'
        });
      }
    } else if (tok.marks.includes('\u0650') || tok.marks.includes('\u064D')) {
      addRule({
        name: "Ra' Tarqiq (Tipis)",
        category: 'Tafkhim & Tarqiq',
        description: 'Lafalkan huruf Ra secara tipis (Tarqiq) karena berharakat kasrah.',
        colorClass: 'bg-sky-50 text-sky-900 border-sky-200'
      });
    } else if (
      tok.marks.includes('\u064E') ||
      tok.marks.includes('\u064F') ||
      tok.marks.includes('\u064B') ||
      tok.marks.includes('\u064C') ||
      tok.marks.includes('\u0670')
    ) {
      addRule({
        name: "Ra' Tafkhim (Tebal)",
        category: 'Tafkhim & Tarqiq',
        description:
          'Lafalkan huruf Ra secara tebal (Tafkhim) karena berharakat fathah atau dhammah.',
        colorClass: 'bg-amber-50 text-amber-900 border-amber-200'
      });
    } else if (tok.marks.includes('\u0652')) {
      const beforeRa = i > 0 ? letters[i - 1] : null;
      const nextLetter = i + 1 < letters.length ? letters[i + 1] : null;
      const isNextIstilaWithFathah =
        Boolean(nextLetter && ['ص', 'ض', 'ط', 'ظ', 'ق', 'غ', 'خ'].includes(nextLetter.char) && !nextLetter.marks.includes('\u0650'));
      if (beforeRa && beforeRa.marks.includes('\u0650') && !isNextIstilaWithFathah) {
        addRule({
          name: "Ra' Tarqiq (Tipis)",
          category: 'Tafkhim & Tarqiq',
          description:
            'Lafalkan huruf Ra Sukun secara tipis (Tarqiq) karena didahului harakat kasrah asli.',
          colorClass: 'bg-sky-50 text-sky-900 border-sky-200'
        });
      } else {
        addRule({
          name: "Ra' Tafkhim (Tebal)",
          category: 'Tafkhim & Tarqiq',
          description:
            'Lafalkan huruf Ra Sukun secara tebal (Tafkhim) karena didahului fathah/dhammah atau Hamzah Washal.',
          colorClass: 'bg-amber-50 text-amber-900 border-amber-200'
        });
      }
    }
  }

  // 8. Hukum Mad & Huruf Lin
  const consumedMadTokenIndices = new Set<number>();
  const isMuqattaat =
    /^[المصركهيعطسحقن]+$/.test(strippedBase) &&
    wordArabic.includes('\u0653') &&
    !/[\u064E\u064F\u0650]/.test(letters[letters.length - 1].marks);

  // 8a. Mad Lazim Harfi (Fawatihus Suwar seperti الٓمٓ)
  if (isMuqattaat) {
    addRule({
      name: 'Mad Lazim Harfi (6 Harakat)',
      category: 'Mad',
      description:
        'Huruf Muqaththa’at (pembuka surah): panjangkan bacaan huruf bertanda mad gelombang selama 6 harakat.',
      colorClass: 'bg-violet-100 text-violet-900 border-violet-300'
    });
  } else {
    // 8b-1. Detect Mad Lazim Kalimi (6 Harakat) even when Imla'i text omits \u0653 (e.g. الضَّالِّينَ, الحَاقَّةُ, الصَّاخَّةُ)
    for (let i = 0; i < letters.length - 1; i++) {
      const tok = letters[i];
      const nextTok = letters[i + 1];
      const afterNextTok = letters[i + 2];

      // Case A: Consonant with Dagger Alif (\u0670) directly followed by Shaddah consonant
      if (tok.marks.includes('\u0670') && nextTok.marks.includes('\u0651')) {
        consumedMadTokenIndices.add(i);
        addRule({
          name: 'Mad Lazim Kalimi (6 Harakat)',
          category: 'Mad',
          description:
            'Panjangkan bacaan mad selama 6 harakat (3 alif) karena huruf mad bertemu huruf bertasydid dalam satu kata.',
          colorClass: 'bg-violet-100 text-violet-900 border-violet-300'
        });
      }

      // Case B: Fathah + bare Alif (or Dhammah + bare Waw / Kasrah + bare Ya) followed by Shaddah consonant (e.g. الضَّالِّينَ)
      const isBareMadNext =
        !/[\u064E\u064F\u0650\u064B\u064C\u064D\u0651\u0652\u06DF]/.test(nextTok.marks) &&
        ((tok.marks.includes('\u064E') && !tok.marks.includes('\u064B') && nextTok.char === 'ا') ||
          (tok.marks.includes('\u064F') && nextTok.char === 'و') ||
          (tok.marks.includes('\u0650') && nextTok.char === 'ي'));

      if (isBareMadNext && afterNextTok && afterNextTok.marks.includes('\u0651')) {
        consumedMadTokenIndices.add(i);
        consumedMadTokenIndices.add(i + 1);
        addRule({
          name: 'Mad Lazim Kalimi (6 Harakat)',
          category: 'Mad',
          description:
            'Panjangkan bacaan mad selama 6 harakat (3 alif) karena huruf mad bertemu huruf bertasydid dalam satu kata.',
          colorClass: 'bg-violet-100 text-violet-900 border-violet-300'
        });
      }
    }

    // 8b-2. Check syllables with Maddah wave (\u0653): Mad Lazim Kalimi / Mad Wajib Muttashil / Mad Jaiz Munfashil
    for (let i = 0; i < letters.length; i++) {
      if (!letters[i].marks.includes('\u0653')) continue;
      consumedMadTokenIndices.add(i);
      if (i > 0) consumedMadTokenIndices.add(i - 1);
      const nextTok = letters[i + 1];
      const hasRemainingHamzahInSameWord = letters
        .slice(i + 1)
        .some((l) => ['ء', 'أ', 'إ', 'ؤ', 'ئ'].includes(l.char));

      if (nextTok && (nextTok.marks.includes('\u0651') || nextTok.marks.includes('\u0652'))) {
        addRule({
          name: 'Mad Lazim Kalimi (6 Harakat)',
          category: 'Mad',
          description:
            'Panjangkan bacaan mad selama 6 harakat (3 alif) karena huruf mad bertemu huruf bertasydid/sukun dalam satu kata.',
          colorClass: 'bg-violet-100 text-violet-900 border-violet-300'
        });
      } else if (hasRemainingHamzahInSameWord && !(i <= 1 && ['ه', 'ي'].includes(letters[0].char) && letters[i].marks.includes('\u0670'))) {
        addRule({
          name: 'Mad Wajib Muttashil (4-5 Harakat)',
          category: 'Mad',
          description:
            'Panjangkan bacaan mad selama 4 hingga 5 harakat karena huruf mad bertemu Hamzah dalam satu kata.',
          colorClass: 'bg-violet-100 text-violet-900 border-violet-300'
        });
      } else if (!isEndOfVerse) {
        // If it's Ha Dhamir with \u06E5 or \u06E6 + \u0653, it will be handled by Mad Shilah Thawilah below
        if (!letters[i].marks.includes('\u06E5') && !letters[i].marks.includes('\u06E6')) {
          addRule({
            name: 'Mad Jaiz Munfashil (4-5 Harakat)',
            category: 'Mad',
            description:
              'Panjangkan bacaan mad 4–5 harakat karena huruf mad bertemu Hamzah di awal kata berikutnya.',
            colorClass: 'bg-violet-100 text-violet-900 border-violet-300'
          });
        }
      }
    }
  }

  // 8c. Mad Shilah Qashirah & Mad Shilah Thawilah (Ha Dhamir followed by \u06E5 or \u06E6)
  if (!isEndOfVerse && (/[\u06E5\u06E6]/.test(wordArabic))) {
    const nextFirst = getFirstBaseArabicLetter(nextWordArabic);
    const meetsHamzah =
      wordArabic.includes('\u0653') || ['ء', 'أ', 'إ', 'آ'].includes(nextFirst);
    if (meetsHamzah) {
      addRule({
        name: 'Mad Shilah Thawilah (4-5 Harakat)',
        category: 'Mad',
        description:
          'Panjangkan Ha Dhamir (ـهُۥ / ـهِۦ) selama 4–5 harakat karena bertemu huruf Hamzah pada kata berikutnya.',
        colorClass: 'bg-violet-100 text-violet-900 border-violet-300'
      });
    } else {
      addRule({
        name: 'Mad Shilah Qashirah (2 Harakat)',
        category: 'Mad',
        description:
          'Panjangkan Ha Dhamir (ـهُۥ / ـهِۦ) selama 2 harakat (1 alif) karena berada di antara dua huruf hidup.',
        colorClass: 'bg-emerald-50 text-emerald-900 border-emerald-200'
      });
    }
  }

  // 8d. Mad Badal (2 Harakat): Hamzah followed by Mad letter (ءَا, آ, إِي, أُو)
  for (let i = 0; i < letters.length; i++) {
    const tok = letters[i];
    const nextTok = letters[i + 1];
    if (tok.char === 'آ') {
      consumedMadTokenIndices.add(i);
      addRule({
        name: 'Mad Badal (2 Harakat)',
        category: 'Mad',
        description: 'Panjangkan bacaan Hamzah Mad (آ / ءَا) selama 2 harakat.',
        colorClass: 'bg-emerald-50 text-emerald-900 border-emerald-200'
      });
    } else if (['ء', 'أ', 'إ'].includes(tok.char)) {
      if (tok.marks.includes('\u0670') && !tok.marks.includes('\u0653')) {
        consumedMadTokenIndices.add(i);
        addRule({
          name: 'Mad Badal (2 Harakat)',
          category: 'Mad',
          description: 'Panjangkan bacaan Hamzah berharakat panjang (ءَا) selama 2 harakat.',
          colorClass: 'bg-emerald-50 text-emerald-900 border-emerald-200'
        });
      } else if (
        nextTok &&
        !/[\u064E\u064F\u0650\u064B\u064C\u064D\u0651\u0652\u0653\u06DF]/.test(nextTok.marks)
      ) {
        if (
          (tok.marks.includes('\u064E') && (nextTok.char === 'ا' || nextTok.char === 'ى')) ||
          (tok.marks.includes('\u0650') && (nextTok.char === 'ي' || nextTok.char === 'ى')) ||
          (tok.marks.includes('\u064F') && nextTok.char === 'و')
        ) {
          consumedMadTokenIndices.add(i);
          consumedMadTokenIndices.add(i + 1);
          addRule({
            name: 'Mad Badal (2 Harakat)',
            category: 'Mad',
            description: 'Panjangkan bacaan Hamzah yang diikuti huruf mad selama 2 harakat.',
            colorClass: 'bg-emerald-50 text-emerald-900 border-emerald-200'
          });
        }
      }
    }
  }

  // 8e. Mad 'Iwadh (2 Harakat) at end of verse when stopping on Fathatan + Alif/Ya (ـًا / ـًى)
  const isMadIwadhAtEnd =
    isEndOfVerse &&
    ((['ا', 'ى'].includes(lastTok.char) &&
      Boolean(prevTok && /[\u064B\u08F0]/.test(prevTok.marks))) ||
      (lastTok.char !== 'ة' && /[\u064B\u08F0]/.test(lastTok.marks) && ['ا', 'ى', 'ء'].includes(lastTok.char)));

  if (isMadIwadhAtEnd) {
    consumedMadTokenIndices.add(letters.length - 1);
    if (letters.length >= 2) consumedMadTokenIndices.add(letters.length - 2);
    addRule({
      name: "Mad 'Iwadh (2 Harakat)",
      category: 'Mad',
      description:
        'Ganti bunyi Fathatain (ـًا) di akhir ayat menjadi bacaan panjang الف (aa) selama 2 harakat saat waqaf.',
      colorClass: 'bg-blue-100 text-blue-900 border-blue-300'
    });
  }

  // 8f. Mad Lin (2/4/6 Harakat saat Waqaf) & Harf Lin (Huruf Lin di tengah bacaan)
  let madLinPenultIdx = -1;
  for (let i = 0; i < letters.length - 1; i++) {
    const tok = letters[i];
    const nextTok = letters[i + 1];
    if (
      tok.marks.includes('\u064E') &&
      !tok.marks.includes('\u064B') &&
      (nextTok.char === 'و' || nextTok.char === 'ي') &&
      nextTok.marks.includes('\u0652')
    ) {
      if (isEndOfVerse && i + 1 === letters.length - 2) {
        madLinPenultIdx = i + 1;
        addRule({
          name: `Mad Lin (${nextTok.char}ْ — 2/4/6 Harakat)`,
          category: 'Mad',
          description: `Panjangkan huruf Lin (${nextTok.char}ْ setelah fathah) selama 2, 4, atau 6 harakat secara lembut saat waqaf di akhir ayat.`,
          colorClass: 'bg-blue-100 text-blue-900 border-blue-300'
        });
      } else {
        addRule({
          name: `Harf Lin (${nextTok.char}ْ)`,
          category: 'Huruf Lin',
          description: `Lafalkan huruf Lin (${nextTok.char}ْ setelah fathah) dengan lembut dan lunak tanpa dipanjangkan berlebihan.`,
          colorClass: 'bg-slate-100 text-slate-800 border-slate-300'
        });
      }
    }
  }

  // 8g. Mad 'Aridh Lissukun (2/4/6 Harakat saat Waqaf di akhir ayat)
  if (isEndOfVerse && !isMadIwadhAtEnd && !isMuqattaat && letters.length >= 2) {
    const finalTok = letters[letters.length - 1];
    // Ensure final letter is a true consonant that becomes sukun on waqaf (not silent alif ا۟ or trailing mad letter)
    const isFinalSilentAlif =
      finalTok.char === 'ا' && finalTok.marks.includes('\u06DF');
    const isFinalMadLetter =
      (['ا', 'ى'].includes(finalTok.char) && !/[\u064E\u064F\u0650\u064B-\u064D]/.test(finalTok.marks)) ||
      (finalTok.char === 'و' && !/[\u064E\u064F\u0650\u064B-\u064D\u0651]/.test(finalTok.marks) && prevTok?.marks.includes('\u064F')) ||
      (finalTok.char === 'ي' && !/[\u064E\u064F\u0650\u064B-\u064D\u0651]/.test(finalTok.marks) && prevTok?.marks.includes('\u0650'));

    if (!isFinalSilentAlif && !isFinalMadLetter && prevTok) {
      // Check if prevTok has Dagger Alif (\u0670) right before final consonant (e.g. الرَّحْمَٰنِ)
      if (prevTok.marks.includes('\u0670') && !prevTok.marks.includes('\u0653')) {
        consumedMadTokenIndices.add(letters.length - 2);
        addRule({
          name: "Mad 'Aridh Lissukun (2/4/6 Harakat)",
          category: 'Mad',
          description:
            'Panjangkan bacaan mad sebelum huruf terakhir selama 2, 4, atau 6 harakat secara konsisten karena berhenti (waqaf) di akhir ayat.',
          colorClass: 'bg-blue-100 text-blue-900 border-blue-300'
        });
      } else if (letters.length >= 3 && madLinPenultIdx === -1) {
        const beforePenult = letters[letters.length - 3];
        const isPenultBareMad =
          !/[\u064E\u064F\u0650\u064B\u064C\u064D\u0651\u0652\u0653\u06DF]/.test(prevTok.marks) &&
          !beforePenult.marks.includes('\u0653');

        const isAlifMad =
          prevTok.char === 'ا' && beforePenult.marks.includes('\u064E');
        const isWawMad =
          prevTok.char === 'و' && beforePenult.marks.includes('\u064F');
        const isYaMad =
          (prevTok.char === 'ي' || prevTok.char === 'ى') &&
          beforePenult.marks.includes('\u0650');

        if (isPenultBareMad && (isAlifMad || isWawMad || isYaMad)) {
          consumedMadTokenIndices.add(letters.length - 3);
          consumedMadTokenIndices.add(letters.length - 2);
          addRule({
            name: "Mad 'Aridh Lissukun (2/4/6 Harakat)",
            category: 'Mad',
            description:
              'Panjangkan bacaan mad sebelum huruf terakhir selama 2, 4, atau 6 harakat secara konsisten karena berhenti (waqaf) di akhir ayat.',
            colorClass: 'bg-blue-100 text-blue-900 border-blue-300'
          });
        }
      }
    }
  }

  // 8h. Mad Thabi'i (2 Harakat) — check all syllables not already consumed by Mad Wajib/Jaiz/Lazim, Mad Badal, Mad 'Iwadh, or Mad 'Aridh Lissukun
  if (!isMuqattaat) {
    for (let i = 0; i < letters.length; i++) {
      if (consumedMadTokenIndices.has(i)) continue;
      const tok = letters[i];
      // Skip Hamzah (already handled by Mad Badal)
      if (['ء', 'أ', 'إ', 'آ'].includes(tok.char)) continue;
      // Skip if this token has Maddah wave \u0653 (already handled by Mad Wajib/Jaiz/Lazim)
      if (tok.marks.includes('\u0653')) continue;
      // Skip Dagger Alif on Lafaz Jalalah
      if (isLafazJalalah && tok.char === 'ل') continue;

      const nextTok = letters[i + 1];

      // Type 1: Dagger Alif (\u0670) on consonant
      if (tok.marks.includes('\u0670')) {
        addRule({
          name: "Mad Thabi'i (2 Harakat)",
          category: 'Mad',
          description:
            'Panjangkan bacaan mad asli (thabi’i) selama tepat 2 harakat (1 alif), jangan terlalu pendek atau berlebihan.',
          colorClass: 'bg-emerald-50 text-emerald-900 border-emerald-200'
        });
        break;
      }

      if (!nextTok || consumedMadTokenIndices.has(i + 1)) continue;
      // Skip Hamzah Washal inside Alif Lam (e.g. وَالنَّاسِ where و + ا + ل is Alif Lam, not Mad Thabi'i "waa")
      if (
        (nextTok.char === 'ا' || nextTok.char === 'ٱ') &&
        letters[i + 2]?.char === 'ل' &&
        (i === 0 && ['و', 'ف', 'ب', 'ك', 'ل'].includes(tok.char))
      ) {
        continue;
      }
      // If nextTok has vowel, sukun, shaddah, maddah \u0653, or silent circle \u06DF (like أُو۟ in أُو۟لَٰٓئِكَ), it is NOT a Mad Thabi'i letter
      if (/[\u064E\u064F\u0650\u064B\u064C\u064D\u0651\u0652\u0653\u06DF]/.test(nextTok.marks)) {
        continue;
      }
      // Skip Fathatan + Alif (ـًا)
      if (/[\u064B\u08F0]/.test(tok.marks)) continue;

      const isFathahAlif =
        tok.marks.includes('\u064E') &&
        (nextTok.char === 'ا' || nextTok.char === 'ى');
      const isDhammahWaw =
        tok.marks.includes('\u064F') && nextTok.char === 'و';
      const isKasrahYa =
        tok.marks.includes('\u0650') &&
        (nextTok.char === 'ي' || nextTok.char === 'ى');

      if (isFathahAlif || isDhammahWaw || isKasrahYa) {
        addRule({
          name: "Mad Thabi'i (2 Harakat)",
          category: 'Mad',
          description:
            'Panjangkan bacaan mad asli (thabi’i) selama tepat 2 harakat (1 alif), jangan terlalu pendek atau berlebihan.',
          colorClass: 'bg-emerald-50 text-emerald-900 border-emerald-200'
        });
        break;
      }
    }
  }

  return rules;
}

/**
 * Normalizes Arabic text by removing light diacritics (harakat/tashkeel),
 * unifying Hamzah/Alif forms (أ, إ, آ, ٱ -> ا), Uthmani symbols, and punctuation
 * per Rule 2: "Abaikan perbedaan penulisan harakat ringan atau perbedaan gaya penulisan Hamzah/Alif
 * (seperti أ, إ, آ dengan ا) kecuali jika mengubah bunyi bacaan secara fatal."
 */
export function normalizeArabic(text: string): string {
  if (!text) return '';
  return (
    text
      // Convert Uthmani silent-Waw + Dagger Alif (\u0648\u0670 without Fathah, e.g. ٱلصَّلَوٰةَ, ٱلزَّكَوٰةَ, ٱلْحَيَوٰةِ) to Alif
      .replace(/\u0648\u0670/g, 'ا')
      // Preserve Uthmani high/low Hamzah marks (\u0654 / \u0655 on Tatweel) before stripping diacritics
      .replace(/\u0640?[\u0654\u0655]/g, 'ا')
      // Convert remaining Uthmani superscribed/dagger alif (ـٰ) into standard alif
      .replace(/\u0670/g, 'ا')
      // Remove Arabic diacritics / tashkeel / harakat / Quranic pause marks
      .replace(/[\u064B-\u065F\u06D6-\u06ED\u08F0-\u08FF]/g, '')
      // Unify all forms of Alif & standalone Hamzah (أ إ آ ٱ ٲ ٳ ء) -> ا
      .replace(/[أإآٱٲٳء]/g, 'ا')
      // Unify Hamzah on Waw/Ya variants for comparison tolerance where Imla'i differs
      .replace(/[ؤ]/g, 'و')
      .replace(/[ئ]/g, 'ي')
      // Unify Ta Marbuta (ة) -> ه
      .replace(/ة/g, 'ه')
      // Unify Alif Maqsura (ى) -> ي
      .replace(/ى/g, 'ي')
      // Remove tatweel / kashida & zero-width chars
      .replace(/[\u0640\u200B-\u200F\uFEFF]/g, '')
      // Remove punctuation, ayah numbers, & symbols
      .replace(/[.,\/#!$%\^&\*;:{}=\-_`~()؟،۝٠-٩0-9"“”'’«»\[\]]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
  );
}

/**
 * Further normalizes skeleton consonants (rasm) by preserving leading Alif (if any),
 * removing internal/trailing Uthmani vs Imla'i Alifs (e.g. الرَّحْمَٰنِ <-> الرحمن, ٱلسَّمَٰوَٰتِ <-> السماوات),
 * and collapsing duplicate consecutive glide letters (e.g. نبيين / رؤوس).
 */
export function normalizeArabicSkeleton(word: string, unifyAllHamzahSeats: boolean = false): string {
  const prepared = unifyAllHamzahSeats
    ? word.replace(/[أإآٱٲٳءؤئ]/g, 'ا').replace(/\u0640?[\u0654\u0655]/g, 'ا')
    : word;
  const base = normalizeArabic(prepared).replace(/\s+/g, '');
  if (!base) return '';
  const hasLeadingAlif = base.startsWith('ا');
  const stripped = base
    .replace(/ا+/g, '')
    .replace(/و+/g, 'و')
    .replace(/ي+/g, 'ي');
  return hasLeadingAlif ? `ا${stripped}` : stripped;
}

/**
 * Computes Levenshtein edit distance between two Arabic strings
 */
function computeEditDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost
      );
    }
  }
  return dp[m][n];
}

const HARAKAT_NAMES: Record<string, string> = {
  '\u064E': 'Fathah (ـَ)',
  '\u0650': 'Kasrah (ـِ)',
  '\u064F': 'Dhammah (ـُ)',
  '\u064B': 'Fathatain (ـً)',
  '\u064D': 'Kasratain (ـٍ)',
  '\u064C': 'Dhammatain (ـٌ)',
  '\u0652': 'Sukun (ـْ)',
};

function extractPrimaryVowelMark(marks: string): string | null {
  if (/[\u064B\u08F0]/.test(marks)) return '\u064B';
  if (/[\u064D\u08F2]/.test(marks)) return '\u064D';
  if (/[\u064C\u08F1]/.test(marks)) return '\u064C';
  if (marks.includes('\u064E') || marks.includes('\u0670')) return '\u064E';
  if (marks.includes('\u0650')) return '\u0650';
  if (marks.includes('\u064F')) return '\u064F';
  if (marks.includes('\u0652')) return '\u0652';
  return null;
}

function unifyBaseConsonant(ch: string): string {
  if (/[أإآٱٲٳءؤئ]/.test(ch)) return 'ا';
  if (ch === 'ة') return 'ه';
  if (ch === 'ى') return 'ي';
  return ch;
}

/**
 * Compares the harakat (Fathah, Kasrah, Dhammah, Tanwin, Sukun) of a target word and a spoken word
 * whenever the spoken word contains explicit harakat marks.
 * Returns null if all explicitly present harakat match (or if the spoken word has no harakat marks),
 * or a detailed Indonesian explanation if any letter has a wrong harakat.
 */
export function compareWordHarakatMismatch(
  targetWord: string,
  spokenWord: string,
  isEndOfVerse: boolean = false,
  isIqroMode: boolean = false
): string | null {
  // Only compare harakat if the spoken word actually contains primary vowel/sukun/shaddah marks
  if (!/[\u064B-\u0652\u08F0-\u08F2]/.test(spokenWord)) {
    return null;
  }

  // Expand Uthmani dagger alif (\u0670) on non-Alif letters into Fathah + Alif so letter positions align with standard Imla'i
  const expandDaggerAlif = (w: string) =>
    w
      .replace(/\u0648\u0670/g, '\u0627')
      .replace(/\u0640?[\u0654\u0655]/g, '\u0621')
      .replace(/([^\u0627\u0649\u064E])\u0670/g, '$1\u064E\u0627')
      .replace(/\u064E\u0670/g, '\u064E\u0627');

  const rawTargetTokens = tokenizeArabicWordLetters(expandDaggerAlif(targetWord));
  const rawSpokenTokens = tokenizeArabicWordLetters(expandDaggerAlif(spokenWord));

  // Filter out purely silent Uthmani letters (sifir mustadir \u06DF like trailing ا۟ in كَفَرُوا۟ or و۟ in أُو۟لَٰٓئِكَ)
  const targetTokens = rawTargetTokens.filter(
    (t) => !(t.marks.includes('\u06DF') && (t.char === 'ا' || t.char === 'و' || t.char === 'ي'))
  );
  const spokenTokens = rawSpokenTokens.filter(
    (t) => !(t.marks.includes('\u06DF') && (t.char === 'ا' || t.char === 'و' || t.char === 'ي'))
  );

  const spokenVowelMarkCount = spokenTokens.filter((t) => extractPrimaryVowelMark(t.marks) !== null).length;
  const isSpokenFullyVocalized =
    isIqroMode || spokenVowelMarkCount >= Math.max(2, Math.floor(targetTokens.length * 0.5));
  const startsWithAlifLam =
    targetTokens.length >= 3 &&
    (targetTokens[0].char === 'ا' || targetTokens[0].char === 'ٱ') &&
    targetTokens[1].char === 'ل';

  // Align consonant tokens sequentially (allowing optional medial Alif differences in Quran mode)
  let tIdx = 0;
  let sIdx = 0;

  while (tIdx < targetTokens.length && sIdx < spokenTokens.length) {
    const tTok = targetTokens[tIdx];
    const sTok = spokenTokens[sIdx];
    const uT = unifyBaseConsonant(tTok.char);
    const uS = unifyBaseConsonant(sTok.char);

    if (uT !== uS) {
      // In Iqro mode, a missing/extra Alif after a fathah letter changes short <-> long mad (e.g. بَ vs بَا, قَالَ vs قَلَ)
      if (isIqroMode && (uT === 'ا' || uS === 'ا')) {
        return uT === 'ا'
          ? `Panjang mad pada bacaan "${targetWord}" kurang tepat (terbaca pendek "${spokenWord}"). Panjangkan 2 harakat sesuai huruf alif.`
          : `Bacaan "${targetWord}" terdengar terlalu panjang ("${spokenWord}"). Pastikan dibaca pendek 1 harakat.`;
      }
      // If one side has a medial Alif that the other side omits (Uthmani vs Imla'i), advance past the Alif
      if (uT === 'ا' && tIdx + 1 < targetTokens.length && unifyBaseConsonant(targetTokens[tIdx + 1].char) === uS) {
        tIdx++;
        continue;
      }
      if (uS === 'ا' && sIdx + 1 < spokenTokens.length && unifyBaseConsonant(spokenTokens[sIdx + 1].char) === uT) {
        sIdx++;
        continue;
      }
      break;
    }

    const tVowel = extractPrimaryVowelMark(tTok.marks);
    const sVowel = extractPrimaryVowelMark(sTok.marks);
    const tHasShaddah = tTok.marks.includes('\u0651');
    const sHasShaddah = sTok.marks.includes('\u0651');

    // Verify Shaddah / Tasydid presence when spoken word carries full diacritics (ignoring initial Alif-Lam syamsiyah seat)
    if (isSpokenFullyVocalized && tHasShaddah !== sHasShaddah && !(startsWithAlifLam && tIdx <= 2)) {
      if (tHasShaddah && !sHasShaddah) {
        return `Tasydid (ـّ) pada huruf "${tTok.char}" dalam "${targetWord}" belum ditekan/dobel (terbaca "${spokenWord}").`;
      }
      if (!tHasShaddah && sHasShaddah) {
        return `Terdapat kelebihan tasydid (ـّ) pada huruf "${tTok.char}" dalam "${targetWord}" (terbaca "${spokenWord}").`;
      }
    }

    // If spoken letter has an explicit harakat and target letter has a harakat, verify they match
    if (sVowel && tVowel && sVowel !== tVowel) {
      const isLastLetter = tIdx === targetTokens.length - 1 && sIdx === spokenTokens.length - 1;
      // Waqaf rule: stopping at the end of an ayah naturally turns the final vowel into Sukun (or Fathatain into Fathah/Mad 'Iwadh)
      const isValidWaqafSukun = isEndOfVerse && isLastLetter && sVowel === '\u0652';
      const isValidMadIwadh =
        isEndOfVerse &&
        tIdx >= targetTokens.length - 2 &&
        tVowel === '\u064B' &&
        sVowel === '\u064E';
      if (!isValidWaqafSukun && !isValidMadIwadh) {
        const expectedName = HARAKAT_NAMES[tVowel] || 'harakat asli';
        const actualName = HARAKAT_NAMES[sVowel] || 'harakat berbeda';
        return `Salah harakat pada huruf "${tTok.char}" dalam kata "${targetWord}": seharusnya dibaca ${expectedName}, tetapi terdengar ${actualName} ("${spokenWord}").`;
      }
    }

    tIdx++;
    sIdx++;
  }

  // Catch trailing mad Alif omission/addition in Iqro mode (e.g. بَا vs بَ)
  if (isIqroMode && (tIdx < targetTokens.length || sIdx < spokenTokens.length)) {
    const tRest = targetTokens.slice(tIdx).map((t) => unifyBaseConsonant(t.char)).join('');
    const sRest = spokenTokens.slice(sIdx).map((t) => unifyBaseConsonant(t.char)).join('');
    if (tRest === 'ا' && !sRest) {
      return `Panjang mad pada bacaan "${targetWord}" kurang tepat (terbaca pendek "${spokenWord}"). Panjangkan 2 harakat.`;
    }
    if (!tRest && sRest === 'ا') {
      return `Bacaan "${targetWord}" terdengar terlalu panjang ("${spokenWord}"). Pastikan dibaca pendek 1 harakat.`;
    }
  }

  return null;
}

const LATIN_VOWEL_LABEL: Record<string, string> = {
  a: 'Fathah (a)',
  i: 'Kasrah (i)',
  u: 'Dhammah (u)',
  an: 'Fathatain (an)',
  in: 'Kasratain (in)',
  un: 'Dhammatain (un)',
};

function extractLatinVowelSequence(latin: string): string[] {
  const cleaned = (latin || '')
    .toLowerCase()
    .replace(/['`’‘]/g, '')
    .replace(/[^a-z\s-]/g, '')
    .trim();
  if (!cleaned || cleaned === '-') return [];
  const tokens: string[] = [];
  const chunks = cleaned.split(/[\s-]+/).filter(Boolean);
  for (let ci = 0; ci < chunks.length; ci++) {
    const chunk = chunks[ci];
    const isLastChunk = ci === chunks.length - 1;
    // Match tanwin only at the end of the whole word (last chunk) when followed by nothing
    const hasWordFinalTanwin = isLastChunk && /(an|in|un)$/.test(chunk);
    const scanChunk = hasWordFinalTanwin ? chunk.slice(0, -2) : chunk;
    const re = /(aa|ii|uu|oo|ee|a|i|u|o|e)/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(scanChunk)) !== null) {
      const raw = m[1];
      if (raw === 'aa' || raw === 'oo' || raw === 'ee' || raw === 'o' || raw === 'e') {
        tokens.push('a');
      } else if (raw === 'ii') {
        tokens.push('i');
      } else if (raw === 'uu') {
        tokens.push('u');
      } else {
        tokens.push(raw);
      }
    }
    if (hasWordFinalTanwin) {
      tokens.push(chunk.slice(-2));
    }
  }
  return tokens;
}

/**
 * Deterministically compares the AI's blind phonetic vowel transcription (bunyi_terdengar_latin)
 * against the target vowel transcription (bunyi_target_latin).
 * Catches subtle harakat slips (a <-> i <-> u, tanwin changes) even if the LLM accidentally echoed kata_target in Arabic.
 */
export function comparePhoneticVowelMismatch(
  targetLatin?: string,
  heardLatin?: string,
  isEndOfVerse: boolean = false
): string | null {
  if (!targetLatin || !heardLatin) return null;
  const cleanTarget = targetLatin.trim();
  const cleanHeard = heardLatin.trim();
  if (!cleanTarget || !cleanHeard || cleanHeard === '-') return null;

  const tVowels = extractLatinVowelSequence(cleanTarget);
  const hVowels = extractLatinVowelSequence(cleanHeard);
  if (tVowels.length === 0 || hVowels.length === 0) return null;

  // Handle valid waqaf at verse end (final vowel dropped -> sukun, or final 'an' -> 'a' mad 'iwadh)
  const effectiveTVowels = [...tVowels];
  const effectiveHVowels = [...hVowels];
  if (isEndOfVerse) {
    if (effectiveHVowels.length === effectiveTVowels.length - 1) {
      effectiveTVowels.pop();
    } else if (
      effectiveHVowels.length === effectiveTVowels.length &&
      effectiveTVowels[effectiveTVowels.length - 1] === 'an' &&
      effectiveHVowels[effectiveHVowels.length - 1] === 'a'
    ) {
      effectiveTVowels[effectiveTVowels.length - 1] = 'a';
    }
  }

  const compareLen = Math.min(effectiveTVowels.length, effectiveHVowels.length);
  if (compareLen > 0 && effectiveTVowels.length === effectiveHVowels.length) {
    for (let i = 0; i < compareLen; i++) {
      if (effectiveTVowels[i] !== effectiveHVowels[i]) {
        const expected = LATIN_VOWEL_LABEL[effectiveTVowels[i]] || effectiveTVowels[i];
        const actual = LATIN_VOWEL_LABEL[effectiveHVowels[i]] || effectiveHVowels[i];
        return `Salah harakat pada suku kata ke-${i + 1}: seharusnya ${expected} ("${cleanTarget}"), tetapi terdengar ${actual} ("${cleanHeard}").`;
      }
    }
  }

  return null;
}

/**
 * Checks whether a target word and a transcribed word are the same word
 * under Rule 2 (ignoring light harakat omission from raw ASR, while strictly rejecting
 * any explicit harakat mismatch such as Fathah vs Kasrah vs Dhammah).
 */
export function isArabicWordMatch(
  targetWord: string,
  spokenWord: string,
  isEndOfVerse: boolean = false,
  isIqroMode: boolean = false
): boolean {
  const normTarget = normalizeArabic(targetWord).replace(/\s+/g, '');
  const normSpoken = normalizeArabic(spokenWord).replace(/\s+/g, '');
  if (!normTarget || !normSpoken) return false;

  // Strip Uthmani silent-circle letters ([\u0627\u0648\u064A]\u06DF, e.g. سَأُو۟رِيكُمْ vs سأريكم) as an alternate target form
  const targetVariants = [targetWord];
  if (/[\u0627\u0648\u064A]\u06DF/.test(targetWord)) {
    targetVariants.push(targetWord.replace(/[\u0627\u0648\u064A]\u06DF/g, ''));
  }

  // First check if consonants match (allowing Uthmani vs Imla'i Alif & Hamzah seat variants)
  let consonantMatches = false;
  for (const tVar of targetVariants) {
    const normT = normalizeArabic(tVar).replace(/\s+/g, '');
    if (normT === normSpoken) {
      consonantMatches = true;
      break;
    }
    if (!isIqroMode) {
      const skelT = normalizeArabicSkeleton(tVar, false);
      const skelS = normalizeArabicSkeleton(spokenWord, false);
      if (skelT.length >= 2 && skelT === skelS) {
        consonantMatches = true;
        break;
      }
      const hamzahSkelT = normalizeArabicSkeleton(tVar, true);
      const hamzahSkelS = normalizeArabicSkeleton(spokenWord, true);
      if (hamzahSkelT.length >= 2 && hamzahSkelT === hamzahSkelS) {
        consonantMatches = true;
        break;
      }
    }
  }

  if (!consonantMatches) return false;

  // If the spoken word includes harakat (either from phonetic audio evaluation or vocalized transcript),
  // strictly verify that no harakat/tasydid/Iqro mad length was mispronounced!
  const harakatMismatch = compareWordHarakatMismatch(targetWord, spokenWord, isEndOfVerse, isIqroMode);
  if (harakatMismatch !== null) {
    return false;
  }

  return true;
}

/**
 * Generates a polite, specific Indonesian explanation of the difference between kata_target and kata_terbaca
 * including specific Harakat and Tajwid rule feedback when applicable.
 */
export function analyzeWordMismatch(
  kataTarget: string,
  kataTerbaca: string,
  tajweedRules: DetectedTajweedRule[] = [],
  isEndOfVerse: boolean = false,
  isIqroMode: boolean = false
): string {
  const tajweedSuffix =
    tajweedRules.length > 0
      ? ` Perhatikan juga hukum tajwid ${tajweedRules.map((r) => r.name).join(' & ')} (${tajweedRules[0].description})`
      : '';

  if (!kataTerbaca || kataTerbaca === '-') {
    return `Kata "${kataTarget}" terlewat (tidak terdengar dalam transkripsi). Mohon dilafalkan secara utuh dan tartil.${tajweedSuffix}`;
  }

  // Check if the error is specifically a Harakat/Tasydid/Mad mismatch on matching consonants
  const harakatError = compareWordHarakatMismatch(kataTarget, kataTerbaca, isEndOfVerse, isIqroMode);
  if (harakatError) {
    return `${harakatError}${tajweedSuffix}`;
  }

  const normTarget = normalizeArabic(kataTarget).replace(/\s+/g, '');
  const normSpoken = normalizeArabic(kataTerbaca).replace(/\s+/g, '');
  const skelTarget = normalizeArabicSkeleton(kataTarget);
  const skelSpoken = normalizeArabicSkeleton(kataTerbaca);

  if (skelTarget && skelSpoken) {
    if (normSpoken.length < normTarget.length && normTarget.includes(normSpoken)) {
      return `Kurang huruf/kadar panjang pada pelafalan "${kataTarget}" (terbaca "${kataTerbaca}"). Pastikan seluruh huruf dan mad diucapkan sempurna.${tajweedSuffix}`;
    }
    if (normSpoken.length > normTarget.length && normSpoken.includes(normTarget)) {
      return `Terdapat kelebihan huruf pada lafaz "${kataTarget}" (terbaca "${kataTerbaca}"). Perhatikan batas kata dan waqaf/washal.${tajweedSuffix}`;
    }

    // Check for single-letter substitution (tertukar huruf / makhraj berdekatan)
    if (skelTarget.length === skelSpoken.length) {
      const diffs: Array<{ expected: string; actual: string }> = [];
      for (let i = 0; i < skelTarget.length; i++) {
        if (skelTarget[i] !== skelSpoken[i]) {
          diffs.push({ expected: skelTarget[i], actual: skelSpoken[i] });
        }
      }
      if (diffs.length === 1) {
        return `Tertukar makhraj huruf "${diffs[0].expected}" menjadi "${diffs[0].actual}" pada lafaz "${kataTarget}" (terbaca "${kataTerbaca}").${tajweedSuffix}`;
      }
      if (diffs.length === 2) {
        return `Tertukar huruf pada kata "${kataTarget}" sehingga terdengar "${kataTerbaca}". Perjelas artikulasi makhraj hurufnya.${tajweedSuffix}`;
      }
    }

    const dist = computeEditDistance(skelTarget, skelSpoken);
    if (dist <= 2) {
      return `Lafaz "${kataTarget}" terdengar kurang tepat sebagai "${kataTerbaca}". Perbaiki makhraj huruf dan ketepatan harakatnya.${tajweedSuffix}`;
    }
  }

  return `Kata yang diucapkan ("${kataTerbaca}") tidak sesuai dengan lafaz ayat asli ("${kataTarget}"). Mohon perhatikan urutan kata pada mushaf.${tajweedSuffix}`;
}

/**
 * Evaluates a user's Qur'an recitation transcript against the original verse word-by-word sequentially
 * and returns the strict JSON structure requested:
 * {
 *   "skor_akurasi": 0..100,
 *   "status_kelulusan": "Lulus" | "Perlu Perbaikan", // Lulus jika skor >= 85
 *   "detail_kata": [
 *     {
 *       "kata_target": "...",
 *       "kata_terbaca": "...",
 *       "status": "benar" | "salah" | "terlewat",
 *       "catatan_kesalahan": "..."
 *     }
 *   ],
 *   "ringkasan_saran": "..."
 * }
 */
export interface EvaluationModeOptions {
  isIqroMode?: boolean;
  allowEndWaqaf?: boolean;
}

export function evaluateQuranRecitationJSON(params: {
  surahInfo: string;
  ayatAsli: string;
  hasilTranskripsiGroq: string;
  targetWordsList?: string[];
  targetAyahWords?: AyahWord[];
  isIqroMode?: boolean;
  allowEndWaqaf?: boolean;
}): QuranEvaluationJSON {
  const {
    surahInfo,
    ayatAsli,
    hasilTranskripsiGroq,
    targetWordsList,
    targetAyahWords,
    isIqroMode = false,
    allowEndWaqaf = false,
  } = params;

  // Tokenize target words from targetWordsList or ayatAsli
  const rawTargetWords =
    targetWordsList && targetWordsList.length > 0
      ? targetWordsList.map((w) => w.trim()).filter(Boolean)
      : (ayatAsli || '')
          .replace(/[۝٠-٩0-9()\[\]]/g, ' ')
          .split(/\s+/)
          .map((w) => w.trim())
          .filter((w) => normalizeArabic(w).length > 0);

  // Pre-compute detected Tajwid rules for each target word (considering cross-word & end-of-verse waqaf)
  const detectedTajweedByIndex: DetectedTajweedRule[][] = rawTargetWords.map((wordArabic, idx) => {
    const currentVerseNum = targetAyahWords?.[idx]?.ayahNumber || 1;
    const nextVerseNum = targetAyahWords?.[idx + 1]?.ayahNumber || currentVerseNum;
    const prevVerseNum = idx > 0 ? targetAyahWords?.[idx - 1]?.ayahNumber || currentVerseNum : -1;
    const isLineOrVerseEnd =
      idx === rawTargetWords.length - 1 ||
      (targetAyahWords && idx + 1 < targetAyahWords.length && nextVerseNum !== currentVerseNum);
    const isEndOfVerse = isIqroMode
      ? Boolean(allowEndWaqaf && isLineOrVerseEnd)
      : Boolean(isLineOrVerseEnd);
    const nextWordArabic = !isLineOrVerseEnd ? rawTargetWords[idx + 1] : undefined;
    const prevWordArabic = idx > 0 && prevVerseNum === currentVerseNum ? rawTargetWords[idx - 1] : undefined;
    return detectWordTajweedRules(wordArabic, nextWordArabic, isEndOfVerse, prevWordArabic);
  });

  // Tokenize spoken transcript words
  const rawSpokenTokens = (hasilTranskripsiGroq || '')
    .replace(/[۝٠-٩0-9()\[\].,،؟!]/g, ' ')
    .split(/\s+/)
    .map((w) => w.trim())
    .filter((w) => w.length > 0);

  if (rawTargetWords.length === 0) {
    return {
      skor_akurasi: 0,
      status_kelulusan: 'Perlu Perbaikan',
      detail_kata: [],
      ringkasan_saran: 'Teks ayat target belum tersedia untuk dievaluasi.'
    };
  }

  if (rawSpokenTokens.length === 0) {
    const emptyDetails: DetailKataEvaluasi[] = rawTargetWords.map((targetWord, idx) => {
      const tajweedList = detectedTajweedByIndex[idx] || [];
      return {
        kata_target: targetWord,
        kata_terbaca: '-',
        status: 'terlewat',
        catatan_kesalahan: analyzeWordMismatch(targetWord, '-', tajweedList),
        hukum_tajwid: tajweedList.map((r) => r.name).join(' • '),
        penjelasan_tajwid: tajweedList.map((r) => `${r.name}: ${r.description}`).join(' | '),
        daftar_tajwid: tajweedList
      };
    });
    return {
      skor_akurasi: 0,
      status_kelulusan: 'Perlu Perbaikan',
      detail_kata: emptyDetails,
      ringkasan_saran: isIqroMode
        ? `Belum ada bacaan ${surahInfo} yang terdengar pada transkripsi. Mohon dekatkan mikrofon dan lafalkan setiap butir bacaan dengan suara jelas.`
        : `Belum ada bacaan ${surahInfo} yang terdengar pada transkripsi. Mohon dekatkan mikrofon dan lafalkan ayat dengan suara jelas serta tartil.`
    };
  }

  // Pre-process spoken tokens:
  // 1) Strip optional leading Isti'adzah (أعوذ بالله من الشيطان الرجيم) if target doesn't start with أعوذ
  // 2) Strip optional leading Basmalah (بسم الله الرحمن الرحيم) if target doesn't start with بسم
  // (Skipped in Iqro mode so standalone items are never stripped)
  const cleanedSpokenTokens = [...rawSpokenTokens];
  const firstTargetSkel = normalizeArabicSkeleton(rawTargetWords[0]);

  const istiadzahSkeletons = ['اعوذ', 'بالله', 'من', 'الشيطان', 'الرجيم'].map((w) =>
    normalizeArabicSkeleton(w)
  );
  if (
    !isIqroMode &&
    cleanedSpokenTokens.length >= 4 &&
    firstTargetSkel !== istiadzahSkeletons[0] &&
    normalizeArabicSkeleton(cleanedSpokenTokens[0]) === istiadzahSkeletons[0] &&
    normalizeArabicSkeleton(cleanedSpokenTokens[1]) === istiadzahSkeletons[1]
  ) {
    let stripLen = 0;
    while (
      stripLen < cleanedSpokenTokens.length &&
      stripLen < istiadzahSkeletons.length &&
      normalizeArabicSkeleton(cleanedSpokenTokens[stripLen]) === istiadzahSkeletons[stripLen]
    ) {
      stripLen++;
    }
    cleanedSpokenTokens.splice(0, stripLen);
  }

  const basmalahSkeletons = ['بسم', 'الله', 'الرحمن', 'الرحيم'].map((w) =>
    normalizeArabicSkeleton(w)
  );
  if (
    !isIqroMode &&
    cleanedSpokenTokens.length >= 3 &&
    firstTargetSkel !== basmalahSkeletons[0] &&
    normalizeArabicSkeleton(cleanedSpokenTokens[0]) === basmalahSkeletons[0] &&
    normalizeArabicSkeleton(cleanedSpokenTokens[1]) === basmalahSkeletons[1]
  ) {
    let stripLen = 0;
    while (
      stripLen < cleanedSpokenTokens.length &&
      stripLen < basmalahSkeletons.length &&
      normalizeArabicSkeleton(cleanedSpokenTokens[stripLen]) === basmalahSkeletons[stripLen]
    ) {
      stripLen++;
    }
    cleanedSpokenTokens.splice(0, stripLen);
  }

  // Merge spoken Huruf Muqaththa'at (e.g. "ألف لام ميم" -> "الم", "يا سين" -> "يس", "كاف ها يا عين صاد" -> "كهيعص")
  // when the target surah contains Muqaththa'at letters so sequential alignment never shifts
  const MUQATTAAT_PATTERNS: Array<{ normTarget: string; spokenSequences: string[][] }> = [
    { normTarget: 'المص', spokenSequences: [['الف', 'لام', 'ميم', 'صاد']] },
    { normTarget: 'المر', spokenSequences: [['الف', 'لام', 'ميم', 'را'], ['الف', 'لام', 'ميم', 'راء']] },
    { normTarget: 'الم', spokenSequences: [['الف', 'لام', 'ميم']] },
    { normTarget: 'الر', spokenSequences: [['الف', 'لام', 'را'], ['الف', 'لام', 'راء']] },
    { normTarget: 'كهيعص', spokenSequences: [['كاف', 'ها', 'يا', 'عين', 'صاد'], ['كاف', 'هاء', 'ياء', 'عين', 'صاد']] },
    { normTarget: 'طسم', spokenSequences: [['طا', 'سين', 'ميم'], ['طاء', 'سين', 'ميم']] },
    { normTarget: 'طس', spokenSequences: [['طا', 'سين'], ['طاء', 'سين']] },
    { normTarget: 'طه', spokenSequences: [['طا', 'ها'], ['طاء', 'هاء'], ['طاها']] },
    { normTarget: 'عسق', spokenSequences: [['عين', 'سين', 'قاف']] },
    { normTarget: 'يس', spokenSequences: [['يا', 'سين'], ['ياء', 'سين'], ['ياسين']] },
    { normTarget: 'حم', spokenSequences: [['حا', 'ميم'], ['حاء', 'ميم'], ['حاميم']] },
    { normTarget: 'ص', spokenSequences: [['صاد']] },
    { normTarget: 'ق', spokenSequences: [['قاف']] },
    { normTarget: 'ن', spokenSequences: [['نون']] },
  ];

  const targetNormSet = new Set(rawTargetWords.map((w) => normalizeArabic(w).replace(/\s+/g, '')));
  const activeMuqattaat = MUQATTAAT_PATTERNS.filter((m) => targetNormSet.has(m.normTarget));

  const muqattaatMergedTokens: string[] = [];
  if (activeMuqattaat.length > 0) {
    let i = 0;
    while (i < cleanedSpokenTokens.length) {
      let matchedLen = 0;
      let matchedCanonical = '';
      for (const m of activeMuqattaat) {
        for (const seq of m.spokenSequences) {
          if (i + seq.length <= cleanedSpokenTokens.length) {
            const allMatch = seq.every(
              (expectedNorm, offset) =>
                normalizeArabic(cleanedSpokenTokens[i + offset]).replace(/\s+/g, '') === expectedNorm
            );
            if (allMatch && seq.length > matchedLen) {
              matchedLen = seq.length;
              matchedCanonical = m.normTarget;
            }
          }
        }
      }
      if (matchedLen > 0) {
        muqattaatMergedTokens.push(matchedCanonical);
        i += matchedLen;
      } else {
        muqattaatMergedTokens.push(cleanedSpokenTokens[i]);
        i++;
      }
    }
  } else {
    muqattaatMergedTokens.push(...cleanedSpokenTokens);
  }

  // Merge standalone single-letter proclitics (e.g. "و" + "الناس" -> "والناس", "ب" + "رب" -> "برب")
  // that mobile Web Speech API often splits into two tokens (skipped in Iqro mode where وَ/فَ/بَ/لَ/كَ are standalone targets!)
  const spokenWords: string[] = [];
  for (let i = 0; i < muqattaatMergedTokens.length; i++) {
    const tok = muqattaatMergedTokens[i];
    const normTok = normalizeArabic(tok).replace(/\s+/g, '');
    if (
      !isIqroMode &&
      (normTok === 'و' || normTok === 'ف' || normTok === 'ب' || normTok === 'ل' || normTok === 'ك') &&
      i + 1 < muqattaatMergedTokens.length
    ) {
      spokenWords.push(tok + muqattaatMergedTokens[i + 1]);
      i++;
    } else {
      spokenWords.push(tok);
    }
  }

  const N = rawTargetWords.length;
  const M = spokenWords.length;

  // Similarity helper between target[i] and spoken[j]
  const wordSimilarity = (tWord: string, sWord: string): number => {
    if (isArabicWordMatch(tWord, sWord)) return 1.0;
    const skelT = normalizeArabicSkeleton(tWord);
    const skelS = normalizeArabicSkeleton(sWord);
    if (!skelT || !skelS) return 0;
    const dist = computeEditDistance(skelT, skelS);
    const maxLen = Math.max(skelT.length, skelS.length);
    return Math.max(0, 1 - dist / maxLen);
  };

  // Count how many times each word skeleton appears in the target surah
  // so repeated words (like "النَّاسِ" in Surah An-Nas) never jump out of sequential order
  const targetWordFrequency = new Map<string, number>();
  for (const tw of rawTargetWords) {
    const sk = normalizeArabicSkeleton(tw);
    targetWordFrequency.set(sk, (targetWordFrequency.get(sk) || 0) + 1);
  }

  // Strict Sequential Left-to-Right Cursor Alignment (urut dari kata pertama hingga terakhir)
  const alignedSpokenForTarget: Array<string | null> = Array(N).fill(null);
  const extraSpokenWords: string[] = [];

  let tIdx = 0;
  let sIdx = 0;

  while (tIdx < N && sIdx < M) {
    const currentTarget = rawTargetWords[tIdx];
    const currentSpoken = spokenWords[sIdx];

    // 1. Direct match at the current sequential position (highest priority: never skip ahead!)
    if (isArabicWordMatch(currentTarget, currentSpoken)) {
      alignedSpokenForTarget[tIdx] = currentSpoken;
      tIdx++;
      sIdx++;
      continue;
    }

    // 2. Check if mobile ASR split one target word into two adjacent spoken tokens (e.g. "بِ" + "رَبِّ")
    if (
      sIdx + 1 < M &&
      isArabicWordMatch(currentTarget, currentSpoken + spokenWords[sIdx + 1])
    ) {
      alignedSpokenForTarget[tIdx] = `${currentSpoken} ${spokenWords[sIdx + 1]}`;
      tIdx++;
      sIdx += 2;
      continue;
    }

    // 3. Check if currentSpoken is an immediate repetition/stutter of the previous matched target word
    if (
      tIdx > 0 &&
      alignedSpokenForTarget[tIdx - 1] !== null &&
      isArabicWordMatch(rawTargetWords[tIdx - 1], currentSpoken)
    ) {
      extraSpokenWords.push(currentSpoken);
      sIdx++;
      continue;
    }

    // 4. Check if user uttered one extra/filler word before saying the current target word
    if (
      sIdx + 1 < M &&
      isArabicWordMatch(currentTarget, spokenWords[sIdx + 1]) &&
      (tIdx + 1 >= N || !isArabicWordMatch(rawTargetWords[tIdx + 1], spokenWords[sIdx + 1]))
    ) {
      extraSpokenWords.push(currentSpoken);
      sIdx++;
      continue;
    }

    // 5. Same-slot mispronunciation check:
    // If currentSpoken has phonetic similarity to currentTarget, OR if the very next spoken word
    // matches the very next target word, then currentSpoken belongs strictly in this slot as 'salah'.
    const simCurrent = wordSimilarity(currentTarget, currentSpoken);
    const nextPairMatches =
      tIdx + 1 < N &&
      sIdx + 1 < M &&
      isArabicWordMatch(rawTargetWords[tIdx + 1], spokenWords[sIdx + 1]);

    if (simCurrent >= 0.42 || nextPairMatches) {
      alignedSpokenForTarget[tIdx] = currentSpoken;
      tIdx++;
      sIdx++;
      continue;
    }

    // 6. Bounded local lookahead for skipped target words ('terlewat'):
    // Check if the user genuinely skipped 1 target word (k = 1)
    if (
      tIdx + 1 < N &&
      isArabicWordMatch(rawTargetWords[tIdx + 1], currentSpoken) &&
      (sIdx + 1 >= M || !isArabicWordMatch(rawTargetWords[tIdx + 1], spokenWords[sIdx + 1]))
    ) {
      alignedSpokenForTarget[tIdx] = null; // mark tIdx as 'terlewat'
      tIdx++;
      continue;
    }

    // Check if the user skipped 2 or 3 target words (k = 2..3).
    // For repeated words (like "النَّاسِ"), require a 2-word consecutive anchor match
    // so a single repeated word never jumps across ayahs!
    let skippedCountToAdvance = 0;
    for (let k = 2; k <= 3 && tIdx + k < N; k++) {
      if (isArabicWordMatch(rawTargetWords[tIdx + k], currentSpoken)) {
        const candidateSkel = normalizeArabicSkeleton(rawTargetWords[tIdx + k]);
        const isUniqueInSurah = (targetWordFrequency.get(candidateSkel) || 0) === 1;
        const hasTwoWordAnchor =
          tIdx + k + 1 < N &&
          sIdx + 1 < M &&
          isArabicWordMatch(rawTargetWords[tIdx + k + 1], spokenWords[sIdx + 1]);

        if (isUniqueInSurah || hasTwoWordAnchor) {
          skippedCountToAdvance = k;
          break;
        }
      }
    }

    if (skippedCountToAdvance > 0) {
      for (let step = 0; step < skippedCountToAdvance; step++) {
        alignedSpokenForTarget[tIdx + step] = null;
      }
      tIdx += skippedCountToAdvance;
      continue;
    }

    // 7. Default strict 1-to-1 sequential pairing at current slot
    alignedSpokenForTarget[tIdx] = currentSpoken;
    tIdx++;
    sIdx++;
  }

  // Any remaining spoken words after all target words were traversed are extra words
  while (sIdx < M) {
    extraSpokenWords.push(spokenWords[sIdx]);
    sIdx++;
  }

  const detailKata: DetailKataEvaluasi[] = [];
  let correctCount = 0;
  let wrongCount = 0;
  let skippedCount = 0;

  for (let idx = 0; idx < N; idx++) {
    const kataTarget = rawTargetWords[idx];
    const alignedSpoken = alignedSpokenForTarget[idx];
    const tajweedList = detectedTajweedByIndex[idx] || [];
    const hukumTajwidLabel = tajweedList.map((r) => r.name).join(' • ');
    const penjelasanTajwidLabel = tajweedList.map((r) => `${r.name}: ${r.description}`).join(' | ');
    const currentVerseNum = targetAyahWords?.[idx]?.ayahNumber || 1;
    const nextVerseNum = targetAyahWords?.[idx + 1]?.ayahNumber || currentVerseNum;
    const isLineOrVerseEnd =
      idx === N - 1 ||
      Boolean(targetAyahWords && idx + 1 < targetAyahWords.length && nextVerseNum !== currentVerseNum);
    const isEndOfVerse = isIqroMode
      ? Boolean(allowEndWaqaf && isLineOrVerseEnd)
      : isLineOrVerseEnd;

    if (!alignedSpoken) {
      skippedCount++;
      detailKata.push({
        kata_target: kataTarget,
        kata_terbaca: '-',
        status: 'terlewat',
        catatan_kesalahan: analyzeWordMismatch(kataTarget, '-', tajweedList, isEndOfVerse),
        hukum_tajwid: hukumTajwidLabel,
        penjelasan_tajwid: penjelasanTajwidLabel,
        daftar_tajwid: tajweedList
      });
    } else if (isArabicWordMatch(kataTarget, alignedSpoken, isEndOfVerse, isIqroMode)) {
      correctCount++;
      detailKata.push({
        kata_target: kataTarget,
        kata_terbaca: alignedSpoken,
        status: 'benar',
        catatan_kesalahan: '',
        hukum_tajwid: hukumTajwidLabel,
        penjelasan_tajwid: penjelasanTajwidLabel,
        daftar_tajwid: tajweedList
      });
    } else {
      wrongCount++;
      detailKata.push({
        kata_target: kataTarget,
        kata_terbaca: alignedSpoken,
        status: 'salah',
        catatan_kesalahan: analyzeWordMismatch(kataTarget, alignedSpoken, tajweedList, isEndOfVerse, isIqroMode),
        hukum_tajwid: hukumTajwidLabel,
        penjelasan_tajwid: penjelasanTajwidLabel,
        daftar_tajwid: tajweedList
      });
    }
  }

  // Calculate skor_akurasi (0 to 100 based on percentage of correct words, with mild penalty if extra unrelated words were inserted)
  const rawAccuracy = Math.round((correctCount / N) * 100);
  const extraPenalty = Math.min(20, extraSpokenWords.length * 5);
  const skorAkurasi = Math.max(0, Math.min(100, rawAccuracy - extraPenalty));
  const statusKelulusan: 'Lulus' | 'Perlu Perbaikan' =
    skorAkurasi >= 85 ? 'Lulus' : 'Perlu Perbaikan';

  // Summarize key Tajwid rules detected in the surah
  const distinctTajweedNames = Array.from(
    new Set(detectedTajweedByIndex.flat().map((r) => r.name))
  ).slice(0, 4);
  const tajweedSummaryNote =
    distinctTajweedNames.length > 0
      ? isIqroMode
        ? ` Fokus kaidah pada materi ini meliputi ${distinctTajweedNames.join(', ')}.`
        : ` Kaidah tajwid utama pada surah ini meliputi ${distinctTajweedNames.join(', ')}.`
      : '';

  // Build concise, polite Indonesian summary advice (ringkasan_saran)
  let ringkasanSaran = '';
  const unitLabel = isIqroMode ? 'butir bacaan' : 'kata';
  if (skorAkurasi === 100) {
    ringkasanSaran = isIqroMode
      ? `Masya Allah, bacaan ${surahInfo} sudah sangat tepat dan seluruh ${unitLabel} (${N}/${N}) terlafalkan dengan benar.${tajweedSummaryNote} Pertahankan ketepatan makhraj huruf dan harakat Anda.`
      : `Masya Allah, bacaan ${surahInfo} sudah sangat tepat dan seluruh kata (${N}/${N}) terlafalkan dengan benar.${tajweedSummaryNote} Pertahankan ketepatan makharijul huruf, dengung ghunnah, konsistensi mad, dan kelancaran tartil Anda.`;
  } else if (statusKelulusan === 'Lulus') {
    const errorExamples = detailKata
      .filter((d) => d.status !== 'benar')
      .slice(0, 2)
      .map((d) => `"${d.kata_target}" (${d.hukum_tajwid || 'Makhraj'})`)
      .join(' dan ');
    ringkasanSaran = isIqroMode
      ? `Alhamdulillah bacaan ${surahInfo} telah memenuhi standar kelulusan (${skorAkurasi}%). Namun mohon perhatikan kembali pelafalan pada ${unitLabel} ${errorExamples} agar makhraj dan panjang-pendeknya semakin tepat.`
      : `Alhamdulillah bacaan ${surahInfo} telah memenuhi standar kelulusan (${skorAkurasi}%). Namun mohon perhatikan kembali pelafalan dan kaidah tajwid pada kata ${errorExamples} agar makhraj serta hukum tajwidnya semakin sempurna.`;
  } else {
    const issuesSummary: string[] = [];
    if (wrongCount > 0) {
      const wrongList = detailKata
        .filter((d) => d.status === 'salah')
        .slice(0, 3)
        .map((d) => `"${d.kata_target}" [terbaca "${d.kata_terbaca}" — ${d.hukum_tajwid || 'Makhraj'}]`)
        .join(', ');
      issuesSummary.push(`${wrongCount} ${unitLabel} perlu perbaikan makhraj/harakat (${wrongList})`);
    }
    if (skippedCount > 0) {
      const skippedList = detailKata
        .filter((d) => d.status === 'terlewat')
        .slice(0, 3)
        .map((d) => `"${d.kata_target}"`)
        .join(', ');
      issuesSummary.push(`${skippedCount} ${unitLabel} terlewat (${skippedList})`);
    }
    if (extraSpokenWords.length > 0) {
      issuesSummary.push(
        isIqroMode
          ? `terdapat ${extraSpokenWords.length} kelebihan suara di luar target Iqro`
          : `terdapat ${extraSpokenWords.length} kelebihan kata di luar teks ayat`
      );
    }
    ringkasanSaran = isIqroMode
      ? `Bacaan ${surahInfo} memerlukan perbaikan (${skorAkurasi}%): ditemukan ${issuesSummary.join(' serta ')}.${tajweedSummaryNote} Disarankan menyimak tombol Contoh Bacaan lalu melatih kembali setiap huruf secara perlahan.`
      : `Bacaan ${surahInfo} memerlukan perbaikan (${skorAkurasi}%): ditemukan ${issuesSummary.join(' serta ')}.${tajweedSummaryNote} Disarankan menyimak panduan audio Qari dan melatih kembali hukum tajwid pada kata yang ditandai secara perlahan (tahqiq).`;
  }

  return {
    skor_akurasi: skorAkurasi,
    status_kelulusan: statusKelulusan,
    detail_kata: detailKata,
    ringkasan_saran: ringkasanSaran
  };
}

export type FeasibilityProfile = 'mumtaz' | 'hurried' | 'makhraj_fix';

export interface LocalEvaluationResult {
  isSilence: boolean;
  detectedSurah: string;
  overallScore: number;
  makhrajScore: number;
  tajweedScore: number;
  fluencyScore: number;
  transcribedArabic: string;
  ustadzFeedback: string;
  mistakes?: Array<{ word: string; rule: string; issue: string; tip: string }>;
  fluents?: string[];
  words: AyahWord[];
  simulatedDurationSec?: number;
  evaluationJson?: QuranEvaluationJSON;
}

/**
 * Zero-cost Feasibility Test Simulator
 */
export function simulateRecitationProfile(
  targetAyah: RecitationAyah,
  profile: FeasibilityProfile = 'mumtaz'
): LocalEvaluationResult {
  const minIdeal = targetAyah.idealDurationMinSec || 12;
  const maxIdeal = targetAyah.idealDurationMaxSec || 28;
  const targetWords = targetAyah.words.map((w) => w.arabic);

  if (profile === 'mumtaz') {
    const simulatedTranscript = targetWords.join(' ');
    return runLocalTarteelModel(
      targetAyah,
      Math.round((minIdeal + maxIdeal) / 2),
      simulatedTranscript,
      true,
      60
    );
  }

  if (profile === 'hurried') {
    // Drop the last word to simulate a skipped word
    const simulatedTranscript = targetWords.slice(0, Math.max(1, targetWords.length - 1)).join(' ');
    return runLocalTarteelModel(
      targetAyah,
      Math.max(4, Math.round(minIdeal * 0.7)),
      simulatedTranscript,
      true,
      55
    );
  }

  // Profile 'makhraj_fix': alter letters on first and third words
  const alteredWords = targetWords.map((w, idx) => {
    if (idx === 0 || idx === 2) {
      return w.replace(/[سشص]/g, 'ث').replace(/[قك]/g, 'خ').replace(/[حع]/g, 'ه');
    }
    return w;
  });
  return runLocalTarteelModel(targetAyah, minIdeal, alteredWords.join(' '), true, 55);
}

/**
 * Main Client-Side Audio & Transcript Recitation Evaluator
 * Uses strict sequential word-by-word comparison between Target Ayah and User Speech Transcript.
 */
export function runLocalTarteelModel(
  targetAyah: RecitationAyah,
  durationSec: number,
  transcript: string,
  voiceDetected: boolean = true,
  maxVoiceEnergy: number = 50,
  options: EvaluationModeOptions = {}
): LocalEvaluationResult {
  const { isIqroMode = false, allowEndWaqaf = false } = options;
  const rawTranscript = (transcript || '').trim();
  const effectiveAyah: RecitationAyah = targetAyah;
  const detectedSurah = targetAyah?.surahName || 'Surah An-Nas';

  // Silence Detection Check
  const isSilent =
    voiceDetected === false ||
    (maxVoiceEnergy < 12 && !rawTranscript) ||
    (durationSec < 1.5 && !rawTranscript);

  if (isSilent) {
    const emptyEval = evaluateQuranRecitationJSON({
      surahInfo: detectedSurah,
      ayatAsli: effectiveAyah.surahArabic,
      hasilTranskripsiGroq: '',
      targetWordsList: (effectiveAyah.words || []).map((w) => w.arabic),
      targetAyahWords: effectiveAyah.words,
      isIqroMode,
      allowEndWaqaf,
    });

    return {
      isSilence: true,
      detectedSurah,
      overallScore: 0,
      makhrajScore: 0,
      tajweedScore: 0,
      fluencyScore: 0,
      transcribedArabic: '',
      ustadzFeedback: emptyEval.ringkasan_saran,
      evaluationJson: emptyEval,
      words: (effectiveAyah.words || []).map((w, idx) => {
        const detail = emptyEval.detail_kata[idx];
        return {
          ...w,
          tajweedRuleName: isIqroMode ? (w.tajweedRuleName || detail?.hukum_tajwid) : (detail?.hukum_tajwid || w.tajweedRuleName),
          status: 'error' as const,
          tag: 'Terlewat (-)',
          title: isIqroMode ? 'Butir Bacaan Terlewat' : 'Kata Terlewat / Belum Dilafalkan',
          icon: 'volume_off',
          body: `Bacaan "${w.arabic}" belum terdengar dalam transkripsi rekaman.`,
          correctionGuide:
            detail?.penjelasan_tajwid ||
            'Langkah Membenarkan: Dekatkan mikrofon dan lantunkan bacaan ini dengan suara dan artikulasi yang jelas.',
          audioHint: isIqroMode ? 'Tekan Contoh Bacaan lalu coba rekam kembali.' : 'Dengarkan contoh Qari lalu coba rekam kembali.',
          targetMetric: 'Status: Terlewat',
        };
      }),
    };
  }

  // Perform strict word-by-word evaluation against the target ayah
  const targetWordsList = (effectiveAyah.words || []).map((w) => w.arabic);
  const evaluationJson = evaluateQuranRecitationJSON({
    surahInfo: detectedSurah,
    ayatAsli: effectiveAyah.surahArabic,
    hasilTranskripsiGroq: rawTranscript,
    targetWordsList,
    targetAyahWords: effectiveAyah.words,
    isIqroMode,
    allowEndWaqaf,
  });

  const overallScore = evaluationJson.skor_akurasi;
  const totalWords = Math.max(1, evaluationJson.detail_kata.length);
  const correctWordsCount = evaluationJson.detail_kata.filter((d) => d.status === 'benar').length;
  const wrongWordsCount = evaluationJson.detail_kata.filter((d) => d.status === 'salah').length;
  const skippedWordsCount = evaluationJson.detail_kata.filter((d) => d.status === 'terlewat').length;

  const makhrajScore = Math.max(
    0,
    Math.min(100, Math.round(((totalWords - wrongWordsCount - skippedWordsCount * 0.8) / totalWords) * 100))
  );
  const fluencyScore = Math.max(
    0,
    Math.min(100, Math.round(((totalWords - skippedWordsCount - wrongWordsCount * 0.5) / totalWords) * 100))
  );

  // Calculate Tajweed Score specifically from words that carry specific Tajwid rules
  const specialTajweedWords = evaluationJson.detail_kata.filter(
    (d) => (d.daftar_tajwid || []).length > 0
  );
  const correctSpecialTajweedWords = specialTajweedWords.filter((d) => d.status === 'benar').length;
  const rawTajweedAccuracy =
    specialTajweedWords.length > 0
      ? Math.round((correctSpecialTajweedWords / specialTajweedWords.length) * 100)
      : overallScore;
  const tajweedScore = Math.max(
    0,
    Math.min(100, Math.round((rawTajweedAccuracy * 0.65) + (makhrajScore * 0.35)))
  );

  const mistakesList: Array<{ word: string; rule: string; issue: string; tip: string }> = [];
  const fluentsList: string[] = [];

  const words: AyahWord[] = (effectiveAyah.words || []).map((w, index) => {
    const detail = evaluationJson.detail_kata[index] || {
      kata_target: w.arabic,
      kata_terbaca: '-',
      status: 'terlewat' as const,
      catatan_kesalahan: `Kata "${w.arabic}" terlewat.`,
      hukum_tajwid: w.tajweedRuleName || 'Mad / Makhraj',
      penjelasan_tajwid: w.correctionGuide || ''
    };

    const detectedRuleTitle = isIqroMode
      ? (w.tajweedRuleName || detail.hukum_tajwid || 'Makhraj & Harakat Iqro')
      : (detail.hukum_tajwid || w.tajweedRuleName || 'Kaidah Tajwid & Makhraj');
    const detectedRuleGuide = isIqroMode
      ? (w.correctionGuide || detail.penjelasan_tajwid || '')
      : (detail.penjelasan_tajwid || w.correctionGuide || '');

    if (detail.status === 'benar') {
      fluentsList.push(w.arabic);
      return {
        ...w,
        tajweedRuleName: detectedRuleTitle,
        status: 'perfect',
        tag: `Benar (${detail.kata_terbaca})`,
        title: `${detectedRuleTitle}`,
        icon: 'check_circle',
        body: isIqroMode
          ? `Butir target <strong>"${detail.kata_target}"</strong> terbaca tepat sebagai <strong>"${detail.kata_terbaca}"</strong>. Kaidah: <strong>${detectedRuleTitle}</strong>.`
          : `Kata target <strong>"${detail.kata_target}"</strong> terbaca tepat sebagai <strong>"${detail.kata_terbaca}"</strong>. Hukum Tajwid: <strong>${detectedRuleTitle}</strong>.`,
        correctionGuide: detectedRuleGuide || 'Alhamdulillah pelafalan dan harakat bacaan ini sudah tepat.',
        audioHint: w.audioHint || (isIqroMode ? 'Pelafalan sudah tepat sesuai panduan Iqro.' : 'Lafaz sudah tepat sesuai mushaf.'),
        targetMetric: isIqroMode ? `Fokus: ${detectedRuleTitle}` : `Tajwid: ${detectedRuleTitle}`
      };
    }

    if (detail.status === 'terlewat') {
      mistakesList.push({
        word: w.arabic,
        rule: detectedRuleTitle,
        issue: detail.catatan_kesalahan,
        tip: detectedRuleGuide || `Pastikan bacaan "${w.arabic}" tidak terlewat.`
      });
      return {
        ...w,
        tajweedRuleName: detectedRuleTitle,
        status: 'error',
        tag: 'Terlewat (-)',
        title: `Terlewat • ${detectedRuleTitle}`,
        icon: 'priority_high',
        body: `<strong>Terbaca:</strong> "-" (Terlewat). ${detail.catatan_kesalahan}`,
        correctionGuide: detectedRuleGuide || `Cara Membenarkan: Lafalkan "${w.arabic}" dengan jelas dan perhatikan ${detectedRuleTitle}.`,
        audioHint: w.audioHint || 'Dengarkan contoh pelafalan butir ini.',
        targetMetric: isIqroMode ? `Fokus: ${detectedRuleTitle}` : `Tajwid: ${detectedRuleTitle}`
      };
    }

    // status === 'salah'
    mistakesList.push({
      word: w.arabic,
      rule: detectedRuleTitle,
      issue: detail.catatan_kesalahan,
      tip: detectedRuleGuide || `Ucapkan "${w.arabic}" secara perlahan sesuai titik makhraj dan harakatnya.`
    });

    return {
      ...w,
      tajweedRuleName: detectedRuleTitle,
      status: 'error',
      tag: `Salah (Terbaca: ${detail.kata_terbaca})`,
      title: `Perlu Perbaikan • ${detectedRuleTitle}`,
      icon: 'priority_high',
      body: isIqroMode
        ? `<strong>Target:</strong> "${detail.kata_target}" &bull; <strong>Terbaca:</strong> "${detail.kata_terbaca}".<br/>${detail.catatan_kesalahan}`
        : `<strong>Kata Target:</strong> "${detail.kata_target}" &bull; <strong>Terbaca:</strong> "${detail.kata_terbaca}".<br/>${detail.catatan_kesalahan}`,
      correctionGuide:
        detectedRuleGuide ||
        `Cara Membenarkan: Perhatikan kaidah (${detectedRuleTitle}) dan makhraj huruf pada bacaan "${w.arabic}".`,
      audioHint: w.audioHint || (isIqroMode ? 'Ketuk butir ini untuk mendengar contoh pelafalan.' : 'Dengarkan contoh Qari dan ulangi perlahan.'),
      targetMetric: isIqroMode ? `Fokus: ${detectedRuleTitle}` : `Tajwid: ${detectedRuleTitle}`
    };
  });

  const summaryUnitLabel = isIqroMode ? 'butir' : 'kata';
  const ustadzFeedback = `${evaluationJson.ringkasan_saran}\n\nStatus Kelulusan: ${evaluationJson.status_kelulusan} (Skor Akurasi: ${evaluationJson.skor_akurasi}%, Skor Kaidah: ${tajweedScore}%, Makhraj: ${makhrajScore}% — ${correctWordsCount} benar, ${wrongWordsCount} salah, ${skippedWordsCount} terlewat dari ${totalWords} ${summaryUnitLabel}).`;

  return {
    isSilence: false,
    detectedSurah,
    overallScore,
    makhrajScore,
    tajweedScore,
    fluencyScore,
    transcribedArabic: rawTranscript,
    ustadzFeedback,
    mistakes: mistakesList,
    fluents: fluentsList,
    words,
    evaluationJson
  };
}

export interface AcousticAudioEvalPayload {
  transkripsi_berharakat?: string;
  sttAnchorText?: string;
  detail_kata?: Array<{
    kata_target: string;
    bunyi_target_latin?: string;
    bunyi_terdengar_latin?: string;
    kata_terbaca: string;
    status: 'benar' | 'salah' | 'terlewat' | string;
    catatan_kesalahan: string;
  }>;
  ringkasan_saran?: string;
}

/**
 * Merges server-side acoustic phonetic audio evaluation (which inspects actual spoken harakat,
 * tasydid, mad length, and makhraj directly from the audio waveform) with our deterministic
 * Uthmani Tajwid & Harakat verifier.
 */
export function buildAcousticEvaluationResult(
  targetAyah: RecitationAyah,
  acousticData: AcousticAudioEvalPayload,
  fallbackTranscript: string = '',
  options: EvaluationModeOptions = {}
): LocalEvaluationResult {
  const { isIqroMode = false, allowEndWaqaf = false } = options;
  const targetWords = targetAyah.words || [];
  const rawTargetWords = targetWords.map((w) => w.arabic);
  const N = Math.max(1, rawTargetWords.length);
  const detectedSurah = targetAyah.surahName || 'Surah An-Nas';

  // If the AI returned a misaligned detail_kata array (count !== rawTargetWords.length),
  // fall back to sequential left-to-right alignment using its vocalized transcript / STT anchor.
  if (
    !Array.isArray(acousticData.detail_kata) ||
    acousticData.detail_kata.length !== rawTargetWords.length
  ) {
    const anchorTranscript = (
      acousticData.transkripsi_berharakat ||
      acousticData.sttAnchorText ||
      fallbackTranscript ||
      ''
    ).trim();
    return runLocalTarteelModel(
      targetAyah,
      Math.max(2, targetAyah.idealDurationMinSec || 6),
      anchorTranscript,
      Boolean(anchorTranscript),
      anchorTranscript ? 55 : 0,
      options
    );
  }

  const detectedTajweedByIndex: DetectedTajweedRule[][] = rawTargetWords.map((wordArabic, idx) => {
    const currentVerseNum = targetWords[idx]?.ayahNumber || 1;
    const nextVerseNum = targetWords[idx + 1]?.ayahNumber || currentVerseNum;
    const prevVerseNum = idx > 0 ? targetWords[idx - 1]?.ayahNumber || currentVerseNum : -1;
    const isLineOrVerseEnd =
      idx === rawTargetWords.length - 1 ||
      (idx + 1 < targetWords.length && nextVerseNum !== currentVerseNum);
    const isEndOfVerse = isIqroMode
      ? Boolean(allowEndWaqaf && isLineOrVerseEnd)
      : isLineOrVerseEnd;
    const nextWordArabic = !isLineOrVerseEnd ? rawTargetWords[idx + 1] : undefined;
    const prevWordArabic = idx > 0 && prevVerseNum === currentVerseNum ? rawTargetWords[idx - 1] : undefined;
    return detectWordTajweedRules(wordArabic, nextWordArabic, isEndOfVerse, prevWordArabic);
  });

  const detailKata: DetailKataEvaluasi[] = [];
  let correctCount = 0;
  let wrongCount = 0;
  let skippedCount = 0;

  for (let idx = 0; idx < rawTargetWords.length; idx++) {
    const kataTarget = rawTargetWords[idx];
    const aiItem = acousticData.detail_kata?.[idx];
    const tajweedList = detectedTajweedByIndex[idx] || [];
    const hukumTajwidLabel = tajweedList.map((r) => r.name).join(' • ');
    const penjelasanTajwidLabel = tajweedList.map((r) => `${r.name}: ${r.description}`).join(' | ');

    const currentVerseNum = targetWords[idx]?.ayahNumber || 1;
    const nextVerseNum = targetWords[idx + 1]?.ayahNumber || currentVerseNum;
    const isLineOrVerseEnd =
      idx === rawTargetWords.length - 1 ||
      (idx + 1 < targetWords.length && nextVerseNum !== currentVerseNum);
    const isEndOfVerse = isIqroMode
      ? Boolean(allowEndWaqaf && isLineOrVerseEnd)
      : isLineOrVerseEnd;

    const kataTerbaca = (aiItem?.kata_terbaca || '-').trim();
    const rawStatus = (aiItem?.status || '').toLowerCase();

    if (!kataTerbaca || kataTerbaca === '-' || rawStatus === 'terlewat') {
      skippedCount++;
      detailKata.push({
        kata_target: kataTarget,
        kata_terbaca: '-',
        status: 'terlewat',
        catatan_kesalahan:
          aiItem?.catatan_kesalahan?.trim() ||
          analyzeWordMismatch(kataTarget, '-', tajweedList, isEndOfVerse),
        hukum_tajwid: hukumTajwidLabel,
        penjelasan_tajwid: penjelasanTajwidLabel,
        daftar_tajwid: tajweedList,
      });
      continue;
    }

    // Triple verification:
    // 1. Acoustic AI explicit status === 'salah', OR
    // 2. Deterministic Arabic harakat/tasydid/mad comparator flags mismatch, OR
    // 3. Blind Latin phonetic vowel transcription (bunyi_target_latin vs bunyi_terdengar_latin) flags a vowel mismatch
    const deterministicMatches = isArabicWordMatch(kataTarget, kataTerbaca, isEndOfVerse, isIqroMode);
    const phoneticMismatch = comparePhoneticVowelMismatch(
      aiItem?.bunyi_target_latin,
      aiItem?.bunyi_terdengar_latin,
      isEndOfVerse
    );
    const isActuallyCorrect = rawStatus === 'benar' && deterministicMatches && phoneticMismatch === null;

    if (isActuallyCorrect) {
      correctCount++;
      detailKata.push({
        kata_target: kataTarget,
        kata_terbaca: kataTerbaca,
        status: 'benar',
        catatan_kesalahan: '',
        hukum_tajwid: hukumTajwidLabel,
        penjelasan_tajwid: penjelasanTajwidLabel,
        daftar_tajwid: tajweedList,
      });
    } else {
      wrongCount++;
      const overriddenFromBenar = rawStatus === 'benar' && (!deterministicMatches || phoneticMismatch !== null);
      const deterministicNote =
        phoneticMismatch ||
        analyzeWordMismatch(kataTarget, kataTerbaca, tajweedList, isEndOfVerse, isIqroMode);
      const combinedNote = overriddenFromBenar
        ? deterministicNote
        : aiItem?.catatan_kesalahan && aiItem.catatan_kesalahan.trim().length > 0
        ? aiItem.catatan_kesalahan.trim()
        : deterministicNote;

      detailKata.push({
        kata_target: kataTarget,
        kata_terbaca: kataTerbaca,
        status: 'salah',
        catatan_kesalahan: combinedNote,
        hukum_tajwid: hukumTajwidLabel,
        penjelasan_tajwid: penjelasanTajwidLabel,
        daftar_tajwid: tajweedList,
      });
    }
  }

  const skorAkurasi = Math.max(0, Math.min(100, Math.round((correctCount / N) * 100)));
  const statusKelulusan: 'Lulus' | 'Perlu Perbaikan' =
    skorAkurasi >= 85 ? 'Lulus' : 'Perlu Perbaikan';

  const makhrajScore = Math.max(
    0,
    Math.min(100, Math.round(((N - wrongCount - skippedCount * 0.8) / N) * 100))
  );
  const fluencyScore = Math.max(
    0,
    Math.min(100, Math.round(((N - skippedCount - wrongCount * 0.5) / N) * 100))
  );

  const specialTajweedWords = detailKata.filter((d) => (d.daftar_tajwid || []).length > 0);
  const correctSpecialTajweedWords = specialTajweedWords.filter((d) => d.status === 'benar').length;
  const rawTajweedAccuracy =
    specialTajweedWords.length > 0
      ? Math.round((correctSpecialTajweedWords / specialTajweedWords.length) * 100)
      : skorAkurasi;
  const tajweedScore = Math.max(
    0,
    Math.min(100, Math.round(rawTajweedAccuracy * 0.65 + makhrajScore * 0.35))
  );

  const ringkasanSaran =
    acousticData.ringkasan_saran?.trim() ||
    (skorAkurasi === 100
      ? isIqroMode
        ? `Masya Allah, bacaan ${detectedSurah} sudah sangat tepat baik dari segi makhraj huruf maupun harakatnya.`
        : `Masya Allah, bacaan ${detectedSurah} sudah sangat tepat baik dari segi makhraj, harakat, maupun kaidah tajwid.`
      : isIqroMode
      ? `Bacaan ${detectedSurah} memperoleh skor ${skorAkurasi}%. Mohon perhatikan kembali ketepatan huruf, panjang-pendek, dan harakat pada butir yang ditandai merah.`
      : `Bacaan ${detectedSurah} memperoleh skor ${skorAkurasi}%. Mohon perhatikan kembali ketepatan harakat (fathah, kasrah, dhammah, tasydid) dan makhraj pada kata yang ditandai merah.`);

  const evaluationJson: QuranEvaluationJSON = {
    skor_akurasi: skorAkurasi,
    status_kelulusan: statusKelulusan,
    detail_kata: detailKata,
    ringkasan_saran: ringkasanSaran,
  };

  const mistakesList: Array<{ word: string; rule: string; issue: string; tip: string }> = [];
  const fluentsList: string[] = [];

  const words: AyahWord[] = targetWords.map((w, index) => {
    const detail = detailKata[index] || {
      kata_target: w.arabic,
      kata_terbaca: '-',
      status: 'terlewat' as const,
      catatan_kesalahan: `Kata "${w.arabic}" terlewat.`,
      hukum_tajwid: w.tajweedRuleName || 'Mad / Makhraj',
      penjelasan_tajwid: w.correctionGuide || '',
    };

    const detectedRuleTitle = isIqroMode
      ? (w.tajweedRuleName || detail.hukum_tajwid || 'Makhraj & Harakat Iqro')
      : (detail.hukum_tajwid || w.tajweedRuleName || 'Kaidah Tajwid & Harakat');
    const detectedRuleGuide = isIqroMode
      ? (w.correctionGuide || detail.penjelasan_tajwid || '')
      : (detail.penjelasan_tajwid || w.correctionGuide || '');

    if (detail.status === 'benar') {
      fluentsList.push(w.arabic);
      return {
        ...w,
        tajweedRuleName: detectedRuleTitle,
        status: 'perfect',
        tag: `Benar (${detail.kata_terbaca})`,
        title: detectedRuleTitle,
        icon: 'check_circle',
        body: isIqroMode
          ? `Butir target <strong>"${detail.kata_target}"</strong> terbaca tepat sebagai <strong>"${detail.kata_terbaca}"</strong>. Kaidah: <strong>${detectedRuleTitle}</strong>.`
          : `Kata target <strong>"${detail.kata_target}"</strong> terbaca tepat sebagai <strong>"${detail.kata_terbaca}"</strong>. Hukum Tajwid: <strong>${detectedRuleTitle}</strong>.`,
        correctionGuide:
          detectedRuleGuide || 'Alhamdulillah pelafalan harakat, makhraj, dan kaidah bacaan ini sudah tepat.',
        audioHint: w.audioHint || (isIqroMode ? 'Pelafalan sudah tepat sesuai panduan Iqro.' : 'Lafaz sudah tepat sesuai mushaf.'),
        targetMetric: isIqroMode ? `Fokus: ${detectedRuleTitle}` : `Tajwid: ${detectedRuleTitle}`,
      };
    }

    if (detail.status === 'terlewat') {
      mistakesList.push({
        word: w.arabic,
        rule: detectedRuleTitle,
        issue: detail.catatan_kesalahan,
        tip: detectedRuleGuide || `Pastikan bacaan "${w.arabic}" tidak terlewat.`,
      });
      return {
        ...w,
        tajweedRuleName: detectedRuleTitle,
        status: 'error',
        tag: 'Terlewat (-)',
        title: `Terlewat • ${detectedRuleTitle}`,
        icon: 'priority_high',
        body: `<strong>Terbaca:</strong> "-" (Terlewat). ${detail.catatan_kesalahan}`,
        correctionGuide:
          detectedRuleGuide ||
          `Cara Membenarkan: Lafalkan "${w.arabic}" dengan jelas dan perhatikan ${detectedRuleTitle}.`,
        audioHint: w.audioHint || 'Dengarkan contoh pelafalan butir ini.',
        targetMetric: isIqroMode ? `Fokus: ${detectedRuleTitle}` : `Tajwid: ${detectedRuleTitle}`,
      };
    }

    mistakesList.push({
      word: w.arabic,
      rule: detectedRuleTitle,
      issue: detail.catatan_kesalahan,
      tip:
        detectedRuleGuide ||
        `Ucapkan "${w.arabic}" secara perlahan sesuai harakat dan titik makhrajnya.`,
    });

    return {
      ...w,
      tajweedRuleName: detectedRuleTitle,
      status: 'error',
      tag: `Salah (Terbaca: ${detail.kata_terbaca})`,
      title: `Perlu Perbaikan • ${detectedRuleTitle}`,
      icon: 'priority_high',
      body: isIqroMode
        ? `<strong>Target:</strong> "${detail.kata_target}" &bull; <strong>Terbaca:</strong> "${detail.kata_terbaca}".<br/>${detail.catatan_kesalahan}`
        : `<strong>Kata Target:</strong> "${detail.kata_target}" &bull; <strong>Terbaca:</strong> "${detail.kata_terbaca}".<br/>${detail.catatan_kesalahan}`,
      correctionGuide:
        detectedRuleGuide ||
        `Cara Membenarkan: Perhatikan ketepatan harakat dan kaidah (${detectedRuleTitle}) pada bacaan "${w.arabic}".`,
      audioHint: w.audioHint || (isIqroMode ? 'Ketuk butir ini untuk mendengar contoh pelafalan.' : 'Dengarkan contoh Qari dan ulangi perlahan.'),
      targetMetric: isIqroMode ? `Fokus: ${detectedRuleTitle}` : `Tajwid: ${detectedRuleTitle}`,
    };
  });

  const transcribedArabic =
    acousticData.transkripsi_berharakat?.trim() ||
    detailKata
      .map((d) => (d.kata_terbaca !== '-' ? d.kata_terbaca : ''))
      .filter(Boolean)
      .join(' ') ||
    fallbackTranscript;

  const summaryUnitLabel = isIqroMode ? 'butir' : 'kata';
  const ustadzFeedback = `${evaluationJson.ringkasan_saran}\n\nStatus Kelulusan: ${evaluationJson.status_kelulusan} (Skor Akurasi: ${evaluationJson.skor_akurasi}%, Skor Kaidah: ${tajweedScore}%, Makhraj & Harakat: ${makhrajScore}% — ${correctCount} benar, ${wrongCount} salah, ${skippedCount} terlewat dari ${N} ${summaryUnitLabel}).`;

  return {
    isSilence: false,
    detectedSurah,
    overallScore: skorAkurasi,
    makhrajScore,
    tajweedScore,
    fluencyScore,
    transcribedArabic,
    ustadzFeedback,
    mistakes: mistakesList,
    fluents: fluentsList,
    words,
    evaluationJson,
  };
}

