import { doc, setDoc } from 'firebase/firestore';
import { db, safeFirestoreWrite } from './firebase';
import { calculatePrayerTimes, DEFAULT_INDONESIAN_REGIONS, RegionLocation } from './prayerTimes';
import { TilawahTierConfig, TilawahTierId } from '../types';

export interface StandardAmalanHX {
  id: string;
  title: string;
  category: string;
  baseXp: number;
  jamaahBonusXp?: number;
  hasJamaahOption?: boolean;
  prayerId?: 'subuh' | 'zhuhur' | 'ashar' | 'maghrib' | 'isya' | 'dzikir-pagi' | 'sholat-dhuha' | 'dzikir-petang';
  timeWindowDescription: string;
  isFastingTask?: boolean;
  isTilawahTask?: boolean;
  tilawahTiers?: TilawahTierConfig[];
  isActive: boolean;
  recurrence: 'daily' | 'specific_days';
  penaltyLateXp?: number;
  note?: string;
  order: number;
}

export const DEFAULT_TILAWAH_TIERS: TilawahTierConfig[] = [
  {
    id: 'kurang-1-lembar',
    label: 'Kurang dari 1 Lembar',
    sublabel: '< 1 lembar (beberapa ayat / 1 halaman)',
    xp: 5
  },
  {
    id: '1-lembar',
    label: '1 Lembar',
    sublabel: '1 lembar (2 halaman mushaf)',
    xp: 10
  },
  {
    id: '2-lembar',
    label: '2 Lembar',
    sublabel: '2 lembar (4 halaman mushaf)',
    xp: 15
  },
  {
    id: '3-lembar',
    label: '3 Lembar',
    sublabel: '3 lembar (6 halaman mushaf)',
    xp: 20
  },
  {
    id: '4-lembar',
    label: '4 Lembar',
    sublabel: '4 lembar (8 halaman mushaf)',
    xp: 25
  },
  {
    id: '5-lembar-lebih',
    label: '5 Lembar / Lebih',
    sublabel: '≥ 5 lembar (10+ halaman mushaf)',
    xp: 30
  }
];

export function isTilawahAmalan(item?: {
  id?: string;
  title?: string;
  isTilawahTask?: boolean;
} | null): boolean {
  if (!item) return false;
  if (item.isTilawahTask) return true;
  const idLower = (item.id || '').toLowerCase();
  if (idLower.includes('paten-tilawah') || idLower === 'tilawah') return true;
  const titleLower = (item.title || '').toLowerCase().trim();
  return /^tilawah(\s+al[-\s']*qur['’]?an)?$/i.test(titleLower);
}

export function sanitizeTilawahTiers(rawTiers?: Partial<TilawahTierConfig>[] | null): TilawahTierConfig[] {
  const rawList = Array.isArray(rawTiers) ? rawTiers : [];
  return DEFAULT_TILAWAH_TIERS.map((defTier) => {
    const found = rawList.find((t) => t && t.id === defTier.id);
    const parsedXp = found && found.xp !== undefined ? Number(found.xp) : defTier.xp;
    const safeXp = Number.isFinite(parsedXp) && parsedXp >= 1 ? Math.round(parsedXp * 100) / 100 : defTier.xp;
    return {
      id: defTier.id as TilawahTierId,
      label: typeof found?.label === 'string' && found.label.trim() ? found.label.trim() : defTier.label,
      sublabel: typeof found?.sublabel === 'string' && found.sublabel.trim() ? found.sublabel.trim() : defTier.sublabel,
      xp: safeXp
    };
  });
}

export function getTilawahXpSummary(tiers?: TilawahTierConfig[]): {
  minXp: number;
  maxXp: number;
  rangeText: string;
} {
  const safeTiers = sanitizeTilawahTiers(tiers);
  const xps = safeTiers.map((t) => t.xp);
  const minXp = Math.min(...xps);
  const maxXp = Math.max(...xps);
  const rangeText =
    minXp === maxXp ? `+${formatXpValue(minXp)} XP` : `+${formatXpValue(minXp)}–${formatXpValue(maxXp)} XP`;
  return { minXp, maxXp, rangeText };
}

export const FIVE_FARDHU_PRAYER_IDS = new Set(['subuh', 'zhuhur', 'ashar', 'maghrib', 'isya']);

export function isFiveDailyFardhuPrayer(item?: {
  id?: string;
  prayerId?: string;
  title?: string;
  hasJamaahOption?: boolean;
} | null): boolean {
  if (!item) return false;
  if (item.prayerId && FIVE_FARDHU_PRAYER_IDS.has(item.prayerId)) {
    return true;
  }
  const cleanId = (item.id || '').toLowerCase();
  if (
    cleanId.includes('sholat-subuh') ||
    cleanId.includes('sholat-dzuhur') ||
    cleanId.includes('sholat-zhuhur') ||
    cleanId.includes('sholat-ashar') ||
    cleanId.includes('sholat-maghrib') ||
    cleanId.includes('sholat-isya')
  ) {
    return true;
  }
  const normTitle = (item.title || '').toLowerCase();
  if (
    /\b(sh?olat|shalat)\s+(subuh|dzuhur|zhuhur|zuhur|ashar|asar|maghrib|magrib|isya'?)\b/i.test(
      normTitle
    )
  ) {
    return true;
  }
  return false;
}

export const LATE_POINT_MULTIPLIER = 0.75; // 75% dari poin asli (pengurangan 25%)

export function formatXpValue(xp: number): string {
  const num = Number(xp) || 0;
  const rounded = Math.round(num * 100) / 100;
  return String(rounded);
}

export function calculateTaskXpWithLatePolicy(
  originalXp: number,
  isLate?: boolean
): {
  originalXp: number;
  earnedXp: number;
  deductedXp: number;
  percentageReceived: number;
} {
  const safeOriginal = Math.max(0, Math.round((Number(originalXp) || 0) * 100) / 100);
  if (!isLate) {
    return {
      originalXp: safeOriginal,
      earnedXp: safeOriginal,
      deductedXp: 0,
      percentageReceived: 100
    };
  }
  const earnedXp = Math.round(safeOriginal * LATE_POINT_MULTIPLIER * 100) / 100;
  const deductedXp = Math.round((safeOriginal - earnedXp) * 100) / 100;
  return {
    originalXp: safeOriginal,
    earnedXp,
    deductedXp,
    percentageReceived: 75
  };
}

