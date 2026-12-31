import { ActiveUser, HalaqahAttendanceSession } from '../types';

export type ScorePeriodFilter =
  | 'current-year'
  | 'all-time'
  | `year:${number}`
  | `month:${string}`;

export interface YearlyResetNoticeInfo {
  currentYear: number;
  nextYear: number;
  daysRemaining: number;
  isNearReset: boolean;
  isNewYearFreshStart: boolean;
  milestoneKey: 'h1' | 'h7' | 'h14' | 'new-year' | 'none';
  resetDateLabel: string;
  headline: string;
  message: string;
  encouragementQuote: string;
  archivedPrevYear?: number;
  archivedPrevXp?: number;
}

const FULL_MONTH_ID = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember'
];

export function roundXp(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.max(0, Math.round(val * 100) / 100);
}

export function getCurrentCalendarYear(now: Date = new Date()): number {
  return now.getFullYear();
}

export function getCurrentYearMonthKey(now: Date = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

export function formatMonthKeyIndonesian(monthKey: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec((monthKey || '').trim());
  if (!match) return monthKey;
  const year = Number(match[1]);
  const monthIdx = Number(match[2]) - 1;
  return `${FULL_MONTH_ID[monthIdx] || match[2]} ${year}`;
}

function sanitizeNumberRecord(raw?: Record<string, number>): Record<string, number> {
  const result: Record<string, number> = {};
  if (!raw || typeof raw !== 'object') return result;
  Object.entries(raw).forEach(([key, val]) => {
    const num = Number(val);
    if (key && Number.isFinite(num) && num >= 0) {
      result[key] = roundXp(num);
    }
  });
  return result;
}

function sumRecordValues(record: Record<string, number>): number {
  return roundXp(Object.values(record).reduce((sum, val) => sum + (Number(val) || 0), 0));
}

function getPriorYearsXpSum(
  yearlyRecord: Record<string, number>,
  currentYear: number
): number {
  let sum = 0;
  Object.entries(yearlyRecord).forEach(([yr, xp]) => {
    const numYr = Number(yr);
    if (Number.isFinite(numYr) && numYr < currentYear && Number(xp) > 0) {
      sum += Number(xp);
    }
  });
  return roundXp(sum);
}

function hasPriorYearsInMonthlyRecord(
  monthlyRecord: Record<string, number>,
  currentYear: number
): boolean {
  return Object.entries(monthlyRecord).some(([mk, xp]) => {
    const yr = Number(mk.slice(0, 4));
    return Number.isFinite(yr) && yr < currentYear && Number(xp) > 0;
  });
}

function getCurrentYearMonthlyXpSum(
  monthlyRecord: Record<string, number>,
  currentYear: number
): number {
  const prefix = `${currentYear}-`;
  let sum = 0;
  Object.entries(monthlyRecord).forEach(([mk, xp]) => {
    if (mk.startsWith(prefix) && Number(xp) > 0) {
      sum += Number(xp);
    }
  });
  return roundXp(sum);
}

function inferLegacyScoreYear(user: ActiveUser, currentYear: number): number {
  if (typeof user.scoreYear === 'number' && user.scoreYear >= 2020 && user.scoreYear <= 2100) {
    return user.scoreYear;
  }

  // Check lastActiveDate or latest activeDates entry or latest dailyCompletions key
  const dateCandidates: string[] = [];
  if (typeof user.lastActiveDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(user.lastActiveDate)) {
    dateCandidates.push(user.lastActiveDate);
  }
  if (Array.isArray(user.activeDates)) {
    user.activeDates.forEach((d) => {
      if (typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d)) {
        dateCandidates.push(d);
      }
    });
  }
  if (user.dailyCompletions && typeof user.dailyCompletions === 'object') {
    Object.keys(user.dailyCompletions).forEach((d) => {
      if (/^\d{4}-\d{2}-\d{2}$/.test(d)) {
        dateCandidates.push(d);
      }
    });
  }

  if (dateCandidates.length > 0) {
    dateCandidates.sort();
    const latestYear = Number(dateCandidates[dateCandidates.length - 1].slice(0, 4));
    if (Number.isFinite(latestYear) && latestYear >= 2020 && latestYear <= currentYear) {
      return latestYear;
    }
  }

  return currentYear;
}

