import { RECITATION_AYAHS, RecitationAyah, AyahWord, SurahAyahItem } from '../data/recitationVerses';
import { ALL_QURAN_SURAHS, SurahCatalogItem } from '../data/surahCatalog';

interface RawQuranAyah {
  n: number;
  ar: string;
  tr: string;
}

interface RawQuranSurah {
  n: number;
  id: string;
  name: string;
  ar: string;
  type: 'Makkiyah' | 'Madaniyah';
  ayahCount: number;
  wordCount: number;
  ayahs: RawQuranAyah[];
}

const STANDALONE_WAQAF_REGEX = /^[\u06D6-\u06ED\u06DD\u06DE\u06E9]+$/;
const BISMILLAH_PREFIX_REGEX =
  /^\s*بِسْمِ\s+ٱللَّهِ\s+ٱلرَّحْمَٰنِ\s+ٱلرَّحِيمِ\s*/u;

const surahMemoryCache = new Map<string, RecitationAyah>();
let rawQuranDatasetPromise: Promise<RawQuranSurah[]> | null = null;

// Pre-populate cache with bundled surahs (indexed by both id and surahNumber key)
for (const bundled of RECITATION_AYAHS) {
  surahMemoryCache.set(bundled.id, bundled);
  surahMemoryCache.set(`num:${bundled.surahNumber}`, bundled);
}

async function fetchRawQuranDataset(): Promise<RawQuranSurah[]> {
  if (!rawQuranDatasetPromise) {
    rawQuranDatasetPromise = fetch('/data/quran-114.json')
      .then((res) => {
        if (!res.ok) {
          throw new Error(`HTTP ${res.status} loading quran-114.json`);
        }
        return res.json() as Promise<RawQuranSurah[]>;
      })
      .catch((err) => {
        rawQuranDatasetPromise = null;
        throw err;
      });
  }
  return rawQuranDatasetPromise;
}

function buildRecitationAyahFromRaw(
  raw: RawQuranSurah,
  catalogItem?: SurahCatalogItem
): RecitationAyah {
  const words: AyahWord[] = [];
  const ayahItems: SurahAyahItem[] = [];
  let globalWordIdx = 1;

  for (const ayah of raw.ayahs) {
    let arabicText = (ayah.ar || '').trim();
    if (raw.n !== 1 && raw.n !== 9 && ayah.n === 1) {
      arabicText = arabicText.replace(BISMILLAH_PREFIX_REGEX, '').trim();
    }

    const tokens = arabicText
      .split(/\s+/)
      .map((t) => t.trim())
      .filter((t) => t.length > 0 && !STANDALONE_WAQAF_REGEX.test(t));

    const wordStartIndex = words.length;
    for (const token of tokens) {
      words.push({
        id: `w${raw.n}-${globalWordIdx++}`,
        arabic: token,
        ayahNumber: ayah.n,
        status: 'perfect',
        tag: `Ayat ${ayah.n}`,
        title: `Ayat ${ayah.n}`,
        icon: 'check_circle',
        body: `Lafaz "${token}" pada Surah ${raw.name} ayat ${ayah.n}.`,
        correctionGuide: 'Bacalah sesuai makhraj dan panjang pendek harakat.',
        audioHint: 'Tartil',
        targetMetric: 'Tartil'
      });
    }

    ayahItems.push({
      numberInSurah: ayah.n,
      arabic: arabicText,
      translation: (ayah.tr || '').trim(),
      wordStartIndex,
      wordCount: tokens.length
    });
  }

  const totalAyahs = raw.ayahCount || ayahItems.length;
  const displayName = catalogItem?.surahName || raw.name;
  const fullName = displayName.startsWith('Surah ') ? displayName : `Surah ${displayName}`;

  return {
    id: catalogItem?.id || raw.id,
    surahNumber: raw.n,
    ayahNumber: totalAyahs,
    surahName: fullName,
    surahArabic: catalogItem?.surahArabic || raw.ar,
    sheikhAudioUrl: `https://cdn.islamic.network/quran/audio-surah/128/ar.alafasy/${raw.n}.mp3`,
    translation: ayahItems.map((a) => `(${a.numberInSurah}) ${a.translation}`).join(' '),
    tajweedRule: 'Tartil, Makharijul Huruf, & Hukum Tajwid',
    idealDurationMinSec: Math.max(8, totalAyahs * 3),
    idealDurationMaxSec: Math.max(20, totalAyahs * 8),
    ayahs: ayahItems,
    words,
    ustadzNote: `Bacalah Surah ${displayName} (${totalAyahs} ayat) secara tartil dengan memperhatikan makhraj dan waqaf di setiap akhir ayat.`
  };
}

async function fetchSingleSurahFromApi(catalogItem: SurahCatalogItem): Promise<RecitationAyah> {
  const res = await fetch(
    `https://api.alquran.cloud/v1/surah/${catalogItem.surahNumber}/editions/quran-uthmani,id.indonesian`
  );
  if (!res.ok) {
    throw new Error(`Gagal memuat Surah ${catalogItem.surahName} (HTTP ${res.status})`);
  }
  const payload = await res.json();
  const arEdition = payload?.data?.[0];
  const idEdition = payload?.data?.[1];
  if (!arEdition?.ayahs || !Array.isArray(arEdition.ayahs)) {
    throw new Error(`Data Surah ${catalogItem.surahName} tidak lengkap.`);
  }

  const raw: RawQuranSurah = {
    n: catalogItem.surahNumber,
    id: catalogItem.id,
    name: catalogItem.surahName,
    ar: catalogItem.surahArabic,
    type: catalogItem.revelationType,
    ayahCount: catalogItem.ayahNumber,
    wordCount: catalogItem.wordCount,
    ayahs: arEdition.ayahs.map((a: { numberInSurah: number; text: string }, idx: number) => ({
      n: a.numberInSurah,
      ar: a.text || '',
      tr: idEdition?.ayahs?.[idx]?.text || ''
    }))
  };

  return buildRecitationAyahFromRaw(raw, catalogItem);
}

export function getCachedSurahSync(surahId: string): RecitationAyah | undefined {
  const direct = surahMemoryCache.get(surahId);
  if (direct) return direct;
  const cat = ALL_QURAN_SURAHS.find((s) => s.id === surahId);
  if (cat) return surahMemoryCache.get(`num:${cat.surahNumber}`);
  return undefined;
}

export async function loadSurahById(surahId: string): Promise<RecitationAyah> {
  const cached = getCachedSurahSync(surahId);
  if (cached) return cached;

  const catalogItem = ALL_QURAN_SURAHS.find((s) => s.id === surahId);
  if (!catalogItem) {
    return RECITATION_AYAHS[0];
  }

  try {
    const dataset = await fetchRawQuranDataset();
    const raw = dataset.find((s) => s.n === catalogItem.surahNumber || s.id === surahId);
    if (raw) {
      const built = buildRecitationAyahFromRaw(raw, catalogItem);
      surahMemoryCache.set(built.id, built);
      surahMemoryCache.set(`num:${built.surahNumber}`, built);
      return built;
    }
  } catch (err) {
    console.warn('Fallback ke API Al-Quran Cloud:', err);
  }

  const apiBuilt = await fetchSingleSurahFromApi(catalogItem);
  surahMemoryCache.set(apiBuilt.id, apiBuilt);
  surahMemoryCache.set(`num:${apiBuilt.surahNumber}`, apiBuilt);
  return apiBuilt;
}