export const DEFAULT_STANDARD_AMALAN_HX: StandardAmalanHX[] = [
  {
    id: 'paten-sholat-subuh',
    title: 'Sholat Subuh',
    category: 'Shalat Wajib',
    baseXp: 15,
    jamaahBonusXp: 5,
    hasJamaahOption: true,
    prayerId: 'subuh',
    timeWindowDescription: 'Waktu Subuh s/d sebelum Terbit Matahari (Syuruq)',
    isActive: true,
    recurrence: 'daily',
    penaltyLateXp: 25,
    note: 'Batas tepat waktu dari adzan Subuh sampai Syuruq. Pengisian terlambat mendapatkan 75% dari poin asli.',
    order: 1
  },
  {
    id: 'paten-dzikir-pagi',
    title: 'Dzikir Pagi',
    category: 'Dzikir & Doa',
    baseXp: 5,
    prayerId: 'dzikir-pagi',
    timeWindowDescription: 'Setelah Subuh hingga sebelum Ashar',
    isActive: true,
    recurrence: 'daily',
    penaltyLateXp: 25,
    note: 'Membaca doa & dzikir pagi Al-Ma\'tsurat. Pengisian terlambat (sore/malam hari) mendapatkan 75% dari poin asli (3.75 XP).',
    order: 2
  },
  {
    id: 'paten-sholat-dhuha',
    title: 'Sholat Dhuha',
    category: 'Shalat Sunnah',
    baseXp: 10,
    prayerId: 'sholat-dhuha',
    timeWindowDescription: 'Pagi hari hingga sebelum Dzuhur',
    isActive: true,
    recurrence: 'daily',
    penaltyLateXp: 25,
    note: 'Minimal 2 rakaat shalat dhuha. Pengisian lewat waktu Dzuhur mendapatkan 75% dari poin asli (7.5 XP).',
    order: 3
  },
  {
    id: 'paten-sholat-dzuhur',
    title: 'Sholat Dzuhur',
    category: 'Shalat Wajib',
    baseXp: 15,
    jamaahBonusXp: 5,
    hasJamaahOption: true,
    prayerId: 'zhuhur',
    timeWindowDescription: 'Waktu Dzuhur s/d sebelum Adzan Ashar',
    isActive: true,
    recurrence: 'daily',
    penaltyLateXp: 25,
    note: 'Batas tepat waktu dari adzan Dzuhur sampai sebelum Ashar. Pengisian lewat batas mendapatkan 75% dari poin asli.',
    order: 4
  },
  {
    id: 'paten-sholat-ashar',
    title: 'Sholat Ashar',
    category: 'Shalat Wajib',
    baseXp: 15,
    jamaahBonusXp: 5,
    hasJamaahOption: true,
    prayerId: 'ashar',
    timeWindowDescription: 'Waktu Ashar s/d sebelum Adzan Maghrib',
    isActive: true,
    recurrence: 'daily',
    penaltyLateXp: 25,
    note: 'Batas tepat waktu dari adzan Ashar sampai sebelum Maghrib. Pengisian lewat batas mendapatkan 75% dari poin asli.',
    order: 5
  },
  {
    id: 'paten-dzikir-petang',
    title: 'Dzikir Petang',
    category: 'Dzikir & Doa',
    baseXp: 5,
    prayerId: 'dzikir-petang',
    timeWindowDescription: 'Setelah Ashar hingga sebelum Isya’',
    isActive: true,
    recurrence: 'daily',
    penaltyLateXp: 25,
    note: 'Membaca doa & dzikir petang Al-Ma\'tsurat. Pengisian lewat Isya\' mendapatkan 75% dari poin asli (3.75 XP).',
    order: 6
  },
  {
    id: 'paten-sholat-maghrib',
    title: 'Sholat Maghrib',
    category: 'Shalat Wajib',
    baseXp: 15,
    jamaahBonusXp: 5,
    hasJamaahOption: true,
    prayerId: 'maghrib',
    timeWindowDescription: 'Waktu Maghrib s/d sebelum Adzan Isya\'',
    isActive: true,
    recurrence: 'daily',
    penaltyLateXp: 25,
    note: 'Batas tepat waktu dari adzan Maghrib sampai sebelum Isya. Pengisian lewat batas mendapatkan 75% dari poin asli.',
    order: 7
  },
  {
    id: 'paten-sholat-isya',
    title: 'Sholat Isya\'',
    category: 'Shalat Wajib',
    baseXp: 15,
    jamaahBonusXp: 5,
    hasJamaahOption: true,
    prayerId: 'isya',
    timeWindowDescription: 'Waktu Isya\' s/d sebelum Subuh',
    isActive: true,
    recurrence: 'daily',
    penaltyLateXp: 25,
    note: 'Batas tepat waktu dari adzan Isya sampai tengah malam/Subuh.',
    order: 8
  },
  {
    id: 'paten-qiyamullail',
    title: 'Sholat Qiyamullail (Tahajjud & Witir)',
    category: 'Shalat Sunnah',
    baseXp: 10,
    timeWindowDescription: 'Sepertiga malam terakhir hingga sebelum Subuh',
    isActive: true,
    recurrence: 'daily',
    note: 'Shalat malam, tahajjud, atau witir sebelum masuk waktu Subuh.',
    order: 9
  },
  {
    id: 'paten-puasa-sunnah',
    title: 'Puasa Sunnah',
    category: 'Shaum Sunnah',
    baseXp: 10,
    timeWindowDescription: 'Mulai terbit fajar hingga tenggelam matahari',
    isFastingTask: true,
    isActive: true,
    recurrence: 'daily',
    note: 'Puasa Senin-Kamis, Ayyamul Bidh, Daud, atau puasa sunnah syar\'i lainnya.',
    order: 10
  },
  {
    id: 'paten-olahraga',
    title: 'Olahraga & Kebugaran Jasmani',
    category: 'Kesehatan & Rihlah',
    baseXp: 10,
    timeWindowDescription: 'Sepanjang hari (pagi sampai malam, minimal 15-30 menit)',
    isActive: true,
    recurrence: 'daily',
    note: 'Aktivitas fisik menjaga kebugaran jasmani untuk kelancaran ibadah & bekerja. Bebas diisi dari pagi sampai malam tanpa batas waktu.',
    order: 11
  },
  {
    id: 'paten-tilawah',
    title: "Tilawah Al-Qur'an",
    category: "Al-Qur'an & Tilawah",
    baseXp: 10,
    isTilawahTask: true,
    tilawahTiers: DEFAULT_TILAWAH_TIERS,
    timeWindowDescription: 'Sepanjang hari (pagi sampai malam, minimal 1x sehari)',
    isActive: true,
    recurrence: 'daily',
    note: 'Membaca Al-Qur\'an harian. Poin XP berbeda sesuai jumlah lembar yang dibaca hari ini (< 1 lembar hingga ≥ 5 lembar).',
    order: 12
  }
];

export const DEFAULT_HAID_AMALAN_HX: StandardAmalanHX[] = [
  {
    id: 'haid-dzikir-pagi',
    title: 'Dzikir Pagi',
    category: 'Mutabaah Haid',
    baseXp: 15,
    prayerId: 'dzikir-pagi',
    timeWindowDescription: 'Setelah Subuh hingga sebelum Dzuhur',
    isActive: true,
    recurrence: 'daily',
    penaltyLateXp: 25,
    note: 'Membaca doa & dzikir pagi saat masa haid (sebelum masuk waktu Dzuhur).',
    order: 1
  },
  {
    id: 'haid-dzikir-petang',
    title: 'Dzikir Petang',
    category: 'Mutabaah Haid',
    baseXp: 15,
    prayerId: 'dzikir-petang',
    timeWindowDescription: 'Setelah Ashar hingga sebelum Isya’',
    isActive: true,
    recurrence: 'daily',
    penaltyLateXp: 25,
    note: 'Membaca doa & dzikir petang saat masa haid.',
    order: 2
  },
  {
    id: 'haid-istighfar-33x',
    title: 'Istighfar 33x',
    category: 'Mutabaah Haid',
    baseXp: 10,
    timeWindowDescription: 'Sepanjang Hari',
    isActive: true,
    recurrence: 'daily',
    note: 'Memperbanyak istighfar minimal 33 kali.',
    order: 3
  },
  {
    id: 'haid-sholawat-33x',
    title: 'Sholawat 33x',
    category: 'Mutabaah Haid',
    baseXp: 10,
    timeWindowDescription: 'Sepanjang Hari',
    isActive: true,
    recurrence: 'daily',
    note: 'Membaca sholawat kepada Nabi Muhammad SAW minimal 33 kali.',
    order: 4
  },
  {
    id: 'haid-sedekah',
    title: 'Sedekah',
    category: 'Mutabaah Haid',
    baseXp: 15,
    timeWindowDescription: 'Sepanjang Hari',
    isActive: true,
    recurrence: 'daily',
    note: 'Bersedekah harian sesuai kemampuan.',
    order: 5
  },
  {
    id: 'haid-murajaah',
    title: 'Murajaah (Mengulang hafalan Quran)',
    category: 'Mutabaah Haid',
    baseXp: 15,
    timeWindowDescription: 'Sepanjang Hari',
    isActive: true,
    recurrence: 'daily',
    note: 'Mengulang hafalan Al-Qur\'an.',
    order: 6
  },
  {
    id: 'haid-baca-buku',
    title: 'Baca buku',
    category: 'Mutabaah Haid',
    baseXp: 10,
    timeWindowDescription: 'Sepanjang Hari',
    isActive: true,
    recurrence: 'daily',
    note: 'Membaca buku keislaman atau pengembangan diri yang bermanfaat.',
    order: 7
  },
  {
    id: 'haid-olahraga',
    title: 'Olahraga',
    category: 'Mutabaah Haid',
    baseXp: 10,
    timeWindowDescription: 'Sepanjang Hari',
    isActive: true,
    recurrence: 'daily',
    note: 'Aktivitas olahraga & menjaga kebugaran jasmani.',
    order: 8
  }
];

export type AmalanConditionType = 'umum' | 'umum-dan-haid' | 'khusus-haid';

/**
 * Mengidentifikasi apakah suatu amalan adalah:
 * - 'umum-dan-haid': Dzikir Pagi, Dzikir Petang, Olahraga (ada di kondisi Umum maupun Haid, checklist tersinkronisasi 2 arah)
 * - 'khusus-haid': Istighfar 33x, Sholawat 33x, Sedekah, Murajaah, Baca buku
 * - 'umum': Sholat Fardhu 5 Waktu, Dhuha, Qiyamullail, Puasa Sunnah
 */
export function getAmalanConditionType(item: { id?: string; title?: string }): AmalanConditionType {
  const idLower = (item.id || '').toLowerCase();
  const titleLower = (item.title || '').toLowerCase();

  if (
    idLower.includes('dzikir-pagi') ||
    idLower.includes('dzikir-petang') ||
    idLower.includes('olahraga') ||
    titleLower.includes('dzikir pagi') ||
    titleLower.includes('dzikir petang') ||
    titleLower.includes('olahraga')
  ) {
    return 'umum-dan-haid';
  }

  if (
    idLower.startsWith('haid-') ||
    idLower.includes('istighfar') ||
    idLower.includes('sholawat') ||
    idLower.includes('sedekah') ||
    idLower.includes('murajaah') ||
    idLower.includes('baca-buku')
  ) {
    return 'khusus-haid';
  }

  return 'umum';
}