/**
 * Ensures an ActiveUser is aligned to the current calendar year (resetting on Jan 1 00:00 local time).
 * When a year boundary is crossed, the previous year's totalXp is safely archived in yearlyXpHistory
 * and preserved inside lifetimeXp before resetting totalXp to 0 for the new year.
 */
export function ensureUserYearlyScoreCycle(
  user: ActiveUser,
  now: Date = new Date()
): {
  user: ActiveUser;
  didRollover: boolean;
  archivedYear?: number;
  archivedXp?: number;
} {
  if (!user) {
    return { user, didRollover: false };
  }

  const currentYear = getCurrentCalendarYear(now);
  const currentYearKey = String(currentYear);
  const isHxMonitoring = user.role === 'dept-hx' || user.role === 'hq-admin';

  if (isHxMonitoring) {
    if (
      user.totalXp === 0 &&
      user.scoreYear === currentYear &&
      user.lifetimeXp === 0
    ) {
      return { user, didRollover: false };
    }
    return {
      user: {
        ...user,
        totalXp: 0,
        scoreYear: currentYear,
        lifetimeXp: 0
      },
      didRollover: false
    };
  }

  const existingYearly = sanitizeNumberRecord(user.yearlyXpHistory);
  const existingMonthly = sanitizeNumberRecord(user.monthlyXpHistory);
  const rawTotalXp = roundXp(Number(user.totalXp) || 0);
  const trackedYear = inferLegacyScoreYear(user, currentYear);

  // Case 1: Year rolled over (trackedYear < currentYear)
  if (trackedYear < currentYear) {
    const prevYearKey = String(trackedYear);
    const archivedXp = Math.max(existingYearly[prevYearKey] || 0, rawTotalXp);
    const nextYearly: Record<string, number> = {
      ...existingYearly,
      [prevYearKey]: archivedXp,
      [currentYearKey]: existingYearly[currentYearKey] ?? 0
    };
    const nextCurrentTotal = nextYearly[currentYearKey] || 0;
    const nextLifetime = Math.max(
      roundXp(Number(user.lifetimeXp) || 0),
      sumRecordValues(nextYearly)
    );

    const rolledUser: ActiveUser = {
      ...user,
      totalXp: nextCurrentTotal,
      scoreYear: currentYear,
      lifetimeXp: nextLifetime,
      yearlyXpHistory: nextYearly,
      ...(Object.keys(existingMonthly).length > 0 ? { monthlyXpHistory: existingMonthly } : {})
    };

    return {
      user: rolledUser,
      didRollover: true,
      archivedYear: trackedYear,
      archivedXp
    };
  }

  // Case 2: Same calendar year (trackedYear >= currentYear)
  const monthlyCurrentYearSum = getCurrentYearMonthlyXpSum(existingMonthly, currentYear);
  const resolvedCurrentXp = user.lastScoreDecrementAt
    ? user.scoreYear === currentYear
      ? rawTotalXp
      : Math.max(rawTotalXp, existingYearly[currentYearKey] || 0)
    : Math.max(rawTotalXp, existingYearly[currentYearKey] || 0, monthlyCurrentYearSum);

  const nextYearly: Record<string, number> = {
    ...existingYearly,
    [currentYearKey]: resolvedCurrentXp
  };

  const hasPriorArchive =
    getPriorYearsXpSum(nextYearly, currentYear) > 0 ||
    hasPriorYearsInMonthlyRecord(existingMonthly, currentYear);

  const nextLifetime = hasPriorArchive
    ? Math.max(
        roundXp(Number(user.lifetimeXp) || 0),
        sumRecordValues(nextYearly),
        resolvedCurrentXp
      )
    : resolvedCurrentXp;

  const needsNormalization =
    user.totalXp !== resolvedCurrentXp ||
    user.scoreYear !== currentYear ||
    user.lifetimeXp !== nextLifetime ||
    (user.yearlyXpHistory?.[currentYearKey] ?? -1) !== resolvedCurrentXp;

  if (!needsNormalization) {
    return { user, didRollover: false };
  }

  return {
    user: {
      ...user,
      totalXp: resolvedCurrentXp,
      scoreYear: currentYear,
      lifetimeXp: nextLifetime,
      yearlyXpHistory: nextYearly,
      ...(Object.keys(existingMonthly).length > 0 ? { monthlyXpHistory: existingMonthly } : {})
    },
    didRollover: false
  };
}

