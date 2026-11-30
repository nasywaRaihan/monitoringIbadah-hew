import { ActiveUser } from '../types';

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

export interface StreakCalculationResult {
  streakDays: number;
  longestStreak: number;
  lastActiveDate: string;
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
 * Evaluates current streak on app load.
 * Rule: If the user missed 1 full day (yesterday had no activity at all),
 * then any previous streak is broken (0 before filling today, and starts at 1 once they fill today).
 */
export function evaluateStreakOnLoad(user: ActiveUser): {
  currentStreak: number;
  isStreakAtRisk: boolean;
  isActiveToday: boolean;
} {
  const today = getLocalDateString();
  const yesterday = getYesterdayDateString();
  const isDoneToday =
    wasUserActiveOnDate(user, today) || hasUserCompletedIbadahToday(user.id, user);
  const isDoneYesterday = wasUserActiveOnDate(user, yesterday);

  if (isDoneToday) {
    // If yesterday they didn't fill anything at all, today's streak must start from 1
    if (!isDoneYesterday) {
      return {
        currentStreak: 1,
        isStreakAtRisk: false,
        isActiveToday: true,
      };
    }
    return {
      currentStreak: Math.max(2, user.streakDays || 2),
      isStreakAtRisk: false,
      isActiveToday: true,
    };
  }

  // Active yesterday, today is still pending
  if (isDoneYesterday) {
    return {
      currentStreak: Math.max(1, user.streakDays || 1),
      isStreakAtRisk: true,
      isActiveToday: false,
    };
  }

  // Missed yesterday (1 full day without filling anything) and hasn't filled today yet -> reset to 0 (starts from 1 when they fill today)
  return {
    currentStreak: 0,
    isStreakAtRisk: (user.streakDays || 0) > 0 || Boolean(user.lastActiveDate),
    isActiveToday: false,
  };
}

/**
 * Updates streak when a user completes a daily ibadah (prayer, dhikr, fasting, recitation).
 * Rule: If yesterday the user did not fill anything at all, the streak strictly starts from 1.
 */
export function recordDailyActivityStreak(user: ActiveUser): StreakCalculationResult {
  const today = getLocalDateString();
  const yesterday = getYesterdayDateString();
  const currentStreak = user.streakDays || 0;
  const longestStreak = user.longestStreak || currentStreak || 1;

  const wasActiveYesterday = wasUserActiveOnDate(user, yesterday);
  const wasAlreadyActiveToday =
    wasUserActiveOnDate(user, today) || hasUserCompletedIbadahToday(user.id, user);

  const activeDates = Array.isArray(user.activeDates) ? [...user.activeDates] : [];
  if (user.lastActiveDate && !activeDates.includes(user.lastActiveDate)) {
    activeDates.push(user.lastActiveDate);
  }
  if (!activeDates.includes(today)) {
    activeDates.push(today);
  }

  // Keep last 60 days
  if (activeDates.length > 60) {
    activeDates.splice(0, activeDates.length - 60);
  }

  // 1. Missed yesterday (1 day without filling anything) -> Streak ALWAYS starts from 1 today
  if (!wasActiveYesterday) {
    return {
      streakDays: 1,
      longestStreak: Math.max(longestStreak, 1),
      lastActiveDate: today,
      activeDates,
      isNewDayStreak: !wasAlreadyActiveToday,
      statusMessage: !wasAlreadyActiveToday
        ? `Bismillah! Memulai runtutan amalan dari Hari ke-1. Tetap istiqamah!`
        : `Alhamdulillah! Ibadah hari ini bertambah. Runtutan 1 hari aktif.`,
    };
  }

  // 2. Was active yesterday AND already recorded activity earlier today -> keep today's streak
  if (wasAlreadyActiveToday && user.lastActiveDate === today) {
    const validStreak = Math.max(2, currentStreak);
    return {
      streakDays: validStreak,
      longestStreak: Math.max(longestStreak, validStreak),
      lastActiveDate: today,
      activeDates,
      isNewDayStreak: false,
      statusMessage: `Alhamdulillah! Ibadah hari ini bertambah. Runtutan ${validStreak} hari aktif.`,
    };
  }

  // 3. Active yesterday & first completion today -> streak increments by 1
  const newStreak = Math.max(1, currentStreak) + 1;
  const newLongest = Math.max(longestStreak, newStreak);
  return {
    streakDays: newStreak,
    longestStreak: newLongest,
    lastActiveDate: today,
    activeDates,
    isNewDayStreak: true,
    statusMessage: `🔥 MashaAllah! Runtutan istiqamah bertambah: ${newStreak} hari berturut-turut!`,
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