/**
 * 5 Amalan Khusus Haid (tidak duplikat dengan Dzikir Pagi, Dzikir Petang, dan Olahraga yang sudah disatukan di Amalan Umum & Haid)
 */
export const EXCLUSIVE_HAID_AMALAN_HX: StandardAmalanHX[] = DEFAULT_HAID_AMALAN_HX.filter(
  (item) => getAmalanConditionType(item) === 'khusus-haid'
);

/**
 * Mencari pasangan data Amalan Haid untuk amalan yang beririsan (Dzikir Pagi, Dzikir Petang, Olahraga)
 */
export function getHaidCounterpartForStandardAmalan(
  item: {
    id?: string;
    title?: string;
  },
  haidList?: StandardAmalanHX[]
): StandardAmalanHX | undefined {
  const sourceList = haidList && haidList.length > 0 ? haidList : DEFAULT_HAID_AMALAN_HX;
  const idLower = (item.id || '').toLowerCase();
  const titleLower = (item.title || '').toLowerCase();

  if (idLower.includes('dzikir-pagi') || titleLower.includes('dzikir pagi')) {
    return (
      sourceList.find(
        (h) =>
          h.id === 'haid-dzikir-pagi' ||
          h.id.toLowerCase().includes('dzikir-pagi') ||
          h.title.toLowerCase().includes('dzikir pagi')
      ) || DEFAULT_HAID_AMALAN_HX.find((h) => h.id === 'haid-dzikir-pagi')
    );
  }
  if (idLower.includes('dzikir-petang') || titleLower.includes('dzikir petang')) {
    return (
      sourceList.find(
        (h) =>
          h.id === 'haid-dzikir-petang' ||
          h.id.toLowerCase().includes('dzikir-petang') ||
          h.title.toLowerCase().includes('dzikir petang')
      ) || DEFAULT_HAID_AMALAN_HX.find((h) => h.id === 'haid-dzikir-petang')
    );
  }
  if (idLower.includes('olahraga') || titleLower.includes('olahraga')) {
    return (
      sourceList.find(
        (h) =>
          h.id === 'haid-olahraga' ||
          h.id.toLowerCase().includes('olahraga') ||
          h.title.toLowerCase().includes('olahraga')
      ) || DEFAULT_HAID_AMALAN_HX.find((h) => h.id === 'haid-olahraga')
    );
  }
  return undefined;
}

/**
 * Mengembalikan seluruh key completion yang ekuivalen untuk amalan yang sama di mode Umum & Haid
 * (Dzikir Pagi, Dzikir Petang, Olahraga) agar ter-checklist otomatis dua arah meskipun beda kondisi.
 */
export function getSharedAmalanCompletionKeys(
  taskOrId: string | { id?: string; title?: string }
): string[] {
  const rawId = typeof taskOrId === 'string' ? taskOrId : taskOrId.id || '';
  const rawTitle = typeof taskOrId === 'string' ? '' : taskOrId.title || '';
  const idLower = rawId.toLowerCase();
  const titleLower = rawTitle.toLowerCase();

  if (idLower.includes('dzikir-pagi') || titleLower.includes('dzikir pagi')) {
    return ['paten-paten-dzikir-pagi', 'paten-dzikir-pagi', 'haid-dzikir-pagi'];
  }
  if (idLower.includes('dzikir-petang') || titleLower.includes('dzikir petang')) {
    return ['paten-paten-dzikir-petang', 'paten-dzikir-petang', 'haid-dzikir-petang'];
  }
  if (idLower.includes('olahraga') || titleLower.includes('olahraga')) {
    return ['paten-paten-olahraga', 'paten-olahraga', 'haid-olahraga'];
  }
  return rawId ? [rawId] : [];
}

/**
 * Mengecek status completion suatu task dengan memperhitungkan sinkronisasi 2 arah antara
 * mode Amalan Umum dan Mutaba'ah Haid untuk amalan yang sama (Dzikir Pagi, Dzikir Petang, Olahraga).
 */
export function resolveSharedTaskCompletion(
  task: { id: string; title?: string },
  userCompletions: Record<string, any> | undefined
): {
  comp: any | undefined;
  isCompleted: boolean;
  completedInOtherMode: boolean;
  matchedKey?: string;
} {
  if (!userCompletions) {
    return { comp: undefined, isCompleted: false, completedInOtherMode: false };
  }

  const directComp = userCompletions[task.id];
  if (directComp?.completed) {
    return {
      comp: directComp,
      isCompleted: true,
      completedInOtherMode: false,
      matchedKey: task.id
    };
  }

  const sharedKeys = getSharedAmalanCompletionKeys(task);
  for (const key of sharedKeys) {
    if (key !== task.id && userCompletions[key]?.completed) {
      return {
        comp: userCompletions[key],
        isCompleted: true,
        completedInOtherMode: true,
        matchedKey: key
      };
    }
  }

  return { comp: directComp, isCompleted: false, completedInOtherMode: false };
}

export type PrayerPeriodId =
  | 'qiyamullail'
  | 'subuh'
  | 'dhuha'
  | 'zhuhur'
  | 'ashar'
  | 'maghrib'
  | 'isya';

export interface PrayerPeriodInfo {
  periodId: PrayerPeriodId;
  periodLabel: string;
  shortName: string;
  timeStr: string;
  hasPassedPriorWorship: boolean;
}

/**
 * Determines the current prayer period benchmark (patokan waktu sholat saat ini)
 * dynamically based on regional prayer schedule (Subuh, Dhuha/Syuruq, Dzuhur, Ashar, Maghrib, Isya').
 */
export function getCurrentPrayerPeriod(
  now: Date = new Date(),
  region: RegionLocation = DEFAULT_INDONESIAN_REGIONS[0]
): PrayerPeriodInfo {
  const times = calculatePrayerTimes(region.lat, region.lng, region.timezone, now);
  const findTime = (id: string) => times.find((t) => t.id === id);

  const subuh = findTime('subuh');
  const syuruq = findTime('syuruq');
  const zhuhur = findTime('zhuhur');
  const ashar = findTime('ashar');
  const maghrib = findTime('maghrib');
  const isya = findTime('isya');

  const toMins = (item?: { hour: number; minute: number }, fallback = 0) =>
    item ? item.hour * 60 + item.minute : fallback;

  const subuhMins = toMins(subuh, 4 * 60 + 25);
  const syuruqMins = toMins(syuruq, 5 * 60 + 40);
  const zhuhurMins = toMins(zhuhur, 11 * 60 + 50);
  const asharMins = toMins(ashar, 15 * 60 + 8);
  const maghribMins = toMins(maghrib, 17 * 60 + 50);
  const isyaMins = toMins(isya, 19 * 60 + 0);

  const curMins = now.getHours() * 60 + now.getMinutes();

  if (curMins >= isyaMins) {
    return {
      periodId: 'isya',
      periodLabel: "Waktu Isya'",
      shortName: "Isya'",
      timeStr: isya?.timeStr || '19:00',
      hasPassedPriorWorship: true
    };
  }
  if (curMins >= maghribMins) {
    return {
      periodId: 'maghrib',
      periodLabel: 'Waktu Maghrib',
      shortName: 'Maghrib',
      timeStr: maghrib?.timeStr || '17:50',
      hasPassedPriorWorship: true
    };
  }
  if (curMins >= asharMins) {
    return {
      periodId: 'ashar',
      periodLabel: 'Waktu Ashar',
      shortName: 'Ashar',
      timeStr: ashar?.timeStr || '15:08',
      hasPassedPriorWorship: true
    };
  }
  if (curMins >= zhuhurMins) {
    return {
      periodId: 'zhuhur',
      periodLabel: 'Waktu Dzuhur',
      shortName: 'Dzuhur',
      timeStr: zhuhur?.timeStr || '11:50',
      hasPassedPriorWorship: true
    };
  }
  if (curMins >= syuruqMins) {
    return {
      periodId: 'dhuha',
      periodLabel: 'Waktu Dhuha',
      shortName: 'Dhuha',
      timeStr: syuruq?.timeStr || '05:40',
      hasPassedPriorWorship: true
    };
  }
  if (curMins >= subuhMins) {
    return {
      periodId: 'subuh',
      periodLabel: 'Waktu Subuh',
      shortName: 'Subuh',
      timeStr: subuh?.timeStr || '04:25',
      hasPassedPriorWorship: true
    };
  }
  return {
    periodId: 'qiyamullail',
    periodLabel: 'Sebelum Subuh',
    shortName: 'Sebelum Subuh',
    timeStr: '00:00',
    hasPassedPriorWorship: false
  };
}