/**
 * Applies an XP delta to a user while updating current-year totalXp, yearlyXpHistory,
 * monthlyXpHistory, and lifetimeXp consistently.
 */
export function applyXpDeltaToUser(
  user: ActiveUser,
  deltaXp: number,
  targetDate: Date = new Date(),
  now: Date = new Date()
): ActiveUser {
  const { user: normalized } = ensureUserYearlyScoreCycle(user, now);
  if (normalized.role === 'dept-hx' || normalized.role === 'hq-admin') {
    return normalized;
  }

  const currentYear = getCurrentCalendarYear(now);
  const targetYear = targetDate.getFullYear();
  const targetYearKey = String(targetYear);
  const targetMonthKey = getCurrentYearMonthKey(targetDate);

  const nextYearly = sanitizeNumberRecord(normalized.yearlyXpHistory);
  const nextMonthly = sanitizeNumberRecord(normalized.monthlyXpHistory);

  const baseTargetYearXp =
    targetYear === currentYear
      ? normalized.totalXp || 0
      : nextYearly[targetYearKey] || 0;
  const updatedTargetYearXp = roundXp(baseTargetYearXp + deltaXp);
  nextYearly[targetYearKey] = updatedTargetYearXp;

  const baseMonthXp = nextMonthly[targetMonthKey] || 0;
  nextMonthly[targetMonthKey] = roundXp(baseMonthXp + deltaXp);

  const nextCurrentTotal =
    targetYear === currentYear
      ? updatedTargetYearXp
      : roundXp(normalized.totalXp || 0);

  const hasPriorArchive =
    getPriorYearsXpSum(nextYearly, currentYear) > 0 ||
    hasPriorYearsInMonthlyRecord(nextMonthly, currentYear);

  const nextLifetime = hasPriorArchive
    ? Math.max(
        sumRecordValues(nextYearly),
        roundXp((normalized.lifetimeXp || 0) + deltaXp)
      )
    : nextCurrentTotal;

  return {
    ...normalized,
    totalXp: nextCurrentTotal,
    scoreYear: currentYear,
    lifetimeXp: nextLifetime,
    yearlyXpHistory: nextYearly,
    monthlyXpHistory: nextMonthly
  };
}

/**
 * Merges yearly/monthly/lifetime score fields between two ActiveUser snapshots safely,
 * preventing an un-rolled previous-year snapshot from overwriting a freshly reset new-year 0 XP.
 */
export function mergeUserScoreFields(
  primary: ActiveUser,
  secondary: ActiveUser,
  preferPrimary = false,
  now: Date = new Date()
): {
  totalXp: number;
  scoreYear: number;
  lifetimeXp: number;
  yearlyXpHistory: Record<string, number>;
  monthlyXpHistory?: Record<string, number>;
} {
  const currentYear = getCurrentCalendarYear(now);
  const currentYearKey = String(currentYear);

  const pNorm = ensureUserYearlyScoreCycle(primary, now).user;
  const sNorm = ensureUserYearlyScoreCycle(secondary, now).user;

  const pYearly = sanitizeNumberRecord(pNorm.yearlyXpHistory);
  const sYearly = sanitizeNumberRecord(sNorm.yearlyXpHistory);
  const mergedYearly: Record<string, number> = {};

  const pDecrementAt = primary.lastScoreDecrementAt || '';
  const sDecrementAt = secondary.lastScoreDecrementAt || '';
  const allowPrimaryLower =
    preferPrimary &&
    typeof pNorm.totalXp === 'number' &&
    Boolean(pDecrementAt) &&
    pDecrementAt > sDecrementAt;

  const allYears = new Set([...Object.keys(sYearly), ...Object.keys(pYearly)]);
  allYears.forEach((yr) => {
    if (yr === currentYearKey && allowPrimaryLower) {
      mergedYearly[yr] = roundXp(pNorm.totalXp);
    } else {
      mergedYearly[yr] = Math.max(sYearly[yr] || 0, pYearly[yr] || 0);
    }
  });

  const resolvedTotalXp = allowPrimaryLower
    ? roundXp(pNorm.totalXp)
    : Math.max(pNorm.totalXp || 0, sNorm.totalXp || 0);

  mergedYearly[currentYearKey] = resolvedTotalXp;

  const pMonthly = sanitizeNumberRecord(pNorm.monthlyXpHistory);
  const sMonthly = sanitizeNumberRecord(sNorm.monthlyXpHistory);
  const mergedMonthly: Record<string, number> = {};
  const allMonths = new Set([...Object.keys(sMonthly), ...Object.keys(pMonthly)]);
  const activeMonthKey = getCurrentYearMonthKey(now);
  allMonths.forEach((mk) => {
    if (allowPrimaryLower && mk === activeMonthKey && pMonthly[mk] !== undefined) {
      mergedMonthly[mk] = roundXp(pMonthly[mk]);
    } else {
      mergedMonthly[mk] = Math.max(sMonthly[mk] || 0, pMonthly[mk] || 0);
    }
  });

  const hasPriorArchive =
    getPriorYearsXpSum(mergedYearly, currentYear) > 0 ||
    hasPriorYearsInMonthlyRecord(mergedMonthly, currentYear);

  const resolvedLifetimeXp = hasPriorArchive
    ? Math.max(
        roundXp(pNorm.lifetimeXp || 0),
        roundXp(sNorm.lifetimeXp || 0),
        sumRecordValues(mergedYearly)
      )
    : resolvedTotalXp;

  return {
    totalXp: resolvedTotalXp,
    scoreYear: currentYear,
    lifetimeXp: resolvedLifetimeXp,
    yearlyXpHistory: mergedYearly,
    ...(Object.keys(mergedMonthly).length > 0 ? { monthlyXpHistory: mergedMonthly } : {})
  };
}

