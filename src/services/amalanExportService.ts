import { ActiveUser, DailyTaskCompletionRecord } from '../types';
import {
  DEFAULT_HAID_AMALAN_HX,
  DEFAULT_STANDARD_AMALAN_HX,
  StandardAmalanHX,
  getAmalanConditionType,
  getStoredHaidAmalan,
  getStoredStandardAmalan,
  normalizeAmalanTitle
} from './amalanPaten';
import { ScorePeriodFilter, getCurrentCalendarYear } from './scorePeriodService';
import { getLocalDateString, isCompletionValidForDate } from './streakService';

export interface ExportAmalanColumn {
  canonicalId: string;
  label: string;
}

const CANONICAL_TASK_ALIASES: Record<string, string> = {
  'paten-paten-sholat-subuh': 'paten-sholat-subuh',
  'paten-sholat-subuh': 'paten-sholat-subuh',
  'paten-paten-dzikir-pagi': 'paten-dzikir-pagi',
  'paten-dzikir-pagi': 'paten-dzikir-pagi',
  'haid-dzikir-pagi': 'paten-dzikir-pagi',
  'paten-paten-sholat-dhuha': 'paten-sholat-dhuha',
  'paten-sholat-dhuha': 'paten-sholat-dhuha',
  'paten-dhuha': 'paten-sholat-dhuha',
  'paten-paten-sholat-dzuhur': 'paten-sholat-dzuhur',
  'paten-sholat-dzuhur': 'paten-sholat-dzuhur',
  'paten-sholat-zhuhur': 'paten-sholat-dzuhur',
  'paten-paten-sholat-ashar': 'paten-sholat-ashar',
  'paten-sholat-ashar': 'paten-sholat-ashar',
  'paten-paten-dzikir-petang': 'paten-dzikir-petang',
  'paten-dzikir-petang': 'paten-dzikir-petang',
  'haid-dzikir-petang': 'paten-dzikir-petang',
  'paten-paten-sholat-maghrib': 'paten-sholat-maghrib',
  'paten-sholat-maghrib': 'paten-sholat-maghrib',
  'paten-paten-sholat-isya': 'paten-sholat-isya',
  'paten-sholat-isya': 'paten-sholat-isya',
  'paten-paten-qiyamullail': 'paten-qiyamullail',
  'paten-qiyamullail': 'paten-qiyamullail',
  'paten-paten-puasa-sunnah': 'paten-puasa-sunnah',
  'paten-puasa-sunnah': 'paten-puasa-sunnah',
  'paten-paten-olahraga': 'paten-olahraga',
  'paten-olahraga': 'paten-olahraga',
  'haid-olahraga': 'paten-olahraga',
  'paten-paten-tilawah': 'paten-tilawah',
  'paten-tilawah': 'paten-tilawah',
  'tilawah': 'paten-tilawah',
  'haid-istighfar-33x': 'haid-istighfar-33x',
  'haid-sholawat-33x': 'haid-sholawat-33x',
  'haid-sedekah': 'haid-sedekah',
  'haid-murajaah': 'haid-murajaah',
  'haid-baca-buku': 'haid-baca-buku'
};