export function isCurrentTimeAfterDzuhur(
  now: Date = new Date(),
  region: RegionLocation = DEFAULT_INDONESIAN_REGIONS[0]
): {
  isAfterDzuhur: boolean;
  dzuhurTimeStr: string;
  periodInfo: PrayerPeriodInfo;
} {
  const periodInfo = getCurrentPrayerPeriod(now, region);
  return {
    isAfterDzuhur: periodInfo.hasPassedPriorWorship,
    dzuhurTimeStr: periodInfo.timeStr,
    periodInfo
  };
}

/**
 * Computes which day of Haid the user is currently on based on local calendar days
 * since `haidStartedAtIso` (1 = first day of Haid, 2 = second day, etc.).
 * Returns null if `haidStartedAtIso` is missing or invalid.
 */
export function getHaidDayNumber(
  haidStartedAtIso?: string,
  now: Date = new Date()
): number | null {
  if (!haidStartedAtIso) return null;
  const startDate = new Date(haidStartedAtIso);
  if (Number.isNaN(startDate.getTime())) return null;
  const startLocalDayUtc = Date.UTC(
    startDate.getFullYear(),
    startDate.getMonth(),
    startDate.getDate()
  );
  const nowLocalDayUtc = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const diffDays = Math.round((nowLocalDayUtc - startLocalDayUtc) / (24 * 60 * 60 * 1000));
  return diffDays >= 0 ? diffDays + 1 : 1;
}

/**
 * Evaluates whether a Mutaba'ah Haid task is locked because Haid started / current time
 * has already passed that worship window, using the actual active prayer period as benchmark
 * (e.g., if now/start is Ashar -> Patokan Waktu Ashar locks Dzikir Pagi;
 * if now/start is Maghrib/Isya -> Patokan Waktu Maghrib/Isya locks passed dhikr).
 *
 * IMPORTANT: Pursuant to the active rule, this lock ONLY applies on Day 1 of Haid.
 * Starting Day 2 and onward (or if no Day-1 start timestamp exists), all Mutaba'ah Haid
 * tasks MUST remain unlocked regardless of current time.
 */
export function evaluateHaidTaskTimeLock(
  task?: {
    id?: string;
    prayerId?: string;
    title?: string;
  } | null,
  now: Date = new Date(),
  region: RegionLocation = DEFAULT_INDONESIAN_REGIONS[0],
  haidStartedAtIso?: string
): {
  isLocked: boolean;
  lockReason?: string;
  toastMessage?: string;
  periodInfo?: PrayerPeriodInfo;
} {
  if (!task) return { isLocked: false };

  const haidDayNumber = getHaidDayNumber(haidStartedAtIso, now);
  if (haidDayNumber !== 1) {
    return {
      isLocked: false,
      periodInfo: getCurrentPrayerPeriod(now, region)
    };
  }

  const times = calculatePrayerTimes(region.lat, region.lng, region.timezone, now);
  const zhuhur = times.find((t) => t.id === 'zhuhur');
  const isya = times.find((t) => t.id === 'isya');

  const zhuhurMinutes = zhuhur ? zhuhur.hour * 60 + zhuhur.minute : 11 * 60 + 50;
  const isyaMinutes = isya ? isya.hour * 60 + isya.minute : 19 * 60 + 0;
  const currentMinutes = now.getHours() * 60 + now.getMinutes();

  let refDate = now;
  let haidStartedTodayMinutes: number | null = null;
  if (haidStartedAtIso) {
    const startDate = new Date(haidStartedAtIso);
    if (
      !Number.isNaN(startDate.getTime()) &&
      startDate.getFullYear() === now.getFullYear() &&
      startDate.getMonth() === now.getMonth() &&
      startDate.getDate() === now.getDate()
    ) {
      haidStartedTodayMinutes = startDate.getHours() * 60 + startDate.getMinutes();
      if (haidStartedTodayMinutes > currentMinutes) {
        refDate = startDate;
      }
    }
  }

  const activePeriod = getCurrentPrayerPeriod(refDate, region);
  const startPeriod =
    haidStartedAtIso && haidStartedTodayMinutes !== null
      ? getCurrentPrayerPeriod(new Date(haidStartedAtIso), region)
      : activePeriod;

  const combined = `${task.id || ''} ${task.prayerId || ''} ${task.title || ''}`.toLowerCase();
  const isDzikirPagi = /\bdzikir[-_\s]+pagi\b/i.test(combined);
  const isDzikirPetang = /\bdzikir[-_\s]+(petang|sore)\b/i.test(combined);

  if (isDzikirPagi) {
    const passedByCurrentTime = currentMinutes >= zhuhurMinutes;
    const passedByHaidStart =
      haidStartedTodayMinutes !== null && haidStartedTodayMinutes >= zhuhurMinutes;
    if (passedByCurrentTime || passedByHaidStart) {
      const patokanPeriod = passedByHaidStart ? startPeriod : activePeriod;
      return {
        isLocked: true,
        periodInfo: patokanPeriod,
        lockReason: `Terlewat (Haid ${patokanPeriod.periodLabel})`,
        toastMessage: `🔒 Dzikir Pagi sudah tidak dapat diisi karena waktu pagi telah terlewat (patokan saat ini: ${patokanPeriod.periodLabel}).`
      };
    }
  }

  if (isDzikirPetang) {
    const passedByCurrentTime = currentMinutes >= isyaMinutes;
    const passedByHaidStart =
      haidStartedTodayMinutes !== null && haidStartedTodayMinutes >= isyaMinutes;
    if (passedByCurrentTime || passedByHaidStart) {
      const patokanPeriod = passedByHaidStart ? startPeriod : activePeriod;
      return {
        isLocked: true,
        periodInfo: patokanPeriod,
        lockReason: `Terlewat (Haid ${patokanPeriod.periodLabel})`,
        toastMessage: `🔒 Dzikir Petang sudah tidak dapat diisi karena waktu petang telah terlewat (patokan saat ini: ${patokanPeriod.periodLabel}).`
      };
    }
  }

  return { isLocked: false, periodInfo: activePeriod };
}

/**
 * Checks whether a general worship task belongs to a time window BEFORE the given prayer period benchmark.
 * For example:
 * - If benchmark is 'zhuhur' (Waktu Dzuhur): Qiyamullail, Subuh, Puasa Sunnah, Dzikir Pagi, Sholat Dhuha are before Dzuhur.
 * - If benchmark is 'ashar' (Waktu Ashar): All above + Sholat Dzuhur are before Ashar.
 * - If benchmark is 'maghrib' (Waktu Maghrib): All above + Sholat Ashar & Dzikir Petang are before Maghrib.
 * - If benchmark is 'isya' (Waktu Isya'): All above + Sholat Maghrib are before Isya'.
 */
export function isTaskBeforePrayerPeriod(
  task:
    | {
        id?: string;
        prayerId?: string;
        title?: string;
        note?: string;
        timeWindowInfo?: string;
        timeWindowDescription?: string;
        isFastingTask?: boolean;
      }
    | null
    | undefined,
  periodId: PrayerPeriodId
): boolean {
  if (!task || periodId === 'qiyamullail') return false;

  const idAndTitle = `${task.id || ''} ${task.title || ''}`.toLowerCase();

  // Olahraga & Tilawah are all-day and never locked by prior prayer period
  if (
    /\bolahraga\b|\bkebugaran\s+jasmani\b|paten-olahraga/i.test(idAndTitle) ||
    isTilawahAmalan(task)
  ) {
    return false;
  }

  // First check explicit prayerId or title-resolved prayerId (without timeWindowDescription so "s/d sebelum Subuh" on Isya' never triggers Subuh!)
  const pid =
    (task.prayerId as StandardAmalanHX['prayerId']) ||
    resolveTaskPrayerId({
      id: task.id,
      prayerId: task.prayerId as any,
      title: task.title
    });

  if (pid) {
    switch (pid) {
      case 'subuh':
        return (
          periodId === 'dhuha' ||
          periodId === 'zhuhur' ||
          periodId === 'ashar' ||
          periodId === 'maghrib' ||
          periodId === 'isya'
        );
      case 'dzikir-pagi':
      case 'sholat-dhuha':
        return (
          periodId === 'zhuhur' ||
          periodId === 'ashar' ||
          periodId === 'maghrib' ||
          periodId === 'isya'
        );
      case 'zhuhur':
        return periodId === 'ashar' || periodId === 'maghrib' || periodId === 'isya';
      case 'ashar':
        return periodId === 'maghrib' || periodId === 'isya';
      case 'dzikir-petang':
        return periodId === 'isya';
      case 'maghrib':
        return periodId === 'isya';
      case 'isya':
        return false;
    }
  }

  const isQiyamullail = /\b(qiyamullail|tahajjud|tahajud|witir)\b/i.test(idAndTitle);
  if (isQiyamullail) {
    return true; // Qiyamullail is before Subuh and all daytime prayer periods
  }

  const isFasting = Boolean(task.isFastingTask) || /\bpuasa\b/i.test(idAndTitle);
  if (isFasting) {
    return (
      periodId === 'dhuha' ||
      periodId === 'zhuhur' ||
      periodId === 'ashar' ||
      periodId === 'maghrib' ||
      periodId === 'isya'
    );
  }

  return false;
}