function getAttendanceMemberXp(
  status?: string,
  arrivalCategory?: string,
  xpAwarded?: number
): number {
  if (typeof xpAwarded === 'number' && xpAwarded > 0) return xpAwarded;
  if (status === 'hadir') {
    if (arrivalCategory === 'pertengahan') return 13;
    if (arrivalCategory === 'akhir_waktu') return 11;
    return 15;
  }
  if (status === 'izin' || status === 'sakit') return 5;
  return 0;
}

function computeUserLogXpForPrefix(
  user: ActiveUser,
  datePrefix: string,
  attendanceSessions: HalaqahAttendanceSession[] = []
): number {
  let total = 0;
  if (user.dailyCompletions && typeof user.dailyCompletions === 'object') {
    Object.entries(user.dailyCompletions).forEach(([dateKey, tasksMap]) => {
      if (!dateKey.startsWith(datePrefix) || !tasksMap || typeof tasksMap !== 'object') return;
      Object.values(tasksMap).forEach((rec) => {
        if (rec?.completed) {
          total += Number(rec.xp) || 0;
        }
      });
    });
  }

  const cleanName = (user.name || '').trim().toLowerCase();
  attendanceSessions.forEach((session) => {
    if (!session?.date || !session.date.startsWith(datePrefix) || !Array.isArray(session.members)) {
      return;
    }
    const matched = session.members.find(
      (m) =>
        m.userId === user.id ||
        (cleanName && (m.userName || '').trim().toLowerCase() === cleanName)
    );
    if (matched) {
      total += getAttendanceMemberXp(matched.status, matched.arrivalCategory, matched.xpAwarded);
    }
  });

  return roundXp(total);
}

function computeUserPriorYearsLogXp(
  user: ActiveUser,
  currentYear: number,
  attendanceSessions: HalaqahAttendanceSession[] = []
): number {
  let total = 0;
  if (user.dailyCompletions && typeof user.dailyCompletions === 'object') {
    Object.entries(user.dailyCompletions).forEach(([dateKey, tasksMap]) => {
      const yr = Number(dateKey.slice(0, 4));
      if (!Number.isFinite(yr) || yr >= currentYear || !tasksMap || typeof tasksMap !== 'object') return;
      Object.values(tasksMap).forEach((rec) => {
        if (rec?.completed) {
          total += Number(rec.xp) || 0;
        }
      });
    });
  }

  const cleanName = (user.name || '').trim().toLowerCase();
  attendanceSessions.forEach((session) => {
    if (!session?.date || !Array.isArray(session.members)) return;
    const yr = Number(session.date.slice(0, 4));
    if (!Number.isFinite(yr) || yr >= currentYear) return;
    const matched = session.members.find(
      (m) =>
        m.userId === user.id ||
        (cleanName && (m.userName || '').trim().toLowerCase() === cleanName)
    );
    if (matched) {
      total += getAttendanceMemberXp(matched.status, matched.arrivalCategory, matched.xpAwarded);
    }
  });

  return roundXp(total);
}

