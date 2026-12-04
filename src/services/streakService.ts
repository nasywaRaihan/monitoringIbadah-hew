import { ActiveUser } from '../types';

const DATE_KEY_REGEX = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Helper to get local date string YYYY-MM-DD
 * Using local time avoids UTC day shifting across timezones (e.g. WIB / UTC+7).
 */
export function getLocalDateString(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getYesterdayDateString(date: Date = new Date()): string {
  const yesterday = new Date(date);
  yesterday.setDate(yesterday.getDate() - 1);
  return getLocalDateString(yesterday);
}

/**
 * Shifts a YYYY-MM-DD local calendar string by deltaDays without UTC timezone drift.
 */
export function addDaysToLocalDateString(dateStr: string, deltaDays: number): string {
  if (!DATE_KEY_REGEX.test(dateStr)) {
    const fallback = new Date();
    fallback.setDate(fallback.getDate() + deltaDays);
    return getLocalDateString(fallback);
  }
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d + deltaDays);
  return getLocalDateString(dt);
}

export interface StreakCalculationResult {
  streakDays: number;
  longestStreak: number;
  lastActiveDate: string;
  streakResetDate?: string;
  activeDates: string[];
  isNewDayStreak: boolean;
  statusMessage: string;
}

/**
 * Validates that a completion record was genuinely completed on the target local calendar date (YYYY-MM-DD).
 * Prevents yesterday's completions (e.g. from UTC vs WIB timezone offset) from appearing checked on a new day.
 */
export function isCompletionValidForDate(
  comp: { completed?: boolean; completedAt?: string } | undefined,
  targetDateStr: string
): boolean {
  if (!comp || !comp.completed) return false;
  if (!comp.completedAt) return false;
  const parsed = new Date(comp.completedAt);
  if (Number.isNaN(parsed.getTime())) return false;
  return getLocalDateString(parsed) === targetDateStr;
}

/**
 * Checks whether the user has completed at least one ibadah task or recitation today (local calendar day).
 */