export function evaluatePostHaidTaskLock(
  task:
    | {
        id?: string;
        prayerId?: string;
        title?: string;
        note?: string;
        timeWindowInfo?: string;
        timeWindowDescription?: string;
        isFastingTask?: boolean;
      }
    | null
    | undefined,
  haidEndedAtIso?: string,
  now: Date = new Date(),
  region: RegionLocation = DEFAULT_INDONESIAN_REGIONS[0]
): {
  isLocked: boolean;
  lockReason?: string;
  toastMessage?: string;
  periodInfo: PrayerPeriodInfo;
} {
  let endDate = now;
  if (haidEndedAtIso) {
    const parsed = new Date(haidEndedAtIso);
    if (
      !Number.isNaN(parsed.getTime()) &&
      parsed.getFullYear() === now.getFullYear() &&
      parsed.getMonth() === now.getMonth() &&
      parsed.getDate() === now.getDate()
    ) {
      endDate = parsed;
    }
  }

  const periodInfo = getCurrentPrayerPeriod(endDate, region);
  if (!task || !periodInfo.hasPassedPriorWorship) {
    return { isLocked: false, periodInfo };
  }

  const isBeforeBenchmark = isTaskBeforePrayerPeriod(task, periodInfo.periodId);
  if (!isBeforeBenchmark) {
    return { isLocked: false, periodInfo };
  }

  return {
    isLocked: true,
    periodInfo,
    lockReason: `Selesai Haid (${periodInfo.periodLabel})`,
    toastMessage: `🔒 ${
      task.title || 'Amalan ini'
    } otomatis tidak dapat diisi karena baru Selesai Haid pada ${periodInfo.periodLabel}.`
  };
}

export function isTaskBeforeDzuhur(
  task?: {
    id?: string;
    prayerId?: string;
    title?: string;
    note?: string;
    timeWindowInfo?: string;
    timeWindowDescription?: string;
    isFastingTask?: boolean;
  } | null,
  haidEndedAtIso?: string,
  now: Date = new Date(),
  region: RegionLocation = DEFAULT_INDONESIAN_REGIONS[0]
): boolean {
  return evaluatePostHaidTaskLock(task, haidEndedAtIso, now, region).isLocked;
}

export interface PrayerWindowStatus {
  isPrayer: boolean;
  isWithinWindow: boolean;
  isTooEarly: boolean;
  isLate: boolean;
  isExpiredDay: boolean;
  penalty: number;
  statusLabel: string;
  timeRangeLabel: string;
}

export function resolveTaskPrayerId(
  input?:
    | StandardAmalanHX['prayerId']
    | {
        id?: string;
        prayerId?: StandardAmalanHX['prayerId'];
        title?: string;
        note?: string;
        timeWindowInfo?: string;
        timeWindowDescription?: string;
      }
    | null
): StandardAmalanHX['prayerId'] | undefined {
  if (!input) return undefined;
  if (typeof input === 'string') return input;
  const combined = `${input.id || ''} ${input.title || ''} ${input.timeWindowInfo || ''} ${
    input.timeWindowDescription || ''
  }`.toLowerCase();

  // Olahraga & Kebugaran Jasmani, Puasa Sunnah, Qiyamullail, dan Tilawah tidak dibatasi jam shalat tertentu (bebas diisi pagi s/d malam)
  if (
    /\bolahraga\b|\bkebugaran\s+jasmani\b|paten-olahraga|\bpuasa\b|paten-puasa-sunnah|\bqiyamullail\b|\btahajjud\b|paten-qiyamullail/i.test(
      `${input.id || ''} ${input.title || ''}`
    ) ||
    isTilawahAmalan(input)
  ) {
    return undefined;
  }

  if (typeof input === 'object' && input.prayerId) return input.prayerId;

  if (/\bdzikir\s+pagi\b|\bmatsurat\s+pagi\b|paten-dzikir-pagi/i.test(combined)) {
    return 'dzikir-pagi';
  }
  if (/\bdzikir\s+(petang|sore)\b|\bmatsurat\s+(petang|sore)\b|paten-dzikir-petang/i.test(combined)) {
    return 'dzikir-petang';
  }
  if (/\b(sh?olat|shalat)?\s*dhuha\b|paten-sholat-dhuha/i.test(combined)) {
    return 'sholat-dhuha';
  }
  if (/\b(sh?olat|shalat)\s+subuh\b|paten-sholat-subuh/i.test(combined)) {
    return 'subuh';
  }
  if (/\b(sh?olat|shalat)\s+(dzuhur|zhuhur|zuhur)\b|paten-sholat-dzuhur/i.test(combined)) {
    return 'zhuhur';
  }
  if (/\b(sh?olat|shalat)\s+(ashar|asar)\b|paten-sholat-ashar/i.test(combined)) {
    return 'ashar';
  }
  if (/\b(sh?olat|shalat)\s+(maghrib|magrib)\b|paten-sholat-maghrib/i.test(combined)) {
    return 'maghrib';
  }
  if (/\b(sh?olat|shalat)\s+isya'?\b|paten-sholat-isya/i.test(combined)) {
    return 'isya';
  }

  // Additional support for daily or weekly custom tasks with explicit time-of-day instructions
  const noteAndWindow = `${input.title || ''} ${input.note || ''} ${input.timeWindowInfo || ''}`.toLowerCase();
  if (/sebelum\s+(dzuhur|zhuhur|zuhur)/i.test(noteAndWindow)) {
    return 'sholat-dhuha';
  }
  if (/sebelum\s+(ashar|asar)|\bpagi\s+hari\b/i.test(noteAndWindow)) {
    return 'dzikir-pagi';
  }
  if (/sebelum\s+isya'?\b|\bsore\s+hari\b|\bpetang\b/i.test(noteAndWindow)) {
    return 'dzikir-petang';
  }

  return undefined;
}

/**
 * Checks prayer / amalan window status based on prayerTimes for the day
 */