export function resolveCanonicalAmalanId(
  rawTaskId: string,
  titleHint?: string
): string {
  const cleanId = (rawTaskId || '').trim().toLowerCase();
  if (CANONICAL_TASK_ALIASES[cleanId]) {
    return CANONICAL_TASK_ALIASES[cleanId];
  }

  // Strip doubled `paten-paten-...` prefix for custom paten items
  if (cleanId.startsWith('paten-paten-')) {
    const unwrapped = cleanId.slice('paten-'.length);
    return CANONICAL_TASK_ALIASES[unwrapped] || unwrapped;
  }

  if (cleanId.includes('dzikir-pagi')) return 'paten-dzikir-pagi';
  if (cleanId.includes('dzikir-petang')) return 'paten-dzikir-petang';
  if (cleanId.includes('olahraga')) return 'paten-olahraga';
  if (cleanId.includes('tilawah')) return 'paten-tilawah';
  if (cleanId.includes('subuh')) return 'paten-sholat-subuh';
  if (cleanId.includes('dzuhur') || cleanId.includes('zhuhur')) return 'paten-sholat-dzuhur';
  if (cleanId.includes('ashar')) return 'paten-sholat-ashar';
  if (cleanId.includes('maghrib')) return 'paten-sholat-maghrib';
  if (cleanId.includes('isya')) return 'paten-sholat-isya';
  if (cleanId.includes('dhuha')) return 'paten-sholat-dhuha';
  if (cleanId.includes('qiyamullail') || cleanId.includes('tahajjud')) return 'paten-qiyamullail';
  if (cleanId.includes('puasa')) return 'paten-puasa-sunnah';

  if (titleHint) {
    const norm = normalizeAmalanTitle(titleHint);
    if (norm.includes('dzikir pagi')) return 'paten-dzikir-pagi';
    if (norm.includes('dzikir petang')) return 'paten-dzikir-petang';
    if (norm.includes('olahraga')) return 'paten-olahraga';
  }

  return cleanId;
}

export function getExportAmalanColumns(): ExportAmalanColumn[] {
  const standardList: StandardAmalanHX[] = (() => {
    try {
      const stored = getStoredStandardAmalan();
      return stored.length > 0 ? stored : DEFAULT_STANDARD_AMALAN_HX;
    } catch {
      return DEFAULT_STANDARD_AMALAN_HX;
    }
  })();

  const haidList: StandardAmalanHX[] = (() => {
    try {
      const stored = getStoredHaidAmalan();
      return stored.length > 0 ? stored : DEFAULT_HAID_AMALAN_HX;
    } catch {
      return DEFAULT_HAID_AMALAN_HX;
    }
  })();

  const columns: ExportAmalanColumn[] = [];
  const seenIds = new Set<string>();

  const pushItem = (item: StandardAmalanHX, suffixLabel?: string) => {
    if (!item || item.isActive === false) return;
    const canonicalId = resolveCanonicalAmalanId(item.id, item.title);
    if (!canonicalId || seenIds.has(canonicalId)) return;
    seenIds.add(canonicalId);
    const label = suffixLabel ? `${item.title} ${suffixLabel}` : item.title;
    columns.push({ canonicalId, label });
  };

  standardList
    .slice()
    .sort((a, b) => (a.order ?? 99) - (b.order ?? 99))
    .forEach((item) => pushItem(item));

  haidList
    .slice()
    .sort((a, b) => (a.order ?? 99) - (b.order ?? 99))
    .filter((item) => getAmalanConditionType(item) === 'khusus-haid')
    .forEach((item) => pushItem(item, '(Haid)'));

  return columns;
}

/**
 * Computes per-month canonical amalan completion counts from a dailyCompletions map.
 * Deduplicates shared Umum/Haid completions on the same date so an amalan is counted at most once per day.
 */
export function computeMonthlyAmalanCountsFromDailyLogs(
  dailyCompletions?: Record<string, Record<string, DailyTaskCompletionRecord>>
): Record<string, Record<string, number>> {
  const result: Record<string, Record<string, number>> = {};
  if (!dailyCompletions || typeof dailyCompletions !== 'object') return result;

  Object.entries(dailyCompletions).forEach(([dateKey, dayMap]) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey) || !dayMap || typeof dayMap !== 'object') {
      return;
    }
    const monthKey = dateKey.slice(0, 7);
    const completedCanonicalForDay = new Set<string>();

    Object.entries(dayMap).forEach(([taskId, rec]) => {
      if (!rec?.completed || !isCompletionValidForDate(rec, dateKey)) return;
      const canonicalId = resolveCanonicalAmalanId(taskId);
      if (canonicalId) {
        completedCanonicalForDay.add(canonicalId);
      }
    });

    if (completedCanonicalForDay.size > 0) {
      if (!result[monthKey]) result[monthKey] = {};
      completedCanonicalForDay.forEach((canonicalId) => {
        result[monthKey][canonicalId] = (result[monthKey][canonicalId] || 0) + 1;
      });
    }
  });

  return result;
}