export function getUserCurrentYearXp(user: ActiveUser, now: Date = new Date()): number {
  return ensureUserYearlyScoreCycle(user, now).user.totalXp || 0;
}

/**
 * Computes a user's full accumulated XP for `targetYear` through December 31
 * (BEFORE the January 1 00:00 annual reset).
 */
export function getUserPreResetYearXp(
  user: ActiveUser,
  targetYear: number,
  attendanceSessions: HalaqahAttendanceSession[] = []
): number {
  const yearStr = String(targetYear);
  const storedRaw = user.yearlyXpHistory?.[yearStr];
  const storedYearXp = typeof storedRaw === 'number' ? roundXp(storedRaw) : 0;
  const hasDecrementInYear = Boolean(user.lastScoreDecrementAt?.startsWith(`${yearStr}-`));

  if (hasDecrementInYear) {
    if (user.scoreYear === targetYear && typeof user.totalXp === 'number') {
      return roundXp(user.totalXp);
    }
    if (typeof storedRaw === 'number') {
      return storedYearXp;
    }
  }

  const monthlySum = getCurrentYearMonthlyXpSum(
    sanitizeNumberRecord(user.monthlyXpHistory),
    targetYear
  );
  const logXp = computeUserLogXpForPrefix(user, `${yearStr}-`, attendanceSessions);
  const unrolledTotalXp =
    user.scoreYear === targetYear || !user.scoreYear
      ? roundXp(Number(user.totalXp) || 0)
      : 0;

  return roundXp(Math.max(storedYearXp, monthlySum, logXp, unrolledTotalXp));
}

export function getUserLifetimeXp(
  user: ActiveUser,
  attendanceSessions: HalaqahAttendanceSession[] = [],
  now: Date = new Date()
): number {
  const currentYear = getCurrentCalendarYear(now);
  const { user: norm } = ensureUserYearlyScoreCycle(user, now);
  const cleanYearly = sanitizeNumberRecord(norm.yearlyXpHistory);
  const cleanMonthly = sanitizeNumberRecord(norm.monthlyXpHistory);
  const currentXp = roundXp(norm.totalXp || 0);
  const priorYearsFromHistory = getPriorYearsXpSum(cleanYearly, currentYear);
  const priorYearsFromLogs = computeUserPriorYearsLogXp(norm, currentYear, attendanceSessions);
  const priorYearsXp = Math.max(priorYearsFromHistory, priorYearsFromLogs);
  const hasPriorArchive =
    priorYearsXp > 0 || hasPriorYearsInMonthlyRecord(cleanMonthly, currentYear);

  if (!hasPriorArchive) {
    return currentXp;
  }

  return Math.max(
    roundXp(norm.lifetimeXp || 0),
    roundXp(priorYearsXp + currentXp)
  );
}

export function getUserXpForPeriod(
  user: ActiveUser,
  periodFilter: ScorePeriodFilter,
  attendanceSessions: HalaqahAttendanceSession[] = [],
  now: Date = new Date()
): number {
  const { user: norm } = ensureUserYearlyScoreCycle(user, now);

  if (periodFilter === 'current-year') {
    return norm.totalXp || 0;
  }

  if (periodFilter === 'all-time') {
    return getUserLifetimeXp(norm, attendanceSessions, now);
  }

  if (periodFilter.startsWith('year:')) {
    const yearStr = periodFilter.slice('year:'.length);
    const currentYearStr = String(getCurrentCalendarYear(now));
    if (yearStr === currentYearStr) {
      return norm.totalXp || 0;
    }
    const storedYearXp = norm.yearlyXpHistory?.[yearStr];
    if (typeof storedYearXp === 'number') {
      return roundXp(storedYearXp);
    }
    return computeUserLogXpForPrefix(norm, `${yearStr}-`, attendanceSessions);
  }

  if (periodFilter.startsWith('month:')) {
    const monthKey = periodFilter.slice('month:'.length);
    const storedMonthXp = norm.monthlyXpHistory?.[monthKey];
    const logXp = computeUserLogXpForPrefix(norm, `${monthKey}-`, attendanceSessions);
    if (typeof storedMonthXp === 'number') {
      return Math.max(roundXp(storedMonthXp), logXp);
    }
    return logXp;
  }

  return norm.totalXp || 0;
}