export function evaluatePrayerWindow(
  prayerIdOrTask:
    | StandardAmalanHX['prayerId']
    | {
        id?: string;
        prayerId?: StandardAmalanHX['prayerId'];
        title?: string;
        note?: string;
        timeWindowInfo?: string;
        timeWindowDescription?: string;
      }
    | undefined,
  now: Date = new Date(),
  region: RegionLocation = DEFAULT_INDONESIAN_REGIONS[0]
): PrayerWindowStatus {
  const prayerId = resolveTaskPrayerId(prayerIdOrTask);

  if (!prayerId) {
    return {
      isPrayer: false,
      isWithinWindow: true,
      isTooEarly: false,
      isLate: false,
      isExpiredDay: false,
      penalty: 0,
      statusLabel: 'Tepat Waktu',
      timeRangeLabel: 'Sepanjang Hari'
    };
  }

  const times = calculatePrayerTimes(region.lat, region.lng, region.timezone, now);
  const findTime = (id: string) => times.find((t) => t.id === id);

  const subuh = findTime('subuh');
  const syuruq = findTime('syuruq');
  const zhuhur = findTime('zhuhur');
  const ashar = findTime('ashar');
  const maghrib = findTime('maghrib');
  const isya = findTime('isya');

  const toMinutes = (item?: { hour: number; minute: number }) => {
    if (!item) return 0;
    return item.hour * 60 + item.minute;
  };

  const currentMinutes = now.getHours() * 60 + now.getMinutes();

  let startMinutes = 0;
  let endMinutes = 0;
  let startLabel = '';
  let endLabel = '';

  switch (prayerId) {
    case 'subuh':
      startMinutes = toMinutes(subuh);
      endMinutes = toMinutes(syuruq);
      startLabel = subuh?.timeStr || '04:30';
      endLabel = syuruq?.timeStr || '05:45';
      break;
    case 'zhuhur':
      startMinutes = toMinutes(zhuhur);
      endMinutes = toMinutes(ashar);
      startLabel = zhuhur?.timeStr || '11:55';
      endLabel = ashar?.timeStr || '15:10';
      break;
    case 'ashar':
      startMinutes = toMinutes(ashar);
      endMinutes = toMinutes(maghrib);
      startLabel = ashar?.timeStr || '15:10';
      endLabel = maghrib?.timeStr || '17:55';
      break;
    case 'maghrib':
      startMinutes = toMinutes(maghrib);
      endMinutes = toMinutes(isya);
      startLabel = maghrib?.timeStr || '17:55';
      endLabel = isya?.timeStr || '19:05';
      break;
    case 'isya':
      startMinutes = toMinutes(isya);
      endMinutes = 24 * 60; // Up to midnight / Subuh
      startLabel = isya?.timeStr || '19:05';
      endLabel = '23:59';
      break;
    case 'dzikir-pagi':
      startMinutes = toMinutes(subuh);
      endMinutes = toMinutes(ashar);
      startLabel = subuh?.timeStr || '04:30';
      endLabel = ashar?.timeStr || '15:10';
      break;
    case 'sholat-dhuha':
      startMinutes = toMinutes(syuruq);
      endMinutes = toMinutes(zhuhur);
      startLabel = syuruq?.timeStr || '06:00';
      endLabel = zhuhur?.timeStr || '11:55';
      break;
    case 'dzikir-petang':
      startMinutes = toMinutes(ashar);
      endMinutes = toMinutes(isya);
      startLabel = ashar?.timeStr || '15:10';
      endLabel = isya?.timeStr || '19:05';
      break;
  }

  const timeRangeLabel = `${startLabel} - ${endLabel} ${region.timezoneName || 'WIB'}`;

  if (currentMinutes < startMinutes) {
    return {
      isPrayer: true,
      isWithinWindow: false,
      isTooEarly: true,
      isLate: false,
      isExpiredDay: false,
      penalty: 0,
      statusLabel: `Belum Masuk Waktu (Mulai ${startLabel})`,
      timeRangeLabel
    };
  }

  if (currentMinutes >= startMinutes && currentMinutes <= endMinutes) {
    return {
      isPrayer: true,
      isWithinWindow: true,
      isTooEarly: false,
      isLate: false,
      isExpiredDay: false,
      penalty: 0,
      statusLabel: 'Tepat Waktu',
      timeRangeLabel
    };
  }

  // If passed endMinutes (late completion within the day / week)
  return {
    isPrayer: true,
    isWithinWindow: false,
    isTooEarly: false,
    isLate: true,
    isExpiredDay: false,
    penalty: 25,
    statusLabel: 'Terlambat (75% dari Poin Asli)',
    timeRangeLabel
  };
}

export interface FastingOption {
  id: string;
  name: string;
  description: string;
  recommendedDays?: number[]; // 0=Ahad, 1=Senin, 2=Selasa, 3=Rabu, 4=Kamis, 5=Jumat, 6=Sabtu
  requiresDayMatch?: boolean;
}

export const FASTING_OPTIONS: FastingOption[] = [
  {
    id: 'senin',
    name: 'Puasa Sunnah Hari Senin',
    description: 'Sunnah muakkadah yang selalu dijaga oleh Rasulullah SAW setiap awal pekan.',
    recommendedDays: [1],
    requiresDayMatch: true
  },
  {
    id: 'kamis',
    name: 'Puasa Sunnah Hari Kamis',
    description: 'Hari diangkatnya amalan manusia kepada Allah SWT.',
    recommendedDays: [4],
    requiresDayMatch: true
  },
  {
    id: 'ayyamul-bidh',
    name: 'Puasa Ayyamul Bidh (13, 14, 15 Hijriyah)',
    description: 'Puasa tiga hari di pertengahan bulan saat bulan purnama (pahala laksana puasa sepanjang tahun).',
    requiresDayMatch: false
  },
  {
    id: 'daud',
    name: 'Puasa Daud (Sehari Berpuasa, Sehari Tidak)',
    description: 'Puasa yang paling dicintai Allah SWT (pola selang-seling sehari).',
    requiresDayMatch: false
  },
  {
    id: 'syawwal',
    name: 'Puasa 6 Hari Syawwal',
    description: 'Puasa sunnah enam hari di bulan Syawwal setelah Idul Fitri.',
    requiresDayMatch: false
  },
  {
    id: 'asyura-tasua',
    name: 'Puasa Tasu\'a & Asyura (9 & 10 Muharram)',
    description: 'Menghapuskan dosa setahun yang telah lalu.',
    requiresDayMatch: false
  },
  {
    id: 'arafah',
    name: 'Puasa Arafah (9 Dzulhijjah)',
    description: 'Menghapuskan dosa setahun lalu dan setahun yang akan datang.',
    requiresDayMatch: false
  },
  {
    id: 'sunnah-lainnya',
    name: 'Puasa Sunnah Mutlak / Nadzar / Lainnya',
    description: 'Puasa sunnah syar\'i lainnya yang dikerjakan dengan niat ikhlas lillahi ta\'ala.',
    requiresDayMatch: false
  }
];

export const HIJRI_MONTH_NAMES_ID = [
  '',
  'Muharram',
  'Safar',
  'Rabiul Awal',
  'Rabiul Akhir',
  'Jumadil Awal',
  'Jumadil Akhir',
  'Rajab',
  'Syaban',
  'Ramadhan',
  'Syawal',
  'Dzulkaidah',
  'Dzulhijjah'
];

function computeHijriFromGregorianMath(date: Date): { day: number; month: number; year: number } {
  const d = date.getDate();
  const m = date.getMonth() + 1;
  const y = date.getFullYear();

  let jd: number;
  if (y > 1582 || (y === 1582 && m > 10) || (y === 1582 && m === 10 && d > 14)) {
    jd =
      Math.floor((1461 * (y + 4800 + Math.floor((m - 14) / 12))) / 4) +
      Math.floor((367 * (m - 2 - 12 * Math.floor((m - 14) / 12))) / 12) -
      Math.floor((3 * Math.floor((y + 4900 + Math.floor((m - 14) / 12)) / 100)) / 4) +
      d -
      32075;
  } else {
    jd =
      367 * y -
      Math.floor((7 * (y + 5001 + Math.floor((m - 9) / 7))) / 4) +
      Math.floor((275 * m) / 9) +
      d +
      1729777;
  }

  let l = jd - 1948440 + 10632;
  const n = Math.floor((l - 1) / 10631);
  l = l - 10631 * n + 354;
  const j =
    Math.floor((10985 - l) / 5316) * Math.floor((50 * l) / 17719) +
    Math.floor(l / 5670) * Math.floor((43 * l) / 15238);
  l =
    l -
    Math.floor((30 - j) / 15) * Math.floor((17719 * j) / 50) -
    Math.floor(j / 16) * Math.floor((15238 * j) / 43) +
    29;
  const hMonth = Math.floor((24 * l) / 709);
  const hDay = l - Math.floor((709 * hMonth) / 24);
  const hYear = 30 * n + j - 30;

  return {
    day: Math.max(1, Math.min(30, hDay)),
    month: Math.max(1, Math.min(12, hMonth)),
    year: hYear
  };
}

export function getHijriDateDetails(date: Date = new Date()): {
  day: number;
  month: number;
  year: number;
  monthName: string;
} {
  const calendarsToTry = ['islamic-umalqura', 'islamic-civil', 'islamic'];
  for (const cal of calendarsToTry) {
    try {
      const dtf = new Intl.DateTimeFormat(`en-US-u-ca-${cal}-nu-latn`, {
        day: 'numeric',
        month: 'numeric',
        year: 'numeric'
      });
      const parts = dtf.formatToParts(date);
      let day = 0;
      let month = 0;
      let year = 0;
      for (const part of parts) {
        if (part.type === 'day') day = parseInt(part.value.replace(/\D/g, ''), 10) || 0;
        if (part.type === 'month') month = parseInt(part.value.replace(/\D/g, ''), 10) || 0;
        if (part.type === 'year') year = parseInt(part.value.replace(/\D/g, ''), 10) || 0;
      }
      // Verify that the browser actually converted to a Hijri year (1400..1600) and didn't fallback to Gregorian (e.g. 2026)
      if (year >= 1400 && year <= 1600 && month >= 1 && month <= 12 && day >= 1 && day <= 30) {
        return {
          day,
          month,
          year,
          monthName: HIJRI_MONTH_NAMES_ID[month] || `Bulan ${month}`
        };
      }
    } catch {
      // Continue to next calendar or math fallback
    }
  }

  const fallback = computeHijriFromGregorianMath(date);
  return {
    ...fallback,
    monthName: HIJRI_MONTH_NAMES_ID[fallback.month] || `Bulan ${fallback.month}`
  };
}

