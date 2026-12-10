import React, { useMemo, useState, useEffect, useRef } from 'react';
import {
  ResponsiveContainer,
  ComposedChart,
  Area,
  Bar,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip
} from 'recharts';
import { ActiveUser, HalaqahAttendanceSession } from '../types';
import { getLocalDateString, evaluateStreakOnLoad } from '../services/streakService';
import {
  getAvailableHistoryYears,
  getUserLifetimeXp,
  getUserCurrentYearXp,
  getUserXpForPeriod
} from '../services/scorePeriodService';

export interface HalaqahAnalyticsChartProps {
  users: ActiveUser[];
  allEmployees?: ActiveUser[];
  halaqahNames?: string[];
  attendanceSessions?: HalaqahAttendanceSession[];
  isDeptHX?: boolean;
  scopeLabel: string;
  allowPeriodToggle?: boolean;
  allowPersonMode?: boolean;
  defaultPeriod?: 'weekly' | 'monthly' | 'yearly';
}

interface DailyChartPoint {
  dateKey: string;
  label: string;
  fullDate: string;
  xp: number;
  streak: number;
  activeCount: number;
}

interface MemberComparisonPoint {
  name: string;
  shortName: string;
  xp: number;
  streak: number;
  halaqah: string;
}

const SHORT_DAY_ID = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
const SHORT_MONTH_ID = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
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

function addDaysToDateKey(dateKey: string, deltaDays: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  dt.setDate(dt.getDate() + deltaDays);
  return getLocalDateString(dt);
}

function formatAxisLabel(dateKey: string, period: 'weekly' | 'monthly' | 'yearly'): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  if (period === 'weekly') {
    return `${SHORT_DAY_ID[dt.getDay()]} ${d}`;
  }
  if (period === 'yearly') {
    return SHORT_MONTH_ID[dt.getMonth()] || '';
  }
  return `${d} ${SHORT_MONTH_ID[dt.getMonth()] || ''}`;
}