export function mergeMonthlyAmalanCounts(
  a?: Record<string, Record<string, number>>,
  b?: Record<string, Record<string, number>>
): Record<string, Record<string, number>> | undefined {
  if (!a && !b) return undefined;
  const allMonths = new Set([...Object.keys(a || {}), ...Object.keys(b || {})]);
  const merged: Record<string, Record<string, number>> = {};

  allMonths.forEach((mk) => {
    if (!/^\d{4}-\d{2}$/.test(mk)) return;
    const mapA = a?.[mk] || {};
    const mapB = b?.[mk] || {};
    const allKeys = new Set([...Object.keys(mapA), ...Object.keys(mapB)]);
    const monthMerged: Record<string, number> = {};
    allKeys.forEach((k) => {
      const val = Math.max(Number(mapA[k]) || 0, Number(mapB[k]) || 0);
      if (val > 0) monthMerged[k] = val;
    });
    if (Object.keys(monthMerged).length > 0) {
      merged[mk] = monthMerged;
    }
  });

  return Object.keys(merged).length > 0 ? merged : undefined;
}

function doesMonthMatchPeriod(
  monthKey: string,
  periodFilter: ScorePeriodFilter,
  currentYear: number
): boolean {
  if (!/^\d{4}-\d{2}$/.test(monthKey)) return false;
  if (periodFilter === 'all-time') return true;
  if (periodFilter === 'current-year') {
    return monthKey.startsWith(`${currentYear}-`);
  }
  if (periodFilter.startsWith('year:')) {
    return monthKey.startsWith(`${periodFilter.slice('year:'.length)}-`);
  }
  if (periodFilter.startsWith('month:')) {
    return monthKey === periodFilter.slice('month:'.length);
  }
  return true;
}

/**
 * Counts how many times a user completed each amalan column within the requested period.
 */
export function getUserAmalanCountsForPeriod(
  user: ActiveUser,
  periodFilter: ScorePeriodFilter,
  columns: ExportAmalanColumn[],
  now: Date = new Date()
): Record<string, number> {
  const counts: Record<string, number> = {};
  columns.forEach((col) => {
    counts[col.canonicalId] = 0;
  });

  const currentYear = getCurrentCalendarYear(now);
  const todayKey = getLocalDateString(now);

  // Merge user.dailyCompletions with today's localStorage completions if not yet synced to dailyCompletions
  let effectiveDailyCompletions = user.dailyCompletions ? { ...user.dailyCompletions } : {};
  if (!effectiveDailyCompletions[todayKey] && user.id) {
    try {
      const rawToday = localStorage.getItem(`noorworship_completions_${user.id}_${todayKey}`);
      if (rawToday) {
        const parsedToday = JSON.parse(rawToday);
        if (parsedToday && typeof parsedToday === 'object') {
          effectiveDailyCompletions[todayKey] = parsedToday;
        }
      }
    } catch {}
  }

  const countsFromLogs = computeMonthlyAmalanCountsFromDailyLogs(effectiveDailyCompletions);
  const combinedByMonth = mergeMonthlyAmalanCounts(user.monthlyAmalanCounts, countsFromLogs) || {};

  Object.entries(combinedByMonth).forEach(([monthKey, amalanMap]) => {
    if (!doesMonthMatchPeriod(monthKey, periodFilter, currentYear)) return;
    Object.entries(amalanMap).forEach(([canonicalId, count]) => {
      if (counts[canonicalId] !== undefined) {
        counts[canonicalId] += Number(count) || 0;
      }
    });
  });

  return counts;
}