export function formatHijriDateIndonesian(date: Date = new Date()): string {
  const { day, monthName, year } = getHijriDateDetails(date);
  return `${day} ${monthName} ${year} H`;
}

export function checkFastingMatch(
  fastingId: string,
  now: Date = new Date()
): { isValid: boolean; message: string; dayName: string } {
  const dayIndex = now.getDay();
  const dayNames = ['Ahad', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
  const dayName = dayNames[dayIndex];

  const option = FASTING_OPTIONS.find((f) => f.id === fastingId);
  if (!option) {
    return { isValid: false, message: 'Pilihan puasa tidak ditemukan', dayName };
  }

  const hijri = getHijriDateDetails(now);
  const hMonthName = hijri.monthName;

  if (fastingId === 'senin') {
    if (dayIndex === 1) {
      return { isValid: true, message: `Masya Allah! Hari ini hari Senin, sangat tepat untuk Puasa Sunnah Senin.`, dayName };
    }
    return { isValid: false, message: `Hari ini hari ${dayName} (bukan Senin). Puasa Senin disunnahkan khusus di hari Senin.`, dayName };
  }

  if (fastingId === 'kamis') {
    if (dayIndex === 4) {
      return { isValid: true, message: `Masya Allah! Hari ini hari Kamis, sangat tepat untuk Puasa Sunnah Kamis.`, dayName };
    }
    return { isValid: false, message: `Hari ini hari ${dayName} (bukan Kamis). Puasa Kamis disunnahkan khusus di hari Kamis.`, dayName };
  }

  if (fastingId === 'ayyamul-bidh') {
    if (hijri.day >= 13 && hijri.day <= 15) {
      return { isValid: true, message: `Masya Allah! Hari ini tanggal ${hijri.day} ${hMonthName} ${hijri.year} H (Masuk dalam rentang Ayyamul Bidh 13, 14, 15).`, dayName };
    }
    return { isValid: false, message: `Hari ini tanggal ${hijri.day} ${hMonthName} ${hijri.year} H. Puasa Ayyamul Bidh disunnahkan pada tanggal 13, 14, dan 15 Hijriyah.`, dayName };
  }

  if (fastingId === 'syawwal') {
    if (hijri.month === 10) {
      return { isValid: true, message: `Alhamdulillah, saat ini berada di bulan Syawal (${hijri.day} Syawal ${hijri.year} H). Sah untuk Puasa 6 Hari Syawwal.`, dayName };
    }
    return { isValid: false, message: `Hari ini tanggal ${hijri.day} ${hMonthName} ${hijri.year} H (Bukan bulan Syawal). Puasa 6 hari Syawwal dikhususkan pada bulan Syawal.`, dayName };
  }

  if (fastingId === 'asyura-tasua') {
    if (hijri.month === 1 && (hijri.day === 9 || hijri.day === 10)) {
      return { isValid: true, message: `Masya Allah! Hari ini tanggal ${hijri.day} Muharram ${hijri.year} H (Tasu'a / 'Asyura).`, dayName };
    }
    return { isValid: false, message: `Hari ini tanggal ${hijri.day} ${hMonthName} ${hijri.year} H. Puasa Tasu'a & 'Asyura disunnahkan pada tanggal 9 & 10 Muharram.`, dayName };
  }

  if (fastingId === 'arafah') {
    if (hijri.month === 12 && hijri.day === 9) {
      return { isValid: true, message: `Masya Allah! Hari ini tanggal 9 Dzulhijjah ${hijri.year} H (Hari Arafah).`, dayName };
    }
    return { isValid: false, message: `Hari ini tanggal ${hijri.day} ${hMonthName} ${hijri.year} H. Puasa Arafah disunnahkan pada tanggal 9 Dzulhijjah.`, dayName };
  }

  return {
    isValid: true,
    message: `Alhamdulillah, niat ${option.name} terverifikasi untuk hari ini (${dayName}, ${hijri.day} ${hMonthName} ${hijri.year} H).`,
    dayName
  };
}

const STORAGE_KEY_PATEN = 'noorworship_standard_amalan_hx_v1';

function sanitizeStandardAmalanItems(items: StandardAmalanHX[]): StandardAmalanHX[] {
  const sourceItems = [...items];
  const defaultTilawah = DEFAULT_STANDARD_AMALAN_HX.find((d) => d.id === 'paten-tilawah');
  if (defaultTilawah && !sourceItems.some((item) => isTilawahAmalan(item))) {
    sourceItems.push({ ...defaultTilawah, tilawahTiers: sanitizeTilawahTiers(defaultTilawah.tilawahTiers) });
  }

  return sourceItems.map((item, idx) => {
    const isFardhu5 = isFiveDailyFardhuPrayer(item);
    const isOlahraga =
      item.id === 'paten-olahraga' ||
      /\bolahraga\b|\bkebugaran\s+jasmani\b/i.test(item.title || '');
    const isTilawah = isTilawahAmalan(item);
    const sanitizedTiers = isTilawah ? sanitizeTilawahTiers(item.tilawahTiers) : undefined;
    const resolvedPrayerId = isOlahraga || isTilawah ? undefined : resolveTaskPrayerId(item);
    const defaultTilawahBase = sanitizedTiers
      ? sanitizedTiers.find((t) => t.id === '1-lembar')?.xp ?? sanitizedTiers[0]?.xp ?? 10
      : 10;
    const baseXpNum = isTilawah ? defaultTilawahBase : Math.max(1, Number(item.baseXp) || 0);
    const lateXpVal = Math.round(baseXpNum * 0.75 * 100) / 100;
    const updatedNote = item.note
      ? item.note
          .replace(/dipotong\s*5\s*XP/gi, 'mendapatkan 75% dari poin asli')
          .replace(/75%\s+dari\s+poin\s+asli\s*\([\d.,]+\s*XP\)/gi, `75% dari poin asli (${lateXpVal} XP)`)
      : item.note;
    const updatedWindowDesc =
      isOlahraga && (!item.timeWindowDescription || /pagi atau sore hari/i.test(item.timeWindowDescription))
        ? 'Sepanjang hari (pagi sampai malam, minimal 15-30 menit)'
        : item.timeWindowDescription || 'Sepanjang Hari';
    const jamaahBonusVal = isFardhu5
      ? item.jamaahBonusXp !== undefined
        ? Number(item.jamaahBonusXp)
        : 5
      : undefined;
    const penaltyVal = isOlahraga || isTilawah ? undefined : item.penaltyLateXp ? 25 : undefined;

    return {
      id: String(item.id || `paten-${idx + 1}`),
      title: String(item.title || ''),
      category: String(item.category || 'Ibadah Harian'),
      baseXp: baseXpNum,
      jamaahBonusXp: jamaahBonusVal,
      hasJamaahOption: isFardhu5 ? true : false,
      prayerId: resolvedPrayerId,
      timeWindowDescription: updatedWindowDesc,
      isFastingTask: Boolean(item.isFastingTask),
      isTilawahTask: isTilawah,
      tilawahTiers: sanitizedTiers,
      isActive: item.isActive !== false,
      recurrence: item.recurrence === 'specific_days' ? 'specific_days' : 'daily',
      penaltyLateXp: penaltyVal,
      note: updatedNote,
      order: Number(item.order) || idx + 1
    };
  });
}

export function getStoredStandardAmalan(): StandardAmalanHX[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_PATEN);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        const sanitized = sanitizeStandardAmalanItems(parsed);
        if (!parsed.some((item) => isTilawahAmalan(item))) {
          localStorage.setItem(STORAGE_KEY_PATEN, JSON.stringify(sanitized));
        }
        return sanitized;
      }
    }
  } catch (e) {
    console.warn('Could not read stored standard amalan', e);
  }
  return sanitizeStandardAmalanItems(DEFAULT_STANDARD_AMALAN_HX);
}

export function serializeStandardAmalanForFirestore(
  items: StandardAmalanHX[]
): Record<string, any>[] {
  return sanitizeStandardAmalanItems(items).map((item) => {
    const clean: Record<string, any> = {};
    Object.entries(item).forEach(([k, v]) => {
      if (v !== undefined) clean[k] = v;
    });
    return clean;
  });
}

export function applyCloudStandardAmalan(items: StandardAmalanHX[]): StandardAmalanHX[] {
  const sanitized = sanitizeStandardAmalanItems(items);
  try {
    const rawStored = localStorage.getItem(STORAGE_KEY_PATEN);
    const nextJson = JSON.stringify(sanitized);
    if (rawStored !== nextJson) {
      localStorage.setItem(STORAGE_KEY_PATEN, nextJson);
      window.dispatchEvent(new Event('noorworship_standard_amalan_updated'));
    }
  } catch (e) {
    console.warn('Could not apply cloud standard amalan', e);
  }
  return sanitized;
}