export function getAvailableHistoryYears(
  users: ActiveUser[],
  attendanceSessions: HalaqahAttendanceSession[] = [],
  now: Date = new Date()
): number[] {
  const years = new Set<number>([getCurrentCalendarYear(now)]);

  users.forEach((u) => {
    if (typeof u.scoreYear === 'number') years.add(u.scoreYear);
    if (u.yearlyXpHistory) {
      Object.keys(u.yearlyXpHistory).forEach((yk) => {
        const parsed = Number(yk);
        if (Number.isFinite(parsed) && parsed >= 2020 && parsed <= 2100) years.add(parsed);
      });
    }
    if (u.monthlyXpHistory) {
      Object.keys(u.monthlyXpHistory).forEach((mk) => {
        const parsed = Number(mk.slice(0, 4));
        if (Number.isFinite(parsed) && parsed >= 2020 && parsed <= 2100) years.add(parsed);
      });
    }
    if (u.dailyCompletions) {
      Object.keys(u.dailyCompletions).forEach((dk) => {
        const parsed = Number(dk.slice(0, 4));
        if (Number.isFinite(parsed) && parsed >= 2020 && parsed <= 2100) years.add(parsed);
      });
    }
    if (u.lastActiveDate && /^\d{4}/.test(u.lastActiveDate)) {
      const parsed = Number(u.lastActiveDate.slice(0, 4));
      if (Number.isFinite(parsed) && parsed >= 2020 && parsed <= 2100) years.add(parsed);
    }
  });

  attendanceSessions.forEach((s) => {
    if (s?.date && /^\d{4}/.test(s.date)) {
      const parsed = Number(s.date.slice(0, 4));
      if (Number.isFinite(parsed) && parsed >= 2020 && parsed <= 2100) years.add(parsed);
    }
  });

  return Array.from(years).sort((a, b) => b - a);
}

export function getAvailableHistoryMonths(
  users: ActiveUser[],
  attendanceSessions: HalaqahAttendanceSession[] = [],
  now: Date = new Date()
): string[] {
  const months = new Set<string>([getCurrentYearMonthKey(now)]);
  const MONTH_REGEX = /^\d{4}-\d{2}$/;

  users.forEach((u) => {
    if (u.monthlyXpHistory) {
      Object.keys(u.monthlyXpHistory).forEach((mk) => {
        if (MONTH_REGEX.test(mk)) months.add(mk);
      });
    }
    if (u.dailyCompletions) {
      Object.keys(u.dailyCompletions).forEach((dk) => {
        const mk = dk.slice(0, 7);
        if (MONTH_REGEX.test(mk)) months.add(mk);
      });
    }
    if (u.lastActiveDate && /^\d{4}-\d{2}/.test(u.lastActiveDate)) {
      months.add(u.lastActiveDate.slice(0, 7));
    }
  });

  attendanceSessions.forEach((s) => {
    if (s?.date && /^\d{4}-\d{2}/.test(s.date)) {
      months.add(s.date.slice(0, 7));
    }
  });

  return Array.from(months).sort((a, b) => b.localeCompare(a));
}

/**
 * Evaluates whether the employee is within the H-14 year-end reset reminder window
 * (18 Dec – 31 Dec) or the New Year fresh-start window (1 Jan – 7 Jan), returning warm
 * motivational Indonesian copy ("kata-kata semangat") and countdown info.
 */
