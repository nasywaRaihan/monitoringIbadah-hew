import React, { useState, useEffect, useMemo, useRef } from 'react';
import { collection, onSnapshot, query, orderBy, limit } from 'firebase/firestore';
import { db } from '../services/firebase';
import { LeaderboardUser, ActiveUser, HalaqahAttendanceSession } from '../types';
import { DEFAULT_BASE_HALAQAHS, HalaqahDetail } from './HQAdminScreen';
import { PremiumInitialAvatar } from './PremiumInitialAvatar';
import { BadgesModal } from './BadgesModal';
import { BadgeDetailModal } from './BadgeDetailModal';
import {
  AchievementBadge,
  BadgeRecipient,
  YearEndAwardsStore,
  getLatestYearEndAward,
  DEFAULT_ACHIEVEMENT_BADGES,
  getStoredBadges,
  checkUserUnlockedBadge,
  getUserBadgeUnlockDate,
  getUserBadgeUnlockXp,
  getBadgeRecipients,
  formatBadgeDate,
  formatBadgeXp,
  sortBadgesForDisplay
} from '../services/badgeService';
import { getUstadzTitle, formatSupervisorDisplayName } from '../services/ustadzTitle';
import { evaluateStreakOnLoad } from '../services/streakService';
import {
  ScorePeriodFilter,
  ensureUserYearlyScoreCycle,
  getCurrentCalendarYear,
  getUserCurrentYearXp,
  getUserXpForPeriod,
  getUserLifetimeXp,
  getAvailableHistoryYears,
  getAvailableHistoryMonths,
  formatMonthKeyIndonesian,
  getYearlyResetNoticeInfo
} from '../services/scorePeriodService';
import { downloadExcelSheet } from '../services/csvExport';
import {
  getExportAmalanColumns,
  getUserAmalanCountsForPeriod
} from '../services/amalanExportService';

interface LeaderboardScreenProps {
  userXp: number;
  userStreak: number;
  onShowToast: (msg: string) => void;
  activeUser?: ActiveUser;
  onOpenAuth?: () => void;
  registeredUsers?: ActiveUser[];
  attendanceSessions?: HalaqahAttendanceSession[];
  yearEndAwardsStore?: YearEndAwardsStore | null;
}

const BASE_EMPLOYEES_ROSTER: ActiveUser[] = [];

const LEGACY_DEMO_IDS = new Set([
  'user-zubair',
  'user-zayd',
  'user-tariq',
  'user-farhan',
  'user-hamza',
  'user-omar',
  'user-bilal',
  'user-faris'
]);