export function saveStoredStandardAmalan(items: StandardAmalanHX[]): void {
  try {
    const sanitized = sanitizeStandardAmalanItems(items);
    localStorage.setItem(STORAGE_KEY_PATEN, JSON.stringify(sanitized));
    window.dispatchEvent(new Event('noorworship_standard_amalan_updated'));

    const firestoreItems = serializeStandardAmalanForFirestore(sanitized);
    safeFirestoreWrite(
      () =>
        setDoc(
          doc(db, 'systemSettings', 'standardAmalanHX'),
          {
            items: firestoreItems,
            updatedAt: new Date().toISOString()
          },
          { merge: true }
        ),
      { force: true }
    );
  } catch (e) {
    console.warn('Could not save standard amalan', e);
  }
}

const STORAGE_KEY_HAID = 'noorworship_haid_amalan_hx_v1';

function sanitizeHaidAmalanItems(items: StandardAmalanHX[]): StandardAmalanHX[] {
  return items.map((item, idx) => {
    const isOlahraga =
      item.id === 'haid-olahraga' ||
      /\bolahraga\b|\bkebugaran\s+jasmani\b/i.test(item.title || '');
    const resolvedPrayerId = isOlahraga ? undefined : item.prayerId || resolveTaskPrayerId(item);
    const baseXpNum = Math.max(1, Number(item.baseXp) || 0);
    const penaltyVal = isOlahraga ? undefined : item.penaltyLateXp ? 25 : undefined;
    const rawId = String(item.id || `haid-${idx + 1}`);
    const normalizedId = rawId.startsWith('haid-') ? rawId : `haid-${rawId}`;

    return {
      id: normalizedId,
      title: String(item.title || ''),
      category: String(item.category || 'Mutabaah Haid'),
      baseXp: baseXpNum,
      hasJamaahOption: false,
      prayerId: resolvedPrayerId,
      timeWindowDescription: item.timeWindowDescription || 'Sepanjang Hari',
      isFastingTask: false,
      isActive: item.isActive !== false,
      recurrence: item.recurrence === 'specific_days' ? 'specific_days' : 'daily',
      penaltyLateXp: penaltyVal,
      note: item.note,
      order: Number(item.order) || idx + 1
    };
  });
}

export function getStoredHaidAmalan(): StandardAmalanHX[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_HAID);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return sanitizeHaidAmalanItems(parsed);
      }
    }
  } catch (e) {
    console.warn('Could not read stored haid amalan', e);
  }
  return sanitizeHaidAmalanItems(DEFAULT_HAID_AMALAN_HX);
}

export function serializeHaidAmalanForFirestore(
  items: StandardAmalanHX[]
): Record<string, any>[] {
  return sanitizeHaidAmalanItems(items).map((item) => {
    const clean: Record<string, any> = {};
    Object.entries(item).forEach(([k, v]) => {
      if (v !== undefined) clean[k] = v;
    });
    return clean;
  });
}

export function applyCloudHaidAmalan(items: StandardAmalanHX[]): StandardAmalanHX[] {
  const sanitized = sanitizeHaidAmalanItems(items);
  try {
    const currentSanitized = getStoredHaidAmalan();
    const currentJson = JSON.stringify(currentSanitized);
    const nextJson = JSON.stringify(sanitized);
    if (currentJson !== nextJson) {
      localStorage.setItem(STORAGE_KEY_HAID, nextJson);
      window.dispatchEvent(new Event('noorworship_haid_amalan_updated'));
    }
  } catch (e) {
    console.warn('Could not apply cloud haid amalan', e);
  }
  return sanitized;
}

export function saveStoredHaidAmalan(items: StandardAmalanHX[]): void {
  try {
    const sanitized = sanitizeHaidAmalanItems(items);
    localStorage.setItem(STORAGE_KEY_HAID, JSON.stringify(sanitized));
    window.dispatchEvent(new Event('noorworship_haid_amalan_updated'));

    const firestoreItems = serializeHaidAmalanForFirestore(sanitized);
    safeFirestoreWrite(
      () =>
        setDoc(
          doc(db, 'systemSettings', 'haidAmalanHX'),
          {
            items: firestoreItems,
            updatedAt: new Date().toISOString()
          },
          { merge: true }
        ),
      { force: true }
    );
  } catch (e) {
    console.warn('Could not save haid amalan', e);
  }
}

const KNOWN_PATEN_PHRASE_ALIASES: Record<string, string[]> = {
  'paten-sholat-subuh': [
    'shalat subuh',
    'shalat fardhu',
    'shalat wajib',
    'shalat 5 waktu',
    'shalat lima waktu'
  ],
  'paten-sholat-dzuhur': ['shalat dzuhur'],
  'paten-sholat-ashar': ['shalat ashar'],
  'paten-sholat-maghrib': ['shalat maghrib'],
  'paten-sholat-isya': ['shalat isya'],
  'paten-dzikir-pagi': ['dzikir pagi', 'dzikir pagi dan petang', 'dzikir pagi petang', 'matsurat pagi'],
  'paten-dzikir-petang': ['dzikir petang', 'dzikir sore', 'matsurat petang'],
  'paten-sholat-dhuha': ['shalat dhuha'],
  'paten-qiyamullail': ['qiyamullail', 'shalat tahajjud', 'tahajjud', 'shalat malam', 'shalat witir'],
  'paten-puasa-sunnah': ['puasa sunnah', 'puasa senin', 'puasa kamis', 'puasa daud', 'ayyamul bidh', 'puasa arafah', 'puasa syawal'],
  'paten-olahraga': ['olahraga', 'kebugaran jasmani', 'senam', 'jogging', 'lari pagi'],
  'paten-tilawah': ['tilawah', 'tilawah al quran', 'tilawah quran', 'tadarus al quran']
};

const STOP_WORDS = new Set([
  'dan',
  'atau',
  'yang',
  'di',
  'ke',
  'dari',
  'untuk',
  'pada',
  'minimal',
  'setiap',
  'hari',
  'harian',
  'pekan',
  'pekanan',
  'rutin',
  'membaca',
  'amalan',
  'ibadah',
  'surat',
  'surah'
]);

export function normalizeAmalanTitle(text: string): string {
  return (text || '')
    .toLowerCase()
    .replace(/[’'`´]/g, '')
    .replace(/&/g, ' dan ')
    .replace(/\bsh[ao]l[ao]t\b/g, 'shalat')
    .replace(/\b(?:zhuhur|zuhur|dzuhur)\b/g, 'dzuhur')
    .replace(/\b(?:ashr|ashar|asar)\b/g, 'ashar')
    .replace(/\b(?:isyak|isya)\b/g, 'isya')
    .replace(/\b(?:qiyamul\s*lail|qiyamullail)\b/g, 'qiyamullail')
    .replace(/\btahajud\b/g, 'tahajjud')
    .replace(/\b(?:shaum|saum)\b/g, 'puasa')
    .replace(/\b(?:zikir|dhikr)\b/g, 'dzikir')
    .replace(/\b(?:al[\s-]*ma?tsurat|matsurat)\b/g, 'matsurat')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function findConflictingStandardAmalan(
  candidateTitle: string,
  standardItems?: StandardAmalanHX[]
): StandardAmalanHX | null {
  const normCandidate = normalizeAmalanTitle(candidateTitle);
  if (!normCandidate) return null;

  const activeItems = (standardItems || getStoredStandardAmalan()).filter((item) => item.isActive);

  for (const item of activeItems) {
    const normItem = normalizeAmalanTitle(item.title);
    if (!normItem) continue;

    if (normCandidate === normItem) {
      return item;
    }

    const aliases = KNOWN_PATEN_PHRASE_ALIASES[item.id];
    if (aliases) {
      if (aliases.some((alias) => normCandidate.includes(alias))) {
        return item;
      }
      // Special check: combined "dzikir pagi ... petang" or "al-matsurat"
      if (
        (item.id === 'paten-dzikir-pagi' || item.id === 'paten-dzikir-petang') &&
        normCandidate.includes('dzikir') &&
        normCandidate.includes('matsurat')
      ) {
        return item;
      }
      continue;
    }

    // Custom amalan paten added by Dept HX
    if (
      (normItem.length >= 6 && normCandidate.includes(normItem)) ||
      (normCandidate.length >= 6 && normItem.includes(normCandidate))
    ) {
      return item;
    }

    const itemTokens = normItem.split(' ').filter((w) => w.length >= 3 && !STOP_WORDS.has(w));
    const candTokens = new Set(normCandidate.split(' ').filter((w) => w.length >= 3 && !STOP_WORDS.has(w)));
    if (itemTokens.length > 0 && itemTokens.every((t) => candTokens.has(t))) {
      return item;
    }
  }

  return null;
}

