import React, { useState, useEffect, useMemo } from 'react';
import {
  DailyTask,
  CommunityChallenge,
  ActiveUser,
  HalaqahAttendanceSession,
  TilawahTierConfig,
  TilawahTierId
} from '../types';
import { BRAND_ASSETS } from '../data/mockData';
import {
  calculatePrayerTimes,
  findNearestRegion,
  DEFAULT_INDONESIAN_REGIONS,
  RegionLocation,
  PrayerTimeItem
} from '../services/prayerTimes';
import {
  evaluatePrayerWindow,
  findConflictingStandardAmalan,
  FastingOption,
  isFiveDailyFardhuPrayer,
  isTilawahAmalan,
  getTilawahXpSummary,
  calculateTaskXpWithLatePolicy,
  formatXpValue,
  formatHijriDateIndonesian,
  isCurrentTimeAfterDzuhur,
  evaluateHaidTaskTimeLock,
  evaluatePostHaidTaskLock,
  getCurrentPrayerPeriod,
  getHaidDayNumber
} from '../services/amalanPaten';
import { MuraqabahConfirmModal } from './MuraqabahConfirmModal';
import { FastingSelectionModal } from './FastingSelectionModal';
import { TilawahSelectionModal } from './TilawahSelectionModal';
import { StreakModal } from './StreakModal';
import { PremiumInitialAvatar } from './PremiumInitialAvatar';
import { hasUserCompletedIbadahToday } from '../services/streakService';
import { getUstadzTitle, formatSupervisorDisplayName, isMemberUnderUstadzah } from '../services/ustadzTitle';
import {
  ensureUserYearlyScoreCycle,
  getYearlyResetNoticeInfo
} from '../services/scorePeriodService';

interface WorshipScreenProps {
  tasks: DailyTask[];
  onToggleTask: (
    taskId: string,
    extraDetails?: {
      earnedXp?: number;
      fastingNote?: string;
      isJamaah?: boolean;
      tilawahTierId?: TilawahTierId;
      tilawahTierLabel?: string;
      tilawahNote?: string;
    }
  ) => void;
  onAddTask?: (newTask: DailyTask) => void;
  onDeleteTask?: (taskId: string) => void;
  totalXp: number;
  streakDays: number;
  onNavigateToRecitation: () => void;
  onNavigateToLeaderboard?: () => void;
  onShowToast: (msg: string) => void;
  activeUser: ActiveUser;
  registeredUsers?: ActiveUser[];
  onOpenAuth: () => void;
  attendanceSessions?: HalaqahAttendanceSession[];
  onUpdateHaidStatus?: (
    mode: 'start_haid' | 'cancel_haid' | 'end_haid',
    options?: { isAfterDzuhur?: boolean; dzuhurTimeStr?: string; periodLabel?: string }
  ) => void;
}

