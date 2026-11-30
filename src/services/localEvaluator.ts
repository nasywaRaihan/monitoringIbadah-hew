import { RECITATION_AYAHS, RecitationAyah, AyahWord } from '../data/recitationVerses';

export interface DetectedTajweedRule {
  name: string;
  category: 'Ghunnah' | 'Nun Sukun & Tanwin' | 'Mim Sukun' | 'Qalqalah' | 'Alif Lam' | 'Mad' | 'Tafkhim & Tarqiq';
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
const QAMARIYAH_LETTERS = new Set(['ا', 'أ', 'إ', 'آ', 'ب', 'ج', 'ح', 'خ', 'ع', 'غ', 'ف', 'ق', 'ك', 'م', 'و', 'ه', 'ي']);

function getFirstBaseArabicLetter(word?: string): string {
  if (!word) return '';
  const stripped = word.replace(/[\u064B-\u065F\u0670\u06D6-\u06ED\u0640\s]/g, '');
  // If starts with Alif Wasl + Lam (ال), return first letter, or for nun sukun across word return actual first pronounced letter
  if (stripped.startsWith('ال') && stripped.length >= 3) {
    return stripped[1];
  }
  return stripped[0] || '';
}

function getLastBaseArabicLetter(word?: string): string {
  if (!word) return '';
  const stripped = word.replace(/[\u064B-\u065F\u0670\u06D6-\u06ED\u0640\s]/g, '');
  return stripped[stripped.length - 1] || '';
}

/**
 * Automatically detects Quranic Tajwid rules present in an Arabic word (and across word boundary to nextWord).
 */
export function detectWordTajweedRules(
  wordArabic: string,
  nextWordArabic?: string,
  isEndOfVerse: boolean = false
): DetectedTajweedRule[] {
  if (!wordArabic) return [];
  const rules: DetectedTajweedRule[] = [];
  const addRule = (rule: DetectedTajweedRule) => {
    if (!rules.some((r) => r.name === rule.name)) {
      rules.push(rule);
    }
  };

  // 1. Ghunnah Musyaddadah (نّ atau مّ)
  if (/ن[\u064B-\u0650]*\u0651|\u0651[\u064B-\u0650]*ن/.test(wordArabic) || /نّ/.test(wordArabic)) {
    addRule({
      name: 'Ghunnah Musyaddadah (نّ)',
      category: 'Ghunnah',
      description: 'Tahan dengung (ghunnah) pada huruf Nun bertasydid selama 2 harakat di pangkal hidung.',
      colorClass: 'bg-pink-100 text-pink-900 border-pink-300'
    });
  }
  if (/م[\u064B-\u0650]*\u0651/.test(wordArabic) || /مّ/.test(wordArabic)) {
    addRule({
      name: 'Ghunnah Musyaddadah (مّ)',
      category: 'Ghunnah',
      description: 'Tahan dengung (ghunnah) pada huruf Mim bertasydid selama 2 harakat dengan merapatkan bibir.',
      colorClass: 'bg-pink-100 text-pink-900 border-pink-300'
    });
  }

  // 2. Alif Lam Syamsiyah & Alif Lam Qamariyah
  const alMatch = wordArabic.match(/(?:^|[وفبلك][\u064B-\u0650]*)[\u0627\u0671]ل([\u0652]?)\s*([^\u064B-\u065F\u0670])([\u064B-\u065F]*)/);
  if (alMatch) {
    const lamSukun = alMatch[1];
    const afterLamLetter = alMatch[2];
    const afterLamDiacritics = alMatch[3] || '';
    if (
      SYAMSIYAH_LETTERS.has(afterLamLetter) &&
      (afterLamDiacritics.includes('\u0651') || !lamSukun)
    ) {
      addRule({
        name: `Alif Lam Syamsiyah (${afterLamLetter})`,
        category: 'Alif Lam',
        description: `Leburkan bunyi Lam langsung ke huruf Syamsiyah "${afterLamLetter}" (Idgham Syamsi).`,
        colorClass: 'bg-amber-100 text-amber-900 border-amber-300'
      });
    } else if (QAMARIYAH_LETTERS.has(afterLamLetter) || lamSukun === '\u0652') {
      addRule({
        name: `Alif Lam Qamariyah (${afterLamLetter})`,
        category: 'Alif Lam',
        description: `Lafalkan huruf Lam Sukun (لْ) secara jelas dan tegas sebelum huruf "${afterLamLetter}" (Idzhar Qamari).`,
        colorClass: 'bg-sky-100 text-sky-900 border-sky-300'
      });
    }
  }

  // 3. Hukum Nun Sukun & Tanwin (internal or across word boundary when not stopping at end of verse)
  // 3a. Internal Nun Sukun (نْ or bare ن before consonant inside word)
  const cleanChars = Array.from(wordArabic);
  for (let i = 0; i < cleanChars.length - 1; i++) {
    if (cleanChars[i] === 'ن') {
      const next1 = cleanChars[i + 1];
      const next2 = cleanChars[i + 2] || '';
      // Iqlab small meem mark (\u06E2 or \u06ED)
      if (next1 === '\u06E2' || next1 === '\u06ED' || (next1 === '\u0652' && next2 === 'ب') || next1 === 'ب') {
        addRule({
          name: 'Iqlab (نْ → ب)',
          category: 'Nun Sukun & Tanwin',
          description: 'Ubah bunyi Nun Sukun menjadi Mim samar disertai dengung 2 harakat saat bertemu huruf Ba.',
          colorClass: 'bg-purple-100 text-purple-900 border-purple-300'
        });
      } else if (next1 === '\u0652' && IKHFA_LETTERS.has(next2)) {
        addRule({
          name: `Ikhfa' Haqiqi (نْ → ${next2})`,
          category: 'Nun Sukun & Tanwin',
          description: `Samarkan bunyi Nun Sukun disertai dengung 2 harakat menuju makhraj huruf "${next2}".`,
          colorClass: 'bg-emerald-100 text-emerald-900 border-emerald-300'
        });
      } else if (!/[\u064B-\u0651\u0670]/.test(next1) && IKHFA_LETTERS.has(next1)) {
        addRule({
          name: `Ikhfa' Haqiqi (نْ → ${next1})`,
          category: 'Nun Sukun & Tanwin',
          description: `Samarkan bunyi Nun Sukun disertai dengung 2 harakat menuju makhraj huruf "${next1}".`,
          colorClass: 'bg-emerald-100 text-emerald-900 border-emerald-300'
        });
      } else if (next1 === '\u0652' && IDZHAR_HALQI_LETTERS.has(next2)) {
        addRule({
          name: `Idzhar Halqi (نْ → ${next2})`,
          category: 'Nun Sukun & Tanwin',
          description: `Lafalkan Nun Sukun dengan jelas tanpa dengung karena bertemu huruf halqi "${next2}".`,
          colorClass: 'bg-teal-100 text-teal-900 border-teal-300'
        });
      }
    }
  }

  // 3b. Across word boundary: word ends with Nun Sukun (نْ or bare ن) or Tanwin (ً ٍ ٌ \u064B \u064C \u064D)
  const hasTrailingTanwin = /[\u064B\u064C\u064D\u08F0-\u08F2][\u0627\u0649]?$/.test(wordArabic);
  const hasTrailingNunSukun = /ن\u0652?$/.test(wordArabic) && !/ن[\u064E\u064F\u0650\u0651]$/.test(wordArabic);
  const hasTrailingIqlabMark = /[\u06E2\u06ED]$/.test(wordArabic);

  if (!isEndOfVerse && nextWordArabic && (hasTrailingTanwin || hasTrailingNunSukun || hasTrailingIqlabMark)) {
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
        description: `Leburkan bunyi ${sourceLabel} ke huruf "${nextFirstLetter}" disertai dengung 2 harakat.`,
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

  // 4. Hukum Mim Sukun (مْ)
  const hasTrailingMimSukun = /م\u0652?$/.test(wordArabic) && !/م[\u064E\u064F\u0650\u0651]$/.test(wordArabic);
  if (!isEndOfVerse && nextWordArabic && hasTrailingMimSukun) {
    const nextFirst = getFirstBaseArabicLetter(nextWordArabic);
    if (nextFirst === 'ب') {
      addRule({
        name: "Ikhfa' Syafawi (مْ → ب)",
        category: 'Mim Sukun',
        description: 'Samarkan Mim Sukun dengan dengung 2 harakat di bibir saat bertemu huruf Ba.',
        colorClass: 'bg-fuchsia-100 text-fuchsia-900 border-fuchsia-300'
      });
    } else if (nextFirst === 'م') {
      addRule({
        name: 'Idgham Mimi (مْ → م)',
        category: 'Mim Sukun',
        description: 'Leburkan Mim Sukun ke huruf Mim berikutnya disertai dengung 2 harakat.',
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

  // 5. Qalqalah (Sugra & Kubra on قطبجد)
  // 5a. Qalqalah Sugra: any قطبجد with sukun \u0652 inside word
  for (let i = 0; i < cleanChars.length; i++) {
    const ch = cleanChars[i];
    if (QALQALAH_LETTERS.has(ch) && cleanChars[i + 1] === '\u0652') {
      const isAtVeryEnd = i >= cleanChars.length - 2;
      if (!isAtVeryEnd || !isEndOfVerse) {
        addRule({
          name: `Qalqalah Sugra (${ch}ْ)`,
          category: 'Qalqalah',
          description: `Pantulkan bunyi huruf Qalqalah "${ch}" secara ringan di tengah bacaan.`,
          colorClass: 'bg-orange-100 text-orange-900 border-orange-300'
        });
      }
    }
  }
  // 5b. Qalqalah Kubra: word is at end of verse (waqaf) and ends with one of قطبجد
  if (isEndOfVerse) {
    const lastBase = getLastBaseArabicLetter(wordArabic);
    if (QALQALAH_LETTERS.has(lastBase)) {
      addRule({
        name: `Qalqalah Kubra (${lastBase})`,
        category: 'Qalqalah',
        description: `Pantulkan huruf Qalqalah "${lastBase}" dengan pantulan kuat dan jelas saat waqaf di akhir ayat.`,
        colorClass: 'bg-orange-100 text-orange-900 border-orange-300'
      });
    }
  }

  // 6. Hukum Mad (Panjang Pendek)
  // 6a. Mad Wajib Muttashil / Mad Jaiz Munfashil / Mad Lazim (marked with maddah wave \u0653)
  if (/\u0653/.test(wordArabic)) {
    const nextFirst = getFirstBaseArabicLetter(nextWordArabic);
    const hasInternalHamzahAfterMad = /\u0653.*[ءأإؤئ]/.test(wordArabic);
    if (hasInternalHamzahAfterMad) {
      addRule({
        name: 'Mad Wajib Muttashil (4-5 Harakat)',
        category: 'Mad',
        description: 'Panjangkan bacaan mad selama 4 hingga 5 harakat karena bertemu Hamzah dalam satu kata.',
        colorClass: 'bg-violet-100 text-violet-900 border-violet-300'
      });
    } else if (nextFirst === 'أ' || nextFirst === 'إ' || nextFirst === 'آ' || nextFirst === 'ء' || nextFirst === 'ا') {
      addRule({
        name: 'Mad Jaiz Munfashil (4-5 Harakat)',
        category: 'Mad',
        description: 'Panjangkan bacaan mad 4–5 harakat karena bertemu Hamzah di awal kata berikutnya.',
        colorClass: 'bg-violet-100 text-violet-900 border-violet-300'
      });
    } else {
      addRule({
        name: 'Mad Far’i (4-6 Harakat)',
        category: 'Mad',
        description: 'Panjangkan bacaan mad bertanda gelombang sesuai kadar 4–6 harakat secara konsisten.',
        colorClass: 'bg-violet-100 text-violet-900 border-violet-300'
      });
    }
  }

  // 6b. Mad 'Aridh Lissukun at end of verse (long vowel ا/و/ي/\u0670 right before final consonant on waqaf)
  const strippedDiacriticsKeepDagger = wordArabic.replace(/[\u064B-\u065F\u06D6-\u06ED]/g, '');
  if (
    isEndOfVerse &&
    strippedDiacriticsKeepDagger.length >= 3 &&
    /[اوي\u0670]/.test(strippedDiacriticsKeepDagger[strippedDiacriticsKeepDagger.length - 2])
  ) {
    addRule({
      name: "Mad 'Aridh Lissukun (2/4/6 Harakat)",
      category: 'Mad',
      description: 'Panjangkan huruf mad sebelum huruf terakhir selama 2, 4, atau 6 harakat secara konsisten saat berhenti (waqaf) di akhir ayat.',
      colorClass: 'bg-blue-100 text-blue-900 border-blue-300'
    });
  } else if (
    /\u064E[\u0627\u0649]|\u0670|\u064Fو(?!\u0651)|\u0650ي(?!\u0651)|آ/.test(wordArabic)
  ) {
    // 6c. Mad Thabi'i (2 Harakat)
    addRule({
      name: "Mad Thabi'i (2 Harakat)",
      category: 'Mad',
      description: 'Panjangkan bacaan mad asli selama tepat 2 harakat (1 alif), jangan terlalu pendek atau berlebihan.',
      colorClass: 'bg-emerald-50 text-emerald-900 border-emerald-200'
    });
  }

  // 7. Lafaz Jalalah (اللَّه)
  if (/اللَّه|ٱللَّه/.test(wordArabic)) {
    addRule({
      name: 'Hukum Lafaz Jalalah (اللَّه)',
      category: 'Tafkhim & Tarqiq',
      description: 'Lafalkan Lam pada lafaz Allah secara Tafkhim (tebal) setelah fathah/dhammah, atau Tarqiq (tipis) setelah kasrah.',
      colorClass: 'bg-amber-50 text-amber-900 border-amber-200'
    });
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
      // Convert Uthmani superscribed/dagger alif (ـٰ) into standard alif where standard Imla'i writes it, or strip light tashkeel
      .replace(/\u0670/g, 'ا')
      // Remove Arabic diacritics / tashkeel / harakat / Quranic pause marks
      .replace(/[\u064B-\u065F\u06D6-\u06ED\u08F0-\u08FF]/g, '')
      // Unify all forms of Alif & Hamzah on Alif (أ إ آ ٱ ٲ ٳ) -> ا
      .replace(/[أإآٱٲٳ]/g, 'ا')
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
 * Further normalizes skeleton consonants (rasm) by collapsing duplicate consecutive Alifs
 * that arise when converting Uthmani dagger alif (e.g. الرَّحْمَٰنِ -> الرحمان vs الرحمن).
 */
export function normalizeArabicSkeleton(word: string): string {
  const base = normalizeArabic(word).replace(/\s+/g, '');
  if (!base) return '';
  return base
    .replace(/ا+/g, 'ا')
    .replace(/^ال/, 'ال')
    // Handle common Uthmani vs Imla'i alif differences (e.g. رحمان <-> رحمن, سموت <-> سماوات, اله <-> الاه)
    .replace(/ا/g, '');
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

/**
 * Checks whether a target word and a transcribed word are the same word
 * under Rule 2 (ignoring light harakat and Hamzah/Alif/Uthmani orthographic style differences).
 */
export function isArabicWordMatch(targetWord: string, spokenWord: string): boolean {
  const normTarget = normalizeArabic(targetWord).replace(/\s+/g, '');
  const normSpoken = normalizeArabic(spokenWord).replace(/\s+/g, '');
  if (!normTarget || !normSpoken) return false;
  if (normTarget === normSpoken) return true;

  // Check if difference is purely Uthmani medial Alif (dagger alif vs Imla'i alif) while all other consonants match in exact order
  const skelTarget = normalizeArabicSkeleton(targetWord);
  const skelSpoken = normalizeArabicSkeleton(spokenWord);
  if (skelTarget.length >= 2 && skelTarget === skelSpoken) {
    return true;
  }

  return false;
}

/**
 * Generates a polite, specific Indonesian explanation of the difference between kata_target and kata_terbaca
 * including specific Tajwid rule feedback when applicable.
 */
export function analyzeWordMismatch(
  kataTarget: string,
  kataTerbaca: string,
  tajweedRules: DetectedTajweedRule[] = []
): string {
  const tajweedSuffix =
    tajweedRules.length > 0
      ? ` Perhatikan juga hukum tajwid ${tajweedRules.map((r) => r.name).join(' & ')} (${tajweedRules[0].description})`
      : '';

  if (!kataTerbaca || kataTerbaca === '-') {
    return `Kata "${kataTarget}" terlewat (tidak terdengar dalam transkripsi). Mohon dilafalkan secara utuh dan tartil.${tajweedSuffix}`;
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
export function evaluateQuranRecitationJSON(params: {
  surahInfo: string;
  ayatAsli: string;
  hasilTranskripsiGroq: string;
  targetWordsList?: string[];
  targetAyahWords?: AyahWord[];
}): QuranEvaluationJSON {
  const { surahInfo, ayatAsli, hasilTranskripsiGroq, targetWordsList, targetAyahWords } = params;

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
    const nextWordArabic = rawTargetWords[idx + 1];
    const currentVerseNum = targetAyahWords?.[idx]?.ayahNumber || 1;
    const nextVerseNum = targetAyahWords?.[idx + 1]?.ayahNumber || currentVerseNum;
    const isEndOfVerse =
      idx === rawTargetWords.length - 1 ||
      (targetAyahWords && idx + 1 < targetAyahWords.length && nextVerseNum !== currentVerseNum);
    return detectWordTajweedRules(wordArabic, nextWordArabic, Boolean(isEndOfVerse));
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
      ringkasan_saran: `Belum ada bacaan ${surahInfo} yang terdengar pada transkripsi. Mohon dekatkan mikrofon dan lafalkan ayat dengan suara jelas serta tartil.`
    };
  }

  // Pre-process spoken tokens:
  // 1) Strip optional leading Isti'adzah (أعوذ بالله من الشيطان الرجيم) if target doesn't start with أعوذ
  // 2) Strip optional leading Basmalah (بسم الله الرحمن الرحيم) if target doesn't start with بسم
  const cleanedSpokenTokens = [...rawSpokenTokens];
  const firstTargetSkel = normalizeArabicSkeleton(rawTargetWords[0]);

  const istiadzahSkeletons = ['اعوذ', 'بالله', 'من', 'الشيطان', 'الرجيم'].map((w) =>
    normalizeArabicSkeleton(w)
  );
  if (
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

  // Merge standalone single-letter proclitics (e.g. "و" + "الناس" -> "والناس", "ب" + "رب" -> "برب")
  // that mobile Web Speech API often splits into two tokens
  const spokenWords: string[] = [];
  for (let i = 0; i < cleanedSpokenTokens.length; i++) {
    const tok = cleanedSpokenTokens[i];
    const normTok = normalizeArabic(tok).replace(/\s+/g, '');
    if (
      (normTok === 'و' || normTok === 'ف' || normTok === 'ب' || normTok === 'ل' || normTok === 'ك') &&
      i + 1 < cleanedSpokenTokens.length
    ) {
      spokenWords.push(tok + cleanedSpokenTokens[i + 1]);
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

    if (!alignedSpoken) {
      skippedCount++;
      detailKata.push({
        kata_target: kataTarget,
        kata_terbaca: '-',
        status: 'terlewat',
        catatan_kesalahan: analyzeWordMismatch(kataTarget, '-', tajweedList),
        hukum_tajwid: hukumTajwidLabel,
        penjelasan_tajwid: penjelasanTajwidLabel,
        daftar_tajwid: tajweedList
      });
    } else if (isArabicWordMatch(kataTarget, alignedSpoken)) {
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
        catatan_kesalahan: analyzeWordMismatch(kataTarget, alignedSpoken, tajweedList),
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
      ? ` Kaidah tajwid utama pada surah ini meliputi ${distinctTajweedNames.join(', ')}.`
      : '';

  // Build concise, polite Indonesian summary advice (ringkasan_saran)
  let ringkasanSaran = '';
  if (skorAkurasi === 100) {
    ringkasanSaran = `Masya Allah, bacaan ${surahInfo} sudah sangat tepat dan seluruh kata (${N}/${N}) terlafalkan dengan benar.${tajweedSummaryNote} Pertahankan ketepatan makharijul huruf, dengung ghunnah, konsistensi mad, dan kelancaran tartil Anda.`;
  } else if (statusKelulusan === 'Lulus') {
    const errorExamples = detailKata
      .filter((d) => d.status !== 'benar')
      .slice(0, 2)
      .map((d) => `"${d.kata_target}" (${d.hukum_tajwid || 'Makhraj'})`)
      .join(' dan ');
    ringkasanSaran = `Alhamdulillah bacaan ${surahInfo} telah memenuhi standar kelulusan (${skorAkurasi}%). Namun mohon perhatikan kembali pelafalan dan kaidah tajwid pada kata ${errorExamples} agar makhraj serta hukum tajwidnya semakin sempurna.`;
  } else {
    const issuesSummary: string[] = [];
    if (wrongCount > 0) {
      const wrongList = detailKata
        .filter((d) => d.status === 'salah')
        .slice(0, 3)
        .map((d) => `"${d.kata_target}" [terbaca "${d.kata_terbaca}" — ${d.hukum_tajwid || 'Makhraj'}]`)
        .join(', ');
      issuesSummary.push(`${wrongCount} kata perlu perbaikan tajwid/makhraj (${wrongList})`);
    }
    if (skippedCount > 0) {
      const skippedList = detailKata
        .filter((d) => d.status === 'terlewat')
        .slice(0, 3)
        .map((d) => `"${d.kata_target}"`)
        .join(', ');
      issuesSummary.push(`${skippedCount} kata terlewat (${skippedList})`);
    }
    if (extraSpokenWords.length > 0) {
      issuesSummary.push(`terdapat ${extraSpokenWords.length} kelebihan kata di luar teks ayat`);
    }
    ringkasanSaran = `Bacaan ${surahInfo} memerlukan perbaikan (${skorAkurasi}%): ditemukan ${issuesSummary.join(' serta ')}.${tajweedSummaryNote} Disarankan menyimak panduan audio Qari dan melatih kembali hukum tajwid pada kata yang ditandai secara perlahan (tahqiq).`;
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
  maxVoiceEnergy: number = 50
): LocalEvaluationResult {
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
      targetAyahWords: effectiveAyah.words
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
          tajweedRuleName: detail?.hukum_tajwid || w.tajweedRuleName,
          status: 'error' as const,
          tag: 'Terlewat (-)',
          title: 'Kata Terlewat / Belum Dilafalkan',
          icon: 'volume_off',
          body: `Kata "${w.arabic}" belum terdengar dalam transkripsi rekaman.`,
          correctionGuide:
            detail?.penjelasan_tajwid ||
            'Langkah Membenarkan: Dekatkan mikrofon dan lantunkan kata ini dengan tartil dan artikulasi yang jelas.',
          audioHint: 'Dengarkan contoh Qari lalu coba rekam kembali.',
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
    targetAyahWords: effectiveAyah.words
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

    const detectedRuleTitle = detail.hukum_tajwid || w.tajweedRuleName || 'Kaidah Tajwid & Makhraj';
    const detectedRuleGuide = detail.penjelasan_tajwid || w.correctionGuide || '';

    if (detail.status === 'benar') {
      fluentsList.push(w.arabic);
      return {
        ...w,
        tajweedRuleName: detectedRuleTitle,
        status: 'perfect',
        tag: `Benar (${detail.kata_terbaca})`,
        title: `${detectedRuleTitle}`,
        icon: 'check_circle',
        body: `Kata target <strong>"${detail.kata_target}"</strong> terbaca tepat sebagai <strong>"${detail.kata_terbaca}"</strong>. Hukum Tajwid: <strong>${detectedRuleTitle}</strong>.`,
        correctionGuide: detectedRuleGuide || 'Alhamdulillah pelafalan kata dan hukum tajwid ini sudah tepat.',
        audioHint: w.audioHint || 'Lafaz sudah tepat sesuai mushaf.',
        targetMetric: `Tajwid: ${detectedRuleTitle}`
      };
    }

    if (detail.status === 'terlewat') {
      mistakesList.push({
        word: w.arabic,
        rule: detectedRuleTitle,
        issue: detail.catatan_kesalahan,
        tip: detectedRuleGuide || `Pastikan kata "${w.arabic}" tidak terlewat saat membaca ayat.`
      });
      return {
        ...w,
        tajweedRuleName: detectedRuleTitle,
        status: 'error',
        tag: 'Terlewat (-)',
        title: `Terlewat • ${detectedRuleTitle}`,
        icon: 'priority_high',
        body: `<strong>Terbaca:</strong> "-" (Terlewat). ${detail.catatan_kesalahan}`,
        correctionGuide: detectedRuleGuide || `Cara Membenarkan: Lafalkan kata "${w.arabic}" dengan jelas dan perhatikan hukum tajwid ${detectedRuleTitle}.`,
        audioHint: w.audioHint || 'Dengarkan contoh pelafalan kata ini.',
        targetMetric: `Tajwid: ${detectedRuleTitle}`
      };
    }

    // status === 'salah'
    mistakesList.push({
      word: w.arabic,
      rule: detectedRuleTitle,
      issue: detail.catatan_kesalahan,
      tip: detectedRuleGuide || `Ucapkan "${w.arabic}" secara perlahan sesuai titik makhraj dan kaidah tajwidnya.`
    });

    return {
      ...w,
      tajweedRuleName: detectedRuleTitle,
      status: 'error',
      tag: `Salah (Terbaca: ${detail.kata_terbaca})`,
      title: `Perlu Perbaikan • ${detectedRuleTitle}`,
      icon: 'priority_high',
      body: `<strong>Kata Target:</strong> "${detail.kata_target}" &bull; <strong>Terbaca:</strong> "${detail.kata_terbaca}".<br/>${detail.catatan_kesalahan}`,
      correctionGuide:
        detectedRuleGuide ||
        `Cara Membenarkan: Perhatikan hukum tajwid (${detectedRuleTitle}) dan makhraj huruf pada lafaz "${w.arabic}".`,
      audioHint: w.audioHint || 'Dengarkan contoh Qari dan ulangi perlahan.',
      targetMetric: `Tajwid: ${detectedRuleTitle}`
    };
  });

  const ustadzFeedback = `${evaluationJson.ringkasan_saran}\n\nStatus Kelulusan: ${evaluationJson.status_kelulusan} (Skor Akurasi: ${evaluationJson.skor_akurasi}%, Skor Tajwid: ${tajweedScore}%, Makhraj: ${makhrajScore}% — ${correctWordsCount} benar, ${wrongWordsCount} salah, ${skippedWordsCount} terlewat dari ${totalWords} kata).`;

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