export function hasUserCompletedIbadahToday(userId: string, user?: ActiveUser): boolean {
  try {
    const todayStr = getLocalDateString();

    if (user?.dailyCompletions) {
      const fromCloudLocal = user.dailyCompletions[todayStr];
      if (
        fromCloudLocal &&
        Object.values(fromCloudLocal).some((c) => isCompletionValidForDate(c, todayStr))
      ) {
        return true;
      }
    }

    const raw = localStorage.getItem(`noorworship_completions_${userId}_${todayStr}`);
    if (raw) {
      const completions: Record<string, { completed?: boolean; completedAt?: string }> = JSON.parse(raw);
      if (Object.values(completions).some((c) => isCompletionValidForDate(c, todayStr))) {
        return true;
      }
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * Collects all verified YYYY-MM-DD dates where the user had ibadah / tilawah activity.
 */
export function collectUserActiveDateSet(user: ActiveUser | undefined): Set<string> {
  const activeSet = new Set<string>();
  if (!user) return activeSet;

  if (Array.isArray(user.activeDates)) {
    user.activeDates.forEach((d) => {
      if (typeof d === 'string' && DATE_KEY_REGEX.test(d)) {
        activeSet.add(d);
      }
    });
  }

  if (typeof user.lastActiveDate === 'string' && DATE_KEY_REGEX.test(user.lastActiveDate)) {
    activeSet.add(user.lastActiveDate);
  }

  if (user.dailyCompletions && typeof user.dailyCompletions === 'object') {
    Object.entries(user.dailyCompletions).forEach(([dateKey, entriesMap]) => {
      if (!DATE_KEY_REGEX.test(dateKey) || !entriesMap || typeof entriesMap !== 'object') return;
      const anyValid = Object.values(entriesMap).some((c) =>
        c?.completedAt ? isCompletionValidForDate(c, dateKey) : Boolean(c?.completed)
      );
      if (anyValid) {
        activeSet.add(dateKey);
      }
    });
  }

  if (user.id && hasUserCompletedIbadahToday(user.id, user)) {
    activeSet.add(getLocalDateString());
  }

  return activeSet;
}

/**
 * Checks whether the user had any completed ibadah on a specific local date (YYYY-MM-DD).
 */
export function wasUserActiveOnDate(user: ActiveUser | undefined, targetDateStr: string): boolean {
  if (!user || !targetDateStr) return false;

  try {
    const fromCloudOrUser = user.dailyCompletions?.[targetDateStr];
    if (fromCloudOrUser) {
      const entries = Object.values(fromCloudOrUser);
      if (
        entries.some((c) =>
          c?.completedAt ? isCompletionValidForDate(c, targetDateStr) : Boolean(c?.completed)
        )
      ) {
        return true;
      }
    }

    if (user.id) {
      const raw = localStorage.getItem(`noorworship_completions_${user.id}_${targetDateStr}`);
      if (raw) {
        const completions: Record<string, { completed?: boolean; completedAt?: string }> =
          JSON.parse(raw);
        if (
          Object.values(completions).some((c) =>
            c?.completedAt ? isCompletionValidForDate(c, targetDateStr) : Boolean(c?.completed)
          )
        ) {
          return true;
        }
      }
    }

    if (Array.isArray(user.activeDates) && user.activeDates.includes(targetDateStr)) {
      return true;
    }

    if (user.lastActiveDate === targetDateStr) {
      return true;
    }

    return false;
  } catch {
    return false;
  }
}

/**
 * Counts consecutive active calendar days ending on `endDateStr` (inclusive).
 */
export function countContiguousActiveDays(activeSet: Set<string>, endDateStr: string): number {
  if (!DATE_KEY_REGEX.test(endDateStr) || !activeSet.has(endDateStr)) return 0;
  let count = 0;
  let cursor = endDateStr;
  while (count < 3650 && activeSet.has(cursor)) {
    count++;
    cursor = addDaysToLocalDateString(cursor, -1);
  }
  return count;
}

/**
 * Resolves the true active streak count ending on `anchorDateStr` (`today` or `yesterday`).
 * Ensures that once a streak has broken and restarted from 1, subsequent days ALWAYS continue
 * sequentially (2, 3, 4, ...) rather than reverting to `longestStreak` or a stale cached `streakDays`.
 */
function resolveTrueContiguousStreak(
  user: ActiveUser,
  activeSet: Set<string>,
  anchorDateStr: string,
  contiguousCount: number,
  options?: { isAdvancingNewDay?: boolean }
): { streak: number; effectiveResetDate?: string } {
  if (contiguousCount <= 0) {
    return {
      streak: 0,
      effectiveResetDate: user.streakResetDate,
    };
  }

  const streakRunStartDate = addDaysToLocalDateString(anchorDateStr, -(contiguousCount - 1));
  const firstMissingBeforeRun = addDaysToLocalDateString(anchorDateStr, -contiguousCount);

  let hasOlderActivityBeforeGap = false;
  for (const d of activeSet) {
    if (d < firstMissingBeforeRun) {
      hasOlderActivityBeforeGap = true;
      break;
    }
  }

  const wasResetInOrAfterRun = Boolean(
    user.streakResetDate &&
      DATE_KEY_REGEX.test(user.streakResetDate) &&
      user.streakResetDate >= streakRunStartDate
  );

  // If the user explicitly restarted in this run OR there is any gap before this run,
  // OR if their stored streak is already within the contiguous calendar count,
  // strictly return `contiguousCount` (e.g. 1 -> 2 -> 3 ...).
  const storedStreak = Math.max(0, user.streakDays || 0);
  if (hasOlderActivityBeforeGap || wasResetInOrAfterRun || storedStreak <= contiguousCount) {
    return {
      streak: contiguousCount,
      effectiveResetDate: wasResetInOrAfterRun
        ? user.streakResetDate
        : hasOlderActivityBeforeGap
        ? streakRunStartDate
        : user.streakResetDate,
    };
  }

  // Legacy unbroken continuity (e.g. account had streakDays before activeDates tracked full history,
  // with NO missed days and NO reset date).
  const legacyTarget = options?.isAdvancingNewDay ? storedStreak + 1 : storedStreak;
  return {
    streak: Math.max(contiguousCount, legacyTarget),
    effectiveResetDate: user.streakResetDate,
  };
}

/**
 * Evaluates current streak on app load.
 * Rule: If the user missed 1 full day (yesterday had no activity at all),
 * then any previous streak is broken (0 before filling today, and starts at 1 once they fill today).
 * Once restarted from 1, consecutive days strictly continue 2, 3, 4... (never jumping back to longestStreak).
 */
export function evaluateStreakOnLoad(user: ActiveUser): {
  currentStreak: number;
  isStreakAtRisk: boolean;
  isActiveToday: boolean;
  streakResetDate?: string;
} {
  const today = getLocalDateString();
  const yesterday = getYesterdayDateString();
  const activeSet = collectUserActiveDateSet(user);
  const isDoneToday = activeSet.has(today) || hasUserCompletedIbadahToday(user.id, user);
  if (isDoneToday) activeSet.add(today);
  const isDoneYesterday = activeSet.has(yesterday);

  if (isDoneToday) {
    // If yesterday they didn't fill anything at all, today's streak strictly starts from 1
    if (!isDoneYesterday) {
      return {
        currentStreak: 1,
        isStreakAtRisk: false,
        isActiveToday: true,
        streakResetDate: today,
      };
    }

    const contiguousToday = countContiguousActiveDays(activeSet, today);
    const resolved = resolveTrueContiguousStreak(user, activeSet, today, contiguousToday);
    return {
      currentStreak: Math.max(1, resolved.streak),
      isStreakAtRisk: false,
      isActiveToday: true,
      streakResetDate: resolved.effectiveResetDate,
    };
  }

  // Active yesterday, today is still pending
  if (isDoneYesterday) {
    const contiguousYesterday = countContiguousActiveDays(activeSet, yesterday);
    const resolved = resolveTrueContiguousStreak(user, activeSet, yesterday, contiguousYesterday);
    return {
      currentStreak: Math.max(1, resolved.streak),
      isStreakAtRisk: true,
      isActiveToday: false,
      streakResetDate: resolved.effectiveResetDate,
    };
  }

  // Missed yesterday (1 full day without filling anything) and hasn't filled today yet -> reset to 0
  return {
    currentStreak: 0,
    isStreakAtRisk: (user.streakDays || 0) > 0 || Boolean(user.lastActiveDate),
    isActiveToday: false,
    streakResetDate: (user.streakDays || 0) > 0 ? today : user.streakResetDate,
  };
}

/**
 * Updates streak when a user completes a daily ibadah (prayer, dhikr, fasting, recitation).
 * Rule:
 * - If yesterday the user did not fill anything at all, streak strictly starts from 1.
 * - If yesterday was active (e.g. Day 1 after reset), today becomes 2, then 3, etc. — never jumping back to longestStreak.
 */
export function recordDailyActivityStreak(user: ActiveUser): StreakCalculationResult {
  const today = getLocalDateString();
  const yesterday = getYesterdayDateString();
  const historicalLongest = Math.max(0, user.longestStreak || 0);

  const activeSet = collectUserActiveDateSet(user);
  const wasActiveYesterday = activeSet.has(yesterday);
  const isFirstUpdateForToday = user.lastActiveDate !== today;

  // Record today into activeDates & activeSet
  activeSet.add(today);
  const activeDatesSet = new Set<string>(
    Array.isArray(user.activeDates) ? user.activeDates.filter((d) => DATE_KEY_REGEX.test(d)) : []
  );
  if (user.lastActiveDate && DATE_KEY_REGEX.test(user.lastActiveDate)) {
    activeDatesSet.add(user.lastActiveDate);
  }
  activeDatesSet.add(today);
  const activeDates = Array.from(activeDatesSet).sort();

  // Keep last 365 days so historical breaks remain verifiable long-term
  if (activeDates.length > 365) {
    activeDates.splice(0, activeDates.length - 365);
  }

  // 1. Missed yesterday (1 day without filling anything) -> Streak ALWAYS starts from 1 today
  if (!wasActiveYesterday) {
    return {
      streakDays: 1,
      longestStreak: Math.max(historicalLongest, 1),
      lastActiveDate: today,
      streakResetDate: today,
      activeDates,
      isNewDayStreak: isFirstUpdateForToday,
      statusMessage: isFirstUpdateForToday
        ? `Bismillah! Memulai runtutan amalan dari Hari ke-1. Tetap istiqamah!`
        : `Alhamdulillah! Ibadah hari ini bertambah. Runtutan 1 hari aktif.`,
    };
  }

  // 2. Was active yesterday -> compute true contiguous streak ending today (1 -> 2 -> 3 ...)
  const contiguousToday = countContiguousActiveDays(activeSet, today);
  const resolved = resolveTrueContiguousStreak(user, activeSet, today, contiguousToday, {
    isAdvancingNewDay: isFirstUpdateForToday,
  });
  const newStreak = Math.max(2, resolved.streak);
  const newLongest = Math.max(historicalLongest, newStreak);

  return {
    streakDays: newStreak,
    longestStreak: newLongest,
    lastActiveDate: today,
    streakResetDate: resolved.effectiveResetDate,
    activeDates,
    isNewDayStreak: isFirstUpdateForToday,
    statusMessage: isFirstUpdateForToday
      ? `🔥 MashaAllah! Runtutan istiqamah bertambah: ${newStreak} hari berturut-turut!`
      : `Alhamdulillah! Ibadah hari ini bertambah. Runtutan ${newStreak} hari aktif.`,
  };
}

export interface DayOverview {
  dayName: string;
  dayShort: string;
  dateNumber: number;
  dateStr: string;
  isActive: boolean;
  isToday: boolean;
  isFuture: boolean;
}

/**
 * Builds the 7-day overview for the current week or the last 7 days.
 */
export function getWeeklyStreakDays(user: ActiveUser): DayOverview[] {
  const today = new Date();
  const todayStr = getLocalDateString(today);

  const days: DayOverview[] = [];
  const dayNames = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
  const dayNamesFull = ['Ahad', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];

  // Calculate past 6 days + today
  for (let i = 6; i >= 0; i--) {
    const d = new Date();
    d.setDate(today.getDate() - i);
    const dateStr = getLocalDateString(d);
    const dayOfWeek = d.getDay();
    const isDayActive =
      wasUserActiveOnDate(user, dateStr) ||
      (dateStr === todayStr && hasUserCompletedIbadahToday(user.id, user));

    days.push({
      dayName: dayNamesFull[dayOfWeek],
      dayShort: dayNames[dayOfWeek],
      dateNumber: d.getDate(),
      dateStr,
      isActive: isDayActive,
      isToday: dateStr === todayStr,
      isFuture: false,
    });
  }

  return days;
}