export const LeaderboardScreen: React.FC<LeaderboardScreenProps> = ({
  userXp,
  userStreak,
  onShowToast,
  activeUser,
  onOpenAuth,
  registeredUsers,
  attendanceSessions = [],
  yearEndAwardsStore
}) => {
  const isDeptHX = activeUser?.role === 'dept-hx' || activeUser?.role === 'hq-admin';
  const [isBadgesModalOpen, setIsBadgesModalOpen] = useState(false);
  const [selectedBadgeForDetail, setSelectedBadgeForDetail] = useState<AchievementBadge | null>(null);
  const [scope, setScope] = useState<'group' | 'global'>('group');
  const [selectedLeaderboardUser, setSelectedLeaderboardUser] = useState<LeaderboardUser | null>(null);
  const [liveUsers, setLiveUsers] = useState<ActiveUser[]>([]);
  
  // Sub-filter for Dept HX in "Per Halaqah" mode: 'all' or specific halaqah name
  const [selectedHalaqahFilter, setSelectedHalaqahFilter] = useState<string>('all');
  // Period / Archive filter (Dept HX only)
  const [scorePeriodFilter, setScorePeriodFilter] = useState<ScorePeriodFilter>('current-year');
  const [isPeriodDropdownOpen, setIsPeriodDropdownOpen] = useState<boolean>(false);
  const [periodDropdownTab, setPeriodDropdownTab] = useState<'year' | 'month'>('year');
  const periodDropdownRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!isPeriodDropdownOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (periodDropdownRef.current && !periodDropdownRef.current.contains(event.target as Node)) {
        setIsPeriodDropdownOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsPeriodDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isPeriodDropdownOpen]);

  // Listen to all users in Firestore for leaderboard
  useEffect(() => {
    const q = query(collection(db, 'users'), orderBy('totalXp', 'desc'), limit(500));
    const unsub = onSnapshot(q, (snapshot) => {
      const users: ActiveUser[] = [];
      snapshot.forEach((docSnap) => {
        if (LEGACY_DEMO_IDS.has(docSnap.id)) return;
        users.push({ id: docSnap.id, ...docSnap.data() } as ActiveUser);
      });
      setLiveUsers(users);
    });
    return () => unsub();
  }, []);

  const [badgesList, setBadgesList] = useState<AchievementBadge[]>(getStoredBadges());
  useEffect(() => {
    const unsub = onSnapshot(collection(db, 'badges'), (snapshot) => {
      const badges: AchievementBadge[] = [];
      snapshot.forEach((docSnap) => {
        const b = { id: docSnap.id, ...docSnap.data() } as AchievementBadge;
        if (b && b.id) badges.push(b);
      });
      if (badges.length > 0) {
        const existingIds = new Set(badges.map((b) => b.id));
        const missingDefaults = DEFAULT_ACHIEVEMENT_BADGES.filter((b) => !existingIds.has(b.id));
        setBadgesList(missingDefaults.length > 0 ? [...badges, ...missingDefaults] : badges);
      } else {
        setBadgesList(getStoredBadges());
      }
    });
    return () => unsub();
  }, []);

  // List of all halaqahs (loaded from localStorage unified list or defaults)
  const halaqahDetailsList = useMemo<HalaqahDetail[]>(() => {
    let list: HalaqahDetail[] = [];
    try {
      const saved = localStorage.getItem('noorworship_unified_halaqahs_prod_v1');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) list = parsed;
      }
    } catch (e) {
      console.warn(e);
    }
    if (list.length === 0) {
      list = DEFAULT_BASE_HALAQAHS;
    }
    return list;
  }, []);

  // Merged pool of all rankable employee users
  const allEmployees = useMemo<ActiveUser[]>(() => {
    let deletedIds = new Set<string>();
    let overrides: Record<string, string> = {};
    try {
      const savedDel = localStorage.getItem('noorworship_deleted_student_ids_prod_v1');
      if (savedDel) {
        const parsed = JSON.parse(savedDel);
        if (Array.isArray(parsed)) deletedIds = new Set(parsed);
      }
      const savedOv = localStorage.getItem('noorworship_user_halaqah_overrides_prod_v1');
      if (savedOv) {
        const parsedOv = JSON.parse(savedOv);
        if (parsedOv && typeof parsedOv === 'object') overrides = parsedOv;
      }
    } catch {}

    const map = new Map<string, ActiveUser>();

    // 1. Base employees
    BASE_EMPLOYEES_ROSTER.forEach((u) => {
      if (!deletedIds.has(u.id)) map.set(u.id, u);
    });

    // 2. Overlay registeredUsers (e.g. newly added by Dept HX or AuthScreen)
    if (registeredUsers && registeredUsers.length > 0) {
      registeredUsers.forEach((u) => {
        if (u.role === 'member' && !LEGACY_DEMO_IDS.has(u.id) && !deletedIds.has(u.id)) {
          const effectiveHalaqah = overrides[u.id] !== undefined ? overrides[u.id] : u.halaqah;
          const merged = ensureUserYearlyScoreCycle({ ...(map.get(u.id) || {}), ...u, halaqah: effectiveHalaqah }).user;
          map.set(u.id, {
            ...merged,
            streakDays: evaluateStreakOnLoad(merged).currentStreak
          });
        }
      });
    }

    // 3. Overlay Firestore live users
    liveUsers.forEach((u) => {
      if (u.role === 'member' && !LEGACY_DEMO_IDS.has(u.id) && !deletedIds.has(u.id)) {
        const effectiveHalaqah = overrides[u.id] !== undefined ? overrides[u.id] : u.halaqah;
        const merged = ensureUserYearlyScoreCycle({ ...(map.get(u.id) || {}), ...u, halaqah: effectiveHalaqah }).user;
        map.set(u.id, {
          ...merged,
          streakDays: evaluateStreakOnLoad(merged).currentStreak
        });
      }
    });

    // 4. Ensure activeUser's live XP and streak are always reflected immediately
    if (activeUser && activeUser.role === 'member' && !LEGACY_DEMO_IDS.has(activeUser.id) && !deletedIds.has(activeUser.id)) {
      const effectiveHalaqah = overrides[activeUser.id] !== undefined ? overrides[activeUser.id] : activeUser.halaqah;
      const normalizedActive = ensureUserYearlyScoreCycle({
        ...(map.get(activeUser.id) || {}),
        ...activeUser,
        halaqah: effectiveHalaqah,
        totalXp: userXp,
        streakDays: userStreak
      }).user;
      map.set(activeUser.id, normalizedActive);
    }

    return Array.from(map.values());
  }, [liveUsers, registeredUsers, activeUser, userXp, userStreak]);

  // Unique list of halaqah names found in halaqahDetailsList + allEmployees
  const allHalaqahNames = useMemo<string[]>(() => {
    let deletedNames: string[] = [];
    try {
      const savedDel = localStorage.getItem('noorworship_deleted_halaqah_names_prod_v1');
      if (savedDel) {
        const parsedDel = JSON.parse(savedDel);
        if (Array.isArray(parsedDel)) deletedNames = parsedDel.map((d: string) => d.trim().toLowerCase());
      }
    } catch {}

    const isInvalid = (name?: string) => {
      if (!name) return true;
      const clean = name.trim();
      return (
        !clean ||
        clean === 'Dept HX Pusat' ||
        clean === 'Tanpa Halaqah' ||
        clean === 'Belum Ada Halaqah' ||
        deletedNames.includes(clean.toLowerCase())
      );
    };

    const names = new Set<string>();
    halaqahDetailsList.forEach((h) => {
      if (!isInvalid(h.name)) names.add(h.name);
    });
    allEmployees.forEach((u) => {
      if (u.halaqah && !isInvalid(u.halaqah)) names.add(u.halaqah);
    });
    return Array.from(names);
  }, [halaqahDetailsList, allEmployees]);

  const currentCalendarYear = getCurrentCalendarYear();
  const effectivePeriodFilter: ScorePeriodFilter = isDeptHX ? scorePeriodFilter : 'current-year';

  const availableHistoryYears = useMemo(
    () => getAvailableHistoryYears(allEmployees, attendanceSessions),
    [allEmployees, attendanceSessions]
  );

  const availableHistoryMonths = useMemo(
    () => getAvailableHistoryMonths(allEmployees, attendanceSessions),
    [allEmployees, attendanceSessions]
  );

  const scorePeriodLabel = useMemo(() => {
    if (effectivePeriodFilter === 'current-year') return `Tahun ${currentCalendarYear} (Aktif)`;
    if (effectivePeriodFilter === 'all-time') return 'Keseluruhan (All-Time)';
    if (effectivePeriodFilter.startsWith('year:')) {
      return `Tahun ${effectivePeriodFilter.slice('year:'.length)}`;
    }
    if (effectivePeriodFilter.startsWith('month:')) {
      return formatMonthKeyIndonesian(effectivePeriodFilter.slice('month:'.length));
    }
    return `Tahun ${currentCalendarYear}`;
  }, [effectivePeriodFilter, currentCalendarYear]);

  const resolveUserPeriodXp = (u: ActiveUser): number =>
    getUserXpForPeriod(u, effectivePeriodFilter, attendanceSessions);

  const handleDownloadLeaderboardData = () => {
    const sortByPeriod = (list: ActiveUser[]) =>
      [...list].sort((a, b) => {
        const xpDiff = resolveUserPeriodXp(b) - resolveUserPeriodXp(a);
        if (xpDiff !== 0) return xpDiff;
        const streakDiff = (b.streakDays || 0) - (a.streakDays || 0);
        if (streakDiff !== 0) return streakDiff;
        return (a.name || '').localeCompare(b.name || '', 'id');
      });

    const getSupervisorForUser = (u: ActiveUser): string => {
      const hDetail = halaqahDetailsList.find(
        (h) => h.name.trim().toLowerCase() === (u.halaqah || '').trim().toLowerCase()
      );
      return formatSupervisorDisplayName(hDetail?.supervisor || u.supervisor || 'Ustadz/ah Pembimbing');
    };

    let targetRows: { rank: number; user: ActiveUser }[] = [];
    let scopeDesc = 'Peringkat Global';
    let fileScopeSlug = 'Global';

    if (scope === 'global') {
      targetRows = sortByPeriod(allEmployees).map((user, idx) => ({ rank: idx + 1, user }));
    } else if (selectedHalaqahFilter !== 'all') {
      const targetLower = activeHalaqahTarget.trim().toLowerCase();
      const members = allEmployees.filter(
        (u) => (u.halaqah || '').trim().toLowerCase() === targetLower
      );
      targetRows = sortByPeriod(members).map((user, idx) => ({ rank: idx + 1, user }));
      scopeDesc = activeHalaqahTarget;
      fileScopeSlug = activeHalaqahTarget.replace(/[^a-zA-Z0-9]+/g, '_');
    } else {
      scopeDesc = 'Semua Halaqah';
      fileScopeSlug = 'Per_Halaqah';
      allHalaqahNames.forEach((hName) => {
        const members = allEmployees.filter((u) => u.halaqah === hName);
        sortByPeriod(members).forEach((user, idx) => {
          targetRows.push({ rank: idx + 1, user });
        });
      });
      // Include any employees without a listed halaqah at the end
      const listedNames = new Set(allHalaqahNames);
      const unassigned = allEmployees.filter((u) => !u.halaqah || !listedNames.has(u.halaqah));
      sortByPeriod(unassigned).forEach((user, idx) => {
        targetRows.push({ rank: idx + 1, user });
      });
    }

    if (targetRows.length === 0) {
      onShowToast('Belum ada data peringkat karyawan untuk diunduh');
      return;
    }

    const amalanColumns = getExportAmalanColumns();
    const headers = [
      scope === 'group' && selectedHalaqahFilter === 'all' ? 'Peringkat Halaqah' : 'Peringkat',
      'Nama Karyawan',
      'Kelompok Halaqah',
      ...amalanColumns.map((col) => col.label),
      'Jumlah XP',
      'Streak (Hari)'
    ];

    const rows = targetRows.map(({ rank, user }) => {
      const amalanCounts = getUserAmalanCountsForPeriod(
        user,
        effectivePeriodFilter,
        amalanColumns
      );
      return [
        rank,
        user.name,
        user.halaqah || 'Tanpa Halaqah',
        ...amalanColumns.map((col) => amalanCounts[col.canonicalId] || 0),
        resolveUserPeriodXp(user),
        user.streakDays || 0
      ];
    });

    const periodSlug = effectivePeriodFilter.replace(/[^a-zA-Z0-9_-]+/g, '_');
    const dateStamp = new Date().toISOString().slice(0, 10);
    const filename = `JejakTaqwa_Peringkat_${fileScopeSlug}_${periodSlug}_${dateStamp}`;
    downloadExcelSheet(filename, headers, rows, scope === 'global' ? 'Peringkat Global' : 'Per Halaqah');
    onShowToast(`Data ${scopeDesc} (${scorePeriodLabel}) beserta rincian pengerjaan amalan berhasil diunduh (.xlsx)!`);
  };

  // Helper to get formatted ranked leaderboard list for a given set of users
  const formatLeaderboardUsers = (users: ActiveUser[]): LeaderboardUser[] => {
    return [...users]
      .map((u) => ({ user: u, periodXp: resolveUserPeriodXp(u) }))
      .sort((a, b) => {
        const xpDiff = b.periodXp - a.periodXp;
        if (xpDiff !== 0) return xpDiff;
        const streakDiff = (b.user.streakDays || 0) - (a.user.streakDays || 0);
        if (streakDiff !== 0) return streakDiff;
        return (a.user.name || '').localeCompare(b.user.name || '', 'id');
      })
      .map(({ user: u, periodXp }, index) => ({
        rank: index + 1,
        name: u.name,
        xp: periodXp,
        streak: u.streakDays || 0,
        avatar: u.avatar || 'https://lh3.googleusercontent.com/aida-public/AB6AXuDD9rhoZ_oKw2kaX_ib087jl58ZWxEyxXJe-f4-lkyam50XjJD1y4vmoJo_OP09N6wOgiWdvpNv5yr2G5JpuvLbm3TjeqXW0MHbuS6TtuFe6htOFVs18a00iBznKV3vany3LAk28L6AP7NVZ7sHf96ricgJ9NAjW7IvzR3eOOx6e1jpn11EVj5B7ar7C5WcI3CuYTneLk3RmV3-rVsJ7YE27-9cIjSlc_qil1T1R8WayBovHjw6vbVCog',
        isCurrentUser: u.id === activeUser?.id,
        tajweedAcc: periodXp > 0 ? Math.min(99, Math.max(86, Math.floor(90 + (periodXp % 9)))) : 0,
        badge: index === 0 ? 'Peringkat 1' : index === 1 ? 'Peringkat 2' : index === 2 ? 'Peringkat 3' : 'Karyawan',
        roleOrCircle: u.halaqah
      }));
  };

  // National / Global ranking (accumulated from all employees across all halaqahs)
  const nationalLeaderboard = useMemo<LeaderboardUser[]>(() => {
    return formatLeaderboardUsers(allEmployees);
  }, [allEmployees, activeUser?.id, effectivePeriodFilter, attendanceSessions]);

  // Global ranking of current active user
  const userGlobalRank = useMemo(() => {
    if (!activeUser) return undefined;
    const rankIndex = nationalLeaderboard.findIndex((u) => u.isCurrentUser);
    return rankIndex >= 0 ? rankIndex + 1 : undefined;
  }, [nationalLeaderboard, activeUser]);

  // Year-end reset window check & badge ordering (Top 1-3 pinned near reset, newest unlocked first for employees)
  const resetNotice = useMemo(() => getYearlyResetNoticeInfo(activeUser), [activeUser]);
  const latestYearEndAward = useMemo(
    () => getLatestYearEndAward(yearEndAwardsStore),
    [yearEndAwardsStore]
  );
  const sortedBadgesList = useMemo(
    () =>
      sortBadgesForDisplay(
        badgesList,
        resetNotice.isNearReset,
        isDeptHX ? undefined : activeUser,
        isDeptHX ? undefined : userGlobalRank,
        yearEndAwardsStore
      ),
    [badgesList, resetNotice.isNearReset, isDeptHX, activeUser, userGlobalRank, yearEndAwardsStore]
  );

  // Current-year global rank map for accurate badge recipient computation (HX monitoring)
  const employeeGlobalRankMap = useMemo(() => {
    const map = new Map<string, number>();
    const sorted = [...allEmployees].sort((a, b) => {
      const xpDiff = getUserCurrentYearXp(b) - getUserCurrentYearXp(a);
      if (xpDiff !== 0) return xpDiff;
      const streakDiff = (b.streakDays || 0) - (a.streakDays || 0);
      if (streakDiff !== 0) return streakDiff;
      return (a.name || '').localeCompare(b.name || '', 'id');
    });
    sorted.forEach((emp, idx) => {
      map.set(emp.id, idx + 1);
    });
    return map;
  }, [allEmployees]);

  const badgeRecipientsMap = useMemo(() => {
    const map = new Map<string, BadgeRecipient[]>();
    if (!isDeptHX) return map;
    sortedBadgesList.forEach((badge) => {
      map.set(
        badge.id,
        getBadgeRecipients(badge, allEmployees, employeeGlobalRankMap, yearEndAwardsStore)
      );
    });
    return map;
  }, [isDeptHX, sortedBadgesList, allEmployees, employeeGlobalRankMap, yearEndAwardsStore]);

  // Halaqah-specific ranking for current view
  // If Dept HX & specific halaqah chosen: use that. If member: use activeUser's halaqah
  const activeHalaqahTarget = isDeptHX
    ? (selectedHalaqahFilter === 'all' ? (allHalaqahNames[0] || 'Halaqah Al-Fajr') : selectedHalaqahFilter)
    : (activeUser?.halaqah || 'Halaqah Al-Fajr');

  const singleHalaqahLeaderboard = useMemo<LeaderboardUser[]>(() => {
    const targetLower = (activeHalaqahTarget || '').trim().toLowerCase();
    const halaqahMembers = allEmployees.filter(
      (u) => (u.halaqah || '').trim().toLowerCase() === targetLower
    );
    return formatLeaderboardUsers(halaqahMembers);
  }, [allEmployees, activeHalaqahTarget, activeUser?.id, effectivePeriodFilter, attendanceSessions]);

  // Current active list for podium display
  const currentList = scope === 'global' ? nationalLeaderboard : singleHalaqahLeaderboard;
  const top1 = currentList[0];
  const top2 = currentList[1];
  const top3 = currentList[2];
  const remainingReciters = currentList.slice(3);

  // Per-halaqah breakdown for Dept HX when in "all" mode
  const halaqahBreakdowns = useMemo(() => {
    return allHalaqahNames.map((name) => {
      const detail = halaqahDetailsList.find((h) => h.name === name);
      const members = allEmployees.filter((u) => u.halaqah === name);
      const ranked = formatLeaderboardUsers(members);
      const totalXp = members.reduce((sum, u) => sum + resolveUserPeriodXp(u), 0);
      const avgAcc = members.length > 0
        ? Math.round(ranked.reduce((sum, r) => sum + r.tajweedAcc, 0) / members.length)
        : 0;

      return {
        name,
        code: detail?.code || 'HF-DIR',
        supervisor: formatSupervisorDisplayName(detail?.supervisor) || 'Ustadz/ah Pengampu',
        dept: detail?.dept || 'Dept Operasional',
        memberCount: members.length,
        totalXp,
        avgAcc,
        rankedList: ranked
      };
    });
  }, [allHalaqahNames, halaqahDetailsList, allEmployees, effectivePeriodFilter, attendanceSessions]);

  return (
    <div className="flex flex-col w-full px-4 md:px-6 py-4 space-y-5 max-w-4xl mx-auto pb-28">
      {/* Sub-header & Motivational Greeting */}
      <div className="flex items-start sm:items-center justify-between gap-2 sm:gap-4 pt-1">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 min-w-0">
            <span
              className="material-symbols-outlined text-[#775a19] text-[18px] sm:text-[20px] shrink-0"
              style={{ fontVariationSettings: "'FILL' 1" }}
            >
              stars
            </span>
            <h2 className="text-[15px] sm:text-xl font-bold text-[#012d1d] tracking-tight leading-snug truncate">
              Papan Peringkat Karyawan
            </h2>
          </div>
          <p className="text-[11px] sm:text-xs text-[#414844] mt-0.5 leading-snug">
            Berlomba-lomba dalam amal kebaikan (Fastabiqul Khairat)
          </p>
        </div>

        {/* Mini Timer / Period Chip */}
        <div
          title={
            isDeptHX && effectivePeriodFilter !== 'current-year'
              ? `Menampilkan peringkat berdasarkan ${scorePeriodLabel}`
              : `Klasemen menggunakan skor periode tahun ${currentCalendarYear} dan di-reset otomatis setiap 1 Januari pukul 00:00`
          }
          className={`flex items-center gap-1 px-2 sm:px-3 py-1 rounded-full shadow-sm shrink-0 whitespace-nowrap ${
            isDeptHX && effectivePeriodFilter !== 'current-year'
              ? 'bg-[#fff8ef] border border-[#fed488]'
              : 'bg-[#e9edff]'
          }`}
        >
            <span className="material-symbols-outlined text-[13px] sm:text-[15px] text-[#775a19] shrink-0">
              {isDeptHX && effectivePeriodFilter !== 'current-year' ? 'history_edu' : 'schedule'}
            </span>
            <span className="text-[10px] sm:text-xs text-[#141b2b] font-semibold">
              {isDeptHX && effectivePeriodFilter !== 'current-year'
                ? scorePeriodLabel
                : `Periode ${currentCalendarYear} • Reset 1 Jan`}
            </span>
          </div>
        </div>

      {/* Floating Active User Sticky Ranking Card or Supervisor Monitoring Banner (Placed directly below 'berlomba-lomba' and above Scope Buttons) */}
      {isDeptHX || activeUser?.role === 'admin' ? (
        <div className="w-full bg-[#012d1d] text-white rounded-2xl p-3.5 sm:p-4 flex items-start sm:items-center justify-between gap-2.5 sm:gap-3 border border-[#c1ecd4]/30 shadow-sm overflow-hidden">
          <div className="flex items-start sm:items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
            <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-[#fed488] text-[#785a1a] flex items-center justify-center font-bold shadow-xs shrink-0">
              <span className="material-symbols-outlined text-[18px] sm:text-[20px]">admin_panel_settings</span>
            </div>
            <div className="min-w-0 flex-1">
              <h4 className="text-xs sm:text-sm font-bold text-white flex items-center flex-wrap gap-1.5">
                <span className="whitespace-nowrap">Mode Monitoring {activeUser?.role === 'admin' ? getUstadzTitle(activeUser) : 'Dept HX'}</span>
                <span className="text-[10px] bg-[#c1ecd4] text-[#002114] px-2 py-0.5 rounded-full font-bold whitespace-nowrap">
                  {scope === 'group' ? 'Monitoring Per Halaqah' : 'Monitoring Akumulasi Nasional'}
                </span>
              </h4>
              <p className="text-[11px] text-[#c1ecd4]/90 mt-1 sm:mt-0.5 leading-snug">
                {isDeptHX
                  ? scope === 'group'
                    ? 'Memantau kompetisi sehat antar peserta di tiap kelompok halaqah ampuan secara terpisah.'
                    : 'Memantau klasemen agregat seluruh karyawan secara nasional lintas seluruh halaqah.'
                  : `Akun ${getUstadzTitle(activeUser)} berfungsi memantau. Poin & peringkat sepenuhnya milik santri/karyawan.`}
              </p>
            </div>
          </div>
          <span className="text-xs font-bold text-[#fed488] shrink-0 bg-white/10 px-3 py-1 rounded-full border border-white/20 hidden md:inline-block whitespace-nowrap">
            Pengawas Klasemen
          </span>
        </div>
      ) : (
        <div className="w-full bg-[#f1f3ff] rounded-2xl p-3 sm:p-4 flex items-center justify-between gap-2.5 sm:gap-3 border-2 border-[#1b4332]/20 shadow-sm overflow-hidden">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
            <div className="flex flex-col items-center justify-center w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-[#1b4332] text-white font-bold text-[11px] sm:text-xs shrink-0 shadow-sm">
              #{currentList.findIndex((u) => u.isCurrentUser) >= 0 ? currentList.findIndex((u) => u.isCurrentUser) + 1 : '-'}
            </div>
            <PremiumInitialAvatar
              name={activeUser?.name || 'Karyawan'}
              role={activeUser?.role}
              className="w-9 h-9 sm:w-11 sm:h-11 rounded-full shrink-0 ring-2 ring-[#1b4332]/20 shadow-sm"
            />
            <div className="min-w-0 flex-1">
              <h4 className="text-xs sm:text-sm font-bold text-[#141b2b] truncate">{activeUser?.name}</h4>
              <span className="text-[10px] text-[#00452c] font-semibold block truncate">{activeUser?.halaqah}</span>
            </div>
          </div>

          {/* XP Stats Block */}
          <div className="text-right shrink-0">
            <div className="text-sm sm:text-base font-bold text-[#012d1d] tabular-nums">
              {userXp.toLocaleString()} <span className="text-[11px] sm:text-xs text-[#414844] font-normal">XP</span>
            </div>
            <div className="flex items-center justify-end gap-0.5 text-[11px] sm:text-xs text-[#00452c] font-semibold whitespace-nowrap">
              <span className="material-symbols-outlined text-[13px] sm:text-[14px]">arrow_upward</span>
              <span>Peringkat Aktif</span>
            </div>
          </div>
        </div>
      )}

      {/* Scope Segmented Control */}
      <div className="w-full bg-[#e1e8fd] p-1 rounded-full flex relative select-none">
        <button
          onClick={() => {
            setScope('group');
            if (isDeptHX) {
              onShowToast('Beralih ke Menu HX Pusat: Klasemen Terpisah Per Halaqah');
            } else {
              onShowToast(`Beralih ke peringkat ${activeUser?.halaqah || 'Halaqah Al-Fajr'}`);
            }
          }}
          className={`flex-1 py-2 px-3 rounded-full flex items-center justify-center gap-1.5 text-xs font-bold transition-all duration-300 cursor-pointer ${
            scope === 'group'
              ? 'bg-white text-[#012d1d] shadow-sm'
              : 'text-[#414844] hover:text-[#012d1d]'
          }`}
        >
          <span className="material-symbols-outlined text-[17px]">
            {isDeptHX ? 'corporate_fare' : 'group'}
          </span>
          <span>
            {isDeptHX ? 'HX Pusat (Per Halaqah)' : (activeUser?.halaqah || 'Halaqah Saya')}
          </span>
        </button>

        <button
          onClick={() => {
            setScope('global');
            onShowToast(
              isDeptHX
                ? 'Beralih ke Peringkat Nasional (Akumulasi Seluruh Karyawan)'
                : 'Beralih ke peringkat nasional & global'
            );
          }}
          className={`flex-1 py-2 px-3 rounded-full flex items-center justify-center gap-1.5 text-xs font-bold transition-all duration-300 cursor-pointer ${
            scope === 'global'
              ? 'bg-white text-[#012d1d] shadow-sm'
              : 'text-[#414844] hover:text-[#012d1d]'
          }`}
        >
          <span className="material-symbols-outlined text-[17px]">public</span>
          <span>
            Global
          </span>
        </button>
      </div>

      {/* HX Monitoring Period & History Filter Bar */}
      {isDeptHX && (
        <div className="w-full bg-white rounded-2xl p-3.5 sm:p-4 border border-[#1b4332]/10 shadow-sm space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2 text-xs font-bold text-[#012d1d]">
              <span className="w-7 h-7 rounded-xl bg-[#012d1d]/8 text-[#012d1d] flex items-center justify-center shrink-0">
                <span className="material-symbols-outlined text-[16px]">history_edu</span>
              </span>
              <div>
                <span className="block leading-tight">Periode Peringkat &amp; Arsip Skor</span>
                <span className="text-[10px] font-medium text-[#414844]">
                  Pantau peringkat tahun berjalan, semua masa, atau arsip periode lalu
                </span>
              </div>
            </div>
            <div className="text-right shrink-0">
              <span className="text-[10px] font-medium text-[#414844] block">Total Akumulasi</span>
              <span className="text-xs sm:text-sm font-extrabold text-[#00452c] tabular-nums">
                {allEmployees
                  .reduce((sum, u) => sum + resolveUserPeriodXp(u), 0)
                  .toLocaleString('id-ID')}{' '}
                XP
              </span>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-2">
            {/* Quick Segmented Switch: Tahun Aktif vs Semua Masa */}
            <div className="grid grid-cols-2 sm:inline-flex items-center p-1 bg-[#f1f3ff] rounded-xl border border-[#1b4332]/10 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setScorePeriodFilter('current-year');
                  setIsPeriodDropdownOpen(false);
                  onShowToast(`Menampilkan klasemen Tahun ${currentCalendarYear} (Aktif)`);
                }}
                className={`px-3 py-1.5 rounded-lg text-[11px] font-bold whitespace-nowrap transition-all cursor-pointer ${
                  scorePeriodFilter === 'current-year'
                    ? 'bg-white text-[#012d1d] shadow-xs'
                    : 'text-[#414844] hover:text-[#012d1d]'
                }`}
              >
                Tahun {currentCalendarYear}
              </button>
              <button
                type="button"
                onClick={() => {
                  setScorePeriodFilter('all-time');
                  setIsPeriodDropdownOpen(false);
                  onShowToast('Menampilkan klasemen akumulasi Keseluruhan (All-Time)');
                }}
                className={`px-3 py-1.5 rounded-lg text-[11px] font-bold whitespace-nowrap transition-all cursor-pointer ${
                  scorePeriodFilter === 'all-time'
                    ? 'bg-[#012d1d] text-[#fed488] shadow-xs'
                    : 'text-[#414844] hover:text-[#012d1d]'
                }`}
              >
                Semua
              </button>
            </div>

            {/* Bespoke Luxury Year & Month Archive Dropdown */}
            <div className="relative flex-1 min-w-0 sm:max-w-xs" ref={periodDropdownRef}>
              {(() => {
                const isArchiveSelected =
                  scorePeriodFilter.startsWith('year:') || scorePeriodFilter.startsWith('month:');
                const currentMonthPrefix = `${currentCalendarYear}-${String(new Date().getMonth() + 1).padStart(2, '0')}`;

                return (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        if (scorePeriodFilter.startsWith('month:')) {
                          setPeriodDropdownTab('month');
                        } else if (scorePeriodFilter.startsWith('year:')) {
                          setPeriodDropdownTab('year');
                        }
                        setIsPeriodDropdownOpen((prev) => !prev);
                      }}
                      aria-expanded={isPeriodDropdownOpen}
                      aria-haspopup="listbox"
                      className={`w-full min-w-0 flex items-center justify-between gap-2.5 px-3 py-2 rounded-xl border text-left transition-all duration-150 cursor-pointer focus:outline-none ${
                        isArchiveSelected
                          ? 'bg-[#012d1d] text-white border-[#012d1d] shadow-sm'
                          : isPeriodDropdownOpen
                          ? 'bg-white border-[#00452c]/50 ring-2 ring-[#00452c]/15 shadow-xs text-[#012d1d]'
                          : 'bg-[#f8f9ff] hover:bg-[#f1f4ff] border-[#1b4332]/15 hover:border-[#012d1d]/30 text-[#012d1d]'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0 flex-1">
                        <span
                          className={`w-6 h-6 rounded-lg flex items-center justify-center shrink-0 ${
                            isArchiveSelected
                              ? 'bg-[#fed488]/20 text-[#fed488]'
                              : 'bg-[#012d1d]/8 text-[#012d1d]'
                          }`}
                        >
                          <span className="material-symbols-outlined text-[15px]">calendar_month</span>
                        </span>
                        <span className="text-xs font-bold truncate">
                          {isArchiveSelected ? `Arsip: ${scorePeriodLabel}` : 'Pilih Tahun / Bulan'}
                        </span>
                      </div>
                      <span
                        className={`material-symbols-outlined text-[18px] shrink-0 transition-transform duration-200 ${
                          isArchiveSelected ? 'text-[#fed488]' : 'text-[#012d1d]/75'
                        } ${isPeriodDropdownOpen ? 'rotate-180' : ''}`}
                      >
                        expand_more
                      </span>
                    </button>

                    {isPeriodDropdownOpen && (
                      <div
                        role="dialog"
                        aria-label="Pilih Arsip Tahun atau Bulan"
                        className="absolute left-0 right-0 sm:left-auto sm:right-0 sm:w-[320px] top-[calc(100%+8px)] z-50 bg-white rounded-2xl border border-[#1b4332]/15 shadow-[0_22px_50px_-12px_rgba(1,45,29,0.28)] overflow-hidden animate-in fade-in zoom-in-95 duration-150"
                      >
                        {/* Popover Header with Segmented Mode Tabs */}
                        <div className="p-2.5 bg-[#f8f9ff] border-b border-[#1b4332]/10 space-y-2">
                          <div className="flex items-center justify-between px-1">
                            <span className="text-[11px] font-bold text-[#012d1d]">
                              Jelajahi Arsip Periode
                            </span>
                            <span className="text-[10px] font-semibold text-[#414844]">
                              {periodDropdownTab === 'year'
                                ? `${availableHistoryYears.length} Tahun`
                                : `${availableHistoryMonths.length} Bulan`}
                            </span>
                          </div>
                          <div className="grid grid-cols-2 gap-1 p-1 bg-[#e9edff]/80 rounded-xl">
                            <button
                              type="button"
                              onClick={() => setPeriodDropdownTab('year')}
                              className={`py-1.5 px-2.5 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                                periodDropdownTab === 'year'
                                  ? 'bg-[#012d1d] text-white shadow-xs'
                                  : 'text-[#414844] hover:text-[#012d1d]'
                              }`}
                            >
                              <span className="material-symbols-outlined text-[14px]">event</span>
                              <span>Per Tahun</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setPeriodDropdownTab('month')}
                              className={`py-1.5 px-2.5 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                                periodDropdownTab === 'month'
                                  ? 'bg-[#012d1d] text-white shadow-xs'
                                  : 'text-[#414844] hover:text-[#012d1d]'
                              }`}
                            >
                              <span className="material-symbols-outlined text-[14px]">date_range</span>
                              <span>Per Bulan</span>
                            </button>
                          </div>
                        </div>

                        {/* Options List */}
                        <div className="max-h-64 overflow-y-auto p-1.5 space-y-1">
                          {periodDropdownTab === 'year' ? (
                            availableHistoryYears.map((yr) => {
                              const filterVal = `year:${yr}` as ScorePeriodFilter;
                              const isSelected = scorePeriodFilter === filterVal;
                              const isActiveYear = yr === currentCalendarYear;
                              const totalYearXp = allEmployees.reduce(
                                (sum, u) => sum + getUserXpForPeriod(u, filterVal, attendanceSessions),
                                0
                              );
                              return (
                                <button
                                  key={yr}
                                  type="button"
                                  onClick={() => {
                                    setScorePeriodFilter(filterVal);
                                    setIsPeriodDropdownOpen(false);
                                    onShowToast(`Menampilkan klasemen Arsip Tahun ${yr}`);
                                  }}
                                  className={`w-full flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-xl text-left transition-colors cursor-pointer ${
                                    isSelected
                                      ? 'bg-[#012d1d] text-white'
                                      : 'hover:bg-[#f1f4ff] text-[#141b2b]'
                                  }`}
                                >
                                  <div className="flex items-center gap-2.5 min-w-0">
                                    <span
                                      className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 text-[11px] font-extrabold tabular-nums ${
                                        isSelected
                                          ? 'bg-[#fed488]/20 text-[#fed488]'
                                          : 'bg-[#012d1d]/8 text-[#012d1d]'
                                      }`}
                                    >
                                      {yr}
                                    </span>
                                    <div className="min-w-0">
                                      <div className="text-xs font-bold truncate">
                                        Tahun {yr}
                                      </div>
                                      <div
                                        className={`text-[10px] truncate ${
                                          isSelected ? 'text-[#c1ecd4]' : 'text-[#414844]'
                                        }`}
                                      >
                                        {isActiveYear ? 'Periode berjalan' : 'Arsip tahunan tersimpan'}
                                      </div>
                                    </div>
                                  </div>
                                  <div className="flex items-center gap-1.5 shrink-0">
                                    <span
                                      className={`text-[11px] font-bold tabular-nums ${
                                        isSelected ? 'text-[#fed488]' : 'text-[#00452c]'
                                      }`}
                                    >
                                      {totalYearXp.toLocaleString('id-ID')} XP
                                    </span>
                                    {isSelected && (
                                      <span className="material-symbols-outlined text-[16px] text-[#fed488]">
                                        check_circle
                                      </span>
                                    )}
                                  </div>
                                </button>
                              );
                            })
                          ) : (
                            availableHistoryMonths.map((mk) => {
                              const filterVal = `month:${mk}` as ScorePeriodFilter;
                              const isSelected = scorePeriodFilter === filterVal;
                              const isCurrentMonth = mk === currentMonthPrefix;
                              const label = formatMonthKeyIndonesian(mk);
                              const shortMonth = label.slice(0, 3).toUpperCase();
                              const totalMonthXp = allEmployees.reduce(
                                (sum, u) => sum + getUserXpForPeriod(u, filterVal, attendanceSessions),
                                0
                              );
                              return (
                                <button
                                  key={mk}
                                  type="button"
                                  onClick={() => {
                                    setScorePeriodFilter(filterVal);
                                    setIsPeriodDropdownOpen(false);
                                    onShowToast(`Menampilkan klasemen ${label}`);
                                  }}
                                  className={`w-full flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-xl text-left transition-colors cursor-pointer ${
                                    isSelected
                                      ? 'bg-[#012d1d] text-white'
                                      : 'hover:bg-[#f1f4ff] text-[#141b2b]'
                                  }`}
                                >
                                  <div className="flex items-center gap-2.5 min-w-0">
                                    <span
                                      className={`w-9 h-9 rounded-xl flex flex-col items-center justify-center shrink-0 text-[10px] font-extrabold leading-tight ${
                                        isSelected
                                          ? 'bg-[#fed488]/20 text-[#fed488]'
                                          : 'bg-[#012d1d]/8 text-[#012d1d]'
                                      }`}
                                    >
                                      <span>{shortMonth}</span>
                                      <span className="text-[9px] opacity-80">{mk.slice(2, 4)}</span>
                                    </span>
                                    <div className="min-w-0">
                                      <div className="text-xs font-bold truncate">{label}</div>
                                      <div
                                        className={`text-[10px] truncate ${
                                          isSelected ? 'text-[#c1ecd4]' : 'text-[#414844]'
                                        }`}
                                      >
                                        {isCurrentMonth ? 'Bulan berjalan' : 'Rekap bulanan'}
                                      </div>
                                    </div>
                                  </div>
                                  <div className="flex items-center gap-1.5 shrink-0">
                                    <span
                                      className={`text-[11px] font-bold tabular-nums ${
                                        isSelected ? 'text-[#fed488]' : 'text-[#00452c]'
                                      }`}
                                    >
                                      {totalMonthXp.toLocaleString('id-ID')} XP
                                    </span>
                                    {isSelected && (
                                      <span className="material-symbols-outlined text-[16px] text-[#fed488]">
                                        check_circle
                                      </span>
                                    )}
                                  </div>
                                </button>
                              );
                            })
                          )}
                        </div>

                        {isArchiveSelected && (
                          <div className="p-2 bg-[#f8f9ff] border-t border-[#1b4332]/10">
                            <button
                              type="button"
                              onClick={() => {
                                setScorePeriodFilter('current-year');
                                setIsPeriodDropdownOpen(false);
                                onShowToast(`Kembali ke Tahun ${currentCalendarYear} (Aktif)`);
                              }}
                              className="w-full py-1.5 px-3 rounded-xl text-[11px] font-bold text-[#012d1d] hover:bg-[#e9edff] transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                            >
                              <span className="material-symbols-outlined text-[15px]">restart_alt</span>
                              <span>Kembali ke Tahun {currentCalendarYear} (Aktif)</span>
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </>
                );
              })()}
            </div>

            {/* Download Excel Data Button */}
            <button
              type="button"
              onClick={handleDownloadLeaderboardData}
              className="w-full sm:w-auto sm:ml-auto px-3.5 py-2 rounded-xl bg-[#e9fbf2] hover:bg-[#d3f6e4] text-[#012d1d] border border-[#00452c]/20 text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer shrink-0 whitespace-nowrap shadow-2xs"
              title={`Unduh rekap peringkat (${scorePeriodLabel}) dalam format Excel (.xlsx)`}
            >
              <span className="material-symbols-outlined text-[16px] text-[#00452c]">download</span>
              <span>Unduh Data</span>
            </button>
          </div>
        </div>
      )}

      {/* SPECIAL DEPT HX FILTER BAR FOR PER-HALAQAH VIEW */}
      {isDeptHX && scope === 'group' && (
        <div className="w-full bg-white rounded-2xl p-3 sm:p-3.5 border border-[#1b4332]/10 shadow-sm space-y-2.5 overflow-hidden">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-bold text-[#012d1d] min-w-0 flex-1">
              <span className="material-symbols-outlined text-[18px] text-[#00452c] shrink-0">hub</span>
              <span className="leading-snug">Pilih Tampilan Peringkat Halaqah Ampuan</span>
            </div>
            <span className="text-[10px] bg-[#c1ecd4] text-[#002114] px-2 py-0.5 rounded-full font-bold shrink-0 whitespace-nowrap">
              {allHalaqahNames.length} Halaqah Aktif
            </span>
          </div>

          {/* Halaqah Filter Chips */}
          <div className="flex items-center gap-1.5 sm:gap-2 overflow-x-auto pb-0.5 no-scrollbar">
            <button
              onClick={() => {
                setSelectedHalaqahFilter('all');
                onShowToast('Menampilkan peringkat setiap halaqah secara terpisah');
              }}
              className={`px-2.5 sm:px-3 py-1.5 rounded-xl text-[11px] sm:text-xs font-bold shrink-0 transition-all cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap ${
                selectedHalaqahFilter === 'all'
                  ? 'bg-[#012d1d] text-white shadow-sm'
                  : 'bg-[#f1f3ff] text-[#414844] hover:bg-[#e4e7ff]'
              }`}
            >
              <span className="material-symbols-outlined text-[15px] shrink-0">view_agenda</span>
              <span>Semua Halaqah (Terpisah)</span>
            </button>

            {allHalaqahNames.map((halName) => {
              const isSelected = selectedHalaqahFilter === halName;
              const count = allEmployees.filter((u) => u.halaqah === halName).length;
              return (
                <button
                  key={halName}
                  onClick={() => {
                    setSelectedHalaqahFilter(halName);
                    onShowToast(`Melihat peringkat internal ${halName}`);
                  }}
                  className={`px-2.5 sm:px-3 py-1.5 rounded-xl text-[11px] sm:text-xs font-bold shrink-0 transition-all cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap ${
                    isSelected
                      ? 'bg-[#012d1d] text-white shadow-sm'
                      : 'bg-[#f1f3ff] text-[#414844] hover:bg-[#e4e7ff]'
                  }`}
                >
                  <span>{halName}</span>
                  <span
                    className={`text-[10px] px-1.5 py-0.2 rounded-full shrink-0 ${
                      isSelected ? 'bg-white/20 text-white' : 'bg-[#e1e8fd] text-[#141b2b]'
                    }`}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* VIEW BRANCH 1: DEPT HX "ALL HALAQAHS" SEPARATED OVERVIEW */}
      {isDeptHX && scope === 'group' && selectedHalaqahFilter === 'all' ? (
        <div className="w-full space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-[#1b4332]/10">
            <div className="min-w-0 flex-1">
              <h3 className="text-sm sm:text-base font-bold text-[#012d1d] flex items-start sm:items-center gap-1.5 leading-snug">
                <span className="material-symbols-outlined text-[19px] sm:text-[20px] text-[#00452c] shrink-0 mt-0.5 sm:mt-0">format_list_bulleted</span>
                <span>Peringkat Setiap Halaqah (Terpisah Antar Halaqah)</span>
              </h3>
              <p className="text-[11px] sm:text-xs text-[#414844] mt-0.5 leading-snug">
                Masing-masing halaqah memiliki klasemen internal sendiri berdasarkan total XP anggota.
              </p>
            </div>
            <span className="text-[11px] sm:text-xs font-semibold text-[#00452c] bg-[#c1ecd4]/70 px-3 py-1 rounded-full shrink-0 whitespace-nowrap self-start sm:self-auto">
              {halaqahBreakdowns.length} Kelompok Terdata
            </span>
          </div>

          {/* Group Cards List: Each Halaqah Rendered Separately */}
          <div className="flex flex-col space-y-5">
            {halaqahBreakdowns.map((hGroup) => (
              <div
                key={hGroup.name}
                className="w-full bg-white rounded-2xl border border-[#1b4332]/10 shadow-sm overflow-hidden transition-all hover:border-[#1b4332]/25"
              >
                {/* Halaqah Card Header */}
                <div className="bg-gradient-to-r from-[#012d1d] to-[#1b4332] text-white p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-start sm:items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
                    <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-white/10 flex items-center justify-center text-[#fed488] shrink-0 border border-white/15 mt-0.5 sm:mt-0">
                      <span className="material-symbols-outlined text-[20px] sm:text-[22px]">mosque</span>
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center flex-wrap gap-1.5 sm:gap-2">
                        <h4 className="text-sm sm:text-base font-bold text-white leading-snug">{hGroup.name}</h4>
                        <span className="px-2 py-0.5 bg-[#fed488] text-[#785a1a] text-[10px] font-bold rounded-full shrink-0 whitespace-nowrap">
                          {hGroup.code}
                        </span>
                      </div>
                      <p className="text-[11px] sm:text-xs text-[#c1ecd4] mt-1 flex items-center flex-wrap gap-x-1.5 gap-y-0.5 leading-snug">
                        <span>Pembimbing: {hGroup.supervisor}</span>
                        <span className="opacity-60">•</span>
                        <span>{hGroup.dept}</span>
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-2.5 w-full sm:w-auto pt-2.5 sm:pt-0 border-t border-white/10 sm:border-t-0 shrink-0">
                    <div className="text-left sm:text-right min-w-0">
                      <div className="text-sm font-bold text-[#fed488] tabular-nums leading-tight">
                        {hGroup.totalXp.toLocaleString()} XP
                      </div>
                      <div className="text-[10px] sm:text-[11px] text-[#c1ecd4] leading-snug mt-0.5 flex items-center sm:justify-end gap-1">
                        <span>{hGroup.memberCount} Anggota •</span>
                        <span className="inline-flex items-center gap-0.5 opacity-85">
                          <span className="material-symbols-outlined text-[11px]">lock</span>
                          Tilawah Dikunci
                        </span>
                      </div>
                    </div>
                    <button
                      onClick={() => {
                        setSelectedHalaqahFilter(hGroup.name);
                        onShowToast(`Membuka fokus podium ${hGroup.name}`);
                      }}
                      className="px-3 py-1.5 rounded-full bg-white/15 hover:bg-white/25 text-white text-xs font-bold transition-all inline-flex items-center gap-1 cursor-pointer shrink-0 whitespace-nowrap"
                    >
                      <span className="material-symbols-outlined text-[15px] shrink-0">podium</span>
                      <span>Fokus</span>
                    </button>
                  </div>
                </div>

                {/* Halaqah Internal Leaderboard Members List */}
                <div className="p-3.5 space-y-2">
                  {hGroup.rankedList.length === 0 ? (
                    <div className="text-center py-6 text-xs text-[#717973]">
                      Belum ada santri terdaftar di halaqah ini.
                    </div>
                  ) : (
                    hGroup.rankedList.map((user, idx) => (
                      <div
                        key={user.name + idx}
                        onClick={() => setSelectedLeaderboardUser(user)}
                        className={`w-full rounded-xl p-3 flex items-center justify-between gap-3 transition-all cursor-pointer ${
                          idx === 0
                            ? 'bg-[#fef9ee] border border-[#fed488]/60 hover:border-[#fed488]'
                            : idx === 1
                            ? 'bg-[#f8f9fc] border border-[#dce2f7] hover:border-[#012d1d]/30'
                            : idx === 2
                            ? 'bg-[#fffbf5] border border-[#ffdea5]/40 hover:border-[#ffdea5]'
                            : 'bg-white hover:bg-[#f9f9ff] border border-gray-100'
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          {/* Rank Icon / Badge */}
                          <div className="w-7 h-7 rounded-full flex items-center justify-center font-bold text-xs shrink-0 shadow-xs">
                            {idx === 0 ? (
                              <span className="w-full h-full rounded-full bg-[#fed488] text-[#785a1a] flex items-center justify-center">
                                🥇
                              </span>
                            ) : idx === 1 ? (
                              <span className="w-full h-full rounded-full bg-[#dce2f7] text-[#141b2b] flex items-center justify-center">
                                🥈
                              </span>
                            ) : idx === 2 ? (
                              <span className="w-full h-full rounded-full bg-[#e9c176] text-[#261900] flex items-center justify-center">
                                🥉
                              </span>
                            ) : (
                              <span className="text-xs font-semibold text-[#414844]">
                                #{user.rank}
                              </span>
                            )}
                          </div>

                          <PremiumInitialAvatar
                            name={user.name}
                            className="w-9 h-9 rounded-full shrink-0 shadow-xs"
                          />

                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="text-xs sm:text-sm font-bold text-[#141b2b] truncate">
                                {user.name}
                              </span>
                              {idx === 0 && (
                                <span className="text-[9px] font-bold bg-[#fed488] text-[#785a1a] px-1.5 py-0.2 rounded-full">
                                  Juara 1 Halaqah
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-2 mt-0.5 text-xs text-[#414844]">
                              <span className="text-[10px] text-[#00452c] font-semibold flex items-center gap-0.5">
                                <span className="material-symbols-outlined text-[13px]">local_fire_department</span>
                                {user.streak} hari
                              </span>
                              <span className="text-[10px] bg-[#f1f3ff] px-1.5 py-0.2 rounded-full text-[#717973] inline-flex items-center gap-0.5">
                                <span className="material-symbols-outlined text-[11px]">lock</span>
                                Tilawah Dikunci
                              </span>
                            </div>
                          </div>
                        </div>

                        {/* XP Stats */}
                        <div className="text-right shrink-0">
                          <div className="text-sm font-bold text-[#012d1d]">
                            {user.xp.toLocaleString()}
                          </div>
                          <div className="text-[9px] text-[#717973] uppercase font-semibold">XP</div>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : (
        /* VIEW BRANCH 2: PODIUM + RANKING LIST (For Single Halaqah OR National Global) */
        <div className="w-full space-y-5">
          {/* Active Scope Label Info */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="flex items-start sm:items-center gap-2 min-w-0 flex-1">
              <span className="material-symbols-outlined text-[#00452c] text-[20px] shrink-0 mt-0.5 sm:mt-0">
                {scope === 'global' ? 'public' : 'workspace_premium'}
              </span>
              <div className="min-w-0 flex-1">
                <h3 className="text-sm font-bold text-[#141b2b] leading-snug">
                  {scope === 'global'
                    ? 'Klasemen Global (Akumulasi Seluruh Karyawan)'
                    : `Klasemen Internal: ${activeHalaqahTarget}`}
                </h3>
                <p className="text-[11px] text-[#717973] leading-snug mt-0.5">
                  {scope === 'global'
                    ? `Menampilkan total ${nationalLeaderboard.length} karyawan terakumulasi dari seluruh halaqah`
                    : `Menampilkan ${singleHalaqahLeaderboard.length} santri aktif terdaftar pada ${activeHalaqahTarget}`}
                </p>
              </div>
            </div>

            {isDeptHX && scope === 'group' && selectedHalaqahFilter !== 'all' && (
              <button
                onClick={() => {
                  setSelectedHalaqahFilter('all');
                  onShowToast('Kembali ke tampilan semua halaqah terpisah');
                }}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-full bg-[#e9edff] hover:bg-[#dce2f7] text-[#012d1d] border border-[#1b4332]/15 text-xs font-bold transition-all cursor-pointer shrink-0 whitespace-nowrap self-start sm:self-auto shadow-2xs"
              >
                <span className="material-symbols-outlined text-[15px] shrink-0">arrow_back</span>
                <span>Lihat Semua Halaqah</span>
              </button>
            )}
          </div>

          {/* Top 3 Podium Showcase Card */}
          <div className="w-full bg-gradient-to-b from-[#1b4332] via-[#1b4332] to-[#012d1d] text-white rounded-2xl p-3.5 sm:p-5 shadow-md relative overflow-hidden">
            {/* Ambient Geometry */}
            <svg
              className="absolute -right-6 -bottom-6 w-40 h-40 opacity-10 text-white pointer-events-none"
              fill="currentColor"
              viewBox="0 0 100 100"
            >
              <circle cx="50" cy="50" fill="none" r="45" stroke="currentColor" strokeDasharray="6 6" strokeWidth="4" />
              <polygon points="50,15 61,38 86,41 68,59 73,85 50,72 27,85 32,59 14,41 39,38" />
            </svg>

            <div className="relative z-10 flex items-center justify-between flex-wrap gap-2 pb-4 sm:pb-3">
              <span className="text-[11px] sm:text-xs uppercase tracking-wider text-[#ffdea5] font-bold min-w-0 truncate">
                {scope === 'global'
                  ? isDeptHX && effectivePeriodFilter !== 'current-year'
                    ? `Podium Nasional • ${scorePeriodLabel}`
                    : `Podium Nasional Tahun ${currentCalendarYear}`
                  : `Karyawan Terbaik: ${activeHalaqahTarget}`}
              </span>
              <span className="text-[10px] sm:text-xs bg-white/15 backdrop-blur-md px-2.5 py-0.5 rounded-full text-[#e9c176] font-medium shrink-0 whitespace-nowrap">
                {isDeptHX && effectivePeriodFilter !== 'current-year'
                  ? scorePeriodLabel
                  : `Pekan ke-${Math.ceil(new Date().getDate() / 7)} • ${new Intl.DateTimeFormat('id-ID', {
                      month: 'short',
                      year: 'numeric'
                    }).format(new Date())}`}
              </span>
            </div>

            {/* Podium Layout */}
            <div className="relative z-10 grid grid-cols-3 gap-1.5 sm:gap-2 items-end pt-4 sm:pt-3 pb-1 text-center">
              {/* 2nd Place */}
              {top2 ? (
                <div
                  onClick={() => setSelectedLeaderboardUser(top2)}
                  className="flex flex-col items-center min-w-0 cursor-pointer hover:opacity-95 transition-opacity"
                >
                  <div className="relative mb-2">
                    <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-full p-0.5 bg-[#dce2f7]/70 shadow-sm flex items-center justify-center">
                      <PremiumInitialAvatar
                        name={top2.name}
                        className="w-full h-full rounded-full"
                      />
                    </div>
                    <span className="absolute -bottom-1 -right-1 w-5 h-5 bg-[#dce2f7] text-[#141b2b] text-[10px] sm:text-[11px] font-bold rounded-full flex items-center justify-center shadow">
                      2
                    </span>
                  </div>
                  <h4 className="text-[11px] sm:text-xs font-bold truncate max-w-full px-0.5 text-white">{top2.name}</h4>
                  <span className="text-[10px] text-[#ffdea5] font-semibold tabular-nums">
                    {top2.xp.toLocaleString()} XP
                  </span>
                  <span className="text-[9px] text-[#86af99] truncate max-w-full px-0.5">
                    {top2.roleOrCircle || '🔒 Tilawah Dikunci'}
                  </span>
                </div>
              ) : (
                <div className="opacity-40 text-[10px] text-center text-white py-4">- Posisi 2 -</div>
              )}

              {/* 1st Place */}
              {top1 ? (
                <div
                  onClick={() => setSelectedLeaderboardUser(top1)}
                  className="flex flex-col items-center -translate-y-1.5 sm:-translate-y-2 min-w-0 cursor-pointer hover:opacity-95 transition-opacity"
                >
                  <div className="relative mb-2">
                    {/* Crown Icon */}
                    <span
                      aria-hidden="true"
                      className="text-[#fed488] absolute -top-4 sm:-top-5 left-1/2 -translate-x-1/2 drop-shadow animate-bounce inline-flex items-center justify-center"
                    >
                      <svg
                        viewBox="0 0 24 24"
                        fill="currentColor"
                        className="w-[20px] h-[20px] sm:w-[24px] sm:h-[24px]"
                      >
                        <path d="M5 16L3 5l5.5 5L12 4l3.5 6L21 5l-2 11H5zm14 3c0 .6-.4 1-1 1H6c-.6 0-1-.4-1-1v-1h14v1z" />
                      </svg>
                    </span>
                    <div className="w-15 h-15 sm:w-18 sm:h-18 rounded-full p-1 bg-gradient-to-tr from-[#fed488] to-[#ffdea5] shadow-lg flex items-center justify-center ring-2 ring-[#fed488]/50">
                      <PremiumInitialAvatar
                        name={top1.name}
                        className="w-full h-full rounded-full"
                      />
                    </div>
                    <span className="absolute -bottom-1 -right-1 w-5 h-5 sm:w-6 sm:h-6 bg-[#fed488] text-[#785a1a] text-[11px] sm:text-xs font-bold rounded-full flex items-center justify-center shadow">
                      1
                    </span>
                  </div>
                  <h4 className="text-xs sm:text-sm font-bold truncate max-w-full px-0.5 text-[#ffdea5]">{top1.name}</h4>
                  <span className="text-[11px] sm:text-xs font-bold text-white tabular-nums">{top1.xp.toLocaleString()} XP</span>
                  <span className="text-[9.5px] sm:text-[10px] text-[#92f7c3] font-semibold truncate max-w-full px-0.5">
                    {top1.roleOrCircle || 'Peringkat Utama'}
                  </span>
                </div>
              ) : (
                <div className="opacity-40 text-[10px] text-center text-white py-4">- Posisi 1 -</div>
              )}

              {/* 3rd Place */}
              {top3 ? (
                <div
                  onClick={() => setSelectedLeaderboardUser(top3)}
                  className="flex flex-col items-center min-w-0 cursor-pointer hover:opacity-95 transition-opacity"
                >
                  <div className="relative mb-2">
                    <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-full p-0.5 bg-[#fed488]/40 shadow-sm flex items-center justify-center">
                      <PremiumInitialAvatar
                        name={top3.name}
                        className="w-full h-full rounded-full"
                      />
                    </div>
                    <span className="absolute -bottom-1 -right-1 w-5 h-5 bg-[#e9c176] text-[#261900] text-[10px] sm:text-[11px] font-bold rounded-full flex items-center justify-center shadow">
                      3
                    </span>
                  </div>
                  <h4 className="text-[11px] sm:text-xs font-bold truncate max-w-full px-0.5 text-white">{top3.name}</h4>
                  <span className="text-[10px] text-[#ffdea5] font-semibold tabular-nums">
                    {top3.xp.toLocaleString()} XP
                  </span>
                  <span className="text-[9px] text-[#86af99] truncate max-w-full px-0.5">
                    {top3.roleOrCircle || '🔒 Tilawah Dikunci'}
                  </span>
                </div>
              ) : (
                <div className="opacity-40 text-[10px] text-center text-white py-4">- Posisi 3 -</div>
              )}
            </div>
          </div>

          {/* Gamification Achievement Badges Horizontal Carousel */}
          <div className="w-full space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span
                  className="material-symbols-outlined text-[#fed488] text-[20px]"
                  style={{ fontVariationSettings: "'FILL' 1" }}
                >
                  military_tech
                </span>
                <h3 className="text-sm font-bold text-[#141b2b]">Lencana Capaian Ibadah</h3>
                {isDeptHX ? (
                  <span className="px-2 py-0.5 rounded-full bg-[#f1f3ff] text-[#012d1d] border border-[#1b4332]/15 text-[10px] font-bold">
                    Monitoring HX • {sortedBadgesList.length} Lencana
                  </span>
                ) : (
                  <span className="px-2 py-0.5 rounded-full bg-[#e9fbf2] text-[#00452c] text-[10px] font-bold">
                    {sortedBadgesList.filter((b) => (activeUser ? checkUserUnlockedBadge(activeUser, b, userGlobalRank, yearEndAwardsStore) : false)).length} / {sortedBadgesList.length} Diraih
                  </span>
                )}
                {resetNotice.isNearReset && (
                  <span className="px-2 py-0.5 rounded-full bg-[#fff3d1] border border-[#d4af37]/50 text-[#785a1a] text-[10px] font-bold inline-flex items-center gap-1">
                    <span className="material-symbols-outlined text-[12px]">emoji_events</span>
                    <span>Top 3 Akhir Tahun • {resetNotice.daysRemaining}h</span>
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => setIsBadgesModalOpen(true)}
                className="inline-flex items-center gap-1 text-[11px] text-[#00452c] hover:text-[#012d1d] font-bold transition-colors cursor-pointer"
              >
                <span>Lihat Semua</span>
                <span className="material-symbols-outlined text-[14px]">arrow_forward</span>
              </button>
            </div>

            <div className="flex gap-2.5 overflow-x-auto pb-2 pt-0.5 -mx-4 px-4 md:mx-0 md:px-0 no-scrollbar snap-x snap-mandatory">
              {sortedBadgesList.map((badgeItem) => {
                const recipients = isDeptHX ? badgeRecipientsMap.get(badgeItem.id) || [] : [];
                const unlocked = !isDeptHX && activeUser ? checkUserUnlockedBadge(activeUser, badgeItem, userGlobalRank, yearEndAwardsStore) : false;
                const unlockDate = !isDeptHX && activeUser ? getUserBadgeUnlockDate(activeUser, badgeItem, userGlobalRank, yearEndAwardsStore) : undefined;
                const unlockXp = !isDeptHX && activeUser ? getUserBadgeUnlockXp(activeUser, badgeItem, userGlobalRank, undefined, yearEndAwardsStore) : undefined;
                const isYearEnd = badgeItem.category === 'year-end-top3';
                const shortTarget =
                  isYearEnd
                    ? latestYearEndAward && recipients.length > 0
                      ? `Hasil ${latestYearEndAward.year} • #${badgeItem.targetValue}`
                      : `31 Des • Tampil 1 Jan`
                    : badgeItem.category === 'streak'
                    ? `${badgeItem.targetValue} Hari`
                    : badgeItem.category === 'xp'
                    ? `${badgeItem.targetValue.toLocaleString('id-ID')} XP`
                    : badgeItem.category === 'amalan'
                    ? `${badgeItem.targetValue}x Amalan`
                    : 'Khusus';

                return (
                  <div
                    key={badgeItem.id}
                    onClick={() => setSelectedBadgeForDetail(badgeItem)}
                    className={`w-[136px] sm:w-[148px] shrink-0 snap-start p-3 rounded-2xl flex flex-col items-center text-center shadow-xs border cursor-pointer select-none transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md relative overflow-hidden ${
                      isDeptHX
                        ? isYearEnd
                          ? 'bg-gradient-to-b from-[#fffdf4] to-[#fff8e6] border-[#fed488] hover:border-[#d4af37]'
                          : 'bg-white border-[#1b4332]/15 hover:border-[#00452c]/40'
                        : unlocked
                        ? isYearEnd
                          ? 'bg-gradient-to-b from-[#fffdf4] to-[#fff4d6] border-[#d4af37] hover:border-[#785a1a]'
                          : 'bg-gradient-to-b from-[#effcf5] to-white border-[#00452c]/25 hover:border-[#00452c]'
                        : isYearEnd
                        ? 'bg-gradient-to-b from-[#fffcf5] to-[#f8f9ff] border-[#fed488]/60 hover:border-[#d4af37]'
                        : 'bg-[#f4f6fc] border-[#1b4332]/10 hover:bg-white hover:border-[#1b4332]/25'
                    }`}
                    title={isDeptHX ? 'Klik untuk melihat nama karyawan yang meraih lencana ini' : 'Klik untuk melihat detail lencana ini'}
                  >
                    {/* Top accent bar for exclusive year-end badges */}
                    {isYearEnd && (
                      <div className="absolute top-0 inset-x-0 h-1 bg-gradient-to-r from-[#fed488] via-[#d4af37] to-[#785a1a]" />
                    )}

                    {/* Medal Icon with Corner Status Indicator */}
                    <div className="relative mt-0.5 mb-2.5">
                      <div
                        className={`w-12 h-12 rounded-2xl flex items-center justify-center shadow-xs transition-transform ${
                          isDeptHX
                            ? isYearEnd
                              ? 'bg-gradient-to-br from-[#fed488] via-[#d4af37] to-[#785a1a] text-white ring-2 ring-[#fed488]/40'
                              : 'bg-[#012d1d] text-[#fed488] ring-2 ring-[#012d1d]/10'
                            : unlocked
                            ? isYearEnd
                              ? 'bg-gradient-to-br from-[#fed488] via-[#d4af37] to-[#785a1a] text-white ring-2 ring-[#fed488]/50'
                              : 'bg-[#012d1d] text-[#fed488] ring-2 ring-[#00452c]/15'
                            : isYearEnd
                            ? 'bg-[#f7ebd0] text-[#9a7424]'
                            : 'bg-[#e3e7f5] text-[#717973]'
                        }`}
                        style={(isDeptHX || unlocked) && badgeItem.badgeColor && !isYearEnd ? { backgroundColor: badgeItem.badgeColor } : undefined}
                      >
                        <span
                          className="material-symbols-outlined text-[24px]"
                          style={{ fontVariationSettings: isDeptHX || unlocked ? "'FILL' 1" : "'FILL' 0" }}
                        >
                          {badgeItem.icon || 'military_tech'}
                        </span>
                      </div>

                      <span
                        className={`absolute -bottom-1 -right-1 w-5 h-5 rounded-full flex items-center justify-center border-2 border-white shadow-xs ${
                          isDeptHX
                            ? isYearEnd
                              ? 'bg-[#fff3d1] text-[#785a1a]'
                              : 'bg-[#e9edff] text-[#012d1d]'
                            : unlocked
                            ? isYearEnd
                              ? 'bg-[#d4af37] text-white'
                              : 'bg-[#00452c] text-[#92f7c3]'
                            : 'bg-[#dce2f7] text-[#5e6660]'
                        }`}
                      >
                        <span
                          className="material-symbols-outlined text-[11px]"
                          style={{ fontVariationSettings: !isDeptHX && unlocked ? "'FILL' 1" : "'FILL' 0" }}
                        >
                          {isDeptHX ? 'groups' : unlocked ? 'verified' : 'lock'}
                        </span>
                      </span>
                    </div>

                    {/* Title (max 2 lines) */}
                    <div className={`text-[11px] font-bold leading-snug line-clamp-2 min-h-[2.1em] ${
                      isDeptHX || unlocked ? 'text-[#141b2b]' : 'text-[#414844]'
                    }`}>
                      {badgeItem.title}
                    </div>

                    {/* Compact Footer Chip */}
                    {isDeptHX ? (
                      <>
                        <div
                          className={`mt-2 px-2 py-0.5 rounded-full text-[9.5px] font-bold max-w-full truncate ${
                            isYearEnd
                              ? 'bg-[#fff3d1] text-[#785a1a]'
                              : 'bg-[#f1f3ff] text-[#012d1d]'
                          }`}
                        >
                          {recipients.length} Karyawan
                        </div>
                        <div className="mt-1 text-[9.5px] font-semibold text-[#717973] max-w-full truncate">
                          {shortTarget}
                        </div>
                      </>
                    ) : (
                      <>
                        <div
                          className={`mt-2 px-2 py-0.5 rounded-full text-[9.5px] font-semibold max-w-full truncate ${
                            unlocked
                              ? isYearEnd
                                ? 'bg-[#fed488]/60 text-[#6e4f0e]'
                                : 'bg-[#e3f7ec] text-[#00452c]'
                              : isYearEnd
                              ? 'bg-[#fdf1d4] text-[#785a1a]'
                              : 'bg-white text-[#717973] border border-[#1b4332]/10'
                          }`}
                        >
                          {unlocked && unlockDate ? formatBadgeDate(unlockDate) : shortTarget}
                        </div>
                        {unlocked && typeof unlockXp === 'number' && (
                          <div className={`mt-1 text-[9.5px] font-extrabold tabular-nums ${
                            isYearEnd ? 'text-[#785a1a]' : 'text-[#00452c]'
                          }`}>
                            {formatBadgeXp(unlockXp)}
                          </div>
                        )}
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Remaining Reciters List */}
          <div className="w-full space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-sm font-bold text-[#141b2b]">
                {scope === 'group'
                  ? `Daftar Anggota Lainnya (${activeHalaqahTarget})`
                  : 'Seluruh Karyawan (Peringkat #4 ke Bawah)'}
              </span>
              <span className="text-xs text-[#414844]">
                {remainingReciters.length} Santri
              </span>
            </div>

            {/* Ranked Cards Collection */}
            <div className="flex flex-col space-y-2">
              {remainingReciters.length === 0 ? (
                <div className="text-center py-6 text-xs text-[#717973] bg-white rounded-2xl border border-[#1b4332]/5">
                  Semua anggota telah berada di podium utama.
                </div>
              ) : (
                remainingReciters.map((user) => (
                  <div
                    key={user.name + user.rank}
                    onClick={() => setSelectedLeaderboardUser(user)}
                    className="w-full bg-white rounded-2xl p-3.5 shadow-sm border border-[#1b4332]/5 hover:border-[#012d1d]/25 transition-all flex items-center justify-between gap-3 select-none cursor-pointer"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="text-xs font-bold text-[#414844] w-5 text-center shrink-0">
                        {user.rank}
                      </span>
                      <PremiumInitialAvatar
                        name={user.name}
                        className="w-10 h-10 rounded-full shrink-0 shadow-sm"
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs sm:text-sm font-bold text-[#141b2b] truncate">
                            {user.name}
                          </span>
                          {user.isCurrentUser && (
                            <span className="px-1.5 py-0.2 rounded-full bg-[#c1ecd4] text-[#002114] text-[9px] font-bold">
                              Anda
                            </span>
                          )}
                          {scope === 'global' && user.roleOrCircle && (
                            <span className="px-1.5 py-0.2 rounded-full bg-[#e9edff] text-[#141b2b] text-[9px] font-semibold truncate hidden sm:inline">
                              {user.roleOrCircle}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2 mt-0.5 text-xs text-[#414844]">
                          <span className="px-1.5 py-0.2 bg-[#f1f3ff] rounded-full text-[10px] font-semibold text-[#717973] inline-flex items-center gap-0.5">
                            <span className="material-symbols-outlined text-[11px]">lock</span>
                            Tilawah Dikunci
                          </span>
                          <span className="text-[10px] text-[#00452c] font-semibold">
                            🔥 {user.streak} hari
                          </span>
                        </div>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-sm font-bold text-[#141b2b]">
                        {user.xp.toLocaleString()}
                      </div>
                      <div className="text-[10px] text-[#717973] uppercase font-semibold">XP</div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Encouraging Fastabiqul Khairat Quote */}
      <div className="w-full bg-[#f1f3ff] rounded-2xl p-4 flex items-center gap-3 border border-[#1b4332]/5">
        <div className="w-10 h-10 rounded-full bg-[#ffdea5]/50 flex items-center justify-center text-[#775a19] shrink-0">
          <span className="material-symbols-outlined text-[20px]">format_quote</span>
        </div>
        <div className="min-w-0">
          <p
            className="font-amiri text-lg text-[#012d1d] text-right leading-relaxed mb-0.5"
            dir="rtl"
          >
            فَاسْتَبِقُوا الْخَيْرَاتِ
          </p>
          <p className="text-xs text-[#414844]">
            &ldquo;Maka berlomba-lombalah kamu dalam kebaikan.&rdquo; (QS. Al-Baqarah: 148)
          </p>
        </div>
      </div>

      {/* Modal Detail Profil & Peringkat Karyawan */}
      {selectedLeaderboardUser && (
        <div
          onClick={() => setSelectedLeaderboardUser(null)}
          className="fixed inset-0 z-[75] bg-[#141b2b]/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto animate-in fade-in duration-150"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-white rounded-3xl p-4 sm:p-5 shadow-2xl border border-[#1b4332]/15 space-y-3.5 max-h-[calc(100dvh-1.5rem)] sm:max-h-[90dvh] overflow-y-auto my-auto animate-in zoom-in-95 duration-150"
          >
            <div className="flex items-center justify-between pb-2.5 border-b border-[#f1f3ff]">
              <div>
                <span className="px-2.5 py-0.5 rounded-full bg-[#c1ecd4] text-[#002114] text-[10px] font-bold">
                  Peringkat #{selectedLeaderboardUser.rank} • {selectedLeaderboardUser.badge || 'Karyawan'}
                </span>
                <h3 className="text-base font-bold text-[#141b2b] mt-1">
                  Capaian Ibadah &amp; Tilawah
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedLeaderboardUser(null)}
                className="w-8 h-8 rounded-full bg-[#f1f3ff] hover:bg-[#e4e7ff] text-[#414844] flex items-center justify-center cursor-pointer shrink-0"
              >
                <span className="material-symbols-outlined text-[18px]">close</span>
              </button>
            </div>

            <div className="flex flex-col items-center text-center p-3.5 rounded-2xl bg-[#f9f9ff] border border-[#1b4332]/10 space-y-2">
              <div className="relative">
                <PremiumInitialAvatar
                  name={selectedLeaderboardUser.name}
                  className="w-16 h-16 sm:w-20 sm:h-20 rounded-full ring-4 ring-white shadow-md"
                />
                <span className="absolute -bottom-1 -right-1 px-2 py-0.5 rounded-full bg-[#012d1d] text-[#fed488] text-[11px] font-extrabold shadow">
                  #{selectedLeaderboardUser.rank}
                </span>
              </div>
              <div className="min-w-0 w-full">
                <h4 className="text-base font-bold text-[#141b2b] truncate">
                  {selectedLeaderboardUser.name}
                </h4>
                <p className="text-xs text-[#414844] mt-0.5 truncate">
                  {selectedLeaderboardUser.roleOrCircle || activeHalaqahTarget}
                </p>
              </div>
            </div>

            {(() => {
              const matchedEmp = isDeptHX
                ? allEmployees.find(
                    (e) =>
                      e.name === selectedLeaderboardUser.name &&
                      (!selectedLeaderboardUser.roleOrCircle || e.halaqah === selectedLeaderboardUser.roleOrCircle)
                  ) || allEmployees.find((e) => e.name === selectedLeaderboardUser.name)
                : undefined;
              const lifetimeXp = matchedEmp
                ? getUserLifetimeXp(matchedEmp, attendanceSessions)
                : selectedLeaderboardUser.xp;
              const yearlyHistoryEntries = matchedEmp
                ? Object.entries(
                    matchedEmp.yearlyXpHistory || { [String(currentCalendarYear)]: matchedEmp.totalXp || 0 }
                  )
                    .map(([yr, xp]) => ({ year: yr, xp: Number(xp) || 0 }))
                    .sort((a, b) => Number(b.year) - Number(a.year))
                : [];

              return (
                <div className="space-y-3">
                  <div className="grid grid-cols-3 gap-2 text-center">
                    <div className="p-2.5 sm:p-3 rounded-2xl bg-emerald-50 border border-emerald-200">
                      <span className="text-[10px] font-semibold text-emerald-800 uppercase block leading-tight">
                        {isDeptHX && effectivePeriodFilter !== 'current-year' ? 'Skor Periode' : 'Total XP'}
                      </span>
                      <span className="text-sm sm:text-base font-extrabold text-emerald-950 tabular-nums block mt-0.5">
                        {selectedLeaderboardUser.xp.toLocaleString()}
                      </span>
                    </div>
                    {isDeptHX ? (
                      <div className="p-2.5 sm:p-3 rounded-2xl bg-[#fff8ef] border border-[#fed488]">
                        <span className="text-[10px] font-semibold text-[#785a1a] uppercase block leading-tight">
                          All-Time XP
                        </span>
                        <span className="text-sm sm:text-base font-extrabold text-[#261900] tabular-nums block mt-0.5">
                          {lifetimeXp.toLocaleString()}
                        </span>
                      </div>
                    ) : (
                      <div className="p-2.5 sm:p-3 rounded-2xl bg-slate-50 border border-slate-200">
                        <span className="text-[10px] font-semibold text-slate-600 uppercase block leading-tight">Tilawah</span>
                        <span className="text-xs font-bold text-slate-600 inline-flex items-center justify-center gap-0.5 mt-1">
                          <span className="material-symbols-outlined text-[14px]">lock</span>
                          Dikunci
                        </span>
                      </div>
                    )}
                    <div className="p-2.5 sm:p-3 rounded-2xl bg-amber-50 border border-amber-200">
                      <span className="text-[10px] font-semibold text-amber-800 uppercase block leading-tight">Istiqamah</span>
                      <span className="text-sm sm:text-base font-extrabold text-amber-950 block mt-0.5 whitespace-nowrap">
                        {selectedLeaderboardUser.streak} Hari
                      </span>
                    </div>
                  </div>

                  {isDeptHX && yearlyHistoryEntries.length > 0 && (
                    <div className="p-3 rounded-2xl bg-[#f9f9ff] border border-[#1b4332]/10 space-y-2 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-[#717973]">
                          Riwayat Skor Per Tahun
                        </span>
                        <span className="text-[10px] font-bold text-[#785a1a] bg-[#fff8ef] px-2 py-0.5 rounded-full border border-[#fed488]">
                          Arsip HX
                        </span>
                      </div>
                      <div
                        className={`grid gap-1.5 ${
                          yearlyHistoryEntries.length === 1 ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-2'
                        }`}
                      >
                        {yearlyHistoryEntries.map((entry) => {
                          const isCurrentYear = Number(entry.year) === currentCalendarYear;
                          return (
                            <div
                              key={entry.year}
                              className="px-3 py-2 rounded-xl bg-white border border-[#1b4332]/12 flex items-center justify-between gap-2 shadow-2xs min-w-0"
                            >
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span className="font-semibold text-[#414844] whitespace-nowrap">
                                  Tahun {entry.year}
                                </span>
                                {isCurrentYear && (
                                  <span className="px-1.5 py-0.5 rounded-md bg-[#c1ecd4]/75 text-[#00452c] text-[10px] font-bold leading-none whitespace-nowrap">
                                    Aktif
                                  </span>
                                )}
                              </div>
                              <span className="font-extrabold text-[#012d1d] tabular-nums whitespace-nowrap shrink-0">
                                {entry.xp.toLocaleString('id-ID')} XP
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              );
            })()}

            <button
              type="button"
              onClick={() => setSelectedLeaderboardUser(null)}
              className="w-full py-2.5 rounded-2xl bg-[#012d1d] hover:bg-[#1b4332] text-white text-xs font-bold transition-all shadow-xs cursor-pointer"
            >
              Tutup
            </button>
          </div>
        </div>
      )}

      {/* Standalone Detail Lencana Tunggal yang Dipilih */}
      <BadgeDetailModal
        badge={selectedBadgeForDetail}
        isOpen={Boolean(selectedBadgeForDetail)}
        onClose={() => setSelectedBadgeForDetail(null)}
        user={isDeptHX ? undefined : activeUser}
        globalRank={isDeptHX ? undefined : userGlobalRank}
        isHxMonitoring={isDeptHX}
        yearEndAwardsStore={yearEndAwardsStore}
        recipients={
          isDeptHX && selectedBadgeForDetail
            ? badgeRecipientsMap.get(selectedBadgeForDetail.id) || []
            : undefined
        }
      />

      {/* Koleksi Semua Lencana (Dibuka via 'Lihat Semua') */}
      <BadgesModal
        isOpen={isBadgesModalOpen}
        onClose={() => setIsBadgesModalOpen(false)}
        user={activeUser}
        globalRank={userGlobalRank}
        isHxMonitoring={isDeptHX}
        employees={isDeptHX ? allEmployees : undefined}
        badgesOverride={badgesList}
        globalRankMap={isDeptHX ? employeeGlobalRankMap : undefined}
        yearEndAwardsStore={yearEndAwardsStore}
      />
    </div>
  );
};