export function getYearlyResetNoticeInfo(
  user?: ActiveUser,
  now: Date = new Date()
): YearlyResetNoticeInfo {
  const currentYear = getCurrentCalendarYear(now);
  const nextYear = currentYear + 1;
  const resetDateLabel = `1 Januari ${nextYear}, 00:00`;

  const todayMidnight = new Date(currentYear, now.getMonth(), now.getDate(), 0, 0, 0, 0);
  const nextResetMidnight = new Date(nextYear, 0, 1, 0, 0, 0, 0);
  const daysRemaining = Math.max(
    1,
    Math.round((nextResetMidnight.getTime() - todayMidnight.getTime()) / (24 * 60 * 60 * 1000))
  );

  const prevYear = currentYear - 1;
  const archivedPrevXp = roundXp(user?.yearlyXpHistory?.[String(prevYear)] || 0);
  const isEarlyJanuary = now.getMonth() === 0 && now.getDate() <= 7;

  if (daysRemaining === 1) {
    return {
      currentYear,
      nextYear,
      daysRemaining,
      isNearReset: true,
      isNewYearFreshStart: false,
      milestoneKey: 'h1',
      resetDateLabel,
      headline: `Hari Terakhir Tahun ${currentYear}! Reset Otomatis Pukul 00:00`,
      message: `Skor XP tahun ${currentYear} akan otomatis kembali ke 0 tepat pada 1 Januari ${nextYear} pukul 00:00 untuk memulai periode baru. Tenang, seluruh riwayat skor Anda tetap tersimpan rapi di Dept HX.`,
      encouragementQuote:
        'Tutup tahun ini dengan amal terbaik! Semoga setiap shalat, dzikir, dan tilawah Anda menjadi pemberat amal shalih & pembuka keberkahan di tahun yang baru.'
    };
  }

  if (daysRemaining <= 7) {
    return {
      currentYear,
      nextYear,
      daysRemaining,
      isNearReset: true,
      isNewYearFreshStart: false,
      milestoneKey: 'h7',
      resetDateLabel,
      headline: `Pekan Terakhir ${currentYear} • Skor Reset ${daysRemaining} Hari Lagi`,
      message: `Pada ${resetDateLabel}, skor aktif karyawan akan otomatis kembali ke 0 untuk periode ${nextYear}. Riwayat pencapaian Anda tahun ${currentYear} tetap tersimpan aman di Human Experience.`,
      encouragementQuote:
        'Semangat terus di pekan penghujung tahun! Jangan kendorkan istiqamah—finish strong dengan ibadah terbaik sebelum lembaran baru dimulai.'
    };
  }

  if (daysRemaining <= 14) {
    return {
      currentYear,
      nextYear,
      daysRemaining,
      isNearReset: true,
      isNewYearFreshStart: false,
      milestoneKey: 'h14',
      resetDateLabel,
      headline: `Info Periode: Skor Tahun ${currentYear} Reset ${daysRemaining} Hari Lagi`,
      message: `Menyambut tahun ${nextYear}, ringkasan skor aktif di halaman karyawan akan otomatis di-reset ke 0 pada ${resetDateLabel}. Seluruh riwayat skor Anda tetap tercatat permanen di Dept HX.`,
      encouragementQuote:
        'Terus jaga semangat istiqamah! Setiap kebaikan kecil yang dijaga konsisten hingga akhir tahun adalah bukti kesungguhan hati kepada Allah.'
    };
  }

  if (isEarlyJanuary && archivedPrevXp > 0) {
    return {
      currentYear,
      nextYear,
      daysRemaining,
      isNearReset: false,
      isNewYearFreshStart: true,
      milestoneKey: 'new-year',
      resetDateLabel,
      archivedPrevYear: prevYear,
      archivedPrevXp,
      headline: `Bismillah, Lembaran Baru ${currentYear} Dimulai!`,
      message: `Skor aktif Anda telah di-reset ke 0 untuk periode tahun ${currentYear}. Rekap skor tahun ${prevYear} Anda (${archivedPrevXp.toLocaleString('id-ID')} XP) tetap tersimpan rapi di Human Experience.`,
      encouragementQuote:
        'Tahun baru, semangat baru, tekad lebih kuat! Mari mulai hari-hari awal tahun ini dengan shalat tepat waktu, tilawah, dan istiqamah terbaik.'
    };
  }

  return {
    currentYear,
    nextYear,
    daysRemaining,
    isNearReset: false,
    isNewYearFreshStart: false,
    milestoneKey: 'none',
    resetDateLabel,
    headline: `Periode Skor Tahun ${currentYear}`,
    message: `Skor aktif berlaku untuk periode ${currentYear} dan otomatis di-reset pada ${resetDateLabel}.`,
    encouragementQuote: 'Tetap istiqamah dan semangat mengumpulkan amal terbaik setiap hari!'
  };
}