function formatFullDateId(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  return `${SHORT_DAY_ID[dt.getDay()]}, ${d} ${SHORT_MONTH_ID[dt.getMonth()] || ''} ${y}`;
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

function computeUserDailyMaps(
  user: ActiveUser,
  attendanceSessions: HalaqahAttendanceSession[]
): {
  xpByDate: Map<string, number>;
  activeDateSet: Set<string>;
} {
  const xpByDate = new Map<string, number>();
  const activeDateSet = new Set<string>();
  const userNameNorm = (user.name || '').trim().toLowerCase();

  // 1. Collect activeDates
  if (Array.isArray(user.activeDates)) {
    user.activeDates.forEach((d) => {
      if (d) activeDateSet.add(d);
    });
  }
  if (user.lastActiveDate) {
    activeDateSet.add(user.lastActiveDate);
  }

  // 2. Collect dailyCompletions XP & active dates
  if (user.dailyCompletions && typeof user.dailyCompletions === 'object') {
    Object.entries(user.dailyCompletions).forEach(([dateKey, tasksMap]) => {
      if (!tasksMap || typeof tasksMap !== 'object') return;
      let dayXp = 0;
      let anyCompleted = false;
      Object.values(tasksMap).forEach((rec) => {
        if (rec && rec.completed) {
          anyCompleted = true;
          dayXp += Number(rec.xp) || 0;
        }
      });
      if (anyCompleted) {
        activeDateSet.add(dateKey);
      }
      if (dayXp > 0) {
        xpByDate.set(dateKey, (xpByDate.get(dateKey) || 0) + dayXp);
      }
    });
  }

  // 3. LocalStorage fallback for today's completions if not yet in dailyCompletions
  const todayKey = getLocalDateString();
  if (!user.dailyCompletions?.[todayKey] && user.id) {
    try {
      const raw = localStorage.getItem(`noorworship_completions_${user.id}_${todayKey}`);
      if (raw) {
        const parsed = JSON.parse(raw) as Record<string, { completed?: boolean; xp?: number }>;
        let todayLocalXp = 0;
        let hasDone = false;
        Object.values(parsed).forEach((rec) => {
          if (rec?.completed) {
            hasDone = true;
            todayLocalXp += Number(rec.xp) || 0;
          }
        });
        if (hasDone) activeDateSet.add(todayKey);
        if (todayLocalXp > 0) {
          xpByDate.set(todayKey, (xpByDate.get(todayKey) || 0) + todayLocalXp);
        }
      }
    } catch {}
  }

  // 4. Add attendance session XP & active status
  attendanceSessions.forEach((session) => {
    if (!session?.date || !Array.isArray(session.members)) return;
    const member = session.members.find(
      (m) =>
        m.userId === user.id ||
        (userNameNorm && (m.userName || '').trim().toLowerCase() === userNameNorm)
    );
    if (!member) return;
    const attXp = getAttendanceMemberXp(member.status, member.arrivalCategory, member.xpAwarded);
    if (attXp > 0) {
      xpByDate.set(session.date, (xpByDate.get(session.date) || 0) + attXp);
    }
    if (member.status !== 'alpa') {
      activeDateSet.add(session.date);
    }
  });

  // 5. Backfill contiguous streak days ending at lastActiveDate (or today) if evaluated streak > activeDates tail
  const declaredStreak = Math.max(0, evaluateStreakOnLoad(user).currentStreak || 0);
  if (declaredStreak > 0) {
    const anchorDate = user.lastActiveDate || todayKey;
    for (let i = 0; i < declaredStreak; i++) {
      activeDateSet.add(addDaysToDateKey(anchorDate, -i));
    }
  }

  return { xpByDate, activeDateSet };
}

function getStreakAtDate(activeDateSet: Set<string>, targetDate: string): number {
  if (!activeDateSet.has(targetDate)) return 0;
  let count = 0;
  let cursor = targetDate;
  while (count < 365 && activeDateSet.has(cursor)) {
    count++;
    cursor = addDaysToDateKey(cursor, -1);
  }
  return count;
}

export const HalaqahAnalyticsChart: React.FC<HalaqahAnalyticsChartProps> = ({
  users,
  allEmployees,
  halaqahNames = [],
  attendanceSessions = [],
  isDeptHX = false,
  scopeLabel,
  allowPeriodToggle = isDeptHX,
  allowPersonMode = isDeptHX,
  defaultPeriod = 'weekly'
}) => {
  const [period, setPeriod] = useState<'weekly' | 'monthly' | 'yearly'>(defaultPeriod);
  const [hxMode, setHxMode] = useState<'keseluruhan' | 'per-orang'>('keseluruhan');
  const [chartView, setChartView] = useState<'trend' | 'members'>('trend');
  const [selectedHalaqah, setSelectedHalaqah] = useState<string>('all');
  const [selectedUserId, setSelectedUserId] = useState<string>('');
  const [selectedHistoryYear, setSelectedHistoryYear] = useState<string>('rolling');
  const [isHistoryYearDropdownOpen, setIsHistoryYearDropdownOpen] = useState<boolean>(false);
  const historyYearDropdownRef = useRef<HTMLDivElement | null>(null);
  const [isHalaqahDropdownOpen, setIsHalaqahDropdownOpen] = useState<boolean>(false);
  const halaqahDropdownRef = useRef<HTMLDivElement | null>(null);
  const [isPersonDropdownOpen, setIsPersonDropdownOpen] = useState<boolean>(false);
  const [personSearchQuery, setPersonSearchQuery] = useState<string>('');
  const personDropdownRef = useRef<HTMLDivElement | null>(null);
  const personSearchInputRef = useRef<HTMLInputElement | null>(null);

  const memberPool = useMemo(() => {
    const source = (allEmployees && allEmployees.length > 0 ? allEmployees : users).filter(
      (u) => u.role === 'member'
    );
    return [...source].sort((a, b) => getUserCurrentYearXp(b) - getUserCurrentYearXp(a));
  }, [allEmployees, users]);

  const availableYears = useMemo(
    () => getAvailableHistoryYears(memberPool, attendanceSessions),
    [memberPool, attendanceSessions]
  );

  const halaqahMemberCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const member of memberPool) {
      const key = (member.halaqah || '').trim().toLowerCase();
      if (!key) continue;
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    return counts;
  }, [memberPool]);

  // Close custom dropdowns on outside click or Escape key
  useEffect(() => {
    if (!isHalaqahDropdownOpen && !isPersonDropdownOpen && !isHistoryYearDropdownOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (halaqahDropdownRef.current && !halaqahDropdownRef.current.contains(event.target as Node)) {
        setIsHalaqahDropdownOpen(false);
      }
      if (personDropdownRef.current && !personDropdownRef.current.contains(event.target as Node)) {
        setIsPersonDropdownOpen(false);
      }
      if (historyYearDropdownRef.current && !historyYearDropdownRef.current.contains(event.target as Node)) {
        setIsHistoryYearDropdownOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsHalaqahDropdownOpen(false);
        setIsPersonDropdownOpen(false);
        setIsHistoryYearDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isHalaqahDropdownOpen, isPersonDropdownOpen, isHistoryYearDropdownOpen]);

  useEffect(() => {
    if (!isPersonDropdownOpen) {
      setPersonSearchQuery('');
      return;
    }
    const timer = window.setTimeout(() => {
      personSearchInputRef.current?.focus();
    }, 40);
    return () => window.clearTimeout(timer);
  }, [isPersonDropdownOpen]);

  const filteredPersonPool = useMemo(() => {
    const q = personSearchQuery.trim().toLowerCase();
    if (!q) return memberPool;
    return memberPool.filter(
      (u) =>
        u.name.toLowerCase().includes(q) ||
        (u.halaqah || '').toLowerCase().includes(q)
    );
  }, [memberPool, personSearchQuery]);

  // Keep selectedUserId valid in Per Orang mode
  useEffect(() => {
    if (memberPool.length === 0) {
      if (selectedUserId) setSelectedUserId('');
      return;
    }
    const firstId = memberPool[0]?.id;
    if (firstId && (!selectedUserId || !memberPool.some((u) => u.id === selectedUserId))) {
      if (selectedUserId !== firstId) {
        setSelectedUserId(firstId);
      }
    }
  }, [memberPool, selectedUserId]);

  const effectiveUsers = useMemo(() => {
    if (allowPersonMode && hxMode === 'per-orang') {
      const target = memberPool.find((u) => u.id === selectedUserId);
      return target ? [target] : [];
    }
    if (isDeptHX && selectedHalaqah !== 'all') {
      const targetLower = selectedHalaqah.trim().toLowerCase();
      return memberPool.filter((u) => (u.halaqah || '').trim().toLowerCase() === targetLower);
    }
    return users.filter((u) => u.role === 'member');
  }, [allowPersonMode, hxMode, memberPool, selectedUserId, isDeptHX, selectedHalaqah, users]);

  const daysCount = period === 'monthly' ? 30 : 7;

  const { dailySeries, periodXpTotal, avgOrCurrentStreak, activeDaysOrMembersLabel } = useMemo(() => {
    const todayKey = getLocalDateString();
    const userMaps = effectiveUsers.map((u) => ({
      user: u,
      ...computeUserDailyMaps(u, attendanceSessions)
    }));

    const isSinglePerson = allowPersonMode && hxMode === 'per-orang';

    if (period === 'yearly') {
      const [todayY, todayM] = todayKey.split('-').map(Number);
      const monthBuckets: { year: number; month: number; monthKey: string; label: string; fullDate: string }[] = [];
      if (isDeptHX && selectedHistoryYear !== 'rolling' && /^\d{4}$/.test(selectedHistoryYear)) {
        const targetY = Number(selectedHistoryYear);
        for (let m = 1; m <= 12; m++) {
          const monthKey = `${targetY}-${String(m).padStart(2, '0')}`;
          monthBuckets.push({
            year: targetY,
            month: m,
            monthKey,
            label: SHORT_MONTH_ID[m - 1] || '',
            fullDate: `${FULL_MONTH_ID[m - 1] || ''} ${targetY}`
          });
        }
      } else {
        for (let offset = 11; offset >= 0; offset--) {
          const dt = new Date(todayY, (todayM || 1) - 1 - offset, 1);
          const y = dt.getFullYear();
          const m = dt.getMonth() + 1;
          const monthKey = `${y}-${String(m).padStart(2, '0')}`;
          monthBuckets.push({
            year: y,
            month: m,
            monthKey,
            label: SHORT_MONTH_ID[m - 1] || '',
            fullDate: `${FULL_MONTH_ID[m - 1] || ''} ${y}`
          });
        }
      }

      let sumYearXp = 0;
      const series: DailyChartPoint[] = monthBuckets.map((bucket) => {
        const prefix = `${bucket.monthKey}-`;
        let monthXp = 0;
        let streakPeakSum = 0;
        let activeCount = 0;

        userMaps.forEach(({ user, xpByDate, activeDateSet }) => {
          let userHasActivityInMonth = false;
          let userDailyMonthXp = 0;
          xpByDate.forEach((val, dk) => {
            if (dk.startsWith(prefix)) {
              userDailyMonthXp += val;
              if (val > 0) userHasActivityInMonth = true;
            }
          });
          const storedMonthXp = Number(user.monthlyXpHistory?.[bucket.monthKey] || 0);
          const resolvedUserMonthXp = Math.max(userDailyMonthXp, storedMonthXp);
          if (resolvedUserMonthXp > 0) {
            monthXp += resolvedUserMonthXp;
            userHasActivityInMonth = true;
          }

          let userPeakStreakInMonth = 0;
          activeDateSet.forEach((dk) => {
            if (dk.startsWith(prefix)) {
              userHasActivityInMonth = true;
              const s = getStreakAtDate(activeDateSet, dk);
              if (s > userPeakStreakInMonth) userPeakStreakInMonth = s;
            }
          });

          if (userHasActivityInMonth) {
            activeCount++;
          }
          streakPeakSum += userPeakStreakInMonth;
        });

        sumYearXp += monthXp;
        const avgOrPersonStreak =
          userMaps.length > 0 ? Math.round((streakPeakSum / userMaps.length) * 10) / 10 : 0;

        return {
          dateKey: bucket.monthKey,
          label: bucket.label,
          fullDate: bucket.fullDate,
          xp: Math.round(monthXp),
          streak: isSinglePerson ? Math.round(streakPeakSum) : avgOrPersonStreak,
          activeCount
        };
      });

      if (isSinglePerson && effectiveUsers[0]) {
        const person = effectiveUsers[0];
        const activeMonthsInWindow = series.filter((pt) => pt.streak > 0 || pt.xp > 0).length;
        return {
          dailySeries: series,
          periodXpTotal: sumYearXp,
          avgOrCurrentStreak: `${person.streakDays || 0} hari`,
          activeDaysOrMembersLabel: `${activeMonthsInWindow} / 12 bln aktif`
        };
      }

      const avgStreakNow =
        effectiveUsers.length > 0
          ? Math.round(
              (effectiveUsers.reduce((s, u) => s + (u.streakDays || 0), 0) / effectiveUsers.length) *
                10
            ) / 10
          : 0;
      const yearPrefixes = new Set(monthBuckets.map((b) => `${b.monthKey}-`));
      const monthKeySet = new Set(monthBuckets.map((b) => b.monthKey));
      const activeMembersInYear = userMaps.filter(({ user, xpByDate, activeDateSet }) => {
        for (const mk of monthKeySet) {
          if (Number(user.monthlyXpHistory?.[mk] || 0) > 0) return true;
        }
        for (const dk of activeDateSet) {
          if (yearPrefixes.has(dk.slice(0, 8))) return true;
        }
        for (const [dk, val] of xpByDate.entries()) {
          if (val > 0 && yearPrefixes.has(dk.slice(0, 8))) return true;
        }
        return false;
      }).length;

      return {
        dailySeries: series,
        periodXpTotal: sumYearXp,
        avgOrCurrentStreak: `${avgStreakNow} hari`,
        activeDaysOrMembersLabel: `${activeMembersInYear} / ${effectiveUsers.length} aktif`
      };
    }

    const dateKeys: string[] = [];
    for (let offset = daysCount - 1; offset >= 0; offset--) {
      dateKeys.push(addDaysToDateKey(todayKey, -offset));
    }

    let sumPeriodXp = 0;

    const series: DailyChartPoint[] = dateKeys.map((dateKey) => {
      let dayXp = 0;
      let streakSum = 0;
      let activeCount = 0;

      userMaps.forEach(({ xpByDate, activeDateSet }) => {
        dayXp += xpByDate.get(dateKey) || 0;
        if (activeDateSet.has(dateKey)) {
          activeCount++;
        }
        streakSum += getStreakAtDate(activeDateSet, dateKey);
      });

      sumPeriodXp += dayXp;
      const avgStreak =
        userMaps.length > 0 ? Math.round((streakSum / userMaps.length) * 10) / 10 : 0;

      return {
        dateKey,
        label: formatAxisLabel(dateKey, period),
        fullDate: formatFullDateId(dateKey),
        xp: Math.round(dayXp),
        streak: isSinglePerson
          ? userMaps[0]
            ? getStreakAtDate(userMaps[0].activeDateSet, dateKey)
            : 0
          : avgStreak,
        activeCount
      };
    });

    if (isSinglePerson && effectiveUsers[0]) {
      const person = effectiveUsers[0];
      const activeDaysInWindow = series.filter((pt) => pt.streak > 0 || pt.xp > 0).length;
      return {
        dailySeries: series,
        periodXpTotal: sumPeriodXp,
        avgOrCurrentStreak: `${person.streakDays || 0} hari`,
        activeDaysOrMembersLabel: `${activeDaysInWindow} / ${daysCount} hari aktif`
      };
    }

    const avgStreakNow =
      effectiveUsers.length > 0
        ? Math.round(
            (effectiveUsers.reduce((s, u) => s + (u.streakDays || 0), 0) / effectiveUsers.length) *
              10
          ) / 10
        : 0;
    const activeMembersInPeriod = userMaps.filter(({ xpByDate, activeDateSet }) =>
      dateKeys.some((dk) => activeDateSet.has(dk) || (xpByDate.get(dk) || 0) > 0)
    ).length;

    return {
      dailySeries: series,
      periodXpTotal: sumPeriodXp,
      avgOrCurrentStreak: `${avgStreakNow} hari`,
      activeDaysOrMembersLabel: `${activeMembersInPeriod} / ${effectiveUsers.length} aktif`
    };
  }, [effectiveUsers, attendanceSessions, daysCount, period, allowPersonMode, hxMode, isDeptHX, selectedHistoryYear]);

  const memberComparisonData = useMemo<MemberComparisonPoint[]>(() => {
    const useArchivedYear =
      isDeptHX && period === 'yearly' && selectedHistoryYear !== 'rolling' && /^\d{4}$/.test(selectedHistoryYear);
    const resolveMemberXp = (u: ActiveUser) =>
      useArchivedYear
        ? getUserXpForPeriod(u, `year:${Number(selectedHistoryYear)}`, attendanceSessions)
        : getUserCurrentYearXp(u);

    return [...effectiveUsers]
      .sort((a, b) => resolveMemberXp(b) - resolveMemberXp(a))
      .slice(0, 10)
      .map((u) => {
        const firstWord = (u.name || 'Anggota').trim().split(/\s+/)[0] || 'Anggota';
        return {
          name: u.name,
          shortName: firstWord.length > 10 ? `${firstWord.slice(0, 9)}…` : firstWord,
          xp: Math.round(resolveMemberXp(u)),
          streak: u.streakDays || 0,
          halaqah: u.halaqah || '-'
        };
      });
  }, [effectiveUsers, isDeptHX, period, selectedHistoryYear, attendanceSessions]);

  const selectedPerson =
    allowPersonMode && hxMode === 'per-orang'
      ? memberPool.find((u) => u.id === selectedUserId)
      : undefined;

  const activeScopeSubtitle = selectedPerson
    ? `${selectedPerson.name} · ${selectedPerson.halaqah || 'Tanpa Halaqah'}`
    : isDeptHX && selectedHalaqah !== 'all'
    ? `${selectedHalaqah} · ${effectiveUsers.length} Anggota`
    : `${scopeLabel} · ${effectiveUsers.length} Anggota`;

  const totalAccumulatedXp = useMemo(
    () => effectiveUsers.reduce((sum, u) => sum + getUserCurrentYearXp(u), 0),
    [effectiveUsers]
  );

  const totalLifetimeAllTimeXp = useMemo(
    () => effectiveUsers.reduce((sum, u) => sum + getUserLifetimeXp(u, attendanceSessions), 0),
    [effectiveUsers, attendanceSessions]
  );

  const isSinglePersonMode = allowPersonMode && hxMode === 'per-orang';
  const showMembersChart = !isSinglePersonMode && chartView === 'members';

  return (
    <section className="w-full min-w-0 bg-white rounded-2xl p-4 sm:p-5 border border-[#1b4332]/10 shadow-sm space-y-4">
      {/* Header & Controls */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-sm sm:text-base font-bold text-[#012d1d] tracking-tight">
            {period === 'weekly'
              ? 'Ringkasan Mingguan'
              : period === 'monthly'
              ? 'Ringkasan Bulanan'
              : 'Ringkasan Tahunan'}
          </h3>
          <p className="text-xs text-[#414844] mt-0.5 truncate">{activeScopeSubtitle}</p>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center gap-2 w-full lg:w-auto shrink-0">
          {/* HX Mode Switch: Keseluruhan vs Per Orang */}
          {allowPersonMode && (
            <div className="grid grid-cols-2 sm:inline-flex items-center p-1 bg-[#f1f3ff] rounded-xl border border-[#1b4332]/10 w-full sm:w-auto">
              <button
                type="button"
                onClick={() => setHxMode('keseluruhan')}
                className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold whitespace-nowrap text-center transition-all cursor-pointer ${
                  hxMode === 'keseluruhan'
                    ? 'bg-[#012d1d] text-white shadow-xs'
                    : 'text-[#414844] hover:text-[#012d1d]'
                }`}
              >
                Keseluruhan
              </button>
              <button
                type="button"
                onClick={() => {
                  setHxMode('per-orang');
                  setChartView('trend');
                }}
                className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold whitespace-nowrap text-center transition-all cursor-pointer ${
                  hxMode === 'per-orang'
                    ? 'bg-[#012d1d] text-white shadow-xs'
                    : 'text-[#414844] hover:text-[#012d1d]'
                }`}
              >
                Per Orang
              </button>
            </div>
          )}

          {/* Secondary View Controls: Period & Chart Perspective */}
          {(allowPeriodToggle || (!isSinglePersonMode && effectiveUsers.length > 0)) && (
            <div className="flex flex-col sm:flex-row sm:items-center gap-2 w-full sm:w-auto">
              {/* Period Switch: Mingguan vs Bulanan vs Tahunan */}
              {allowPeriodToggle && (
                <div className="grid grid-cols-3 sm:inline-flex items-center p-1 bg-[#f1f3ff] rounded-xl border border-[#1b4332]/10 w-full sm:w-auto">
                  <button
                    type="button"
                    onClick={() => setPeriod('weekly')}
                    className={`px-2 sm:px-3 py-1.5 rounded-lg text-[11px] font-semibold whitespace-nowrap text-center transition-all cursor-pointer ${
                      period === 'weekly'
                        ? 'bg-white text-[#012d1d] shadow-xs'
                        : 'text-[#414844] hover:text-[#012d1d]'
                    }`}
                  >
                    Mingguan
                  </button>
                  <button
                    type="button"
                    onClick={() => setPeriod('monthly')}
                    className={`px-2 sm:px-3 py-1.5 rounded-lg text-[11px] font-semibold whitespace-nowrap text-center transition-all cursor-pointer ${
                      period === 'monthly'
                        ? 'bg-white text-[#012d1d] shadow-xs'
                        : 'text-[#414844] hover:text-[#012d1d]'
                    }`}
                  >
                    Bulanan
                  </button>
                  <button
                    type="button"
                    onClick={() => setPeriod('yearly')}
                    className={`px-2 sm:px-3 py-1.5 rounded-lg text-[11px] font-semibold whitespace-nowrap text-center transition-all cursor-pointer ${
                      period === 'yearly'
                        ? 'bg-white text-[#012d1d] shadow-xs'
                        : 'text-[#414844] hover:text-[#012d1d]'
                    }`}
                  >
                    Tahunan
                  </button>
                </div>
              )}

              {/* Chart Perspective Toggle for Aggregate Mode (Tren vs Anggota) */}
              {!isSinglePersonMode && effectiveUsers.length > 0 && (
                <div className="grid grid-cols-2 sm:inline-flex items-center p-1 bg-[#f1f3ff] rounded-xl border border-[#1b4332]/10 w-full sm:w-auto">
                  <button
                    type="button"
                    onClick={() => setChartView('trend')}
                    className={`px-2.5 sm:px-3 py-1.5 rounded-lg text-[11px] font-semibold whitespace-nowrap text-center transition-all cursor-pointer ${
                      chartView === 'trend'
                        ? 'bg-white text-[#012d1d] shadow-xs'
                        : 'text-[#414844] hover:text-[#012d1d]'
                    }`}
                  >
                    Tren
                  </button>
                  <button
                    type="button"
                    onClick={() => setChartView('members')}
                    className={`px-2.5 sm:px-3 py-1.5 rounded-lg text-[11px] font-semibold whitespace-nowrap text-center transition-all cursor-pointer ${
                      chartView === 'members'
                        ? 'bg-white text-[#012d1d] shadow-xs'
                        : 'text-[#414844] hover:text-[#012d1d]'
                    }`}
                  >
                    Anggota
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Selector Row for Dept HX: Pick Person (Per Orang), Filter Halaqah (Keseluruhan), and Archive Year (Tahunan) */}
      {(isSinglePersonMode || (isDeptHX && halaqahNames.length > 1) || (isDeptHX && period === 'yearly')) && (
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 min-w-0 w-full">
          <div className="flex-1 min-w-0">
          {isSinglePersonMode ? (
            <div className="flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-2.5 w-full min-w-0">
              <label
                htmlFor="hx-analytics-person-select"
                className="text-xs font-semibold text-[#414844] shrink-0"
              >
                Pilih Karyawan:
              </label>
              <div className="relative w-full min-w-0 sm:max-w-md sm:flex-1" ref={personDropdownRef}>
                <button
                  id="hx-analytics-person-select"
                  type="button"
                  disabled={memberPool.length === 0}
                  onClick={() => setIsPersonDropdownOpen((prev) => !prev)}
                  aria-expanded={isPersonDropdownOpen}
                  aria-haspopup="listbox"
                  className={`w-full min-w-0 flex items-center justify-between gap-2.5 px-3 py-2 rounded-xl border text-left transition-all cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed focus:outline-none ${
                    isPersonDropdownOpen
                      ? 'bg-white border-[#00452c]/50 ring-2 ring-[#00452c]/15 shadow-xs'
                      : 'bg-[#f8f9ff] hover:bg-[#f1f4ff] border-[#1b4332]/15 hover:border-[#012d1d]/30'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    <span className="w-6 h-6 rounded-lg bg-[#012d1d]/8 text-[#012d1d] flex items-center justify-center shrink-0 text-[11px] font-bold">
                      {selectedPerson ? selectedPerson.name.charAt(0).toUpperCase() : '—'}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-bold text-[#012d1d] truncate">
                        {selectedPerson ? selectedPerson.name : 'Belum ada karyawan'}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {selectedPerson && (
                      <span className="text-[11px] font-medium text-[#414844] tabular-nums hidden xs:inline">
                        {getUserCurrentYearXp(selectedPerson).toLocaleString('id-ID')} XP · {selectedPerson.streakDays || 0}h
                      </span>
                    )}
                    <span
                      className={`material-symbols-outlined text-[18px] text-[#012d1d]/75 transition-transform duration-200 ${
                        isPersonDropdownOpen ? 'rotate-180' : ''
                      }`}
                    >
                      expand_more
                    </span>
                  </div>
                </button>

                {isPersonDropdownOpen && memberPool.length > 0 && (
                  <div
                    role="listbox"
                    aria-label="Pilih Karyawan"
                    className="absolute left-0 right-0 top-[calc(100%+6px)] z-40 bg-white rounded-2xl border border-[#1b4332]/15 shadow-[0_18px_40px_-12px_rgba(1,45,29,0.22)] overflow-hidden"
                  >
                    {memberPool.length > 5 && (
                      <div className="p-2 bg-[#f8f9ff] border-b border-[#1b4332]/10">
                        <div className="relative">
                          <span className="material-symbols-outlined absolute left-2.5 top-1/2 -translate-y-1/2 text-[16px] text-[#414844]">
                            search
                          </span>
                          <input
                            ref={personSearchInputRef}
                            type="text"
                            value={personSearchQuery}
                            onChange={(e) => setPersonSearchQuery(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' && filteredPersonPool.length > 0) {
                                e.preventDefault();
                                setSelectedUserId(filteredPersonPool[0].id);
                                setIsPersonDropdownOpen(false);
                              }
                            }}
                            placeholder="Cari nama atau halaqah..."
                            className="w-full pl-8 pr-7 py-1.5 bg-white border border-[#1b4332]/15 rounded-lg text-xs text-[#141b2b] placeholder-[#414844]/60 focus:outline-none focus:ring-2 focus:ring-[#00452c]/30"
                          />
                          {personSearchQuery && (
                            <button
                              type="button"
                              onClick={() => setPersonSearchQuery('')}
                              className="absolute right-2 top-1/2 -translate-y-1/2 text-[#414844] hover:text-[#141b2b] cursor-pointer"
                              aria-label="Hapus pencarian"
                            >
                              <span className="material-symbols-outlined text-[14px]">close</span>
                            </button>
                          )}
                        </div>
                      </div>
                    )}

                    <div className="max-h-64 overflow-y-auto p-1.5 space-y-0.5">
                      {filteredPersonPool.length === 0 ? (
                        <div className="px-3 py-4 text-center text-xs text-[#414844]">
                          Karyawan tidak ditemukan.
                        </div>
                      ) : (
                        filteredPersonPool.map((u) => {
                          const isSelected = u.id === selectedUserId;
                          return (
                            <button
                              key={u.id}
                              type="button"
                              role="option"
                              aria-selected={isSelected}
                              onClick={() => {
                                setSelectedUserId(u.id);
                                setIsPersonDropdownOpen(false);
                              }}
                              className={`w-full flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-xl text-left transition-colors cursor-pointer ${
                                isSelected
                                  ? 'bg-[#012d1d] text-white'
                                  : 'hover:bg-[#f1f4ff] text-[#141b2b]'
                              }`}
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <span
                                  className={`w-6 h-6 rounded-lg flex items-center justify-center shrink-0 text-[11px] font-bold ${
                                    isSelected
                                      ? 'bg-[#fed488]/20 text-[#fed488]'
                                      : 'bg-[#012d1d]/8 text-[#012d1d]'
                                  }`}
                                >
                                  {u.name.charAt(0).toUpperCase()}
                                </span>
                                <div className="min-w-0">
                                  <div className="text-xs font-semibold truncate">{u.name}</div>
                                  <div
                                    className={`text-[10px] truncate ${
                                      isSelected ? 'text-[#c1ecd4]' : 'text-[#414844]/80'
                                    }`}
                                  >
                                    {u.halaqah || 'Tanpa Halaqah'}
                                  </div>
                                </div>
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0">
                                <span
                                  className={`text-[11px] tabular-nums ${
                                    isSelected ? 'text-[#c1ecd4]' : 'text-[#414844]'
                                  }`}
                                >
                                  {getUserCurrentYearXp(u).toLocaleString('id-ID')} XP · {u.streakDays || 0}h
                                </span>
                                {isSelected && (
                                  <span className="material-symbols-outlined text-[15px] text-[#fed488]">
                                    check
                                  </span>
                                )}
                              </div>
                            </button>
                          );
                        })
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          ) : (
            isDeptHX &&
            halaqahNames.length > 1 && (
              <div className="flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-2.5 w-full min-w-0">
                <label
                  htmlFor="hx-analytics-halaqah-select"
                  className="text-xs font-semibold text-[#414844] shrink-0"
                >
                  Lingkup Halaqah:
                </label>
                <div className="relative w-full min-w-0 sm:w-72" ref={halaqahDropdownRef}>
                  <button
                    id="hx-analytics-halaqah-select"
                    type="button"
                    onClick={() => setIsHalaqahDropdownOpen((prev) => !prev)}
                    aria-expanded={isHalaqahDropdownOpen}
                    aria-haspopup="listbox"
                    className={`w-full min-w-0 flex items-center justify-between gap-2.5 px-3 py-2 rounded-xl border text-left transition-all cursor-pointer focus:outline-none ${
                      isHalaqahDropdownOpen
                        ? 'bg-white border-[#00452c]/50 ring-2 ring-[#00452c]/15 shadow-xs'
                        : 'bg-[#f8f9ff] hover:bg-[#f1f4ff] border-[#1b4332]/15 hover:border-[#012d1d]/30'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      <span className="w-6 h-6 rounded-lg bg-[#012d1d]/8 text-[#012d1d] flex items-center justify-center shrink-0">
                        <span className="material-symbols-outlined text-[15px]">
                          {selectedHalaqah === 'all' ? 'diversity_3' : 'groups'}
                        </span>
                      </span>
                      <span className="text-xs font-bold text-[#012d1d] truncate">
                        {selectedHalaqah === 'all' ? 'Semua Halaqah' : selectedHalaqah}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="text-[11px] font-medium text-[#414844] tabular-nums">
                        {selectedHalaqah === 'all'
                          ? `${memberPool.length} org`
                          : `${halaqahMemberCounts.get(selectedHalaqah.trim().toLowerCase()) || 0} org`}
                      </span>
                      <span
                        className={`material-symbols-outlined text-[18px] text-[#012d1d]/75 transition-transform duration-200 ${
                          isHalaqahDropdownOpen ? 'rotate-180' : ''
                        }`}
                      >
                        expand_more
                      </span>
                    </div>
                  </button>

                  {isHalaqahDropdownOpen && (
                    <div
                      role="listbox"
                      aria-label="Pilih Lingkup Halaqah"
                      className="absolute left-0 right-0 sm:min-w-[288px] top-[calc(100%+6px)] z-40 bg-white rounded-2xl border border-[#1b4332]/15 shadow-[0_18px_40px_-12px_rgba(1,45,29,0.22)] overflow-hidden"
                    >
                      <div className="max-h-60 overflow-y-auto p-1.5 space-y-0.5">
                        <button
                          type="button"
                          role="option"
                          aria-selected={selectedHalaqah === 'all'}
                          onClick={() => {
                            setSelectedHalaqah('all');
                            setIsHalaqahDropdownOpen(false);
                          }}
                          className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-left transition-colors cursor-pointer ${
                            selectedHalaqah === 'all'
                              ? 'bg-[#012d1d] text-white'
                              : 'hover:bg-[#f1f4ff] text-[#141b2b]'
                          }`}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className={`material-symbols-outlined text-[16px] shrink-0 ${
                                selectedHalaqah === 'all' ? 'text-[#fed488]' : 'text-[#012d1d]/70'
                              }`}
                            >
                              diversity_3
                            </span>
                            <span className="text-xs font-semibold truncate">Semua Halaqah</span>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <span
                              className={`text-[11px] tabular-nums ${
                                selectedHalaqah === 'all' ? 'text-[#c1ecd4]' : 'text-[#414844]'
                              }`}
                            >
                              {memberPool.length} org
                            </span>
                            {selectedHalaqah === 'all' && (
                              <span className="material-symbols-outlined text-[15px] text-[#fed488]">
                                check
                              </span>
                            )}
                          </div>
                        </button>

                        <div className="my-1 border-t border-[#1b4332]/8" />

                        {halaqahNames.map((name) => {
                          const isSelected = selectedHalaqah === name;
                          const count = halaqahMemberCounts.get(name.trim().toLowerCase()) || 0;
                          return (
                            <button
                              key={name}
                              type="button"
                              role="option"
                              aria-selected={isSelected}
                              onClick={() => {
                                setSelectedHalaqah(name);
                                setIsHalaqahDropdownOpen(false);
                              }}
                              className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-left transition-colors cursor-pointer ${
                                isSelected
                                  ? 'bg-[#012d1d] text-white'
                                  : 'hover:bg-[#f1f4ff] text-[#141b2b]'
                              }`}
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <span
                                  className={`material-symbols-outlined text-[16px] shrink-0 ${
                                    isSelected ? 'text-[#fed488]' : 'text-[#012d1d]/70'
                                  }`}
                                >
                                  groups
                                </span>
                                <span className="text-xs font-semibold truncate">{name}</span>
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0">
                                <span
                                  className={`text-[11px] tabular-nums ${
                                    isSelected ? 'text-[#c1ecd4]' : 'text-[#414844]'
                                  }`}
                                >
                                  {count} org
                                </span>
                                {isSelected && (
                                  <span className="material-symbols-outlined text-[15px] text-[#fed488]">
                                    check
                                  </span>
                                )}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )
          )}
          </div>

          {isDeptHX && period === 'yearly' && (
            <div className="flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-2 shrink-0">
              <label
                htmlFor="hx-analytics-year-select"
                className="text-xs font-semibold text-[#414844] shrink-0"
              >
                Arsip Tahun:
              </label>
              <div className="relative w-full sm:w-52" ref={historyYearDropdownRef}>
                <button
                  id="hx-analytics-year-select"
                  type="button"
                  onClick={() => setIsHistoryYearDropdownOpen((prev) => !prev)}
                  aria-expanded={isHistoryYearDropdownOpen}
                  aria-haspopup="listbox"
                  className={`w-full min-w-0 flex items-center justify-between gap-2 px-3 py-2 rounded-xl border text-left transition-all cursor-pointer focus:outline-none ${
                    selectedHistoryYear !== 'rolling'
                      ? 'bg-[#012d1d] text-white border-[#012d1d] shadow-xs'
                      : isHistoryYearDropdownOpen
                      ? 'bg-white border-[#00452c]/50 ring-2 ring-[#00452c]/15 shadow-xs text-[#012d1d]'
                      : 'bg-[#f8f9ff] hover:bg-[#f1f4ff] border-[#1b4332]/15 hover:border-[#012d1d]/30 text-[#012d1d]'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    <span
                      className={`w-6 h-6 rounded-lg flex items-center justify-center shrink-0 ${
                        selectedHistoryYear !== 'rolling'
                          ? 'bg-[#fed488]/20 text-[#fed488]'
                          : 'bg-[#012d1d]/8 text-[#012d1d]'
                      }`}
                    >
                      <span className="material-symbols-outlined text-[15px]">calendar_month</span>
                    </span>
                    <span className="text-xs font-bold truncate">
                      {selectedHistoryYear === 'rolling'
                        ? '12 Bulan Terakhir'
                        : `Tahun ${selectedHistoryYear}`}
                    </span>
                  </div>
                  <span
                    className={`material-symbols-outlined text-[18px] shrink-0 transition-transform duration-200 ${
                      selectedHistoryYear !== 'rolling' ? 'text-[#fed488]' : 'text-[#012d1d]/75'
                    } ${isHistoryYearDropdownOpen ? 'rotate-180' : ''}`}
                  >
                    expand_more
                  </span>
                </button>

                {isHistoryYearDropdownOpen && (
                  <div
                    role="listbox"
                    aria-label="Pilih Arsip Tahun"
                    className="absolute left-0 right-0 sm:left-auto sm:right-0 sm:w-64 top-[calc(100%+6px)] z-40 bg-white rounded-2xl border border-[#1b4332]/15 shadow-[0_18px_40px_-12px_rgba(1,45,29,0.22)] overflow-hidden p-1.5 space-y-0.5"
                  >
                    <button
                      type="button"
                      role="option"
                      aria-selected={selectedHistoryYear === 'rolling'}
                      onClick={() => {
                        setSelectedHistoryYear('rolling');
                        setIsHistoryYearDropdownOpen(false);
                      }}
                      className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-left transition-colors cursor-pointer ${
                        selectedHistoryYear === 'rolling'
                          ? 'bg-[#012d1d] text-white'
                          : 'hover:bg-[#f1f4ff] text-[#141b2b]'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-bold">12 Bulan Terakhir</div>
                        <div
                          className={`text-[10px] ${
                            selectedHistoryYear === 'rolling' ? 'text-[#c1ecd4]' : 'text-[#414844]'
                          }`}
                        >
                          Rentang bergulir otomatis
                        </div>
                      </div>
                      {selectedHistoryYear === 'rolling' && (
                        <span className="material-symbols-outlined text-[15px] text-[#fed488]">
                          check_circle
                        </span>
                      )}
                    </button>

                    <div className="my-1 border-t border-[#1b4332]/8" />

                    {availableYears.map((yr) => {
                      const yrStr = String(yr);
                      const isSelected = selectedHistoryYear === yrStr;
                      return (
                        <button
                          key={yr}
                          type="button"
                          role="option"
                          aria-selected={isSelected}
                          onClick={() => {
                            setSelectedHistoryYear(yrStr);
                            setIsHistoryYearDropdownOpen(false);
                          }}
                          className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-left transition-colors cursor-pointer ${
                            isSelected
                              ? 'bg-[#012d1d] text-white'
                              : 'hover:bg-[#f1f4ff] text-[#141b2b]'
                          }`}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 text-[10px] font-extrabold tabular-nums ${
                                isSelected
                                  ? 'bg-[#fed488]/20 text-[#fed488]'
                                  : 'bg-[#012d1d]/8 text-[#012d1d]'
                              }`}
                            >
                              {yr}
                            </span>
                            <div className="min-w-0">
                              <div className="text-xs font-bold">Tahun {yr}</div>
                              <div
                                className={`text-[10px] ${
                                  isSelected ? 'text-[#c1ecd4]' : 'text-[#414844]'
                                }`}
                              >
                                {yr === new Date().getFullYear() ? 'Tahun berjalan' : 'Arsip tersimpan'}
                              </div>
                            </div>
                          </div>
                          {isSelected && (
                            <span className="material-symbols-outlined text-[15px] text-[#fed488]">
                              check_circle
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Clean Unboxed Typographic KPI Strip */}
      <div className="grid grid-cols-3 divide-x divide-[#1b4332]/10 border-y border-[#1b4332]/10 py-3">
        <div className="pr-2 sm:pr-4">
          <div className="text-[11px] text-[#414844] font-medium">
            {period === 'weekly'
              ? 'XP 7 Hari'
              : period === 'monthly'
              ? 'XP 30 Hari'
              : selectedHistoryYear !== 'rolling'
              ? `XP Tahun ${selectedHistoryYear}`
              : 'XP 12 Bulan'}
          </div>
          <div className="text-base sm:text-lg font-extrabold text-[#012d1d] tabular-nums mt-0.5">
            +{periodXpTotal.toLocaleString('id-ID')}
          </div>
          <div className="text-[10px] text-[#414844]/80 tabular-nums truncate">
            {isDeptHX
              ? `All-Time: ${Math.round(totalLifetimeAllTimeXp).toLocaleString('id-ID')} XP`
              : `Tahun Ini: ${Math.round(totalAccumulatedXp).toLocaleString('id-ID')} XP`}
          </div>
        </div>

        <div className="px-2 sm:px-4">
          <div className="text-[11px] text-[#414844] font-medium">
            {isSinglePersonMode ? 'Streak Saat Ini' : 'Rata-rata Streak'}
          </div>
          <div className="text-base sm:text-lg font-extrabold text-[#9a6700] tabular-nums mt-0.5">
            {avgOrCurrentStreak}
          </div>
          <div className="text-[10px] text-[#414844]/80 truncate">
            {selectedPerson?.longestStreak
              ? `Rekor: ${selectedPerson.longestStreak} hari`
              : 'Konsistensi harian'}
          </div>
        </div>

        <div className="pl-2 sm:pl-4">
          <div className="text-[11px] text-[#414844] font-medium">
            {isSinglePersonMode ? 'Keaktifan' : 'Partisipasi'}
          </div>
          <div className="text-base sm:text-lg font-extrabold text-[#00452c] tabular-nums mt-0.5">
            {activeDaysOrMembersLabel}
          </div>
          <div className="text-[10px] text-[#414844]/80 truncate">
            {period === 'weekly'
              ? 'Periode pekan ini'
              : period === 'monthly'
              ? '30 hari terakhir'
              : selectedHistoryYear !== 'rolling'
              ? `Jan – Des ${selectedHistoryYear}`
              : '12 bulan terakhir'}
          </div>
        </div>
      </div>

      {/* Recharts Graph Container */}
      {effectiveUsers.length === 0 ? (
        <div className="py-10 text-center text-xs text-[#414844]">
          Belum ada data anggota halaqah untuk ditampilkan pada grafik.
        </div>
      ) : showMembersChart ? (
        <div className="space-y-2.5">
          <div className="w-full h-[230px]">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart
                data={memberComparisonData}
                margin={{ top: 8, right: 8, left: -14, bottom: 0 }}
              >
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#eaedf7" />
                <XAxis
                  dataKey="shortName"
                  tick={{ fontSize: 11, fill: '#414844' }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  yAxisId="xp"
                  tick={{ fontSize: 10, fill: '#00452c' }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  yAxisId="streak"
                  orientation="right"
                  tick={{ fontSize: 10, fill: '#9a6700' }}
                  axisLine={false}
                  tickLine={false}
                  allowDecimals={false}
                />
                <Tooltip
                  content={({ active, payload }) => {
                    if (!active || !payload || payload.length === 0) return null;
                    const row = payload[0].payload as MemberComparisonPoint;
                    return (
                      <div className="bg-white rounded-xl px-3 py-2 border border-[#1b4332]/15 shadow-lg text-xs space-y-1">
                        <div className="font-bold text-[#012d1d]">{row.name}</div>
                        <div className="text-[10px] text-[#414844]">{row.halaqah}</div>
                        <div className="pt-1 border-t border-[#f1f3ff] flex items-center justify-between gap-4">
                          <span className="text-[#00452c] font-semibold">Total XP</span>
                          <span className="font-bold tabular-nums text-[#012d1d]">
                            {row.xp.toLocaleString('id-ID')} XP
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-4">
                          <span className="text-[#9a6700] font-semibold">Streak</span>
                          <span className="font-bold tabular-nums text-[#775a19]">
                            {row.streak} hari
                          </span>
                        </div>
                      </div>
                    );
                  }}
                />
                <Bar
                  yAxisId="xp"
                  dataKey="xp"
                  fill="#00452c"
                  radius={[6, 6, 0, 0]}
                  barSize={24}
                  name="Total XP"
                />
                <Line
                  yAxisId="streak"
                  type="monotone"
                  dataKey="streak"
                  stroke="#d99b26"
                  strokeWidth={2.5}
                  dot={{ r: 3.5, fill: '#d99b26', stroke: '#ffffff', strokeWidth: 1.5 }}
                  activeDot={{ r: 5 }}
                  name="Streak (Hari)"
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
          <div className="flex items-center justify-center gap-5 text-[11px] text-[#414844]">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-[#00452c]" />
              <span>Total XP</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-0.5 bg-[#d99b26] inline-block" />
              <span>Streak (Hari)</span>
            </span>
          </div>
        </div>
      ) : (
        <div className="space-y-2.5">
          <div className="w-full h-[230px]">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart
                data={dailySeries}
                margin={{ top: 8, right: 8, left: -14, bottom: 0 }}
              >
                <defs>
                  <linearGradient id="xpAreaGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#00452c" stopOpacity={0.22} />
                    <stop offset="95%" stopColor="#00452c" stopOpacity={0.01} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#eaedf7" />
                <XAxis
                  dataKey="label"
                  tick={{ fontSize: 10.5, fill: '#414844' }}
                  axisLine={false}
                  tickLine={false}
                  interval={period === 'monthly' ? 4 : 0}
                />
                <YAxis
                  yAxisId="xp"
                  tick={{ fontSize: 10, fill: '#00452c' }}
                  axisLine={false}
                  tickLine={false}
                  allowDecimals={false}
                />
                <YAxis
                  yAxisId="streak"
                  orientation="right"
                  tick={{ fontSize: 10, fill: '#9a6700' }}
                  axisLine={false}
                  tickLine={false}
                  allowDecimals={isSinglePersonMode ? false : true}
                />
                <Tooltip
                  content={({ active, payload }) => {
                    if (!active || !payload || payload.length === 0) return null;
                    const pt = payload[0].payload as DailyChartPoint;
                    return (
                      <div className="bg-white rounded-xl px-3 py-2 border border-[#1b4332]/15 shadow-lg text-xs space-y-1">
                        <div className="font-bold text-[#012d1d]">{pt.fullDate}</div>
                        <div className="pt-1 border-t border-[#f1f3ff] flex items-center justify-between gap-4">
                          <span className="text-[#00452c] font-semibold">
                            {period === 'yearly' ? 'XP Bulanan' : 'XP Harian'}
                          </span>
                          <span className="font-bold tabular-nums text-[#012d1d]">
                            +{pt.xp.toLocaleString('id-ID')} XP
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-4">
                          <span className="text-[#9a6700] font-semibold">
                            {period === 'yearly'
                              ? isSinglePersonMode
                                ? 'Rekor Streak'
                                : 'Rata-rata Puncak Streak'
                              : isSinglePersonMode
                              ? 'Streak'
                              : 'Rata-rata Streak'}
                          </span>
                          <span className="font-bold tabular-nums text-[#775a19]">
                            {pt.streak} hari
                          </span>
                        </div>
                        {!isSinglePersonMode && (
                          <div className="flex items-center justify-between gap-4">
                            <span className="text-[#414844]">Anggota Aktif</span>
                            <span className="font-semibold tabular-nums text-[#141b2b]">
                              {pt.activeCount} orang
                            </span>
                          </div>
                        )}
                      </div>
                    );
                  }}
                />
                <Area
                  yAxisId="xp"
                  type="monotone"
                  dataKey="xp"
                  stroke="#00452c"
                  strokeWidth={2}
                  fill="url(#xpAreaGrad)"
                  name={period === 'yearly' ? 'XP Bulanan' : 'XP Harian'}
                />
                <Line
                  yAxisId="streak"
                  type="monotone"
                  dataKey="streak"
                  stroke="#d99b26"
                  strokeWidth={2.5}
                  dot={
                    period === 'weekly' || period === 'yearly'
                      ? { r: 3.5, fill: '#d99b26', stroke: '#ffffff', strokeWidth: 1.5 }
                      : false
                  }
                  activeDot={{ r: 5 }}
                  name={isSinglePersonMode ? 'Streak (Hari)' : 'Rata-rata Streak (Hari)'}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
          <div className="flex items-center justify-center gap-5 text-[11px] text-[#414844]">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-[#00452c]" />
              <span>Perkembangan XP</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-0.5 bg-[#d99b26] inline-block" />
              <span>{isSinglePersonMode ? 'Streak (Hari)' : 'Rata-rata Streak (Hari)'}</span>
            </span>
          </div>
        </div>
      )}
    </section>
  );
};