export const WorshipScreen: React.FC<WorshipScreenProps> = ({
  tasks,
  onToggleTask,
  onAddTask,
  onDeleteTask,
  totalXp,
  streakDays,
  onNavigateToRecitation,
  onNavigateToLeaderboard,
  onShowToast,
  activeUser,
  registeredUsers,
  onOpenAuth,
  attendanceSessions,
  onUpdateHaidStatus
}) => {
  const [isOpeningStudio, setIsOpeningStudio] = useState(false);
  const [showHistoryModal, setShowHistoryModal] = useState(false);
  const [isStreakModalOpen, setIsStreakModalOpen] = useState(false);
  const [showReflectionModal, setShowReflectionModal] = useState(false);

  // Attendance records for the active employee in their halaqah
  const employeeAttendanceRecords = useMemo(() => {
    if (!attendanceSessions || attendanceSessions.length === 0) return [];
    const userHalaqah = (activeUser.halaqah || 'Halaqah Al-Fajr').toLowerCase();
    const userName = (activeUser.name || '').toLowerCase();
    return attendanceSessions
      .filter((session) => {
        const sessionHalaqah = (session.halaqahName || '').toLowerCase();
        const isSameHalaqah = sessionHalaqah === userHalaqah;
        const hasUserInMembers = (session.members || []).some(
          (m) => m.userId === activeUser.id || (m.userName || '').toLowerCase() === userName
        );
        return isSameHalaqah || hasUserInMembers;
      })
      .map((session) => {
        const memberRecord = (session.members || []).find(
          (m) => m.userId === activeUser.id || (m.userName || '').toLowerCase() === userName
        );
        const status = memberRecord ? memberRecord.status : 'belum-direkap';
        const arrivalCategory = memberRecord?.arrivalCategory;
        const xpVal =
          status === 'hadir'
            ? arrivalCategory === 'pertengahan'
              ? 13
              : arrivalCategory === 'akhir_waktu'
              ? 11
              : 15
            : status === 'izin' || status === 'sakit'
            ? 5
            : 0;
        return {
          session,
          status,
          arrivalCategory,
          xpVal,
          notes: memberRecord?.notes || ''
        };
      })
      .sort((a, b) => new Date(b.session.date).getTime() - new Date(a.session.date).getTime());
  }, [attendanceSessions, activeUser]);

  const [isAttendanceModalOpen, setIsAttendanceModalOpen] = useState(false);

  const attendanceStats = useMemo(() => {
    const total = employeeAttendanceRecords.length;
    const hadir = employeeAttendanceRecords.filter(r => r.status === 'hadir').length;
    const izin = employeeAttendanceRecords.filter(r => r.status === 'izin').length;
    const sakit = employeeAttendanceRecords.filter(r => r.status === 'sakit').length;
    const alpa = employeeAttendanceRecords.filter(r => r.status === 'alpa').length;
    const earnedXp = employeeAttendanceRecords.reduce((sum, r) => sum + r.xpVal, 0);
    const maxXp = total * 15;
    const rate = maxXp > 0 ? Math.min(100, Math.round((earnedXp / maxXp) * 100)) : 0;
    return { total, hadir, izin, sakit, alpa, rate };
  }, [employeeAttendanceRecords]);

  const isDoneToday = useMemo(() => {
    return hasUserCompletedIbadahToday(activeUser.id) || tasks.some((t) => t.completed);
  }, [activeUser.id, tasks]);

  // Dynamically resolve the actual supervisor (Ustadz/ah) of the user's current Halaqah
  const resolvedSupervisorName = useMemo(() => {
    const currentHalaqah = (activeUser?.halaqah || '').trim();
    const targetLower = currentHalaqah.toLowerCase();
    if (targetLower && targetLower !== 'tanpa halaqah' && targetLower !== 'belum ada halaqah') {
      try {
        const savedHalaqahs = localStorage.getItem('noorworship_unified_halaqahs_prod_v1');
        if (savedHalaqahs) {
          const parsed = JSON.parse(savedHalaqahs);
          if (Array.isArray(parsed)) {
            const matched = parsed.find(
              (h: any) => h?.name && h.name.trim().toLowerCase() === targetLower
            );
            if (
              matched?.supervisor &&
              matched.supervisor.trim() &&
              matched.supervisor.trim() !== '-' &&
              !matched.supervisor.toLowerCase().includes('ustadz/ah pembimbing')
            ) {
              return formatSupervisorDisplayName(matched.supervisor);
            }
          }
        }
      } catch {}

      const adminForHalaqah = (registeredUsers || []).find(
        (u) =>
          u.role === 'admin' &&
          u.halaqah &&
          u.halaqah.trim().toLowerCase() === targetLower
      );
      if (adminForHalaqah?.name) {
        return formatSupervisorDisplayName(adminForHalaqah.name);
      }
    }
    return formatSupervisorDisplayName(activeUser.supervisor);
  }, [activeUser.halaqah, activeUser.supervisor, registeredUsers]);

  // Real-time Per-Halaqah Rank calculation synchronized with LeaderboardScreen
  const halaqahRankInfo = useMemo(() => {
    const currentHalaqah = (activeUser?.halaqah || '').trim();
    if (
      !currentHalaqah ||
      currentHalaqah === 'Tanpa Halaqah' ||
      currentHalaqah === 'Belum Ada Halaqah' ||
      currentHalaqah === 'Dept HX Pusat'
    ) {
      return { rank: 0, total: 0, halaqahName: currentHalaqah || 'Tanpa Halaqah' };
    }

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

    const targetLower = currentHalaqah.toLowerCase();
    const poolMap = new Map<string, ActiveUser>();

    (registeredUsers || []).forEach((u) => {
      if (u.role !== 'member' || deletedIds.has(u.id)) return;
      const effectiveHalaqah = (overrides[u.id] !== undefined ? overrides[u.id] : u.halaqah || '').trim();
      if (effectiveHalaqah.toLowerCase() === targetLower) {
        const normalizedU = ensureUserYearlyScoreCycle(u).user;
        poolMap.set(u.id, {
          ...normalizedU,
          halaqah: effectiveHalaqah,
          totalXp: u.id === activeUser.id ? totalXp : normalizedU.totalXp,
          streakDays: u.id === activeUser.id ? streakDays : (u.streakDays || 0)
        });
      }
    });

    if (activeUser.role === 'member' && !deletedIds.has(activeUser.id)) {
      poolMap.set(activeUser.id, {
        ...activeUser,
        halaqah: currentHalaqah,
        totalXp,
        streakDays
      });
    }

    const sorted = Array.from(poolMap.values()).sort((a, b) => {
      const xpDiff = (b.totalXp || 0) - (a.totalXp || 0);
      if (xpDiff !== 0) return xpDiff;
      const streakDiff = (b.streakDays || 0) - (a.streakDays || 0);
      if (streakDiff !== 0) return streakDiff;
      return (a.name || '').localeCompare(b.name || '', 'id');
    });

    const idx = sorted.findIndex(
      (u) => u.id === activeUser.id || u.name.trim().toLowerCase() === activeUser.name.trim().toLowerCase()
    );

    return {
      rank: idx >= 0 ? idx + 1 : sorted.length > 0 ? 1 : 0,
      total: sorted.length,
      halaqahName: currentHalaqah
    };
  }, [registeredUsers, activeUser, totalXp, streakDays]);

  // Ustadz / Pembimbing privilege check: only Ustadz can add amalan
  const isUstadz = activeUser.role === 'admin' || activeUser.role === 'dept-hx' || activeUser.role === 'hq-admin';
  const isDeptHX = activeUser?.role === 'dept-hx' || activeUser?.role === 'hq-admin';

  const [currentTime, setCurrentTime] = useState<Date>(new Date());

  useEffect(() => {
    const timer = setInterval(() => {
      setCurrentTime(new Date());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const currentMinuteKey = Math.floor(currentTime.getTime() / 60000);
  const currentYearKey = currentTime.getFullYear();
  const currentMonthKey = currentTime.getMonth();
  const currentDayKey = currentTime.getDate();

  const yearlyResetNotice = useMemo(
    () => getYearlyResetNoticeInfo(activeUser, currentTime),
    [activeUser, currentYearKey, currentMonthKey, currentDayKey]
  );

  // --- REGIONAL LOCATION & VISITED AREA PRAYER TIMES STATE ---
  const [currentRegion, setCurrentRegion] = useState<RegionLocation>(() => {
    try {
      const saved = localStorage.getItem('noorworship_saved_region_v2');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && parsed.name && parsed.lat) return parsed;
      }
    } catch (e) {
      console.warn(e);
    }
    // Default: Purbalingga (PT HEW)
    return DEFAULT_INDONESIAN_REGIONS[0];
  });

  const [showRegionModal, setShowRegionModal] = useState(false);
  const [isDetectingGpsRegion, setIsDetectingGpsRegion] = useState(false);
  const [searchRegionQuery, setSearchRegionQuery] = useState('');

  const filteredIndonesianRegions = useMemo(() => {
    const q = searchRegionQuery.trim().toLowerCase();
    if (!q) return DEFAULT_INDONESIAN_REGIONS;
    return DEFAULT_INDONESIAN_REGIONS.filter(
      (reg) =>
        reg.name.toLowerCase().includes(q) ||
        reg.province.toLowerCase().includes(q) ||
        reg.timezoneName.toLowerCase().includes(q)
    );
  }, [searchRegionQuery]);

  useEffect(() => {
    try {
      localStorage.setItem('noorworship_saved_region_v2', JSON.stringify(currentRegion));
    } catch (e) {
      console.warn(e);
    }
  }, [currentRegion]);

  // Deteksi karyawan perempuan berdasarkan pengampunya (jika pengampunya Ustadzah maka anggotanya perempuan semua)
  const isFemaleByUstadzah = useMemo(() => {
    return isMemberUnderUstadzah(activeUser, registeredUsers, resolvedSupervisorName);
  }, [activeUser, registeredUsers, resolvedSupervisorName]);

  const currentPeriodInfo = useMemo(() => {
    return getCurrentPrayerPeriod(currentTime, currentRegion);
  }, [currentTime, currentRegion]);

  // Filter tasks: Santri only sees active, non-expired tasks assigned to their halaqah or general/all
  const visibleTasks = useMemo(() => {
    const nowMs = Date.now();
    const nowDate = new Date();
    const todayStr = `${nowDate.getFullYear()}-${String(nowDate.getMonth() + 1).padStart(
      2,
      '0'
    )}-${String(nowDate.getDate()).padStart(2, '0')}`;
    const endedHaidToday =
      isFemaleByUstadzah &&
      !activeUser.isHaidMode &&
      activeUser.haidEndedAfterDzuhurDate === todayStr;

    return tasks
      .filter((t) => {
        if (t.isAssigned && t.isRecurring !== true && t.expiresAt) {
          const expMs = Date.parse(t.expiresAt);
          if (!Number.isNaN(expMs) && nowMs >= expMs) {
            return false;
          }
        }
        // Amalan tambahan dari Ustadz/ah (isAssigned atau isCustomHalaqahTask) HANYA muncul untuk halaqah tersebut
        if (t.isAssigned || t.isCustomHalaqahTask) {
          const cleanTarget = (t.targetHalaqah || '').trim().toLowerCase();
          const cleanUserHalaqah = (activeUser.halaqah || '').trim().toLowerCase();
          return Boolean(cleanTarget) && Boolean(cleanUserHalaqah) && cleanTarget === cleanUserHalaqah;
        }
        return true;
      })
      .map((t) => {
        if (!t.completed && (t.isHaidTask || t.id.startsWith('haid-'))) {
          const haidLock = evaluateHaidTaskTimeLock(
            t,
            nowDate,
            currentRegion,
            activeUser.haidStartedAt
          );
          if (haidLock.isLocked) {
            return {
              ...t,
              isLocked: true,
              lockReason: haidLock.lockReason || 'Waktu Ibadah Telah Terlewat'
            };
          }
          if (t.isLocked && t.lockReason?.startsWith('Terlewat (Haid')) {
            return {
              ...t,
              isLocked: false,
              lockReason: undefined
            };
          }
        } else if (!t.completed && endedHaidToday) {
          const postHaidLock = evaluatePostHaidTaskLock(
            t,
            activeUser.haidEndedAt,
            nowDate,
            currentRegion
          );
          if (postHaidLock.isLocked) {
            return {
              ...t,
              isLocked: true,
              lockReason: postHaidLock.lockReason
            };
          }
          // If App.tsx had a generic lock from default region that doesn't apply here, clear it
          if (t.isLocked && t.lockReason?.startsWith('Selesai Haid')) {
            return {
              ...t,
              isLocked: false,
              lockReason: undefined
            };
          }
        }
        return t;
      });
  }, [
    tasks,
    isUstadz,
    isFemaleByUstadzah,
    activeUser.halaqah,
    activeUser.isHaidMode,
    activeUser.haidStartedAt,
    activeUser.haidEndedAt,
    activeUser.haidEndedAfterDzuhurDate,
    currentRegion,
    currentMinuteKey
  ]);

  const doneCount = visibleTasks.filter((t) => t.completed).length;

  const isHaidActive = useMemo(() => {
    return (
      isFemaleByUstadzah &&
      (Boolean(activeUser.isHaidMode) ||
        visibleTasks.some((t) => Boolean(t.isHaidTask) || t.id.startsWith('haid-')))
    );
  }, [isFemaleByUstadzah, activeUser.isHaidMode, visibleTasks]);

  const haidDayNumber = useMemo(() => {
    if (!isHaidActive) return null;
    return getHaidDayNumber(activeUser.haidStartedAt, currentTime);
  }, [isHaidActive, activeUser.haidStartedAt, currentMinuteKey]);

  const hasCheckedHaidTaskToday = useMemo(() => {
    const d = new Date();
    const todayStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
      d.getDate()
    ).padStart(2, '0')}`;
    const todayMap = activeUser.dailyCompletions?.[todayStr] || {};
    const checkedInMap = Object.keys(todayMap).some(
      (k) => k.startsWith('haid-') && Boolean(todayMap[k]?.completed)
    );
    return checkedInMap || activeUser.haidLockedForDate === todayStr;
  }, [activeUser.dailyCompletions, activeUser.haidLockedForDate]);

  const postHaidBenchmarkPeriod = useMemo(() => {
    const nowDate = new Date();
    let endDate = nowDate;
    if (activeUser.haidEndedAt) {
      const parsed = new Date(activeUser.haidEndedAt);
      if (
        !Number.isNaN(parsed.getTime()) &&
        parsed.getFullYear() === nowDate.getFullYear() &&
        parsed.getMonth() === nowDate.getMonth() &&
        parsed.getDate() === nowDate.getDate()
      ) {
        endDate = parsed;
      }
    }
    return getCurrentPrayerPeriod(endDate, currentRegion);
  }, [activeUser.haidEndedAt, currentRegion, currentMinuteKey]);

  const hasPostDzuhurHaidLockToday = useMemo(() => {
    return (
      isFemaleByUstadzah &&
      !isHaidActive &&
      visibleTasks.some((t) => t.isLocked && t.lockReason?.startsWith('Selesai Haid'))
    );
  }, [isFemaleByUstadzah, isHaidActive, visibleTasks]);

  // --- ADD AMALAN IBADAH (KHUSUS USTADZ HALAQAH) STATE ---
  const [showAddAmalanModal, setShowAddAmalanModal] = useState(false);
  const [taskToDeleteInWorship, setTaskToDeleteInWorship] = useState<DailyTask | null>(null);
  const [newAmalanTitle, setNewAmalanTitle] = useState('');
  const [newAmalanCategory, setNewAmalanCategory] = useState('Sunnah Harian');
  const [newAmalanHalaqah, setNewAmalanHalaqah] = useState(activeUser.halaqah || 'Halaqah Al-Fajr');
  const [newAmalanXp, setNewAmalanXp] = useState<number>(15);

  // --- MURAQABAH, FASTING & TILAWAH SELECTION STATES ---
  const [selectedTaskForConfirm, setSelectedTaskForConfirm] = useState<DailyTask | null>(null);
  const [showFastingModal, setShowFastingModal] = useState<boolean>(false);
  const [showTilawahModal, setShowTilawahModal] = useState<boolean>(false);
  const [showMuraqabahModal, setShowMuraqabahModal] = useState<boolean>(false);
  const [selectedPrayerMode, setSelectedPrayerMode] = useState<'jamaah' | 'munfarid' | null>(null);
  const [fastingNote, setFastingNote] = useState<string>('');
  const [selectedTilawahTier, setSelectedTilawahTier] = useState<TilawahTierConfig | null>(null);
  const [tilawahNote, setTilawahNote] = useState<string>('');

  const handleTaskClick = (task: DailyTask) => {
    if (task.completed) {
      if (isTilawahAmalan(task)) {
        setSelectedTaskForConfirm(task);
        setShowTilawahModal(true);
        return;
      }
      onShowToast('Amalan yang telah dicentang tidak dapat dibatalkan (un-checklist) demi menjaga kejujuran mutaba\'ah.');
      return;
    }

    if (task.isLocked) {
      if (task.lockReason?.startsWith('Selesai Haid')) {
        onShowToast(
          `🔒 ${task.title} otomatis tidak dapat diisi karena baru Selesai Haid pada ${postHaidBenchmarkPeriod.periodLabel}.`
        );
      } else if (task.isHaidTask || task.id.startsWith('haid-')) {
        const haidLock = evaluateHaidTaskTimeLock(
          task,
          new Date(),
          currentRegion,
          activeUser.haidStartedAt
        );
        onShowToast(
          haidLock.toastMessage ||
            `🔒 ${task.title} sudah tidak dapat diisi karena waktunya telah terlewat (${task.lockReason || 'Waktu Terlewat'}).`
        );
      } else {
        onShowToast(task.lockReason || 'Amalan ini belum dibuka');
      }
      return;
    }

    setSelectedTaskForConfirm(task);
    setSelectedPrayerMode(null);
    setFastingNote('');
    setSelectedTilawahTier(null);
    setTilawahNote('');

    if (isTilawahAmalan(task)) {
      setShowTilawahModal(true);
      return;
    }

    if (task.isFastingTask || task.title.toLowerCase().includes('puasa')) {
      setShowFastingModal(true);
      return;
    }

    const prayerStatus = evaluatePrayerWindow(task, new Date(), currentRegion);
    if (prayerStatus.isTooEarly) {
      onShowToast(`Belum masuk waktu ${task.title}. Pengisian dibuka ${prayerStatus.timeRangeLabel}.`);
      return;
    }

    setShowMuraqabahModal(true);
  };

  const handleSelectFastingOption = (option: FastingOption, note?: string) => {
    setShowFastingModal(false);
    if (note) setFastingNote(note);
    setShowMuraqabahModal(true);
  };

  const handleSelectTilawahTier = (tier: TilawahTierConfig, note?: string) => {
    setShowTilawahModal(false);
    setSelectedTilawahTier(tier);
    setTilawahNote(note || '');
    setShowMuraqabahModal(true);
  };

  const handleConfirmMuraqabah = () => {
    if (!selectedTaskForConfirm) return;
    const task = selectedTaskForConfirm;
    const prayerStatus = evaluatePrayerWindow(task, new Date(), currentRegion);
    const isLate = prayerStatus.isLate;

    const isTilawah = isTilawahAmalan(task) && Boolean(selectedTilawahTier);
    const isFardhuPrayer = isFiveDailyFardhuPrayer(task);
    if (isFardhuPrayer && !selectedPrayerMode) {
      onShowToast('Silakan pilih metode pelaksanaan sholat (Berjamaah atau Munfarid) terlebih dahulu.');
      return;
    }
    const baseTaskXp = isTilawah && selectedTilawahTier
      ? Number(selectedTilawahTier.xp)
      : Number(task.xp) || 15;
    const jamaahBonusXp = task.jamaahBonusXp !== undefined ? Number(task.jamaahBonusXp) : 5;
    const originalXp = isFardhuPrayer
      ? baseTaskXp + (selectedPrayerMode === 'jamaah' ? jamaahBonusXp : 0)
      : baseTaskXp;

    const { earnedXp } = calculateTaskXpWithLatePolicy(originalXp, isLate);

    onToggleTask(task.id, {
      earnedXp,
      fastingNote: fastingNote || undefined,
      isJamaah: isFardhuPrayer ? selectedPrayerMode === 'jamaah' : undefined,
      ...(isTilawah && selectedTilawahTier
        ? {
            tilawahTierId: selectedTilawahTier.id,
            tilawahTierLabel: selectedTilawahTier.label,
            tilawahNote: tilawahNote || undefined
          }
        : {})
    });

    setShowMuraqabahModal(false);
    setSelectedTaskForConfirm(null);
    setSelectedTilawahTier(null);
    setTilawahNote('');
  };
  const [newAmalanVerification, setNewAmalanVerification] = useState<'checklist' | 'setoran'>('checklist');
  const [newAmalanNote, setNewAmalanNote] = useState('');

  const handleStartRecitationTest = () => {
    setIsOpeningStudio(true);
    setTimeout(() => {
      setIsOpeningStudio(false);
      onNavigateToRecitation();
    }, 400);
  };




  // Jadwal Shalat Astronomis Otomatis Disesuaikan dengan Daerah yang Dikunjungi
  const prayerTimesList: PrayerTimeItem[] = useMemo(() => {
    return calculatePrayerTimes(
      currentRegion.lat,
      currentRegion.lng,
      currentRegion.timezone,
      currentTime
    );
  }, [currentRegion, currentTime]);

  const {
    nextPrayer,
    prevPrayer,
    countdownText,
    progressPercent,
    masehiDateStr,
    masehiShortStr,
    hijriDateStr,
    liveClockStr
  } = useMemo(() => {
    const now = currentTime;
    const curMins = now.getHours() * 60 + now.getMinutes();

    // Masehi Indonesia
    const masehiFormatter = new Intl.DateTimeFormat('id-ID', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric'
    });
    const masehiDateStr = masehiFormatter.format(now);

    const masehiShortFormatter = new Intl.DateTimeFormat('id-ID', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      year: 'numeric'
    });
    const masehiShortStr = masehiShortFormatter.format(now);

    // Hijriah (Cross-platform deterministic Indonesian Hijri formatter)
    const hijriDateStr = formatHijriDateIndonesian(now);

    const liveClockStr =
      now.toLocaleTimeString('id-ID', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit'
      }) + ` ${currentRegion.timezoneName}`;

    const pSubuh = prayerTimesList.find((p) => p.id === 'subuh') || prayerTimesList[0];
    const pZhuhur = prayerTimesList.find((p) => p.id === 'zhuhur') || prayerTimesList[2];
    const pAshar = prayerTimesList.find((p) => p.id === 'ashar') || prayerTimesList[3];
    const pMaghrib = prayerTimesList.find((p) => p.id === 'maghrib') || prayerTimesList[4];
    const pIsya = prayerTimesList.find((p) => p.id === 'isya') || prayerTimesList[5];

    const mSubuh = pSubuh.hour * 60 + pSubuh.minute;
    const mZhuhur = pZhuhur.hour * 60 + pZhuhur.minute;
    const mAshar = pAshar.hour * 60 + pAshar.minute;
    const mMaghrib = pMaghrib.hour * 60 + pMaghrib.minute;
    const mIsya = pIsya.hour * 60 + pIsya.minute;

    let nextP = pSubuh;
    let prevP = pIsya;
    let diffMins = 0;
    let totalSegment = 0;
    let elapsedSegment = 0;

    if (curMins < mSubuh) {
      nextP = pSubuh;
      prevP = pIsya;
      diffMins = mSubuh - curMins;
      totalSegment = 24 * 60 - mIsya + mSubuh;
      elapsedSegment = 24 * 60 - mIsya + curMins;
    } else if (curMins < mZhuhur) {
      nextP = pZhuhur;
      prevP = pSubuh;
      diffMins = mZhuhur - curMins;
      totalSegment = mZhuhur - mSubuh;
      elapsedSegment = curMins - mSubuh;
    } else if (curMins < mAshar) {
      nextP = pAshar;
      prevP = pZhuhur;
      diffMins = mAshar - curMins;
      totalSegment = mAshar - mZhuhur;
      elapsedSegment = curMins - mZhuhur;
    } else if (curMins < mMaghrib) {
      nextP = pMaghrib;
      prevP = pAshar;
      diffMins = mMaghrib - curMins;
      totalSegment = mMaghrib - mAshar;
      elapsedSegment = curMins - mAshar;
    } else if (curMins < mIsya) {
      nextP = pIsya;
      prevP = pMaghrib;
      diffMins = mIsya - curMins;
      totalSegment = mIsya - mMaghrib;
      elapsedSegment = curMins - mMaghrib;
    } else {
      nextP = pSubuh;
      prevP = pIsya;
      diffMins = 24 * 60 - curMins + mSubuh;
      totalSegment = 24 * 60 - mIsya + mSubuh;
      elapsedSegment = curMins - mIsya;
    }

    let countdownText = '';
    if (diffMins <= 1) {
      countdownText = 'Waktu shalat telah tiba';
    } else if (diffMins < 60) {
      countdownText = `dalam ${diffMins} menit`;
    } else {
      const hrs = Math.floor(diffMins / 60);
      const remMins = diffMins % 60;
      countdownText = `dalam ${hrs} jam ${remMins > 0 ? `${remMins} mnt` : ''}`;
    }

    const progressPercent =
      totalSegment > 0
        ? Math.min(100, Math.max(0, Math.round((elapsedSegment / totalSegment) * 100)))
        : 50;

    return {
      nextPrayer: nextP,
      prevPrayer: prevP,
      countdownText,
      progressPercent,
      masehiDateStr,
      masehiShortStr,
      hijriDateStr,
      liveClockStr
    };
  }, [currentTime, currentRegion, prayerTimesList]);

  // Deteksi GPS otomatis untuk menyesuaikan daerah waktu shalat
  const handleDetectCurrentGpsRegion = () => {
    setIsDetectingGpsRegion(true);
    if (!navigator.geolocation) {
      setIsDetectingGpsRegion(false);
      onShowToast('Browser tidak mendukung Geolocation.');
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const { latitude, longitude } = pos.coords;
        const matched = findNearestRegion(latitude, longitude);
        setCurrentRegion(matched);
        setIsDetectingGpsRegion(false);
        setShowRegionModal(false);
        onShowToast(`Waktu shalat otomatis disesuaikan dengan daerah: ${matched.name} (${matched.timezoneName}) 📍`);
      },
      (err) => {
        console.warn(err);
        setIsDetectingGpsRegion(false);
        onShowToast('Gagal membaca koordinat GPS. Pastikan izin lokasi aktif.');
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  // Tambah Amalan Ibadah khusus oleh Ustadz Halaqah
  const handleCreateAmalanByUstadz = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newAmalanTitle.trim()) {
      onShowToast('Mohon masukkan nama amalan ibadah.');
      return;
    }

    const conflictingStandard = findConflictingStandardAmalan(newAmalanTitle);
    if (conflictingStandard) {
      onShowToast(
        `Amalan "${newAmalanTitle.trim()}" sudah termasuk Amalan Pasti dari Dept HX ("${conflictingStandard.title}"). Silakan tambahkan amalan lain di luar daftar Dept HX.`
      );
      return;
    }

    const chosenXp = Number(newAmalanXp);
    if (chosenXp > 30) {
      onShowToast(
        'Peringatan: Batas maksimal 1 amalan harian Ustadz/ah adalah 30 XP demi keadilan skor antar halaqah.'
      );
      return;
    }

    const targetHalaqahForUstadz = activeUser.halaqah || 'Halaqah Al-Fajr';

    const currentCustomXp = visibleTasks
      .filter(
        (t) =>
          (t.isCustomHalaqahTask || t.isAssigned) &&
          (t.targetHalaqah || '').trim().toLowerCase() ===
            targetHalaqahForUstadz.trim().toLowerCase()
      )
      .reduce((sum, t) => sum + (t.xp || 0), 0);

    if (currentCustomXp + chosenXp > 30) {
      onShowToast(
        `Peringatan: Total poin amalan Ustadz/ah untuk ${targetHalaqahForUstadz} hari ini sudah ${currentCustomXp} XP. Penambahan ${chosenXp} XP ini melebihi batas maksimal 30 XP (Sisa kuota: ${Math.max(
          0,
          30 - currentCustomXp
        )} XP).`
      );
      return;
    }

    const now = new Date();
    const expDate = new Date(now.getTime() + 24 * 60 * 60 * 1000);
    const newTask: DailyTask = {
      id: `task-halaqah-${Date.now()}`,
      title: newAmalanTitle.trim(),
      category: newAmalanCategory,
      xp: Number(newAmalanXp),
      completed: false,
      targetHalaqah: targetHalaqahForUstadz,
      createdByName: activeUser.name,
      createdByRole: activeUser.role as any,
      isCustomHalaqahTask: true,
      type: 'yaumiyah',
      isRecurring: false,
      validityDays: 1,
      expiresAt: expDate.toISOString(),
      note: newAmalanNote.trim() || undefined,
      isVerified: false,
      createdAt: now.toISOString()
    };

    if (onAddTask) {
      onAddTask(newTask);
    }
    setShowAddAmalanModal(false);
    setNewAmalanTitle('');
    setNewAmalanNote('');
  };



  return (
    <div className="flex flex-col w-full px-4 md:px-6 py-4 space-y-4 max-w-4xl mx-auto pb-28">
      {/* Active User Banner */}
      <div className="flex flex-col space-y-1.5">
        <div className="flex items-center">
          <span className="px-2.5 py-1 rounded-full bg-[#c1ecd4] text-[#002114] text-[10px] sm:text-xs font-bold inline-flex items-center gap-1 shadow-2xs">
            <span className="material-symbols-outlined text-[13px] text-[#00452c] shrink-0">verified</span>
            <span className="truncate">{activeUser.halaqah}</span>
          </span>
        </div>

        <div className="flex items-center justify-between p-3 rounded-2xl bg-white shadow-sm border border-[#1b4332]/5 gap-2 sm:gap-3">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <PremiumInitialAvatar
              name={activeUser.name}
              role={activeUser.role}
              className="w-9 h-9 rounded-full shrink-0 shadow-sm ring-1 ring-[#c1ecd4]"
            />
            <div className="min-w-0 flex-1">
              <span className="text-[10px] text-[#414844] truncate block">
                Assalamu&apos;alaikum, Selamat Datang
              </span>
              <span className="text-xs font-bold text-[#141b2b] block truncate mt-0.5">
                {activeUser.name}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Hijri & Next Prayer Hero Card — Real-time Synchronized */}
      <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#012d1d] via-[#1b4332] to-[#012d1d] text-white p-3.5 sm:p-5 shadow-lg border border-[#c1ecd4]/20">
        <div className="absolute -right-10 -bottom-10 w-48 h-48 rounded-full bg-[#00452c]/50 blur-2xl pointer-events-none" />
        <div className="absolute -left-10 -top-10 w-36 h-36 rounded-full bg-[#fed488]/15 blur-xl pointer-events-none" />

        <div className="relative z-10 flex flex-col space-y-3 sm:space-y-3.5">
          {/* Header Row: Visited Region & Real-time Live Clock */}
          <div className="flex items-center justify-between gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={() => setShowRegionModal(true)}
              className="inline-flex items-center gap-1 sm:gap-1.5 px-2.5 sm:px-3 py-1 sm:py-1.5 rounded-full bg-white/15 hover:bg-white/25 text-[#92f7c3] text-[11px] sm:text-xs font-bold backdrop-blur-md border border-[#92f7c3]/40 shadow-xs cursor-pointer transition-all active:scale-95 min-w-0 max-w-[58%] sm:max-w-none sm:shrink-0"
              title="Sesuaikan daerah kunjungan"
            >
              <span className="material-symbols-outlined text-[14px] sm:text-[15px] text-[#92f7c3] shrink-0">location_on</span>
              <span className="truncate">{currentRegion.name}</span>
              <span className="text-[10px] sm:text-[11px] text-white/75 font-normal shrink-0">({currentRegion.timezoneName})</span>
              <span className="material-symbols-outlined text-[13px] sm:text-[14px] opacity-75 shrink-0">expand_more</span>
            </button>

            <div className="inline-flex items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-1 rounded-full bg-[#fed488]/20 text-[#fed488] text-[10px] sm:text-[11px] font-mono font-bold tracking-wider backdrop-blur-md border border-[#fed488]/30 shrink-0 whitespace-nowrap">
              <span className="w-1.5 h-1.5 rounded-full bg-[#92f7c3] animate-ping shrink-0" />
              <span>{liveClockStr}</span>
            </div>
          </div>

          {/* Dates: Modern (Left) & Hijriah (Right, directly below clock) */}
          <div className="flex items-center justify-between gap-1.5 sm:gap-2">
            <span className="inline-flex items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-1 rounded-full bg-white/10 text-[#dce2f7] text-[10px] sm:text-xs font-semibold backdrop-blur-md border border-white/10 shadow-xs min-w-0">
              <span className="material-symbols-outlined text-[13px] sm:text-[14px] shrink-0">event</span>
              <span className="sm:hidden truncate">{masehiShortStr}</span>
              <span className="hidden sm:inline truncate">{masehiDateStr}</span>
            </span>
            <span
              translate="no"
              className="notranslate inline-flex items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-1 rounded-full bg-white/10 text-[#ffdea5] text-[10px] sm:text-xs font-semibold backdrop-blur-md border border-white/10 shadow-xs min-w-0"
            >
              <span className="material-symbols-outlined text-[13px] sm:text-[14px] shrink-0">calendar_month</span>
              <span className="truncate">{hijriDateStr}</span>
            </span>
          </div>

          {/* Next Prayer Highlight */}
          <div className="flex items-end justify-between pt-0.5 gap-2">
            <div>
              <div className="flex items-center gap-1.5 text-[#86af99] text-[10px] sm:text-[11px] font-bold uppercase tracking-wider">
                <span className="material-symbols-outlined text-[14px] sm:text-[15px] text-[#fed488]">schedule</span>
                <span>Shalat Berikutnya</span>
              </div>
              <div className="flex items-baseline gap-2 mt-0.5">
                <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
                  {nextPrayer.name}
                </h2>
              </div>
            </div>

            <div className="text-right pb-0.5 shrink-0">
              <span className="font-amiri text-xl sm:text-2xl text-[#fed488] block leading-tight">
                {nextPrayer.arabic}
              </span>
            </div>
          </div>

          {/* Prayer timeline progress bar */}
          <div className="w-full pt-0.5 sm:pt-1">
            <div className="flex justify-between items-center text-[10px] sm:text-[11px] text-[#86af99] mb-1 font-medium gap-1.5">
              <span className="whitespace-nowrap">{prevPrayer.name} ({prevPrayer.timeStr})</span>
              <span className="text-[#ffdea5] font-bold text-center truncate">{countdownText}</span>
              <span className="whitespace-nowrap">{nextPrayer.name} ({nextPrayer.timeStr})</span>
            </div>
            <div className="h-2 w-full rounded-full bg-[#012d1d]/90 overflow-hidden border border-white/5">
              <div
                className="h-full bg-gradient-to-r from-[#fed488] to-[#92f7c3] rounded-full transition-all duration-700 ease-out"
                style={{ width: `${progressPercent}%` }}
              />
            </div>
          </div>

          {/* 5 Daily Prayer Times Strip */}
          <div className="grid grid-cols-5 gap-1 sm:gap-1.5 pt-1">
            {prayerTimesList.filter((p) => p.isPrayer).map((p) => {
              const isNext = p.id === nextPrayer.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    const matchingTask = visibleTasks.find(
                      (t) =>
                        t.prayerId === p.id ||
                        t.title.toLowerCase().includes(p.name.toLowerCase())
                    );
                    if (matchingTask) {
                      handleTaskClick(matchingTask);
                    } else {
                      onShowToast(`Waktu Shalat ${p.name}: ${p.timeStr} (${currentRegion.timezoneName})`);
                    }
                  }}
                  title={`Klik untuk mengisi atau melihat status Shalat ${p.name}`}
                  className={`flex flex-col items-center justify-center py-2 px-0.5 sm:px-1 rounded-xl sm:rounded-2xl transition-all cursor-pointer active:scale-95 ${
                    isNext
                      ? 'bg-[#fed488]/25 border border-[#fed488] text-white shadow-sm ring-1 ring-[#fed488]/50'
                      : 'bg-white/5 hover:bg-white/15 text-[#dce2f7] border border-white/5'
                  }`}
                >
                  <span className={`text-[9px] sm:text-[10px] font-bold tracking-tight uppercase truncate max-w-full ${isNext ? 'text-[#fed488]' : 'text-[#86af99]'}`}>
                    {p.name}
                  </span>
                  <span className="text-[11px] sm:text-xs font-bold font-mono tabular-nums mt-0.5 whitespace-nowrap">
                    {p.timeStr}
                  </span>
                  {isNext && (
                    <span className="w-1.5 h-1.5 rounded-full bg-[#fed488] mt-1 animate-pulse" />
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </div>



      {/* Streak & Ranking Widget */}
      <div className="grid grid-cols-3 gap-2 sm:gap-2.5">
        <button
          type="button"
          onClick={() => setIsStreakModalOpen(true)}
          className="flex flex-col items-center justify-center pt-4 pb-2.5 px-1.5 sm:pt-3.5 sm:pb-3 sm:px-3 rounded-2xl bg-white shadow-sm border border-[#1b4332]/8 hover:border-[#e65100]/40 hover:shadow-md transition-all active:scale-95 text-center cursor-pointer relative group min-w-0"
          title="Klik untuk melihat kalender runtutan amalan & istiqamah"
        >
          <div className="flex items-center justify-center gap-0.5 sm:gap-1 text-[#e65100]">
            <span
              className="material-symbols-outlined text-[18px] sm:text-[20px] group-hover:scale-110 transition-transform shrink-0"
              style={{ fontVariationSettings: "'FILL' 1" }}
            >
              local_fire_department
            </span>
            <span className="text-lg sm:text-xl font-extrabold text-[#141b2b] tabular-nums leading-tight">{streakDays}</span>
          </div>
          <span className="text-[10px] sm:text-xs text-[#414844] mt-1 sm:mt-0.5 flex items-center justify-center gap-0.5 sm:gap-1 leading-tight max-w-full">
            <span className="truncate">Runtutan Hari</span>
          </span>
          {isDoneToday ? (
            <span className="absolute -top-1.5 left-0 w-6 h-6 sm:w-6.5 sm:h-6.5 rounded-full bg-[#e8f5e9] text-[#00452c] font-bold border border-[#c1ecd4] leading-none shadow-2xs flex items-center justify-center pointer-events-none">
              <span className="material-symbols-outlined text-[13px] sm:text-[14px] leading-none">ads_click</span>
            </span>
          ) : (
            <span className="absolute -top-1.5 left-0 w-6 h-6 sm:w-6.5 sm:h-6.5 rounded-full bg-[#fff8e1] text-[#785a1a] font-bold border border-[#ffe082] leading-none shadow-2xs flex items-center justify-center pointer-events-none">
              <span className="material-symbols-outlined text-[13px] sm:text-[14px] leading-none">ads_click</span>
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setShowHistoryModal(true)}
          title={`Klik untuk melihat rincian XP periode ${yearlyResetNotice.currentYear}`}
          className="flex flex-col items-center justify-start pt-3 pb-2.5 px-1.5 sm:justify-center sm:p-3 rounded-2xl bg-white shadow-sm border border-[#1b4332]/8 hover:border-[#00452c]/35 hover:shadow-md transition-all active:scale-95 text-center relative min-w-0 select-none cursor-pointer group"
        >
          <div className="flex items-center justify-center gap-0.5 sm:gap-1 text-[#012d1d]">
            <span className="material-symbols-outlined text-[18px] sm:text-[20px] shrink-0 group-hover:scale-110 transition-transform">bolt</span>
            <span className="text-lg sm:text-xl font-bold text-[#141b2b] tabular-nums leading-tight truncate">
              {totalXp.toLocaleString()}
            </span>
          </div>
          <span className="text-[10px] sm:text-xs text-[#414844] mt-1 sm:mt-0.5 leading-tight truncate max-w-full flex items-center justify-center">
            <span className="truncate">Total XP • {yearlyResetNotice.currentYear}</span>
          </span>
        </button>

        <div
          role="button"
          tabIndex={0}
          onClick={() => onNavigateToLeaderboard && onNavigateToLeaderboard()}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onNavigateToLeaderboard && onNavigateToLeaderboard();
            }
          }}
          title={
            halaqahRankInfo.rank > 0
              ? `Peringkat #${halaqahRankInfo.rank} dari ${halaqahRankInfo.total} anggota di ${halaqahRankInfo.halaqahName} (Klik untuk buka klasemen)`
              : 'Klik untuk melihat Papan Peringkat Halaqah'
          }
          className="flex flex-col items-center justify-start pt-3 pb-2.5 px-1.5 sm:justify-center sm:p-3 rounded-2xl bg-white shadow-sm border border-[#1b4332]/8 hover:border-[#775a19]/40 hover:shadow-md transition-all active:scale-95 text-center relative min-w-0 select-none cursor-pointer group"
        >
          <div className="flex items-center justify-center gap-0.5 sm:gap-1 text-[#775a19]">
            <span
              className="material-symbols-outlined text-[18px] sm:text-[20px] group-hover:scale-110 transition-transform shrink-0"
              style={{ fontVariationSettings: "'FILL' 1" }}
            >
              workspace_premium
            </span>
            <span className="text-lg sm:text-xl font-bold text-[#141b2b] tabular-nums leading-tight">
              {halaqahRankInfo.rank > 0 ? `#${halaqahRankInfo.rank}` : '#-'}
            </span>
          </div>
          <span className="text-[10px] sm:text-xs text-[#414844] mt-1 sm:mt-0.5 leading-tight truncate max-w-full flex items-center justify-center">
            <span className="truncate">
              {halaqahRankInfo.total > 0 ? `Peringkat (${halaqahRankInfo.rank}/${halaqahRankInfo.total})` : 'Peringkat'}
            </span>
          </span>
        </div>
      </div>

      {/* Motivational Year-End Reset Notice / New Year Fresh-Start Banner */}
      {!isUstadz && (yearlyResetNotice.isNearReset || yearlyResetNotice.isNewYearFreshStart) && (
        <div
          className={`relative overflow-hidden rounded-2xl p-3.5 sm:p-4 border shadow-sm space-y-2 ${
            yearlyResetNotice.isNewYearFreshStart
              ? 'bg-gradient-to-br from-[#e9fbf2] via-white to-[#fff8eb] border-[#00452c]/20 text-[#141b2b]'
              : yearlyResetNotice.milestoneKey === 'h1'
              ? 'bg-gradient-to-br from-[#fff5e6] via-[#fffaf2] to-white border-[#d99b26]/45 text-[#141b2b]'
              : 'bg-gradient-to-br from-[#fff9ee] via-white to-[#f1f3ff] border-[#fed488] text-[#141b2b]'
          }`}
        >
          <div className="flex items-start justify-between gap-2.5">
            <div className="flex items-start gap-2.5 min-w-0 flex-1">
              <div
                className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 shadow-2xs ${
                  yearlyResetNotice.isNewYearFreshStart
                    ? 'bg-[#012d1d] text-[#fed488]'
                    : 'bg-[#fed488] text-[#785a1a]'
                }`}
              >
                <span className="material-symbols-outlined text-[19px]">
                  {yearlyResetNotice.isNewYearFreshStart ? 'auto_awesome' : 'event_upcoming'}
                </span>
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold tracking-wide ${
                      yearlyResetNotice.isNewYearFreshStart
                        ? 'bg-[#c1ecd4] text-[#002114]'
                        : 'bg-[#785a1a] text-white'
                    }`}
                  >
                    {yearlyResetNotice.isNewYearFreshStart
                      ? `Periode ${yearlyResetNotice.currentYear}`
                      : `H-${yearlyResetNotice.daysRemaining} • Reset 1 Jan 00:00`}
                  </span>
                  <span className="text-[10px] font-semibold text-[#414844]">
                    Riwayat Aman di Dept HX
                  </span>
                </div>
                <h4 className="text-xs sm:text-sm font-bold text-[#012d1d] mt-1 leading-snug">
                  {yearlyResetNotice.headline}
                </h4>
              </div>
            </div>
          </div>

          <p className="text-[11px] sm:text-xs text-[#414844] leading-relaxed">
            {yearlyResetNotice.message}
          </p>

          <div className="p-2.5 rounded-xl bg-white/85 border border-[#012d1d]/10 flex items-start gap-2">
            <span
              className="material-symbols-outlined text-[16px] text-[#00452c] shrink-0 mt-0.5"
              style={{ fontVariationSettings: "'FILL' 1" }}
            >
              favorite
            </span>
            <p className="text-[11px] font-semibold text-[#012d1d] leading-snug italic">
              &ldquo;{yearlyResetNotice.encouragementQuote}&rdquo;
            </p>
          </div>
        </div>
      )}

      {/* Ringkasan Kehadiran Halaqah (Animated Summary Card) */}
      <div
        role="button"
        tabIndex={0}
        onClick={() => setIsAttendanceModalOpen(true)}
        className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-[#012d1d] via-[#00452c] to-[#012d1d] p-4 text-white shadow-md border border-[#c1ecd4]/20 cursor-pointer hover:shadow-lg transition-all group active:scale-[0.99] select-none"
      >
        <div className="absolute -right-8 -bottom-8 w-32 h-32 bg-[#fed488]/15 rounded-full blur-2xl pointer-events-none group-hover:scale-125 transition-transform" />
        <div className="flex items-center justify-between gap-3 relative z-10">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <div className="w-11 h-11 rounded-2xl bg-[#fed488] text-[#785a1a] flex items-center justify-center font-bold shadow-sm shrink-0 group-hover:rotate-6 transition-transform">
              <span className="material-symbols-outlined text-[24px]">how_to_reg</span>
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[10px] font-bold uppercase tracking-wider text-[#c1ecd4]">
                  Presensi Sesi Halaqah • {activeUser.halaqah}
                </span>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#c1ecd4] text-[#002114] text-[10px] font-bold shadow-2xs border border-[#92f7c3]/60 animate-pulse">
                  <span className="w-2 h-2 rounded-full bg-[#00452c]" />
                  <span>{attendanceStats.rate}%</span>
                </span>
              </div>
              <h3 className="text-base sm:text-lg font-extrabold text-white tracking-tight mt-0.5 truncate">
                {attendanceStats.hadir} dari {attendanceStats.total} Pertemuan Halaqah
              </h3>
              <p className="text-[11px] text-[#c1ecd4]/80 truncate mt-0.5">
                Rekap absensi resmi oleh {resolvedSupervisorName} • Klik untuk lihat riwayat lengkap ➔
              </p>
            </div>
          </div>

          <div className="flex flex-col items-end shrink-0 text-right gap-1.5">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setIsAttendanceModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/20 hover:bg-white/30 text-white text-xs font-bold border border-white/30 shadow-xs transition-all active:scale-95 cursor-pointer"
              title="Buka Lembar Detail Presensi Sesi Halaqah"
            >
              <span>Detail</span>
              <span className="material-symbols-outlined text-[15px]">arrow_forward</span>
            </button>
            <span className="hidden sm:inline-block text-[10px] text-[#c1ecd4]/70 font-mono">
              {attendanceStats.hadir}/{attendanceStats.total} Pertemuan
            </span>
          </div>
        </div>

        {/* Mini Progress Bar */}
        <div className="mt-3 w-full bg-white/15 h-1.5 rounded-full overflow-hidden relative z-10">
          <div
            className="bg-gradient-to-r from-[#fed488] to-[#92f7c3] h-full rounded-full transition-all duration-700"
            style={{ width: `${attendanceStats.rate}%` }}
          />
        </div>
      </div>

      {/* Worship To-Do Checklist */}
      <div className="flex flex-col space-y-2.5 pt-1">
        <div className="flex flex-col space-y-2">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="font-bold text-[#141b2b] text-base">
                {isHaidActive ? 'Mutabaah Haid' : 'Amalan Ibadah Halaqah'}
              </h3>
              <span
                className={`px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                  isHaidActive
                    ? 'bg-rose-100 text-rose-900 border border-rose-200'
                    : 'bg-[#c1ecd4] text-[#002114]'
                }`}
              >
                {doneCount}/{visibleTasks.length} Selesai
              </span>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              {/* Tombol Haid / Kembali / Selesai Haid (Khusus Halaman Karyawan Perempuan dengan Pengampu Ustadzah) */}
              {isFemaleByUstadzah && !isUstadz && (
                <>
                  {!isHaidActive ? (
                    <button
                      type="button"
                      onClick={() => onUpdateHaidStatus?.('start_haid')}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-800 border border-rose-200 text-xs font-extrabold transition-all shadow-2xs cursor-pointer active:scale-95"
                      title="Aktifkan Mode Mutabaah Haid (Khusus Karyawan Perempuan)"
                    >
                      <span className="material-symbols-outlined text-[15px] text-rose-600">spa</span>
                      <span>Haid</span>
                    </button>
                  ) : (
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {!hasCheckedHaidTaskToday && (
                        <button
                          type="button"
                          onClick={() => onUpdateHaidStatus?.('cancel_haid')}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white hover:bg-slate-100 text-[#141b2b] border border-slate-300 text-xs font-extrabold transition-all shadow-2xs cursor-pointer active:scale-95"
                          title="Belum ada amalan haid yang di-checklist — kembali ke halaman semula tanpa penguncian amalan sebelumnya"
                        >
                          <span className="material-symbols-outlined text-[15px]">arrow_back</span>
                          <span>Kembali ke Halaman Semula</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          const { isAfterDzuhur, dzuhurTimeStr, periodInfo } =
                            isCurrentTimeAfterDzuhur(new Date(), currentRegion);
                          onUpdateHaidStatus?.('end_haid', {
                            isAfterDzuhur,
                            dzuhurTimeStr,
                            periodLabel: periodInfo.periodLabel
                          });
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#00452c] hover:bg-[#012d1d] text-white border border-[#00452c] text-xs font-extrabold transition-all shadow-2xs cursor-pointer active:scale-95"
                        title={`Klik jika masa haid telah selesai (patokan saat ini: ${currentPeriodInfo.periodLabel} — amalan sebelum ${currentPeriodInfo.periodLabel} otomatis tidak dapat diisi)`}
                      >
                        <span className="material-symbols-outlined text-[15px]">check_circle</span>
                        <span>Selesai Haid</span>
                      </button>
                    </div>
                  )}
                </>
              )}

              {isUstadz ? (
                <button
                  type="button"
                  onClick={() => setShowAddAmalanModal(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-gradient-to-r from-[#012d1d] to-[#1b4332] text-white text-xs font-bold hover:brightness-110 active:scale-95 transition-all shadow-xs cursor-pointer"
                >
                  <span className="material-symbols-outlined text-[15px] text-[#92f7c3]">add_circle</span>
                  <span>+ Tambah Amalan Halaqah</span>
                </button>
              ) : null}
              <button
                onClick={() => setShowHistoryModal(true)}
                className="text-xs font-semibold text-[#012d1d] hover:underline cursor-pointer"
              >
                Riwayat
              </button>
            </div>
          </div>

          {/* Banner Informasi Mode Mutabaah Haid (Khusus Karyawan Perempuan) */}
          {isHaidActive && (
            <div className="p-3 rounded-2xl bg-rose-50/90 border border-rose-200 text-xs text-rose-950 space-y-1.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-1.5 font-extrabold text-rose-900">
                  <span className="material-symbols-outlined text-[16px] text-rose-600">spa</span>
                  <span>Mode Mutabaah Haid Aktif (Khusus Karyawan Perempuan • {resolvedSupervisorName})</span>
                </div>
                <span className="px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 text-[10px] font-bold border border-rose-200">
                  {haidDayNumber && haidDayNumber >= 2
                    ? `Hari ke-${haidDayNumber} • Semua Amalan Terbuka • 8 Amalan (100 XP)`
                    : haidDayNumber === 1
                    ? `Hari ke-1 • Patokan: ${currentPeriodInfo.periodLabel} • 8 Amalan (100 XP)`
                    : 'Semua Amalan Terbuka • 8 Amalan (100 XP)'}
                </span>
              </div>
              {hasCheckedHaidTaskToday ? (
                <p className="text-[11px] text-rose-800 leading-relaxed flex items-start gap-1">
                  <span className="material-symbols-outlined text-[14px] shrink-0 mt-0.5">lock</span>
                  <span>
                    Anda sudah mencentang amalan di halaman Mutabaah Haid hari ini, sehingga tidak dapat kembali bebas ke halaman semula. Jika haid telah berakhir, klik <strong>Selesai Haid</strong> <em>(patokan saat ini: <strong>{currentPeriodInfo.periodLabel}</strong> — amalan sebelum {currentPeriodInfo.periodLabel} otomatis tidak dapat diisi)</em>.
                  </span>
                </p>
              ) : (
                <p className="text-[11px] text-rose-800 leading-relaxed">
                  Anda belum mencentang amalan haid apa pun — klik <strong>Kembali ke Halaman Semula</strong> jika ingin kembali normal tanpa penguncian amalan sebelumnya, atau klik <strong>Selesai Haid</strong> jika masa haid sudah berakhir <em>(patokan saat ini: <strong>{currentPeriodInfo.periodLabel}</strong>)</em>.
                </p>
              )}
            </div>
          )}

          {/* Banner Informasi Selesai Haid Sesuai Patokan Waktu Sholat */}
          {hasPostDzuhurHaidLockToday && (
            <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-[11px] text-amber-900 flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-start gap-2 flex-1 min-w-[220px]">
                <span className="material-symbols-outlined text-[16px] text-amber-700 shrink-0 mt-0.5">
                  schedule
                </span>
                <span>
                  <strong>Selesai Haid pada {postHaidBenchmarkPeriod.periodLabel}:</strong> Amalan sebelum {postHaidBenchmarkPeriod.periodLabel} otomatis dikunci dan tidak dapat diisi pada hari ini. Silakan kerjakan amalan mulai {postHaidBenchmarkPeriod.periodLabel} hingga malam.
                </span>
              </div>
              {!hasCheckedHaidTaskToday && (
                <button
                  type="button"
                  onClick={() => onUpdateHaidStatus?.('cancel_haid')}
                  className="px-2.5 py-1 rounded-lg bg-white hover:bg-amber-100 text-amber-900 border border-amber-300 text-[10px] font-extrabold transition-all cursor-pointer shrink-0"
                >
                  Buka Kunci (Belum Isi Amalan Haid)
                </button>
              )}
            </div>
          )}

          {/* Role Guidance Notice */}
          {isUstadz ? (
            <div className="flex items-center justify-between p-2.5 rounded-xl bg-[#e9fbf2] border border-[#92f7c3]/50 text-xs text-[#00452c]">
              <div className="flex items-center gap-1.5">
                <span className="material-symbols-outlined text-[16px] text-[#00452c]">verified_user</span>
                <span>Mode Pembimbing: Anda berwenang menetapkan amalan khusus untuk <strong>{activeUser.halaqah}</strong></span>
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-1.5 text-[11px] text-[#414844]">
              <span className="material-symbols-outlined text-[14px] text-[#00452c]">school</span>
              <span>
                Kurikulum mutaba&apos;ah ditetapkan oleh Departemen Human Experience dan <strong>{resolvedSupervisorName}</strong> ({activeUser.halaqah})
              </span>
            </div>
          )}
        </div>

        {/* Task List */}
        <div className="space-y-2.5">
          {visibleTasks.map((task) => {
            // Hanya tugas yang dibuat khusus lewat menu "Tugaskan Setoran Ayat" (koreksi suara Tilawah AI)
            // yang dikunci. Tugas Usbu'iyah/Yaumiyah kategori Al-Qur'an & Tilawah tetap tampil sebagai checklist biasa.
            const isSetoranAyatRecitationTask =
              Boolean(task.isRecitationTest) ||
              Boolean(task.directiveId && task.directiveId.startsWith('ibadah-recitation-'));

            if (task.isAssigned && isSetoranAyatRecitationTask) {
              // Special Assigned Task Card (Tugas Setoran Ayat / Koreksi Tilawah) — Locked
              return (
                <div
                  key={task.id}
                  onClick={() => onShowToast('Fitur Tugas Setoran Ayat & Koreksi Tilawah sedang dikunci sementara 🔒')}
                  className="p-3.5 sm:p-4 rounded-2xl bg-[#f1f3ff] shadow-xs border border-[#1b4332]/8 flex flex-col space-y-3 opacity-85 cursor-pointer"
                >
                  <div className="flex items-start justify-between gap-2.5">
                    <div className="flex items-start gap-2.5 sm:gap-3 min-w-0">
                      <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-full flex items-center justify-center mt-0.5 shrink-0 bg-[#dce2f7] text-[#414844]">
                        <span className="material-symbols-outlined text-[17px]">lock</span>
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <h4 className="font-bold text-sm sm:text-base text-[#141b2b] truncate">
                            {task.title}
                          </h4>
                          <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 text-[10px] font-bold">
                            🔒 Koreksi Tilawah Dikunci
                          </span>
                        </div>
                        <p className="text-xs text-[#414844] mt-0.5">{task.category}</p>
                      </div>
                    </div>
                    <span className="text-xs font-bold text-[#717973] shrink-0 bg-white px-2.5 py-1 rounded-lg inline-flex items-center gap-1">
                      <span className="material-symbols-outlined text-[13px]">lock</span>
                      Dikunci
                    </span>
                  </div>
                </div>
              );
            }

            if (task.isLocked) {
              return (
                <div
                  key={task.id}
                  onClick={() => handleTaskClick(task)}
                  className="flex items-center justify-between p-3.5 sm:p-4 rounded-2xl bg-[#f1f3ff] hover:bg-[#e9edff] shadow-xs border border-[#1b4332]/5 opacity-90 gap-2.5 cursor-pointer transition-all active:scale-[0.99]"
                >
                  <div className="flex items-start gap-2.5 sm:gap-3 min-w-0">
                    <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-[#dce2f7] text-[#414844] flex items-center justify-center mt-0.5 shrink-0">
                      <span className="material-symbols-outlined text-[16px]">lock</span>
                    </div>
                    <div className="min-w-0">
                      <h4 className="font-semibold text-sm sm:text-base text-[#141b2b] truncate">
                        {task.title}
                      </h4>
                      <div className="flex items-center gap-1.5 mt-0.5">
                        <span className="text-xs text-[#414844]">{task.category}</span>
                        <span className="text-xs text-[#414844]">• {task.xp} XP</span>
                      </div>
                    </div>
                  </div>
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#dce2f7] text-[#414844] text-[11px] sm:text-xs font-medium shrink-0">
                    <span className="material-symbols-outlined text-[14px]">lock</span>
                    <span className="truncate max-w-[120px] sm:max-w-none">{task.lockReason || 'Belum Masuk Waktu'}</span>
                  </span>
                </div>
              );
            }

            // Normal & Ustadz Assigned Tasks
            return (
              <div
                key={task.id}
                onClick={() => handleTaskClick(task)}
                className="flex items-center justify-between p-3.5 sm:p-4 rounded-2xl bg-white shadow-xs border border-[#1b4332]/5 cursor-pointer hover:bg-[#f9f9ff] active:scale-[0.99] transition-all gap-2.5 select-none"
              >
                <div className="flex items-start gap-2.5 sm:gap-3 min-w-0">
                  <div
                    className={`w-7 h-7 sm:w-8 sm:h-8 rounded-full flex items-center justify-center mt-0.5 shrink-0 transition-all ${
                      task.completed
                        ? 'bg-[#00452c] text-white shadow-2xs'
                        : 'border-2 border-[#717973] hover:border-[#012d1d] bg-[#f9f9ff]'
                    }`}
                  >
                    {task.completed && (
                      <span className="material-symbols-outlined text-[18px]">check</span>
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <h4
                        className={`font-bold text-sm sm:text-base text-[#141b2b] truncate ${
                          task.completed ? 'line-through opacity-70' : ''
                        }`}
                      >
                        {task.title}
                      </h4>
                      {task.isAssigned && (
                        <>
                          <span className="px-2 py-0.5 rounded-full bg-[#ffdea5] text-[#261900] text-[9px] font-bold uppercase tracking-wider">
                            Ditugaskan {getUstadzTitle(activeUser.supervisor)}
                          </span>
                          <span className="px-1.5 py-0.5 rounded-full bg-[#c1ecd4] text-[#002114] text-[9px] font-bold">
                            {task.type === "usbu'iyah" ? '🌙 1 Pekan' : '☀️ 1 Hari'}
                          </span>
                          <span className="px-1.5 py-0.5 rounded-full bg-[#f1f3ff] text-[#414844] text-[9px] font-semibold">
                            {task.isRecurring === true ? '🔁 Berulang' : '⏱️ Nonaktif Otomatis'}
                          </span>
                        </>
                      )}
                      {task.createdByName && !task.isAssigned && (
                        <span className="px-2 py-0.5 rounded-full bg-[#c1ecd4] text-[#002114] text-[9px] font-bold">
                          Oleh {task.createdByName}
                        </span>
                      )}
                      {task.targetHalaqah && task.targetHalaqah !== 'Semua Halaqah' && (
                        <span className="px-1.5 py-0.2 rounded-md bg-[#f1f3ff] text-[#414844] text-[9px] font-medium">
                          {task.targetHalaqah}
                        </span>
                      )}
                      {task.completed &&
                        task.note?.includes('Tersinkronisasi otomatis dari checklist') && (
                          <span className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-800 border border-indigo-200 text-[9px] font-extrabold inline-flex items-center gap-0.5">
                            <span className="material-symbols-outlined text-[11px]">sync</span>
                            <span>Tersinkronisasi Otomatis</span>
                          </span>
                        )}
                    </div>
                    <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                      {task.isVerified ? (
                        <span className="text-xs text-[#00452c] flex items-center gap-0.5 font-semibold">
                          <span className="material-symbols-outlined text-[13px]">verified</span>{' '}
                          Terverifikasi Masjid
                        </span>
                      ) : (
                        <span className="text-xs text-[#414844]">{task.category}</span>
                      )}
                      <span className="text-xs text-[#414844]">
                        •{' '}
                        {!task.completed && isTilawahAmalan(task)
                          ? getTilawahXpSummary(task.tilawahTiers).rangeText
                          : `+${formatXpValue(task.xp)} XP`}
                      </span>
                    </div>
                    {task.note && (
                      <p className="text-[11px] text-[#717973] mt-0.5 italic truncate">
                        Catatan: {task.note}
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <span
                    className={`px-3 py-1.5 rounded-full text-xs font-semibold transition-colors ${
                      task.completed
                        ? 'bg-[#e9edff] text-[#414844]'
                        : 'bg-[#00452c] text-white shadow-2xs'
                    }`}
                  >
                    {task.completed ? 'Selesai' : 'Tandai Selesai'}
                  </span>

                  {isUstadz && task.isCustomHalaqahTask && onDeleteTask && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setTaskToDeleteInWorship(task);
                      }}
                      className="p-1.5 rounded-lg text-[#717973] hover:text-[#ba1a1a] hover:bg-red-50 transition-colors cursor-pointer min-w-[36px] min-h-[36px] flex items-center justify-center"
                      title="Hapus amalan halaqah ini"
                    >
                      <span className="material-symbols-outlined text-[18px]">delete</span>
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>



      {/* Weekly Collective Focus Card */}
      <div
        onClick={() => setShowReflectionModal(true)}
        className="rounded-2xl bg-[#f1f3ff] hover:bg-[#e4e8ff] p-4 shadow-sm border border-[#1b4332]/5 hover:border-[#012d1d]/25 transition-all cursor-pointer group active:scale-[0.99]"
      >
        <div className="flex items-center gap-3">
          <img
            className="w-16 h-16 rounded-xl object-cover shrink-0 shadow-sm"
            alt="Mushaf Al-Qur'an"
            src={BRAND_ASSETS.quranManuscript}
          />
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] text-[#775a19] uppercase font-bold tracking-wider">
                Refleksi Ayat Pekan Ini
              </span>
              <span className="text-[10px] font-bold text-[#012d1d] inline-flex items-center gap-0.5 group-hover:underline">
                <span>Buka</span>
                <span className="material-symbols-outlined text-[13px]">chevron_right</span>
              </span>
            </div>
            <p
              className="font-amiri text-xl text-[#141b2b] truncate leading-relaxed my-0.5"
              dir="rtl"
            >
              أَلَا بِذِكْرِ اللَّهِ تَطْمَئِنُّ الْقُلُوبُ
            </p>
            <p className="text-xs text-[#414844] truncate">
              &quot;Ingatlah, hanya dengan mengingat Allah hati menjadi tenteram.&quot; (QS. Ar-Ra&apos;d: 28)
            </p>
          </div>
        </div>
      </div>

      {/* Tadabbur & Refleksi Ayat Pekan Ini Modal */}
      {showReflectionModal && (
        <div
          onClick={() => setShowReflectionModal(false)}
          className="fixed inset-0 z-[65] bg-[#141b2b]/60 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-150"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-3xl max-w-md w-full p-5 sm:p-6 shadow-2xl border border-[#1b4332]/15 space-y-4 animate-in zoom-in-95 duration-150"
          >
            <div className="flex items-center justify-between pb-3 border-b border-[#f1f3ff]">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-2xl bg-[#fed488]/40 text-[#775a19] flex items-center justify-center">
                  <span className="material-symbols-outlined text-[22px]">menu_book</span>
                </div>
                <div>
                  <span className="text-[10px] font-bold text-[#775a19] uppercase tracking-wider block">
                    Tadabbur Halaqah Pekan Ini
                  </span>
                  <h3 className="font-bold text-base text-[#141b2b]">QS. Ar-Ra&apos;d Ayat 28</h3>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowReflectionModal(false)}
                className="w-8 h-8 rounded-full bg-[#f1f3ff] hover:bg-[#e4e7ff] text-[#414844] flex items-center justify-center cursor-pointer"
              >
                <span className="material-symbols-outlined text-[18px]">close</span>
              </button>
            </div>

            <div className="p-4 rounded-2xl bg-gradient-to-br from-[#012d1d] to-[#1b4332] text-white text-center space-y-2.5 shadow-sm">
              <p className="font-amiri text-2xl sm:text-3xl text-[#fed488] leading-loose" dir="rtl">
                الَّذِينَ آمَنُوا وَتَطْمَئِنُّ قُلُوبُهُم بِذِكْرِ اللَّهِ ۗ أَلَا بِذِكْرِ اللَّهِ تَطْمَئِنُّ الْقُلُوبُ
              </p>
              <p className="text-xs text-[#dce2f7] leading-relaxed">
                &quot;(Yaitu) orang-orang yang beriman dan hati mereka menjadi tenteram dengan mengingat Allah. Ingatlah, hanya dengan mengingat Allah hati menjadi tenteram.&quot;
              </p>
            </div>

            <div className="p-3.5 rounded-2xl bg-[#f9f9ff] border border-[#1b4332]/10 space-y-1.5 text-xs text-[#414844] leading-relaxed">
              <strong className="text-[#012d1d] block">Hikmah &amp; Intisari Amalan:</strong>
              <p>
                Di tengah kesibukan amanah pekerjaan, menjaga shalat fardhu tepat waktu, dzikir pagi-petang, serta tilawah Al-Qur&apos;an adalah sumber ketenangan batin dan keberkahan produktivitas setiap karyawan.
              </p>
            </div>

            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowReflectionModal(false)}
                className="w-full py-2.5 rounded-2xl bg-[#012d1d] hover:bg-[#1b4332] text-white text-xs font-bold cursor-pointer transition-colors"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}

      {/* History Modal */}
      {showHistoryModal && (
        <div
          onClick={() => setShowHistoryModal(false)}
          className="fixed inset-0 z-[60] bg-[#141b2b]/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 animate-in fade-in duration-150"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-3xl max-w-md w-full p-5 sm:p-6 shadow-2xl border border-[#1b4332]/10 space-y-4 my-auto max-h-[85vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between pb-3 border-b border-[#f1f3ff]">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-2xl bg-[#012d1d] text-[#fed488] flex items-center justify-center shadow-xs">
                  <span className="material-symbols-outlined text-[22px]">bolt</span>
                </div>
                <div>
                  <h3 className="font-bold text-base text-[#141b2b]">Riwayat Amalan & Poin XP</h3>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowHistoryModal(false)}
                className="w-8 h-8 rounded-full bg-[#f1f3ff] hover:bg-[#e9edff] flex items-center justify-center text-[#414844] cursor-pointer transition-colors"
              >
                <span className="material-symbols-outlined text-[18px]">close</span>
              </button>
            </div>

            {/* Total XP Highlight */}
            <div className="p-4 rounded-2xl bg-gradient-to-r from-[#012d1d] to-[#1b4332] text-white space-y-2 shadow-sm">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <span className="text-[11px] text-[#92f7c3] font-medium block">
                    Total Akumulasi XP ({yearlyResetNotice.currentYear})
                  </span>
                  <span className="text-2xl font-extrabold text-[#fed488] tabular-nums">
                    {totalXp.toLocaleString()} XP
                  </span>
                </div>
                <div className="text-right">
                  <span className="px-2.5 py-1 rounded-full bg-white/15 text-white text-[10px] font-bold border border-white/20">
                    {streakDays} Hari Istiqamah 🔥
                  </span>
                </div>
              </div>
              <div className="pt-2 border-t border-white/15 flex items-center justify-between gap-2 text-[10px] text-[#c1ecd4]">
                <span>Reset otomatis setiap 1 Januari 00:00</span>
                <span className="font-semibold text-[#fed488]">
                  Riwayat penuh tersimpan di Dept HX
                </span>
              </div>
              {yearlyResetNotice.isNearReset && (
                <div className="p-2.5 rounded-xl bg-white/10 border border-[#fed488]/30 text-[11px] text-[#fff8e7] leading-snug">
                  <strong className="text-[#fed488]">
                    H-{yearlyResetNotice.daysRemaining} menuju 1 Januari {yearlyResetNotice.nextYear}:
                  </strong>{' '}
                  {yearlyResetNotice.encouragementQuote}
                </div>
              )}
            </div>

            {(() => {
              const nowDate = new Date();
              const todayStr = `${nowDate.getFullYear()}-${String(nowDate.getMonth() + 1).padStart(
                2,
                '0'
              )}-${String(nowDate.getDate()).padStart(2, '0')}`;

              const customTasks = visibleTasks.filter((t) => t.isAssigned || t.isCustomHalaqahTask);
              const baseTasks = visibleTasks.filter((t) => !t.isAssigned && !t.isCustomHalaqahTask);

              const fardhuTasks = baseTasks.filter((t) => isFiveDailyFardhuPrayer(t));
              const sunnahPrayerTasks = baseTasks.filter(
                (t) =>
                  !isFiveDailyFardhuPrayer(t) &&
                  (t.id === 'paten-dhuha' ||
                    t.id === 'paten-qiyamullail' ||
                    (t.category || '').toLowerCase().includes('shalat sunnah'))
              );
              const dzikirTasks = baseTasks.filter(
                (t) =>
                  !isFiveDailyFardhuPrayer(t) &&
                  !sunnahPrayerTasks.includes(t) &&
                  (t.id.includes('dzikir') ||
                    t.id.includes('istighfar') ||
                    t.id.includes('sholawat') ||
                    (t.category || '').toLowerCase().includes('dzikir') ||
                    (t.title || '').toLowerCase().includes('dzikir') ||
                    (t.title || '').toLowerCase().includes('istighfar') ||
                    (t.title || '').toLowerCase().includes('sholawat'))
              );
              const tilawahTasks = baseTasks.filter(
                (t) =>
                  !isFiveDailyFardhuPrayer(t) &&
                  !sunnahPrayerTasks.includes(t) &&
                  !dzikirTasks.includes(t) &&
                  isTilawahAmalan(t)
              );
              const otherDailyTasks = baseTasks.filter(
                (t) =>
                  !fardhuTasks.includes(t) &&
                  !sunnahPrayerTasks.includes(t) &&
                  !dzikirTasks.includes(t) &&
                  !tilawahTasks.includes(t)
              );

              const sumCompletedXp = (list: DailyTask[]) =>
                list.filter((t) => t.completed).reduce((sum, t) => sum + (t.xp || 0), 0);

              const fardhuDone = fardhuTasks.filter((t) => t.completed);
              const fardhuXp = sumCompletedXp(fardhuTasks);

              const sunnahDone = sunnahPrayerTasks.filter((t) => t.completed);
              const sunnahXp = sumCompletedXp(sunnahPrayerTasks);

              const dzikirDone = dzikirTasks.filter((t) => t.completed);
              const dzikirXp = sumCompletedXp(dzikirTasks);

              const tilawahDone = tilawahTasks.filter((t) => t.completed);
              const tilawahXp = sumCompletedXp(tilawahTasks);

              const otherDailyDone = otherDailyTasks.filter((t) => t.completed);
              const otherDailyXp = sumCompletedXp(otherDailyTasks);

              const customDone = customTasks.filter((t) => t.completed);
              const customXp = sumCompletedXp(customTasks);

              const todayAttendanceRecords = employeeAttendanceRecords.filter(
                (r) => r.session.date === todayStr
              );
              const todayAttendanceXp = todayAttendanceRecords.reduce(
                (sum, r) => sum + (r.xpVal || 0),
                0
              );
              const totalAllAttendanceXp = employeeAttendanceRecords.reduce(
                (sum, r) => sum + (r.xpVal || 0),
                0
              );

              const totalAmalanTodayXp = sumCompletedXp(visibleTasks);
              const totalEarnedTodayXp = totalAmalanTodayXp + todayAttendanceXp;

              const categoryRows = isHaidActive
                ? [
                    {
                      key: 'haid-dzikir',
                      icon: 'wb_twilight',
                      iconColor: 'text-[#9d174d]',
                      title: 'Dzikir & Wirid Haid (Hari Ini)',
                      doneCount: dzikirDone.length,
                      totalCount: dzikirTasks.length,
                      earnedXp: dzikirXp,
                      completedItems: dzikirDone.map(
                        (t) => `${t.title} (+${formatXpValue(t.xp)} XP)`
                      ),
                      emptyText: 'Belum ada dzikir/wirid haid yang dicentang hari ini'
                    },
                    {
                      key: 'haid-other',
                      icon: 'spa',
                      iconColor: 'text-[#be185d]',
                      title: 'Sedekah, Murajaah, Buku & Olahraga (Hari Ini)',
                      doneCount: otherDailyDone.length,
                      totalCount: otherDailyTasks.length,
                      earnedXp: otherDailyXp,
                      completedItems: otherDailyDone.map(
                        (t) => `${t.title} (+${formatXpValue(t.xp)} XP)`
                      ),
                      emptyText: 'Belum ada amalan kebaikan haid yang dicentang hari ini'
                    }
                  ]
                : [
                    {
                      key: 'fardhu',
                      icon: 'mosque',
                      iconColor: 'text-[#00452c]',
                      title: 'Shalat Fardhu (Hari Ini)',
                      doneCount: fardhuDone.length,
                      totalCount: fardhuTasks.length,
                      earnedXp: fardhuXp,
                      completedItems: fardhuDone.map(
                        (t) => `${t.title.replace(/^Shalat\s+/i, '')} (+${formatXpValue(t.xp)} XP)`
                      ),
                      emptyText: 'Belum ada shalat fardhu yang diisi hari ini'
                    },
                    {
                      key: 'sunnah',
                      icon: 'nights_stay',
                      iconColor: 'text-[#012d1d]',
                      title: 'Shalat Sunnah (Hari Ini)',
                      doneCount: sunnahDone.length,
                      totalCount: sunnahPrayerTasks.length,
                      earnedXp: sunnahXp,
                      completedItems: sunnahDone.map(
                        (t) => `${t.title} (+${formatXpValue(t.xp)} XP)`
                      ),
                      emptyText: 'Belum ada shalat sunnah (Dhuha/Qiyamullail) hari ini'
                    },
                    {
                      key: 'dzikir',
                      icon: 'wb_twilight',
                      iconColor: 'text-[#00452c]',
                      title: 'Dzikir Pagi & Petang (Hari Ini)',
                      doneCount: dzikirDone.length,
                      totalCount: dzikirTasks.length,
                      earnedXp: dzikirXp,
                      completedItems: dzikirDone.map(
                        (t) => `${t.title} (+${formatXpValue(t.xp)} XP)`
                      ),
                      emptyText: 'Belum ada dzikir pagi/petang yang diisi hari ini'
                    },
                    {
                      key: 'tilawah-daily',
                      icon: 'menu_book',
                      iconColor: 'text-[#00452c]',
                      title: "Tilawah Al-Qur'an (Hari Ini)",
                      doneCount: tilawahDone.length,
                      totalCount: tilawahTasks.length,
                      earnedXp: tilawahXp,
                      completedItems: tilawahDone.map((t) =>
                        t.tilawahTierLabel
                          ? `${t.tilawahTierLabel} (+${formatXpValue(t.xp)} XP)`
                          : `${t.title} (+${formatXpValue(t.xp)} XP)`
                      ),
                      emptyText: 'Belum ada catatan tilawah Al-Qur\'an hari ini'
                    },
                    {
                      key: 'other-daily',
                      icon: 'fitness_center',
                      iconColor: 'text-[#012d1d]',
                      title: 'Puasa Sunnah & Olahraga (Hari Ini)',
                      doneCount: otherDailyDone.length,
                      totalCount: otherDailyTasks.length,
                      earnedXp: otherDailyXp,
                      completedItems: otherDailyDone.map(
                        (t) => `${t.title} (+${formatXpValue(t.xp)} XP)`
                      ),
                      emptyText: 'Belum ada puasa sunnah / olahraga yang diisi hari ini'
                    }
                  ];

              if (customTasks.length > 0) {
                categoryRows.push({
                  key: 'custom-halaqah',
                  icon: 'assignment_turned_in',
                  iconColor: 'text-[#00452c]',
                  title: 'Amalan Tambahan Halaqah (Hari Ini)',
                  doneCount: customDone.length,
                  totalCount: customTasks.length,
                  earnedXp: customXp,
                  completedItems: customDone.map((t) => `${t.title} (+${formatXpValue(t.xp)} XP)`),
                  emptyText: 'Belum ada tugas tambahan halaqah yang diselesaikan hari ini'
                });
              }

              return (
                <div className="space-y-2 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-[#141b2b] block">
                      Riwayat Perolehan XP Hari Ini:
                    </span>
                    <span className="text-[10px] font-bold text-[#00452c] bg-[#00452c]/10 px-2.5 py-0.5 rounded-full">
                      Hari Ini: +{formatXpValue(totalEarnedTodayXp)} XP
                    </span>
                  </div>
                  <div className="p-3.5 rounded-xl bg-[#f9f9ff] border border-[#1b4332]/10 space-y-2.5">
                    {categoryRows.map((row) => {
                      const isAllCompleted = row.totalCount > 0 && row.doneCount === row.totalCount;
                      return (
                        <div key={row.key} className="pb-2 border-b border-[#e5e9f5]">
                          <div className="flex justify-between items-center gap-2">
                            <span className="flex items-center gap-1.5 font-bold text-[#141b2b]">
                              <span
                                className={`material-symbols-outlined text-[16px] ${row.iconColor}`}
                              >
                                {row.icon}
                              </span>
                              <span>{row.title}</span>
                              <span
                                className={`text-[10px] px-1.5 py-0.5 rounded-full font-bold ${
                                  isAllCompleted
                                    ? 'bg-[#c1ecd4] text-[#00452c]'
                                    : row.doneCount > 0
                                    ? 'bg-[#e9edff] text-[#141b2b]'
                                    : 'bg-slate-100 text-slate-500'
                                }`}
                              >
                                {row.doneCount}/{row.totalCount}
                              </span>
                            </span>
                            <span
                              className={`font-extrabold tabular-nums shrink-0 ${
                                row.earnedXp > 0 ? 'text-[#00452c]' : 'text-slate-400'
                              }`}
                            >
                              +{formatXpValue(row.earnedXp)} XP
                            </span>
                          </div>
                          <div className="mt-1 pl-5 text-[11px]">
                            {row.completedItems.length > 0 ? (
                              <span className="text-[#00452c] font-medium">
                                {isAllCompleted ? '✓ Lengkap hari ini: ' : '✓ Terisi: '}
                                {row.completedItems.join(' • ')}
                              </span>
                            ) : (
                              <span className="text-[#717973] italic">{row.emptyText}</span>
                            )}
                          </div>
                        </div>
                      );
                    })}

                    {/* Kehadiran Sesi Halaqah Hari Ini */}
                    <div className="pb-2 border-b border-[#e5e9f5]">
                      <div className="flex justify-between items-center gap-2">
                        <span className="flex items-center gap-1.5 font-bold text-[#141b2b]">
                          <span className="material-symbols-outlined text-[16px] text-[#785a1a]">
                            groups
                          </span>
                          <span>Kehadiran Sesi Halaqah (Hari Ini)</span>
                        </span>
                        <span
                          className={`font-extrabold tabular-nums shrink-0 ${
                            todayAttendanceXp > 0 ? 'text-[#785a1a]' : 'text-slate-400'
                          }`}
                        >
                          +{formatXpValue(todayAttendanceXp)} XP
                        </span>
                      </div>
                      <div className="mt-1 pl-5 text-[11px] flex flex-col gap-0.5">
                        {todayAttendanceRecords.length > 0 ? (
                          <span className="text-[#785a1a] font-medium">
                            ✓ Sesi hari ini:{' '}
                            {todayAttendanceRecords
                              .map((r) => {
                                const label =
                                  r.status === 'hadir'
                                    ? r.arrivalCategory === 'pertengahan'
                                      ? 'Hadir Pertengahan'
                                      : r.arrivalCategory === 'akhir_waktu'
                                      ? 'Hadir Akhir Waktu'
                                      : 'Hadir Tepat Waktu'
                                    : r.status === 'izin'
                                    ? 'Izin'
                                    : r.status === 'sakit'
                                    ? 'Sakit'
                                    : 'Alpa';
                                return `${label} (+${r.xpVal} XP)`;
                              })
                              .join(' • ')}
                          </span>
                        ) : (
                          <span className="text-[#717973] italic">
                            Belum ada presensi sesi halaqah pada hari ini (Total seluruh sesi: +
                            {formatXpValue(totalAllAttendanceXp)} XP)
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Total Akumulasi Perolehan Hari Ini */}
                    <div className="pt-0.5 flex items-center justify-between">
                      <span className="font-extrabold text-[#012d1d] flex items-center gap-1.5">
                        <span className="material-symbols-outlined text-[16px] text-[#00452c]">
                          stars
                        </span>
                        Total Akumulasi Perolehan Hari Ini
                      </span>
                      <span className="text-sm font-black text-[#00452c] tabular-nums">
                        +{formatXpValue(totalEarnedTodayXp)} XP
                      </span>
                    </div>
                  </div>
                </div>
              );
            })()}

            <button
              type="button"
              onClick={() => setShowHistoryModal(false)}
              className="w-full py-2.5 rounded-2xl bg-[#012d1d] hover:bg-[#1b4332] text-white text-xs font-bold transition-all shadow-md active:scale-95 cursor-pointer"
            >
              Tutup Riwayat
            </button>
          </div>
        </div>
      )}

      {/* Attendance Detail Modal */}
      {isAttendanceModalOpen && (
        <div
          onClick={() => setIsAttendanceModalOpen(false)}
          className="fixed inset-0 z-[60] bg-[#0c1322]/70 backdrop-blur-md flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-3xl max-w-lg w-full p-4 sm:p-5 shadow-2xl text-[#141b2b] space-y-3.5 my-auto relative border border-[#c1ecd4] max-h-[85vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between pb-3 border-b border-[#f1f3ff]">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-2xl bg-[#012d1d] text-[#fed488] flex items-center justify-center shadow-xs">
                  <span className="material-symbols-outlined text-[22px]">how_to_reg</span>
                </div>
                <div>
                  <h3 className="font-bold text-base text-[#141b2b]">Riwayat Detail Presensi Halaqah</h3>
                </div>
              </div>
              <button
                onClick={() => setIsAttendanceModalOpen(false)}
                className="w-8 h-8 rounded-full bg-[#f1f3ff] hover:bg-[#e9edff] flex items-center justify-center text-[#414844] cursor-pointer transition-colors"
              >
                <span className="material-symbols-outlined text-[18px]">close</span>
              </button>
            </div>

            {/* Attendance Stats Overview */}
            <div className="grid grid-cols-4 gap-2 text-center p-3 rounded-2xl bg-[#f9f9ff] border border-[#1b4332]/5 text-xs">
              <div className="p-2 bg-white rounded-xl shadow-2xs">
                <span className="text-[10px] text-[#414844] block">Hadir</span>
                <span className="text-sm font-extrabold text-[#00452c]">{attendanceStats.hadir}</span>
              </div>
              <div className="p-2 bg-white rounded-xl shadow-2xs">
                <span className="text-[10px] text-[#414844] block">Izin</span>
                <span className="text-sm font-extrabold text-[#012d1d]">{attendanceStats.izin}</span>
              </div>
              <div className="p-2 bg-white rounded-xl shadow-2xs">
                <span className="text-[10px] text-[#414844] block">Sakit</span>
                <span className="text-sm font-extrabold text-[#775a19]">{attendanceStats.sakit}</span>
              </div>
              <div className="p-2 bg-white rounded-xl shadow-2xs">
                <span className="text-[10px] text-[#414844] block">Alpa</span>
                <span className="text-sm font-extrabold text-[#ba1a1a]">{attendanceStats.alpa}</span>
              </div>
            </div>

            {/* List */}
            <div className="space-y-2.5 max-h-[50vh] overflow-y-auto pr-1">
              {employeeAttendanceRecords.length === 0 ? (
                <div className="p-6 text-center text-xs text-[#414844]">
                  Belum ada sesi pertemuan halaqah yang tercatat.
                </div>
              ) : (
                employeeAttendanceRecords.map(({ session, status, arrivalCategory, xpVal, notes }, idx) => {
                  let badgeColor = 'bg-[#f1f3ff] text-[#414844]';
                  let badgeLabel = 'Belum Direkap';
                  let badgeIcon = 'pending';

                  if (status === 'hadir') {
                    badgeColor = 'bg-[#c1ecd4] text-[#002114] border border-[#00452c]/20';
                    const arrLabel =
                      arrivalCategory === 'pertengahan'
                        ? 'Pertengahan'
                        : arrivalCategory === 'akhir_waktu'
                        ? 'Akhir Waktu'
                        : 'Tepat Waktu';
                    badgeLabel = `Hadir • ${arrLabel}`;
                    badgeIcon = 'check_circle';
                  } else if (status === 'izin') {
                    badgeColor = 'bg-[#e9edff] text-[#012d1d] border border-[#012d1d]/20';
                    badgeLabel = 'Izin';
                    badgeIcon = 'info';
                  } else if (status === 'sakit') {
                    badgeColor = 'bg-[#fff8e1] text-[#785a1a] border border-[#fed488]';
                    badgeLabel = 'Sakit';
                    badgeIcon = 'sick';
                  } else if (status === 'alpa') {
                    badgeColor = 'bg-[#ffdad6] text-[#ba1a1a] border border-[#ba1a1a]/30';
                    badgeLabel = 'Alpa / Tidak Hadir';
                    badgeIcon = 'cancel';
                  }

                  return (
                    <div
                      key={session.id || idx}
                      className="p-3.5 rounded-2xl bg-[#f9f9ff] hover:bg-[#f1f3ff] transition-all border border-[#1b4332]/8 flex flex-col gap-2.5 text-xs"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="font-bold text-[#141b2b] text-[13px] leading-snug">
                          {session.sessionTitle}
                        </div>
                        <p className="text-[11px] text-[#414844] leading-relaxed">
                          📅 {session.date} • ⏰ {session.timeStr} • 📍 {session.location}
                        </p>
                        <p className="text-[11px] text-[#414844]">
                          {getUstadzTitle(session.ustadzName)} Pengampu: <strong className="text-[#012d1d]">{formatSupervisorDisplayName(session.ustadzName)}</strong>
                        </p>
                        {notes && (
                          <p className="text-[10px] text-[#775a19] italic mt-1 bg-white p-2 rounded-xl border border-[#fed488]/40">
                            Catatan {getUstadzTitle(session.ustadzName)}: &quot;{notes}&quot;
                          </p>
                        )}
                      </div>

                      <div className="pt-2 border-t border-[#1b4332]/8 flex items-center justify-between gap-2 flex-wrap">
                        <span className={`px-2.5 py-1 rounded-full text-[11px] font-bold inline-flex items-center gap-1 ${badgeColor}`}>
                          <span className="material-symbols-outlined text-[14px]">{badgeIcon}</span>
                          <span>{badgeLabel}</span>
                        </span>
                        {status !== 'belum-direkap' && (
                          <span
                            className={`text-[10px] font-extrabold px-2.5 py-1 rounded-full ${
                              xpVal > 0 ? 'bg-emerald-50 text-[#00452c] border border-emerald-200/70' : 'bg-rose-50 text-rose-700 border border-rose-200/70'
                            }`}
                          >
                            {xpVal > 0 ? `+${xpVal} XP` : '0 XP'}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <button
              onClick={() => setIsAttendanceModalOpen(false)}
              className="w-full py-3 rounded-2xl bg-[#012d1d] hover:bg-[#1b4332] text-white text-xs font-bold transition-all shadow-md active:scale-95 cursor-pointer"
            >
              Tutup
            </button>
          </div>
        </div>
      )}





      {/* Modal: Sesuaikan Daerah & Waktu Shalat Berdasarkan Lokasi Kunjungan */}
      {showRegionModal && (
        <div className="fixed inset-0 z-[60] bg-[#0c1322]/70 backdrop-blur-md flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="bg-white rounded-3xl max-w-md w-full p-4 sm:p-5 shadow-2xl text-[#141b2b] space-y-3.5 my-auto relative border border-[#c1ecd4] max-h-[88vh] overflow-y-auto">
            {/* Header */}
            <div className="flex items-center justify-between pb-3 border-b border-[#f1f3ff]">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-2xl bg-[#e9fbf2] text-[#00452c] flex items-center justify-center border border-[#92f7c3]/60 shadow-xs">
                  <span className="material-symbols-outlined text-[22px]">explore</span>
                </div>
                <div>
                  <h3 className="font-extrabold text-base text-[#141b2b]">
                    Sesuaikan Daerah Waktu Shalat
                  </h3>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setShowRegionModal(false)}
                className="w-8 h-8 rounded-full bg-[#f1f3ff] hover:bg-[#e4e7fa] flex items-center justify-center text-[#414844] cursor-pointer transition-colors"
              >
                <span className="material-symbols-outlined text-[18px]">close</span>
              </button>
            </div>

            {/* GPS Auto-Detect Button */}
            <div className="p-3.5 rounded-2xl bg-gradient-to-br from-[#012d1d] to-[#1b4332] text-white space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-[#92f7c3] flex items-center gap-1">
                  <span className="material-symbols-outlined text-[16px]">satellite_alt</span>
                  <span>Deteksi Posisi Real GPS</span>
                </span>
                <span className="text-[10px] text-white/70">Akurasi Astronomis</span>
              </div>
              <p className="text-xs text-[#dce2f7] leading-relaxed">
                Gunakan koordinat satelit GPS perangkat untuk otomatis menghitung waktu shalat di lokasi Anda saat ini.
              </p>
              <button
                type="button"
                onClick={handleDetectCurrentGpsRegion}
                disabled={isDetectingGpsRegion}
                className="w-full py-2.5 px-3 rounded-xl bg-[#92f7c3] hover:bg-[#78e3ab] text-[#002114] font-bold text-xs flex items-center justify-center gap-2 shadow-sm cursor-pointer transition-all active:scale-95 disabled:opacity-50"
              >
                <span className={`material-symbols-outlined text-[16px] ${isDetectingGpsRegion ? 'animate-spin' : ''}`}>
                  my_location
                </span>
                <span>
                  {isDetectingGpsRegion ? 'Mengunci Lokasi GPS...' : '📍 Deteksi Otomatis Lokasi GPS Sekarang'}
                </span>
              </button>
            </div>

            {/* Daerah Aktif Saat Ini */}
            <div className="p-3 rounded-2xl bg-[#f9f9ff] border border-[#1b4332]/10 flex items-center justify-between text-xs">
              <div>
                <span className="text-[10px] text-[#717973] block uppercase tracking-wider font-semibold">Daerah Terpilih:</span>
                <strong className="text-sm text-[#012d1d]">{currentRegion.name}</strong>
                <span className="text-[#414844] block text-[11px]">{currentRegion.province} • {currentRegion.timezoneName} (UTC+{currentRegion.timezone})</span>
              </div>
              <span className="px-2.5 py-1 rounded-full bg-[#c1ecd4] text-[#002114] font-bold text-[10px]">
                Aktif ✓
              </span>
            </div>

            {/* Search & Filter City / Province */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label className="block text-xs font-bold text-[#141b2b]">
                  Pilih Kota / Kabupaten se-Indonesia
                </label>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#f1f3ff] text-[#00452c] border border-[#1b4332]/10 whitespace-nowrap">
                  {filteredIndonesianRegions.length} daerah
                </span>
              </div>

              <div className="relative">
                <span className="material-symbols-outlined absolute left-3 top-2.5 text-[16px] text-[#717973]">
                  search
                </span>
                <input
                  type="text"
                  value={searchRegionQuery}
                  onChange={(e) => setSearchRegionQuery(e.target.value)}
                  placeholder="Cari kota, kabupaten, atau provinsi (cth: Aceh, Jayapura, Purbalingga)..."
                  className="w-full pl-9 pr-8 py-2 rounded-xl bg-[#f9f9ff] border border-[#1b4332]/15 text-xs text-[#141b2b] placeholder-[#717973]/70 focus:outline-none focus:ring-2 focus:ring-[#00452c]/30 font-medium"
                />
                {searchRegionQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchRegionQuery('')}
                    className="absolute right-2.5 top-2 text-[#717973] hover:text-[#141b2b] p-0.5 rounded-full cursor-pointer"
                    aria-label="Hapus pencarian daerah"
                  >
                    <span className="material-symbols-outlined text-[15px]">close</span>
                  </button>
                )}
              </div>

              {/* City List */}
              <div className="max-h-56 overflow-y-auto space-y-1.5 pr-1 scrollbar-thin">
                {filteredIndonesianRegions.length === 0 ? (
                  <div className="py-6 text-center rounded-xl bg-[#f9f9ff] border border-dashed border-[#1b4332]/15 text-xs text-[#717973]">
                    Tidak ditemukan daerah yang sesuai dengan filter &quot;{searchRegionQuery}&quot;.
                  </div>
                ) : (
                  filteredIndonesianRegions.map((reg) => {
                    const isSelected = reg.id === currentRegion.id;
                    return (
                      <button
                        key={reg.id}
                        type="button"
                        onClick={() => {
                          setCurrentRegion(reg);
                          setShowRegionModal(false);
                          onShowToast(`Waktu shalat disesuaikan dengan ${reg.name} (${reg.timezoneName}) 📍`);
                        }}
                        className={`w-full p-2.5 rounded-xl text-left flex items-center justify-between gap-2 transition-all cursor-pointer ${
                          isSelected
                            ? 'bg-[#00452c] text-white shadow-xs font-bold'
                            : 'bg-[#f1f3ff] hover:bg-[#e4e7fa] text-[#141b2b]'
                        }`}
                      >
                        <div className="min-w-0">
                          <span className="text-xs font-bold block truncate">{reg.name}</span>
                          <span className={`text-[10px] block truncate ${isSelected ? 'text-[#92f7c3]' : 'text-[#717973]'}`}>
                            {reg.province}
                          </span>
                        </div>
                        <span
                          className={`text-[10px] font-mono px-2 py-0.5 rounded-full shrink-0 ${
                            isSelected ? 'bg-white/20 text-[#92f7c3]' : 'bg-white text-[#414844]'
                          }`}
                        >
                          {reg.timezoneName}
                        </span>
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Tambah Amalan Ibadah Khusus Ustadz Halaqah */}
      {showAddAmalanModal && (
        <div className="fixed inset-0 z-[60] bg-[#0c1322]/70 backdrop-blur-md flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="bg-white rounded-3xl max-w-md w-full p-5 shadow-2xl text-[#141b2b] space-y-4 my-auto relative border border-[#c1ecd4] max-h-[88vh] overflow-y-auto">
            {/* Header */}
            <div className="flex items-center justify-between pb-3 border-b border-[#f1f3ff]">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-2xl bg-[#e9fbf2] text-[#00452c] flex items-center justify-center border border-[#92f7c3]/60 shadow-xs">
                  <span className="material-symbols-outlined text-[22px]">assignment_add</span>
                </div>
                <div>
                  <h3 className="font-extrabold text-base text-[#141b2b]">
                    Tambah Amalan Ibadah Halaqah
                  </h3>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setShowAddAmalanModal(false)}
                className="w-8 h-8 rounded-full bg-[#f1f3ff] hover:bg-[#e4e7fa] flex items-center justify-center text-[#414844] cursor-pointer transition-colors"
              >
                <span className="material-symbols-outlined text-[18px]">close</span>
              </button>
            </div>

            {/* Form */}
            <form onSubmit={handleCreateAmalanByUstadz} className="space-y-3.5 text-xs">
              {/* Judul Amalan */}
              <div>
                <label className="block font-bold text-[#141b2b] mb-1">
                  Nama Amalan Ibadah *
                </label>
                <input
                  type="text"
                  value={newAmalanTitle}
                  onChange={(e) => setNewAmalanTitle(e.target.value)}
                  placeholder="Contoh: Shalat Sunnah Rawatib, Sedekah Subuh, Muraja'ah Juz 30"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#f9f9ff] border border-[#1b4332]/15 text-xs text-[#141b2b] placeholder-[#717973]/70 focus:outline-none focus:ring-2 focus:ring-[#00452c]/30 font-medium"
                  required
                />
                {(() => {
                  const conflict = findConflictingStandardAmalan(newAmalanTitle);
                  if (!conflict) return null;
                  return (
                    <div className="mt-1.5 p-2 rounded-xl bg-rose-50 border border-rose-200 text-[11px] text-rose-800 flex items-start gap-1.5 leading-snug">
                      <span className="material-symbols-outlined text-[15px] text-rose-600 shrink-0 mt-0.5">error</span>
                      <span>
                        Sudah ada di Amalan Pasti Dept HX (<strong>{conflict.title}</strong>). Tambahkan amalan lain di luar daftar Dept HX.
                      </span>
                    </div>
                  );
                })()}
              </div>

              {/* Kategori Amalan */}
              <div>
                <label className="block font-bold text-[#141b2b] mb-1">
                  Kategori Amalan
                </label>
                <div className="grid grid-cols-3 gap-1.5">
                  {[
                    'Sunnah Harian',
                    'Al-Qur’an & Tilawah',
                    'Shalat Rawatib',
                    'Dzikir & Doa',
                    'Adab & Akhlak',
                    'Shalat Berjamaah',
                    'Lain-lain'
                  ].map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setNewAmalanCategory(cat)}
                      className={`py-2 px-2 rounded-xl text-center text-[11px] font-bold border cursor-pointer transition-all ${
                        newAmalanCategory === cat
                          ? 'bg-[#00452c] text-white border-[#00452c] shadow-xs'
                          : 'bg-[#f9f9ff] text-[#414844] border-[#1b4332]/10 hover:bg-[#e9fbf2]'
                      }`}
                    >
                      {cat}
                    </button>
                  ))}
                </div>
              </div>

              {/* Target Halaqah (Khusus Halaqah Ampuan Ustadz/ah) */}
              <div>
                <label className="block font-bold text-[#141b2b] mb-1">
                  Target Halaqah Karyawan
                </label>
                <div className="w-full px-3.5 py-2.5 rounded-xl bg-[#e9fbf2] border border-[#00452c]/20 text-xs text-[#00452c] font-bold flex items-center justify-between">
                  <span>{activeUser.halaqah} (Khusus Anggota Halaqah Ampuan Anda)</span>
                  <span className="material-symbols-outlined text-[16px]">verified</span>
                </div>
              </div>

              {/* Reward XP */}
              <div>
                <label className="block font-bold text-[#141b2b] mb-1">
                  Reward XP untuk Karyawan
                </label>
                <div className="grid grid-cols-3 sm:grid-cols-4 gap-1.5">
                  {[
                    { val: 5, label: '5 XP' },
                    { val: 10, label: '10 XP' },
                    { val: 15, label: '15 XP (Standar)' },
                    { val: 20, label: '20 XP' },
                    { val: 25, label: '25 XP' },
                    { val: 30, label: '30 XP (Tinggi)' },
                    { val: 50, label: '50 XP (Istimewa)' }
                  ].map((xpItem) => (
                    <button
                      key={xpItem.val}
                      type="button"
                      onClick={() => setNewAmalanXp(xpItem.val)}
                      className={`py-2 px-1 rounded-xl text-[11px] font-extrabold cursor-pointer transition-all ${
                        newAmalanXp === xpItem.val
                          ? 'bg-[#fed488] text-[#785a1a] ring-1 ring-[#fed488] shadow-2xs font-extrabold'
                          : 'bg-[#f1f3ff] text-[#414844] hover:bg-[#e4e7fa]'
                      }`}
                    >
                      {xpItem.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Mode Verifikasi */}
              <div>
                <label className="block font-bold text-[#141b2b] mb-1">
                  Metode Verifikasi Penyelesaian
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setNewAmalanVerification('checklist')}
                    className={`p-2.5 rounded-xl border text-left cursor-pointer transition-all ${
                      newAmalanVerification === 'checklist'
                        ? 'border-[#00452c] bg-[#e9fbf2] text-[#00452c]'
                        : 'border-[#1b4332]/10 bg-[#f9f9ff] text-[#414844]'
                    }`}
                  >
                    <span className="font-bold block text-xs">Checklist Mandiri</span>
                    <span className="text-[10px] text-[#717973] block mt-0.5">Karyawan mencentang setelah mengerjakan</span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      onShowToast(
                        '🔒 Fitur koreksi Tilawah (Setoran Ayat) masih dikunci sementara. Gunakan mode Checklist Mandiri.'
                      )
                    }
                    className="p-2.5 rounded-xl border border-slate-200 bg-slate-100 text-slate-400 text-left cursor-not-allowed transition-all"
                  >
                    <span className="font-bold flex items-center gap-1 text-xs">
                      <span className="material-symbols-outlined text-[13px]">lock</span>
                      <span>Setoran Ayat (Tilawah)</span>
                    </span>
                    <span className="text-[10px] text-slate-400 block mt-0.5">🔒 Koreksi Tilawah dikunci sementara</span>
                  </button>
                </div>
              </div>

              {/* Catatan / Petunjuk Khusus Ustadz */}
              <div>
                <label className="block font-bold text-[#141b2b] mb-1">
                  Petunjuk / Catatan Pembimbing (Opsional)
                </label>
                <input
                  type="text"
                  value={newAmalanNote}
                  onChange={(e) => setNewAmalanNote(e.target.value)}
                  placeholder="Contoh: Dikerjakan sebelum waktu shalat Zhuhur"
                  className="w-full px-3.5 py-2 rounded-xl bg-[#f9f9ff] border border-[#1b4332]/15 text-xs text-[#141b2b] placeholder-[#717973]/70 focus:outline-none focus:ring-2 focus:ring-[#00452c]/30"
                />
              </div>

              {/* Actions */}
              <div className="pt-2 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowAddAmalanModal(false)}
                  className="w-1/3 py-2.5 rounded-2xl bg-[#f1f3ff] hover:bg-[#e4e7fa] text-[#414844] font-bold text-xs cursor-pointer transition-colors"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="w-2/3 py-2.5 rounded-2xl bg-gradient-to-r from-[#012d1d] to-[#1b4332] text-white font-extrabold text-xs shadow-md hover:brightness-105 active:scale-95 transition-all cursor-pointer flex items-center justify-center gap-1.5"
                >
                  <span className="material-symbols-outlined text-[16px] text-[#92f7c3]">send</span>
                  <span>Tugaskan ke Karyawan</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Selection Fasting Type */}
      <FastingSelectionModal
        isOpen={showFastingModal}
        onClose={() => setShowFastingModal(false)}
        onSelectFasting={handleSelectFastingOption}
        taskXp={selectedTaskForConfirm?.xp}
      />

      {/* Modal Selection / Summary Tilawah Lembar */}
      <TilawahSelectionModal
        isOpen={showTilawahModal}
        onClose={() => {
          setShowTilawahModal(false);
          if (selectedTaskForConfirm?.completed) {
            setSelectedTaskForConfirm(null);
          }
        }}
        task={selectedTaskForConfirm}
        onSelectTilawahTier={handleSelectTilawahTier}
      />

      {/* Modal Muraqabah Confirmation & Oath */}
      <MuraqabahConfirmModal
        isOpen={showMuraqabahModal}
        onClose={() => setShowMuraqabahModal(false)}
        task={selectedTaskForConfirm}
        prayerStatus={
          selectedTaskForConfirm
            ? evaluatePrayerWindow(selectedTaskForConfirm, new Date(), currentRegion)
            : null
        }
        selectedPrayerMode={selectedPrayerMode}
        onChangePrayerMode={setSelectedPrayerMode}
        fastingNote={fastingNote}
        tilawahTier={selectedTilawahTier}
        tilawahNote={tilawahNote}
        onConfirm={handleConfirmMuraqabah}
      />

      {/* Modal Konfirmasi Hapus Amalan Halaqah Ustadz */}
      {taskToDeleteInWorship && (
        <div className="fixed inset-0 z-[70] bg-[#141b2b]/60 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in zoom-in-95 duration-150">
          <div className="bg-white rounded-3xl max-w-md w-full p-5 sm:p-6 shadow-2xl space-y-4 border border-[#1b4332]/10">
            <div className="flex items-center gap-3 pb-3 border-b border-[#f1f3ff]">
              <div className="w-10 h-10 rounded-2xl bg-rose-100 text-rose-800 flex items-center justify-center shrink-0">
                <span className="material-symbols-outlined text-[22px]">warning</span>
              </div>
              <div>
                <h3 className="font-bold text-base text-[#141b2b]">
                  Konfirmasi Hapus Amalan
                </h3>
                <p className="text-xs text-[#414844]">
                  Tindakan ini memerlukan kepastian {getUstadzTitle(activeUser)} Pembimbing
                </p>
              </div>
            </div>

            <p className="text-xs text-[#141b2b] leading-relaxed">
              Apakah Anda yakin ingin menghapus amalan berikut dari daftar mutaba&apos;ah halaqah?
            </p>

            <div className="p-3.5 rounded-2xl bg-[#f9f9ff] border border-[#1b4332]/10 space-y-1">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="px-2 py-0.5 rounded-full bg-rose-100 text-rose-900 text-[10px] font-bold">
                  Akan Dihapus
                </span>
                <span className="text-[10px] text-[#717973] font-medium">
                  • {taskToDeleteInWorship.category}
                </span>
                <span className="px-2 py-0.5 rounded-full bg-[#e9edff] text-[#012d1d] text-[10px] font-bold">
                  +{taskToDeleteInWorship.xp} XP
                </span>
              </div>
              <h4 className="text-sm font-bold text-[#141b2b] mt-1">
                {taskToDeleteInWorship.title}
              </h4>
            </div>

            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-[11px] text-amber-900 flex items-start gap-2">
              <span className="material-symbols-outlined text-[16px] text-amber-700 shrink-0 mt-0.5">
                info
              </span>
              <span>
                Amalan yang dihapus tidak dapat dikembalikan dan akan otomatis hilang dari tampilan mutaba&apos;ah karyawan.
              </span>
            </div>

            <div className="flex gap-2 pt-2 border-t border-[#f1f3ff]">
              <button
                type="button"
                onClick={() => setTaskToDeleteInWorship(null)}
                className="flex-1 py-2.5 rounded-xl bg-[#f1f3ff] hover:bg-[#e4e7ff] text-[#414844] font-bold text-xs cursor-pointer transition-colors"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => {
                  if (onDeleteTask && taskToDeleteInWorship) {
                    onDeleteTask(taskToDeleteInWorship.id);
                    onShowToast(`Amalan "${taskToDeleteInWorship.title}" berhasil dihapus.`);
                  }
                  setTaskToDeleteInWorship(null);
                }}
                className="flex-1 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-extrabold text-xs shadow-md cursor-pointer transition-all active:scale-95 flex items-center justify-center gap-1.5"
              >
                <span className="material-symbols-outlined text-[16px]">delete</span>
                <span>Ya, Hapus Amalan</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Streak Details & Activity Calendar Modal */}
      <StreakModal
        isOpen={isStreakModalOpen}
        onClose={() => setIsStreakModalOpen(false)}
        activeUser={activeUser}
        streakDays={streakDays}
        onNavigateToRecitation={onNavigateToRecitation}
      />
    </div>
  );
};
