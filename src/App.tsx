import React, { useState, useEffect, useMemo, useRef } from 'react';
import { User } from 'firebase/auth';
import {
  collection,
  onSnapshot,
  doc,
  setDoc,
  deleteDoc,
  updateDoc,
  query,
  getDocs,
  where,
  Timestamp,
  arrayUnion,
  getDoc,
  writeBatch,
  deleteField
} from 'firebase/firestore';
import {
  db,
  safeFirestoreWrite,
  isFirestoreQuotaExhausted,
  checkAndMarkQuotaExhausted
} from './services/firebase';
import {
  getDirectiveDurationMs,
  getDirectiveExpiresAtMs,
  isDirectiveCurrentlyActive,
  isDirectiveExpired,
  doesDirectiveBelongToHalaqah,
  resolveDirectiveHalaqah
} from './services/directiveLifecycle';
import {
  getUstadzTitle,
  formatSupervisorDisplayName,
  inferUstadzGender,
  isMemberUnderUstadzah
} from './services/ustadzTitle';
import {
  initAuth,
  googleSignIn,
  logout
} from './services/googleAuth';
import {
  findOrCreateSpreadsheet,
  logDailyTaskToSheets,
  logRecitationToSheets,
  syncRosterToSheets,
  appendRow,
  SpreadsheetInfo
} from './services/googleSheets';
import {
  INITIAL_DAILY_TASKS,
  ALL_RECITERS_DIRECTORY,
  BRAND_ASSETS,
  DEFAULT_IBADAH_DIRECTIVES,
  DEFAULT_HALAQAH_ROSTER,
  DEFAULT_ATTENDANCE_SESSIONS
} from './data/mockData';
import {
  TabType,
  DailyTask,
  DailyTaskCompletionRecord,
  ActiveUser,
  IbadahDirective,
  StudentTaskSubmission,
  HalaqahAttendanceSession,
  TilawahTierId
} from './types';
import { SplashScreen } from './components/SplashScreen';
import { AuthScreen } from './components/AuthScreen';
import { Header } from './components/Header';
import { WorshipScreen } from './components/WorshipScreen';
import { RecitationScreen } from './components/RecitationScreen';
import { LeaderboardScreen } from './components/LeaderboardScreen';
import AdminScreen from './components/AdminScreen';
import { HalaqahStudentsScreen } from './components/HalaqahStudentsScreen';
import { HQAdminScreen, DEFAULT_BASE_HALAQAHS } from './components/HQAdminScreen';
import { BottomNav } from './components/BottomNav';
import { NotificationsModal } from './components/NotificationsModal';
import { AuthModal } from './components/AuthModal';
import { GoogleSheetsModal } from './components/GoogleSheetsModal';
import { ImportedReciterRecord, downloadPerColumnCSV } from './services/csvExport';
import { DeptHXPasscodeModal } from './components/DeptHXPasscodeModal';
import {
  StandardAmalanHX,
  getStoredStandardAmalan,
  applyCloudStandardAmalan,
  serializeStandardAmalanForFirestore,
  getStoredHaidAmalan,
  applyCloudHaidAmalan,
  serializeHaidAmalanForFirestore,
  findConflictingStandardAmalan,
  isFiveDailyFardhuPrayer,
  isTilawahAmalan,
  sanitizeTilawahTiers,
  DEFAULT_HAID_AMALAN_HX,
  evaluateHaidTaskTimeLock,
  evaluatePostHaidTaskLock,
  getCurrentPrayerPeriod,
  resolveSharedTaskCompletion
} from './services/amalanPaten';
import {
  recordDailyActivityStreak,
  evaluateStreakOnLoad,
  getLocalDateString,
  isCompletionValidForDate
} from './services/streakService';
import {
  ensureUserYearlyScoreCycle,
  applyXpDeltaToUser,
  mergeUserScoreFields,
  getCurrentCalendarYear,
  getCurrentYearMonthKey,
  getUserCurrentYearXp,
  getYearlyResetNoticeInfo
} from './services/scorePeriodService';
import {
  computeMonthlyAmalanCountsFromDailyLogs,
  mergeMonthlyAmalanCounts,
  getExportAmalanColumns,
  getUserAmalanCountsForPeriod
} from './services/amalanExportService';
import { pushNotification } from './services/notificationService';
import { BadgeUnlockedModal } from './components/BadgeUnlockedModal';
import {
  AchievementBadge,
  YearEndAwardsStore,
  YearEndAwardWinner,
  DEFAULT_ACHIEVEMENT_BADGES,
  syncUserBadges,
  getStoredBadges,
  saveStoredBadges,
  getLatestYearEndAward,
  getYearEndPopupKey,
  computeYearEndTop3Winners,
  getUnseenUnlockedBadges,
  getLocalSeenBadgeIds,
  saveLocalSeenBadgeIds
} from './services/badgeService';

export default function App() {
  // Splash & Authentication Lifecycle State
  const [isSplashVisible, setIsSplashVisible] = useState<boolean>(true);
  const [isLoggedIn, setIsLoggedIn] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('noorworship_is_logged_in_prod_v1');
      return saved === 'true';
    } catch {
      return false;
    }
  });

  // Official Bootstrap Account for Departemen HX (Human Experience) (No dummy employees)
  const DEFAULT_USERS: ActiveUser[] = [
    {
      id: 'user-dept-hx',
      name: 'Departemen HX (Human Experience)',
      halaqah: 'Dept HX Pusat',
      halaqahCode: 'HX-HQ-01',
      passcode: 'hx2026',
      avatar: BRAND_ASSETS.currentUserAvatar,
      role: 'dept-hx',
      totalXp: 0,
      streakDays: 0,
      supervisor: 'Departemen HX (Human Experience)',
      assignedHalaqahBy: 'Dept HX',
      hxAssignmentId: 'HX-2026-HQ',
      hxStatus: 'Resmi Dept HX'
    }
  ];

  const normalizeDeptHXUser = (u: ActiveUser): ActiveUser => {
    if (!u) return u;
    const isDeptHXAccount =
      u.id === 'user-dept-hx' ||
      u.role === 'dept-hx' ||
      u.role === 'hq-admin' ||
      (u.name && u.name.toLowerCase().includes('direktorat dept hx'));
    const hasLegacySup =
      u.supervisor && u.supervisor.toLowerCase().includes('direktorat dept hx');
    const hasLegacyInitialBonus =
      (!u.activeDates || u.activeDates.length === 0) &&
      !u.lastActiveDate &&
      ((u.totalXp === 150 && u.streakDays === 1) || (u.totalXp === 50 && u.streakDays === 1));
    if (!isDeptHXAccount && !hasLegacySup && !hasLegacyInitialBonus) return u;
    return {
      ...u,
      name: isDeptHXAccount ? 'Departemen HX (Human Experience)' : u.name,
      supervisor:
        isDeptHXAccount || hasLegacySup
          ? 'Departemen HX (Human Experience)'
          : u.supervisor,
      ...(hasLegacyInitialBonus ? { totalXp: 0, lifetimeXp: 0, streakDays: 0 } : {})
    };
  };

  const normalizePersonKey = (name?: string, role?: string): string => {
    const raw = (name || '').trim().replace(/\s+/g, ' ').toLowerCase();
    if (!raw) return '';
    if (role === 'admin') {
      const stripped = raw.replace(/^(ustadz\/ah|ustadzah|ustadz|ust\.?)\s+/i, '').trim();
      return `admin:${stripped || raw}`;
    }
    return `${role || 'member'}:${raw}`;
  };

  const mergeDailyCompletions = (
    a?: Record<string, Record<string, DailyTaskCompletionRecord>>,
    b?: Record<string, Record<string, DailyTaskCompletionRecord>>
  ): Record<string, Record<string, DailyTaskCompletionRecord>> | undefined => {
    if (!a && !b) return undefined;
    const allDates = Array.from(new Set([...Object.keys(a || {}), ...Object.keys(b || {})])).sort();
    // Retain up to the latest 35 days so 30-day monthly charts remain complete without bloating Firestore
    const recentDates = allDates.slice(-35);
    const merged: Record<string, Record<string, DailyTaskCompletionRecord>> = {};

    recentDates.forEach((dateKey) => {
      const mapA = a?.[dateKey] || {};
      const mapB = b?.[dateKey] || {};
      const taskKeys = new Set([...Object.keys(mapA), ...Object.keys(mapB)]);
      const dayMerged: Record<string, DailyTaskCompletionRecord> = {};
      taskKeys.forEach((taskId) => {
        const compA = isCompletionValidForDate(mapA[taskId], dateKey) ? mapA[taskId] : undefined;
        const compB = isCompletionValidForDate(mapB[taskId], dateKey) ? mapB[taskId] : undefined;
        if (compA && compB) {
          dayMerged[taskId] = {
            ...compA,
            ...compB,
            completed: true,
            xp: compB.xp !== undefined ? compB.xp : compA.xp,
            note: compB.note || compA.note,
            completedAt: compB.completedAt || compA.completedAt
          };
        } else if (compB) {
          dayMerged[taskId] = compB;
        } else if (compA) {
          dayMerged[taskId] = compA;
        }
      });
      if (Object.keys(dayMerged).length > 0) {
        merged[dateKey] = dayMerged;
      }
    });

    return Object.keys(merged).length > 0 ? merged : undefined;
  };

  const mergeTwoUserRecords = (
    primary: ActiveUser,
    secondary: ActiveUser,
    preferPrimaryXp = false
  ): ActiveUser => {
    const mergedCompletions = mergeDailyCompletions(
      secondary.dailyCompletions,
      primary.dailyCompletions
    );
    const mergedMonthlyAmalanCounts = mergeMonthlyAmalanCounts(
      mergeMonthlyAmalanCounts(
        secondary.monthlyAmalanCounts,
        primary.monthlyAmalanCounts
      ),
      mergeMonthlyAmalanCounts(
        computeMonthlyAmalanCountsFromDailyLogs(secondary.dailyCompletions),
        computeMonthlyAmalanCountsFromDailyLogs(primary.dailyCompletions)
      )
    );
    const mergedActiveDates = Array.from(
      new Set([...(secondary.activeDates || []), ...(primary.activeDates || [])])
    ).sort();
    const mergedScores = mergeUserScoreFields(primary, secondary, preferPrimaryXp);
    const primaryReset = primary.streakResetDate || '';
    const secondaryReset = secondary.streakResetDate || '';
    const resolvedResetDate =
      primaryReset >= secondaryReset
        ? primary.streakResetDate || secondary.streakResetDate
        : secondary.streakResetDate || primary.streakResetDate;
    const primaryLast = primary.lastActiveDate || '';
    const secondaryLast = secondary.lastActiveDate || '';

    let resolvedInitialStreak: number;
    if (primaryReset !== secondaryReset) {
      resolvedInitialStreak =
        primaryReset > secondaryReset ? (primary.streakDays || 0) : (secondary.streakDays || 0);
    } else if (primaryLast !== secondaryLast) {
      resolvedInitialStreak =
        primaryLast > secondaryLast ? (primary.streakDays || 0) : (secondary.streakDays || 0);
    } else {
      resolvedInitialStreak = preferPrimaryXp
        ? typeof primary.streakDays === 'number'
          ? primary.streakDays
          : secondary.streakDays || 0
        : Math.max(primary.streakDays || 0, secondary.streakDays || 0);
    }

    const resolvedDecrementAt =
      (primary.lastScoreDecrementAt || '') >= (secondary.lastScoreDecrementAt || '')
        ? primary.lastScoreDecrementAt || secondary.lastScoreDecrementAt
        : secondary.lastScoreDecrementAt || primary.lastScoreDecrementAt;

    const mergedUnlockedBadges = {
      ...(secondary.unlockedBadges || {}),
      ...(primary.unlockedBadges || {})
    };
    const mergedUnlockedBadgeXp = {
      ...(secondary.unlockedBadgeXp || {}),
      ...(primary.unlockedBadgeXp || {})
    };
    const mergedSeenBadgePopups = Array.from(
      new Set([
        ...(Array.isArray(secondary.seenBadgePopups) ? secondary.seenBadgePopups : []),
        ...(Array.isArray(primary.seenBadgePopups) ? primary.seenBadgePopups : [])
      ])
    );

    const candidateMerged: ActiveUser = {
      ...secondary,
      ...primary,
      totalXp: mergedScores.totalXp,
      scoreYear: mergedScores.scoreYear,
      lifetimeXp: mergedScores.lifetimeXp,
      yearlyXpHistory: mergedScores.yearlyXpHistory,
      ...(mergedScores.monthlyXpHistory ? { monthlyXpHistory: mergedScores.monthlyXpHistory } : {}),
      ...(resolvedDecrementAt ? { lastScoreDecrementAt: resolvedDecrementAt } : {}),
      streakDays: resolvedInitialStreak,
      longestStreak: Math.max(primary.longestStreak || 0, secondary.longestStreak || 0),
      ...(resolvedResetDate ? { streakResetDate: resolvedResetDate } : {}),
      lastActiveDate:
        primaryLast >= secondaryLast
          ? primary.lastActiveDate || secondary.lastActiveDate
          : secondary.lastActiveDate || primary.lastActiveDate,
      ...(mergedActiveDates.length > 0 ? { activeDates: mergedActiveDates } : {}),
      ...(mergedCompletions ? { dailyCompletions: mergedCompletions } : {}),
      ...(mergedMonthlyAmalanCounts ? { monthlyAmalanCounts: mergedMonthlyAmalanCounts } : {}),
      ...(Object.keys(mergedUnlockedBadges).length > 0 ? { unlockedBadges: mergedUnlockedBadges } : {}),
      ...(Object.keys(mergedUnlockedBadgeXp).length > 0 ? { unlockedBadgeXp: mergedUnlockedBadgeXp } : {}),
      ...(mergedSeenBadgePopups.length > 0 ? { seenBadgePopups: mergedSeenBadgePopups } : {})
    };
    const isHxRole = candidateMerged.role === 'dept-hx' || candidateMerged.role === 'hq-admin';
    const evaluated = isHxRole ? null : evaluateStreakOnLoad(candidateMerged);
    const evaluatedStreak = evaluated ? evaluated.currentStreak : 0;
    const effectiveResetDate = evaluated?.streakResetDate || candidateMerged.streakResetDate;
    return {
      ...candidateMerged,
      streakDays: evaluatedStreak,
      ...(effectiveResetDate ? { streakResetDate: effectiveResetDate } : {}),
      longestStreak: isHxRole
        ? 0
        : Math.max(candidateMerged.longestStreak || 0, evaluatedStreak)
    };
  };

  const deduplicateActiveUsers = (
    users: ActiveUser[]
  ): { unique: ActiveUser[]; duplicateIds: string[] } => {
    const byKey = new Map<string, ActiveUser>();
    const duplicateIds: string[] = [];

    users.forEach((rawUser) => {
      const u = normalizeDeptHXUser(rawUser);
      if (!u || !u.id) return;
      const key =
        u.role === 'dept-hx' || u.role === 'hq-admin'
          ? 'dept-hx'
          : normalizePersonKey(u.name, u.role);
      if (!key) return;

      const existing = byKey.get(key);
      if (!existing) {
        byKey.set(key, u);
        return;
      }

      if (existing.id === u.id) {
        byKey.set(key, mergeTwoUserRecords(u, existing));
        return;
      }

      const existingHasActiveHalaqah =
        existing.halaqah &&
        existing.halaqah !== 'Tanpa Halaqah' &&
        existing.halaqah !== 'Belum Ada Halaqah';
      const candidateHasActiveHalaqah =
        u.halaqah &&
        u.halaqah !== 'Tanpa Halaqah' &&
        u.halaqah !== 'Belum Ada Halaqah';

      if (candidateHasActiveHalaqah && !existingHasActiveHalaqah) {
        duplicateIds.push(existing.id);
        byKey.set(key, mergeTwoUserRecords(u, existing));
      } else if (
        candidateHasActiveHalaqah === existingHasActiveHalaqah &&
        ((u.scoreYear || 0) > (existing.scoreYear || 0) ||
          ((u.scoreYear || 0) === (existing.scoreYear || 0) &&
            (u.totalXp || 0) > (existing.totalXp || 0)))
      ) {
        duplicateIds.push(existing.id);
        byKey.set(key, mergeTwoUserRecords(u, existing));
      } else {
        duplicateIds.push(u.id);
        byKey.set(key, mergeTwoUserRecords(existing, u));
      }
    });

    return { unique: Array.from(byKey.values()), duplicateIds };
  };

  const LEGACY_DEMO_USER_IDS = new Set([
    'user-zubair',
    'user-farhan',
    'user-tariq',
    'user-zayd',
    'user-bilal',
    'user-hamza',
    'user-luqman',
    'user-omar',
    'user-faris',
    'user-salman',
    'user-rayyan',
    'user-khalid'
  ]);

  const LEGACY_DEMO_SESSION_IDS = new Set(['att-session-1', 'att-session-2']);
  const LEGACY_DEMO_DIRECTIVE_IDS = new Set(['ibadah-1', 'ibadah-2', 'ibadah-3', 'ibadah-4']);

  // Helper to strip undefined fields so Firebase Firestore setDoc never rejects objects
  const sanitizeFirestoreData = <T,>(obj: T): T => JSON.parse(JSON.stringify(obj));

  const [registeredUsers, setRegisteredUsers] = useState<ActiveUser[]>(() => {
    try {
      const saved = localStorage.getItem('noorworship_registered_users_prod_v1');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const filtered = parsed
            .filter((u: ActiveUser) => !LEGACY_DEMO_USER_IDS.has(u.id))
            .map((u: ActiveUser) => ensureUserYearlyScoreCycle(normalizeDeptHXUser(u)).user);
          return deduplicateActiveUsers(filtered).unique;
        }
      }
    } catch (e) {
      console.warn('Could not load saved users from localStorage', e);
    }
    return DEFAULT_USERS;
  });

  const [activeUser, setActiveUser] = useState<ActiveUser>(() => {
    try {
      const saved = localStorage.getItem('noorworship_active_user_prod_v1');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && parsed.id && !LEGACY_DEMO_USER_IDS.has(parsed.id)) {
          return ensureUserYearlyScoreCycle(normalizeDeptHXUser(parsed)).user;
        }
      }
    } catch (e) {
      console.warn('Could not load active user from localStorage', e);
    }
    return DEFAULT_USERS[0];
  });

  const [currentTab, setCurrentTab] = useState<TabType>(() => {
    if (activeUser?.role === 'admin') return 'admin';
    if (activeUser?.role === 'dept-hx' || activeUser?.role === 'hq-admin') return 'dept-hx';
    return 'worship';
  });

  const [tasks, setTasks] = useState<DailyTask[]>(() => {
    try {
      const saved = localStorage.getItem('noorworship_saved_tasks_v4') || localStorage.getItem('noorworship_saved_tasks_v3');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed
            .filter(
              (t: DailyTask) =>
                t.id !== 'task-4' &&
                !t.title.toLowerCase().includes('shalat zhuhur di masjid')
            )
            .map((t: DailyTask) => ({ ...t, completed: false }));
        }
      }
    } catch (e) {
      console.warn(e);
    }
    return INITIAL_DAILY_TASKS.map((t) => ({ ...t, completed: false }));
  });

  useEffect(() => {
    try {
      localStorage.setItem('noorworship_saved_tasks_v4', JSON.stringify(tasks));
      localStorage.setItem('noorworship_saved_tasks_v3', JSON.stringify(tasks));
    } catch (e) {
      console.warn(e);
    }
  }, [tasks]);

  const [ibadahDirectives, setIbadahDirectives] = useState<IbadahDirective[]>([]);

  const syncedUserIdsRef = useRef<Set<string>>(new Set());

  // Real-time listener for Firestore users (with circuit-breaker & single-pass sync to prevent write storms)
  useEffect(() => {
    const unsub = onSnapshot(
      collection(db, 'users'),
      (snapshot) => {
        const firestoreUsers: ActiveUser[] = [];
        const firestoreIds = new Set<string>();
        snapshot.forEach((docSnap) => {
          if (LEGACY_DEMO_USER_IDS.has(docSnap.id)) {
            if (!isFirestoreQuotaExhausted() && !syncedUserIdsRef.current.has(`del:${docSnap.id}`)) {
              syncedUserIdsRef.current.add(`del:${docSnap.id}`);
              safeFirestoreWrite(() => deleteDoc(doc(db, 'users', docSnap.id)));
            }
            return;
          }
          firestoreIds.add(docSnap.id);
          syncedUserIdsRef.current.add(docSnap.id);
          firestoreUsers.push({ id: docSnap.id, ...docSnap.data() } as ActiveUser);
        });
        setHasLoadedCloudUsers(true);

        let deletedIdsSet = new Set<string>();
        try {
          const rawDel = localStorage.getItem('noorworship_deleted_student_ids_prod_v1');
          if (rawDel) {
            const parsedDel = JSON.parse(rawDel);
            if (Array.isArray(parsedDel)) deletedIdsSet = new Set(parsedDel);
          }
        } catch {}

        setRegisteredUsers((prev) => {
          const userMap = new Map<string, ActiveUser>();
          DEFAULT_USERS.forEach((u) => userMap.set(u.id, normalizeDeptHXUser(u)));
          prev
            .filter((u) => !LEGACY_DEMO_USER_IDS.has(u.id) && !deletedIdsSet.has(u.id))
            .forEach((u) => userMap.set(u.id, normalizeDeptHXUser(u)));
          const fsUserById = new Map<string, ActiveUser>();
          firestoreUsers
            .filter((u) => !deletedIdsSet.has(u.id))
            .forEach((rawFsUser) => {
              const fsUser = normalizeDeptHXUser(rawFsUser);
              fsUserById.set(fsUser.id, fsUser);
              const prevUser = userMap.get(fsUser.id);
              userMap.set(fsUser.id, prevUser ? mergeTwoUserRecords(fsUser, prevUser, true) : fsUser);
            });
          const { unique: rawUnique, duplicateIds } = deduplicateActiveUsers(Array.from(userMap.values()));
          const rolledIds = new Set<string>();
          const recoveredIds = new Set<string>();
          const unique = rawUnique.map((u) => {
            const cycle = ensureUserYearlyScoreCycle(u);
            if (cycle.didRollover) {
              rolledIds.add(cycle.user.id);
            }
            const cloudUser = fsUserById.get(cycle.user.id);
            if (
              cloudUser &&
              !cloudUser.lastScoreDecrementAt &&
              cycle.user.role === 'member' &&
              cycle.user.totalXp > (cloudUser.totalXp || 0)
            ) {
              recoveredIds.add(cycle.user.id);
            }
            return cycle.user;
          });

          if (!snapshot.metadata.hasPendingWrites && !isFirestoreQuotaExhausted()) {
            // Purge duplicate user IDs from Firestore at most once per ID
            duplicateIds.forEach((dupId) => {
              if (firestoreIds.has(dupId) && !syncedUserIdsRef.current.has(`del:${dupId}`)) {
                syncedUserIdsRef.current.add(`del:${dupId}`);
                safeFirestoreWrite(() => deleteDoc(doc(db, 'users', dupId)));
              }
            });

            // Persist yearly rollover archive or auto-recovered XP to Firestore at most once per key
            unique.forEach((u) => {
              const rolloverSyncKey = `rollover:${u.id}:${u.scoreYear}`;
              const recoverSyncKey = `recover:${u.id}:${u.totalXp}`;
              if (
                rolledIds.has(u.id) &&
                firestoreIds.has(u.id) &&
                !syncedUserIdsRef.current.has(rolloverSyncKey)
              ) {
                syncedUserIdsRef.current.add(rolloverSyncKey);
                safeFirestoreWrite(() =>
                  setDoc(
                    doc(db, 'users', u.id),
                    sanitizeFirestoreData({
                      totalXp: u.totalXp,
                      scoreYear: u.scoreYear,
                      lifetimeXp: u.lifetimeXp,
                      yearlyXpHistory: u.yearlyXpHistory
                    }),
                    { merge: true }
                  )
                );
              } else if (
                recoveredIds.has(u.id) &&
                firestoreIds.has(u.id) &&
                !syncedUserIdsRef.current.has(recoverSyncKey)
              ) {
                syncedUserIdsRef.current.add(recoverSyncKey);
                safeFirestoreWrite(() =>
                  setDoc(
                    doc(db, 'users', u.id),
                    sanitizeFirestoreData({
                      totalXp: u.totalXp,
                      scoreYear: u.scoreYear,
                      lifetimeXp: u.lifetimeXp,
                      yearlyXpHistory: u.yearlyXpHistory
                    }),
                    { merge: true }
                  )
                );
              }
            });

            // Auto-sync any local user not yet saved in Firestore at most once per ID
            unique.forEach((u) => {
              if (
                !firestoreIds.has(u.id) &&
                !syncedUserIdsRef.current.has(u.id) &&
                !LEGACY_DEMO_USER_IDS.has(u.id) &&
                !deletedIdsSet.has(u.id)
              ) {
                syncedUserIdsRef.current.add(u.id);
                safeFirestoreWrite(() =>
                  setDoc(doc(db, 'users', u.id), sanitizeFirestoreData(u), { merge: true })
                );
              }
            });
          }

          if (
            prev.length === unique.length &&
            JSON.stringify(prev) === JSON.stringify(unique)
          ) {
            return prev;
          }
          return unique;
        });
      },
      (err) => {
        checkAndMarkQuotaExhausted(err);
      }
    );
    return () => unsub();
  }, []);

  // Halaqah Attendance Sessions (Ustadz & Dept HX unified real-time sync)
  const [attendanceSessions, setAttendanceSessions] = useState<HalaqahAttendanceSession[]>(() => {
    try {
      const saved = localStorage.getItem('noorworship_attendance_sessions_prod_v1');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch (e) {
      console.warn('Failed loading attendance sessions from localStorage', e);
    }
    return DEFAULT_ATTENDANCE_SESSIONS;
  });

  // Listen to Firestore 'halaqahAttendanceSessions' collection in real-time
  useEffect(() => {
    const unsub = onSnapshot(
      collection(db, 'halaqahAttendanceSessions'),
      (snap) => {
        const sessions: HalaqahAttendanceSession[] = [];
        snap.forEach((d) => {
          if (LEGACY_DEMO_SESSION_IDS.has(d.id)) {
            deleteDoc(doc(db, 'halaqahAttendanceSessions', d.id)).catch(() => {});
            return;
          }
          sessions.push({ id: d.id, ...d.data() } as HalaqahAttendanceSession);
        });
        sessions.sort((a, b) => new Date(b.createdAt || b.date).getTime() - new Date(a.createdAt || a.date).getTime());
        setAttendanceSessions(sessions);
        try {
          localStorage.setItem('noorworship_attendance_sessions_prod_v1', JSON.stringify(sessions));
        } catch (e) {}
      },
      (err) => {
        console.warn('Firestore attendanceSessions snapshot listener error (fallback to local):', err);
      }
    );

    return () => unsub();
  }, []);

  const getAttendanceMemberXp = (m?: {
    status?: string;
    arrivalCategory?: string;
    xpAwarded?: number;
  }): number => {
    if (!m) return 0;
    if (typeof m.xpAwarded === 'number' && m.xpAwarded > 0) {
      return m.xpAwarded;
    }
    if (m.status === 'hadir') {
      if (m.arrivalCategory === 'pertengahan') return 13;
      if (m.arrivalCategory === 'akhir_waktu') return 11;
      return 15;
    }
    if (m.status === 'izin' || m.status === 'sakit') {
      return 5;
    }
    return 0;
  };

  const findMatchingAttendanceMember = (
    members: HalaqahAttendanceSession['members'] | undefined,
    user: ActiveUser
  ) => {
    if (!members || members.length === 0) return undefined;
    const userPersonKey = normalizePersonKey(user.name, 'member');
    return members.find(
      (m) =>
        m.userId === user.id ||
        (userPersonKey && normalizePersonKey(m.userName, 'member') === userPersonKey)
    );
  };

  const handleSaveAttendanceSession = async (session: HalaqahAttendanceSession) => {
    const previousSession = attendanceSessions.find((s) => s.id === session.id);

    // 1. Update state & localStorage immediately
    setAttendanceSessions((prev) => {
      const existingIdx = prev.findIndex((s) => s.id === session.id);
      let updated: HalaqahAttendanceSession[];
      if (existingIdx >= 0) {
        updated = [...prev];
        updated[existingIdx] = session;
      } else {
        updated = [session, ...prev];
      }
      try {
        localStorage.setItem('noorworship_attendance_sessions_prod_v1', JSON.stringify(updated));
      } catch (e) {}
      return updated;
    });

    // 2. Persist to Firestore
    try {
      const sanitizedSession = JSON.parse(JSON.stringify(session));
      await safeFirestoreWrite(
        () =>
          setDoc(
            doc(db, 'halaqahAttendanceSessions', session.id),
            {
              ...sanitizedSession,
              syncedWithHX: true,
              updatedAt: new Date().toISOString()
            },
            { merge: true }
          ),
        { force: true }
      );
    } catch (e) {
      console.error('Error saving attendance session to Firestore:', e);
    }

    // 3. Calculate XP delta per member (handles both new session & editing an existing session)
    const sessionDateObj = session.date ? new Date(`${session.date}T12:00:00`) : new Date();
    const adjustmentStamp = new Date().toISOString();
    const computeAdjustedUsers = (usersList: ActiveUser[]) => {
      const updates: Array<{
        userId: string;
        deltaXp: number;
        updated: ActiveUser;
      }> = [];
      const updatedUsers = usersList.map((u) => {
        if (u.role !== 'member') return u;
        const oldMember = findMatchingAttendanceMember(previousSession?.members, u);
        const newMember = findMatchingAttendanceMember(session.members, u);
        const oldXp = getAttendanceMemberXp(oldMember);
        const newXpAward = getAttendanceMemberXp(newMember);
        const deltaXp = newXpAward - oldXp;

        if (deltaXp !== 0) {
          const applied = applyXpDeltaToUser(u, deltaXp, sessionDateObj);
          const updated: ActiveUser =
            deltaXp < 0 ? { ...applied, lastScoreDecrementAt: adjustmentStamp } : applied;
          updates.push({ userId: u.id, deltaXp, updated });
          return updated;
        }
        return u;
      });
      return { updatedUsers, updates };
    };

    const { updates: xpUpdatesToSync } = computeAdjustedUsers(registeredUsers);

    setRegisteredUsers((prev) => {
      const { updatedUsers } = computeAdjustedUsers(prev);
      try {
        localStorage.setItem('noorworship_registered_users_prod_v1', JSON.stringify(updatedUsers));
      } catch {}
      return updatedUsers;
    });

    for (const upd of xpUpdatesToSync) {
      let syncedPayload = upd.updated;
      try {
        const latestSnap = await getDoc(doc(db, 'users', upd.userId));
        if (latestSnap.exists()) {
          const freshCloudUser = { id: latestSnap.id, ...latestSnap.data() } as ActiveUser;
          const baseUser =
            (freshCloudUser.totalXp || 0) > (upd.updated.totalXp - upd.deltaXp)
              ? freshCloudUser
              : undefined;
          if (baseUser) {
            const appliedFresh = applyXpDeltaToUser(baseUser, upd.deltaXp, sessionDateObj);
            syncedPayload =
              upd.deltaXp < 0
                ? { ...appliedFresh, lastScoreDecrementAt: adjustmentStamp }
                : appliedFresh;
          }
        }
      } catch {}

      safeFirestoreWrite(
        () =>
          setDoc(
            doc(db, 'users', upd.userId),
            sanitizeFirestoreData({
              totalXp: syncedPayload.totalXp,
              scoreYear: syncedPayload.scoreYear,
              lifetimeXp: syncedPayload.lifetimeXp,
              yearlyXpHistory: syncedPayload.yearlyXpHistory,
              monthlyXpHistory: syncedPayload.monthlyXpHistory,
              ...(syncedPayload.lastScoreDecrementAt
                ? { lastScoreDecrementAt: syncedPayload.lastScoreDecrementAt }
                : {})
            }),
            { merge: true }
          ),
        { force: true }
      );
      if (activeUser?.id === upd.userId) {
        setTotalXp(syncedPayload.totalXp);
        setActiveUser((curr) => (curr.id === upd.userId ? syncedPayload : curr));
      }
    }

    showToast(`Presensi ${session.halaqahName} berhasil disimpan & disinkronkan ke Dept HX!`);
  };

  const handleDeleteAttendanceSession = async (sessionId: string) => {
    const targetSession = attendanceSessions.find((s) => s.id === sessionId);

    // 1. Update attendanceSessions state & localStorage
    setAttendanceSessions((prev) => {
      const updated = prev.filter((s) => s.id !== sessionId);
      try {
        localStorage.setItem('noorworship_attendance_sessions_prod_v1', JSON.stringify(updated));
      } catch (e) {}
      return updated;
    });

    // 2. Deduct XP from members who earned XP in the deleted session
    const hadirCountInSession =
      targetSession?.members?.filter((m) => getAttendanceMemberXp(m) > 0).length || 0;
    let deductedCount = 0;

    if (targetSession && targetSession.members && targetSession.members.length > 0) {
      const sessionDateObj = targetSession.date
        ? new Date(`${targetSession.date}T12:00:00`)
        : new Date();
      const adjustmentStamp = new Date().toISOString();
      const computeDeductedUsers = (usersList: ActiveUser[]) => {
        const deductions: Array<{ userId: string; xpToDeduct: number; updated: ActiveUser }> = [];
        const updatedUsers = usersList.map((u) => {
          if (u.role !== 'member') return u;
          const matchedMember = findMatchingAttendanceMember(targetSession.members, u);
          const xpToDeduct = getAttendanceMemberXp(matchedMember);

          if (xpToDeduct > 0) {
            const applied = applyXpDeltaToUser(u, -xpToDeduct, sessionDateObj);
            const updated: ActiveUser = { ...applied, lastScoreDecrementAt: adjustmentStamp };
            deductions.push({ userId: u.id, xpToDeduct, updated });
            return updated;
          }
          return u;
        });
        return { updatedUsers, deductions };
      };

      const { deductions: deductedUpdates } = computeDeductedUsers(registeredUsers);
      deductedCount = deductedUpdates.length;

      setRegisteredUsers((prev) => {
        const { updatedUsers } = computeDeductedUsers(prev);
        try {
          localStorage.setItem('noorworship_registered_users_prod_v1', JSON.stringify(updatedUsers));
        } catch {}
        return updatedUsers;
      });

      for (const upd of deductedUpdates) {
        let syncedPayload = upd.updated;
        try {
          const latestSnap = await getDoc(doc(db, 'users', upd.userId));
          if (latestSnap.exists()) {
            const freshCloudUser = { id: latestSnap.id, ...latestSnap.data() } as ActiveUser;
            const appliedFresh = applyXpDeltaToUser(freshCloudUser, -upd.xpToDeduct, sessionDateObj);
            syncedPayload = { ...appliedFresh, lastScoreDecrementAt: adjustmentStamp };
          }
        } catch {}

        safeFirestoreWrite(
          () =>
            setDoc(
              doc(db, 'users', upd.userId),
              sanitizeFirestoreData({
                totalXp: syncedPayload.totalXp,
                scoreYear: syncedPayload.scoreYear,
                lifetimeXp: syncedPayload.lifetimeXp,
                yearlyXpHistory: syncedPayload.yearlyXpHistory,
                monthlyXpHistory: syncedPayload.monthlyXpHistory,
                lastScoreDecrementAt: adjustmentStamp
              }),
              { merge: true }
            ),
          { force: true }
        );
        if (activeUser?.id === upd.userId) {
          setTotalXp(syncedPayload.totalXp);
          setActiveUser((curr) => (curr.id === upd.userId ? syncedPayload : curr));
        }
      }
    }

    // 3. Delete session document from Firestore
    try {
      await safeFirestoreWrite(
        () => deleteDoc(doc(db, 'halaqahAttendanceSessions', sessionId)),
        { force: true }
      );
      const countToDisplay = deductedCount || hadirCountInSession;
      showToast(
        countToDisplay > 0
          ? `Sesi presensi dihapus & poin XP presensi dari ${countToDisplay} anggota telah dikurangi.`
          : 'Sesi presensi berhasil dihapus.'
      );
    } catch (e) {
      console.error('Error deleting attendance session:', e);
      showToast('Gagal menghapus sesi presensi dari database.');
    }
  };

  // Real-time listener for Firestore directives
  useEffect(() => {
    const unsub = onSnapshot(collection(db, 'ibadahDirectives'), (snapshot) => {
      const directives: IbadahDirective[] = [];
      snapshot.forEach((docSnap) => {
        if (LEGACY_DEMO_DIRECTIVE_IDS.has(docSnap.id)) {
          deleteDoc(doc(db, 'ibadahDirectives', docSnap.id)).catch(() => {});
          return;
        }
        directives.push({ id: docSnap.id, ...docSnap.data() } as IbadahDirective);
      });
      setIbadahDirectives(directives);
    });
    return () => unsub();
  }, []);

  const [directiveClockMs, setDirectiveClockMs] = useState<number>(() => Date.now());
  const processedExpirationKeysRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const interval = setInterval(() => {
      setDirectiveClockMs(Date.now());
    }, 60 * 1000);
    return () => clearInterval(interval);
  }, []);

  // Automatically delete expired non-recurring Yaumiyah (1d) / Usbu'iyah (7d) directives,
  // or roll forward recurring directives to their next period in Firestore.
  useEffect(() => {
    if (ibadahDirectives.length === 0) return;

    ibadahDirectives.forEach(async (d) => {
      const isAlreadyExpiredOrFinished =
        d.isRecurring !== true &&
        (d.autoDeactivated === true ||
          d.status === 'Selesai' ||
          isDirectiveExpired(d, directiveClockMs));
      const isRecurringReadyToRoll =
        d.isRecurring === true && d.status === 'Aktif' && isDirectiveExpired(d, directiveClockMs);

      if (!isAlreadyExpiredOrFinished && !isRecurringReadyToRoll) return;

      const expiryKey = `${d.id}_${d.expiresAt || d.createdAt || ''}_${d.status}`;
      if (processedExpirationKeysRef.current.has(expiryKey)) return;
      processedExpirationKeysRef.current.add(expiryKey);

      try {
        if (d.isRecurring === true) {
          const durationMs = getDirectiveDurationMs(d);
          let nextExpMs = (getDirectiveExpiresAtMs(d) || directiveClockMs) + durationMs;
          while (nextExpMs <= directiveClockMs) {
            nextExpMs += durationMs;
          }

          await updateDoc(doc(db, 'ibadahDirectives', d.id), {
            expiresAt: new Date(nextExpMs).toISOString(),
            compliancePercent: 0,
            lastResetAt: new Date(directiveClockMs).toISOString()
          });

          const subSnap = await getDocs(collection(db, `ibadahDirectives/${d.id}/submissions`));
          for (const subDoc of subSnap.docs) {
            await updateDoc(subDoc.ref, {
              isCompleted: false,
              completedAt: '',
              notes: 'Periode baru dimulai otomatis'
            });
          }
        } else {
          // Non-recurring task has passed its validity period: remove from local state & delete from Firestore
          setIbadahDirectives((prev) => prev.filter((item) => item.id !== d.id));
          try {
            const subSnap = await getDocs(collection(db, `ibadahDirectives/${d.id}/submissions`));
            for (const subDoc of subSnap.docs) {
              await deleteDoc(subDoc.ref);
            }
          } catch {}
          await deleteDoc(doc(db, 'ibadahDirectives', d.id));
        }
      } catch (e) {
        console.error('Error processing directive expiration:', e);
        processedExpirationKeysRef.current.delete(expiryKey);
      }
    });
  }, [ibadahDirectives, directiveClockMs]);

  // Listen for submissions for each directive to maintain compliance stats
  useEffect(() => {
    if (ibadahDirectives.length === 0) return;

    const unsubs = ibadahDirectives.map(directive => {
      return onSnapshot(collection(db, `ibadahDirectives/${directive.id}/submissions`), (subSnap) => {
        const submissions: StudentTaskSubmission[] = [];
        subSnap.forEach(d => {
          submissions.push(d.data() as StudentTaskSubmission);
        });

        setIbadahDirectives((prev) => {
          const completedCount = submissions.filter((s) => s.isCompleted).length;
          const compliancePercent = Math.round((completedCount / (submissions.length || 1)) * 100);
          const nextSubJson = JSON.stringify(submissions);
          let changed = false;
          const next = prev.map((d) => {
            if (d.id === directive.id) {
              if (
                d.compliancePercent === compliancePercent &&
                JSON.stringify(d.submissions || []) === nextSubJson
              ) {
                return d;
              }
              changed = true;
              return { ...d, submissions, compliancePercent };
            }
            return d;
          });
          return changed ? next : prev;
        });
      });
    });

    return () => unsubs.forEach(u => u());
  }, [ibadahDirectives.map(d => d.id).join(',')]);

  // Helper to resolve merged completions for today (local calendar day only) across Firestore & localStorage
  const getEffectiveTodayCompletions = React.useCallback(
    (
      user?: ActiveUser,
      allUsers?: ActiveUser[],
      targetLocalTodayStr?: string
    ): Record<string, DailyTaskCompletionRecord> => {
      if (!user) return {};
      const localTodayStr = targetLocalTodayStr || getLocalDateString();
      const personKey = normalizePersonKey(user.name, user.role);

      const matchedInRegistry = (allUsers || []).find(
        (u) =>
          u.id === user.id ||
          (personKey && normalizePersonKey(u.name, u.role) === personKey)
      );

      const combined: Record<string, DailyTaskCompletionRecord> = {};
      const mergeIntoCombined = (map?: Record<string, DailyTaskCompletionRecord>) => {
        if (!map || typeof map !== 'object') return;
        Object.entries(map).forEach(([taskId, comp]) => {
          if (!isCompletionValidForDate(comp, localTodayStr)) return;
          const prev = combined[taskId];
          if (prev) {
            combined[taskId] = {
              ...prev,
              ...comp,
              completed: true,
              xp: comp.xp !== undefined ? comp.xp : prev.xp,
              note: comp.note || prev.note,
              completedAt: comp.completedAt || prev.completedAt
            };
          } else {
            combined[taskId] = comp;
          }
        });
      };

      // 1. Read from localStorage for localTodayStr only (never UTC date, which lags by 7h in WIB)
      const storageKeys = Array.from(
        new Set([
          `noorworship_completions_${user.id}_${localTodayStr}`,
          ...(matchedInRegistry
            ? [`noorworship_completions_${matchedInRegistry.id}_${localTodayStr}`]
            : []),
          ...(personKey ? [`noorworship_completions_${personKey}_${localTodayStr}`] : [])
        ])
      );

      storageKeys.forEach((key) => {
        try {
          const raw = localStorage.getItem(key);
          if (raw) {
            mergeIntoCombined(JSON.parse(raw));
          }
        } catch {}
      });

      // 2. Read from Firestore-synced user.dailyCompletions & matchedInRegistry.dailyCompletions for localTodayStr only
      mergeIntoCombined(user.dailyCompletions?.[localTodayStr]);
      mergeIntoCombined(matchedInRegistry?.dailyCompletions?.[localTodayStr]);

      return combined;
    },
    []
  );

  const backfilledCloudCompletionSignatureRef = useRef<string>('');
  const currentLocalTodayStr = getLocalDateString(new Date(directiveClockMs));

  // Keep activeUser and localStorage completions synchronized in real-time when Firestore users update or day rolls over
  useEffect(() => {
    if (!activeUser?.id) return;
    const personKey = normalizePersonKey(activeUser.name, activeUser.role);
    const matched = registeredUsers.find(
      (u) =>
        u.id === activeUser.id ||
        (personKey && normalizePersonKey(u.name, u.role) === personKey)
    );

    const localTodayStr = currentLocalTodayStr;
    const effectiveCompletions = getEffectiveTodayCompletions(
      activeUser,
      registeredUsers,
      localTodayStr
    );
    const hasEffectiveCompletions = Object.keys(effectiveCompletions).length > 0;

    try {
      const storageKeysToSync = Array.from(
        new Set([
          `noorworship_completions_${activeUser.id}_${localTodayStr}`,
          ...(matched ? [`noorworship_completions_${matched.id}_${localTodayStr}`] : []),
          ...(personKey ? [`noorworship_completions_${personKey}_${localTodayStr}`] : [])
        ])
      );
      if (hasEffectiveCompletions) {
        const serialized = JSON.stringify(effectiveCompletions);
        storageKeysToSync.forEach((k) => localStorage.setItem(k, serialized));
      } else {
        storageKeysToSync.forEach((k) => localStorage.removeItem(k));
      }
    } catch {}

    if (!matched) return;

    const mergedUser = mergeTwoUserRecords(matched, activeUser, true);
    const nextDailyCompletions = mergeDailyCompletions(
      mergedUser.dailyCompletions,
      hasEffectiveCompletions ? { [localTodayStr]: effectiveCompletions } : undefined
    );
    const nextMonthlyAmalanCounts = mergeMonthlyAmalanCounts(
      mergedUser.monthlyAmalanCounts,
      computeMonthlyAmalanCountsFromDailyLogs(nextDailyCompletions)
    );

    // Sync to Firestore if cloud record either lacks today's valid completions OR has stale/contaminated entries or outdated streak
    if (matched.role === 'member') {
      const cloudTodayRaw = matched.dailyCompletions?.[localTodayStr] || {};
      const cleanTodayMap = nextDailyCompletions?.[localTodayStr] || {};
      const cloudNeedsSync =
        JSON.stringify(cloudTodayRaw) !== JSON.stringify(cleanTodayMap) ||
        JSON.stringify(matched.monthlyAmalanCounts || {}) !== JSON.stringify(nextMonthlyAmalanCounts || {}) ||
        mergedUser.streakDays !== matched.streakDays ||
        (mergedUser.streakResetDate || '') !== (matched.streakResetDate || '') ||
        mergedUser.scoreYear !== matched.scoreYear ||
        mergedUser.totalXp !== matched.totalXp ||
        mergedUser.lifetimeXp !== matched.lifetimeXp;
      const sig = `${matched.id}:${localTodayStr}:${mergedUser.scoreYear}:${mergedUser.totalXp}:${mergedUser.streakDays}:${mergedUser.streakResetDate || ''}:${JSON.stringify(cleanTodayMap)}`;
      if (cloudNeedsSync && backfilledCloudCompletionSignatureRef.current !== sig) {
        backfilledCloudCompletionSignatureRef.current = sig;
        safeFirestoreWrite(
          () =>
            updateDoc(
              doc(db, 'users', matched.id),
              sanitizeFirestoreData({
                dailyCompletions: nextDailyCompletions || {},
                ...(nextMonthlyAmalanCounts ? { monthlyAmalanCounts: nextMonthlyAmalanCounts } : {}),
                ...(mergedUser.unlockedBadges ? { unlockedBadges: mergedUser.unlockedBadges } : {}),
                ...(mergedUser.unlockedBadgeXp ? { unlockedBadgeXp: mergedUser.unlockedBadgeXp } : {}),
                totalXp: mergedUser.totalXp,
                scoreYear: mergedUser.scoreYear,
                lifetimeXp: mergedUser.lifetimeXp,
                yearlyXpHistory: mergedUser.yearlyXpHistory,
                monthlyXpHistory: mergedUser.monthlyXpHistory,
                streakDays: mergedUser.streakDays,
                longestStreak: mergedUser.longestStreak,
                ...(mergedUser.streakResetDate ? { streakResetDate: mergedUser.streakResetDate } : {}),
                lastActiveDate: mergedUser.lastActiveDate,
                activeDates: mergedUser.activeDates
              })
            ).catch(() =>
              setDoc(
                doc(db, 'users', matched.id),
                sanitizeFirestoreData({
                  dailyCompletions: nextDailyCompletions || {},
                  ...(nextMonthlyAmalanCounts ? { monthlyAmalanCounts: nextMonthlyAmalanCounts } : {}),
                  ...(mergedUser.unlockedBadges ? { unlockedBadges: mergedUser.unlockedBadges } : {}),
                  ...(mergedUser.unlockedBadgeXp ? { unlockedBadgeXp: mergedUser.unlockedBadgeXp } : {}),
                  totalXp: mergedUser.totalXp,
                  scoreYear: mergedUser.scoreYear,
                  lifetimeXp: mergedUser.lifetimeXp,
                  yearlyXpHistory: mergedUser.yearlyXpHistory,
                  monthlyXpHistory: mergedUser.monthlyXpHistory,
                  streakDays: mergedUser.streakDays,
                  longestStreak: mergedUser.longestStreak,
                  ...(mergedUser.streakResetDate ? { streakResetDate: mergedUser.streakResetDate } : {}),
                  lastActiveDate: mergedUser.lastActiveDate,
                  activeDates: mergedUser.activeDates
                }),
                { merge: true }
              )
            ),
          { force: true }
        );
      }
    }

    const syncedCandidate: ActiveUser = ensureUserYearlyScoreCycle(
      {
        ...mergedUser,
        ...(nextDailyCompletions ? { dailyCompletions: nextDailyCompletions } : {}),
        ...(nextMonthlyAmalanCounts ? { monthlyAmalanCounts: nextMonthlyAmalanCounts } : {})
      },
      new Date(directiveClockMs)
    ).user;
    const prevCompJson = JSON.stringify(activeUser.dailyCompletions || {});
    const nextCompJson = JSON.stringify(syncedCandidate.dailyCompletions || {});
    if (
      syncedCandidate.id !== activeUser.id ||
      syncedCandidate.totalXp !== activeUser.totalXp ||
      syncedCandidate.scoreYear !== activeUser.scoreYear ||
      syncedCandidate.lifetimeXp !== activeUser.lifetimeXp ||
      syncedCandidate.streakDays !== activeUser.streakDays ||
      (syncedCandidate.streakResetDate || '') !== (activeUser.streakResetDate || '') ||
      syncedCandidate.halaqah !== activeUser.halaqah ||
      prevCompJson !== nextCompJson
    ) {
      setActiveUser(syncedCandidate);
      if (syncedCandidate.totalXp !== totalXp) setTotalXp(syncedCandidate.totalXp);
      if (syncedCandidate.streakDays !== streakDays) setStreakDays(syncedCandidate.streakDays);
    }
  }, [
    registeredUsers,
    activeUser?.id,
    activeUser?.name,
    currentLocalTodayStr,
    getEffectiveTodayCompletions
  ]);

  const [standardAmalanItems, setStandardAmalanItems] = useState<StandardAmalanHX[]>(() =>
    getStoredStandardAmalan()
  );
  const [haidAmalanItems, setHaidAmalanItems] = useState<StandardAmalanHX[]>(() =>
    getStoredHaidAmalan()
  );
  // Real-time sync for Amalan Pasti & Amalan Haid Dept HX across localStorage events and Firestore
  useEffect(() => {
    const updateIfDifferent = (next: StandardAmalanHX[]) => {
      setStandardAmalanItems((prev) =>
        JSON.stringify(prev) === JSON.stringify(next) ? prev : next
      );
    };
    const updateHaidIfDifferent = (next: StandardAmalanHX[]) => {
      setHaidAmalanItems((prev) =>
        JSON.stringify(prev) === JSON.stringify(next) ? prev : next
      );
    };

    const handleLocalStandardAmalanUpdate = () => {
      updateIfDifferent(getStoredStandardAmalan());
    };
    const handleLocalHaidAmalanUpdate = () => {
      updateHaidIfDifferent(getStoredHaidAmalan());
    };
    const handleStorageUpdate = () => {
      updateIfDifferent(getStoredStandardAmalan());
      updateHaidIfDifferent(getStoredHaidAmalan());
    };

    window.addEventListener('noorworship_standard_amalan_updated', handleLocalStandardAmalanUpdate);
    window.addEventListener('noorworship_haid_amalan_updated', handleLocalHaidAmalanUpdate);
    window.addEventListener('storage', handleStorageUpdate);

    const unsubFirestorePaten = onSnapshot(
      doc(db, 'systemSettings', 'standardAmalanHX'),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data();
          if (Array.isArray(data?.items) && data.items.length > 0) {
            const rawHasTilawah = data.items.some((item: any) => isTilawahAmalan(item));
            const synced = applyCloudStandardAmalan(data.items as StandardAmalanHX[]);
            updateIfDifferent(synced);
            if (!rawHasTilawah) {
              safeFirestoreWrite(
                () =>
                  setDoc(
                    doc(db, 'systemSettings', 'standardAmalanHX'),
                    {
                      items: serializeStandardAmalanForFirestore(synced),
                      updatedAt: new Date().toISOString()
                    },
                    { merge: true }
                  ),
                { force: true }
              );
            }
          }
        } else {
          const currentLocal = getStoredStandardAmalan();
          safeFirestoreWrite(() =>
            setDoc(
              doc(db, 'systemSettings', 'standardAmalanHX'),
              {
                items: serializeStandardAmalanForFirestore(currentLocal),
                updatedAt: new Date().toISOString()
              },
              { merge: true }
            )
          );
        }
      },
      () => {}
    );

    const unsubFirestoreHaid = onSnapshot(
      doc(db, 'systemSettings', 'haidAmalanHX'),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data();
          if (Array.isArray(data?.items) && data.items.length > 0) {
            const synced = applyCloudHaidAmalan(data.items as StandardAmalanHX[]);
            updateHaidIfDifferent(synced);
          }
        } else {
          const currentLocalHaid = getStoredHaidAmalan();
          safeFirestoreWrite(() =>
            setDoc(
              doc(db, 'systemSettings', 'haidAmalanHX'),
              {
                items: serializeHaidAmalanForFirestore(currentLocalHaid),
                updatedAt: new Date().toISOString()
              },
              { merge: true }
            )
          );
        }
      },
      () => {}
    );

    return () => {
      window.removeEventListener('noorworship_standard_amalan_updated', handleLocalStandardAmalanUpdate);
      window.removeEventListener('noorworship_haid_amalan_updated', handleLocalHaidAmalanUpdate);
      window.removeEventListener('storage', handleStorageUpdate);
      unsubFirestorePaten();
      unsubFirestoreHaid();
    };
  }, []);

  // Merge 11 Amalan Paten Dept HX + Ustadz directives (or Mutaba'ah Haid for female employees under Ustadzah)
  useEffect(() => {
    if (!activeUser) return;

    const todayStr = currentLocalTodayStr;
    const userCompletions = getEffectiveTodayCompletions(activeUser, registeredUsers, todayStr);
    const isFemaleUnderUstadzah = isMemberUnderUstadzah(activeUser, registeredUsers);
    const hasCompletedHaidToday =
      Object.keys(userCompletions).some(
        (k) => k.startsWith('haid-') && Boolean(userCompletions[k]?.completed)
      ) || activeUser.haidLockedForDate === todayStr;

    // If female employee (under Ustadzah) is currently in Haid mode, show Mutaba'ah Haid
    if (isFemaleUnderUstadzah && activeUser.isHaidMode) {
      const nowForHaid = new Date();
      const activeHaidItems = haidAmalanItems.filter((h) => h.isActive);
      const haidTasks: DailyTask[] = activeHaidItems.map((h) => {
        const taskId = h.id;
        const { comp, isCompleted, completedInOtherMode } = resolveSharedTaskCompletion(
          { id: taskId, title: h.title },
          userCompletions
        );
        const displayXp =
          isCompleted && comp?.xp !== undefined ? Number(comp.xp) : Number(h.baseXp);
        const haidLock = !isCompleted
          ? evaluateHaidTaskTimeLock(h, nowForHaid, undefined, activeUser.haidStartedAt)
          : { isLocked: false };

        const baseNote = (isCompleted && comp?.note) || h.note;
        const syncedNote =
          completedInOtherMode && baseNote && !baseNote.includes('Sinkron dari Amalan Umum')
            ? `${baseNote} • (Tersinkronisasi otomatis dari checklist Amalan Umum hari ini)`
            : baseNote;

        return {
          id: taskId,
          title: h.title,
          category: h.category,
          xp: displayXp,
          completed: isCompleted,
          isPatenHX: true,
          isHaidTask: true,
          prayerId: h.prayerId,
          hasJamaahOption: false,
          isFastingTask: false,
          timeWindowInfo: h.timeWindowDescription,
          note: syncedNote,
          ...(haidLock.isLocked
            ? {
                isLocked: true,
                lockReason: haidLock.lockReason
              }
            : {})
        };
      });

      setTasks((prev) => (JSON.stringify(prev) === JSON.stringify(haidTasks) ? prev : haidTasks));
      return;
    }

    const endedHaidToday =
      isFemaleUnderUstadzah && activeUser.haidEndedAfterDzuhurDate === todayStr;

    // 1. Amalan Paten Dept HX (Baku)
    const patenItems = standardAmalanItems.filter((p) => p.isActive);
    const patenTasks: DailyTask[] = patenItems.map((p) => {
      const taskId = `paten-${p.id}`;
      const { comp, isCompleted, completedInOtherMode } = resolveSharedTaskCompletion(
        { id: taskId, title: p.title },
        userCompletions
      );
      const isFardhu5 = isFiveDailyFardhuPrayer(p);
      const isTilawah = isTilawahAmalan(p);
      const tilawahTiers = isTilawah ? sanitizeTilawahTiers(p.tilawahTiers) : undefined;
      const currentFullXp =
        isFardhu5 && comp?.isJamaah
          ? Number(p.baseXp) + Number(p.jamaahBonusXp ?? 5)
          : Number(p.baseXp);
      const currentLateXp = Math.round(currentFullXp * 0.75 * 100) / 100;
      const displayXp = isCompleted
        ? isTilawah
          ? comp?.xp !== undefined
            ? Number(comp.xp)
            : Number(p.baseXp)
          : completedInOtherMode && comp?.xp !== undefined
          ? Number(comp.xp)
          : comp?.xp !== undefined &&
            (Math.abs(Number(comp.xp) - currentFullXp) < 0.05 ||
              Math.abs(Number(comp.xp) - currentLateXp) < 0.05)
          ? Number(comp.xp)
          : comp?.xp !== undefined && Number(comp.xp) % 1 !== 0
          ? currentLateXp
          : currentFullXp
        : p.baseXp;

      const postHaidLock =
        endedHaidToday && !isCompleted
          ? evaluatePostHaidTaskLock(p, activeUser.haidEndedAt)
          : { isLocked: false, lockReason: undefined };

      const baseNote = (isCompleted && comp?.note) || p.note;
      const syncedNote =
        completedInOtherMode && baseNote && !baseNote.includes('Sinkron dari Mutabaah Haid')
          ? `${baseNote} • (Tersinkronisasi otomatis dari checklist Mutabaah Haid hari ini)`
          : baseNote;

      return {
        id: taskId,
        title: p.title,
        category: p.category,
        xp: displayXp,
        jamaahBonusXp: p.jamaahBonusXp,
        completed: isCompleted,
        isPatenHX: true,
        prayerId: p.prayerId,
        hasJamaahOption: p.hasJamaahOption,
        isFastingTask: p.isFastingTask,
        isTilawahTask: isTilawah,
        tilawahTiers,
        ...(isCompleted && comp?.tilawahTierId ? { tilawahTierId: comp.tilawahTierId } : {}),
        ...(isCompleted && comp?.tilawahTierLabel ? { tilawahTierLabel: comp.tilawahTierLabel } : {}),
        timeWindowInfo: p.timeWindowDescription,
        note: syncedNote,
        ...(postHaidLock.isLocked
          ? {
              isLocked: true,
              lockReason: postHaidLock.lockReason
            }
          : {})
      };
    });

    // 2. Ustadz Directives for activeUser's halaqah (strictly scoped to activeUser.halaqah only)
    const activeUserCleanName = (activeUser.name || '').trim().toLowerCase();
    const ustadzTasks: DailyTask[] = ibadahDirectives
      .filter((d) => isDirectiveCurrentlyActive(d, directiveClockMs))
      .filter((d) => !findConflictingStandardAmalan(d.title, patenItems))
      .filter((d) => doesDirectiveBelongToHalaqah(d, activeUser.halaqah, registeredUsers))
      .map((d) => {
        const taskId = `task-directive-${d.id}`;
        const submission = d.submissions?.find(
          (s) =>
            s.studentId === activeUser.id ||
            (activeUserCleanName && (s.studentName || '').trim().toLowerCase() === activeUserCleanName)
        );
        const comp = userCompletions[taskId];
        const resetAfterMidnight = d.lastResetAt && Date.parse(d.lastResetAt) > new Date(todayStr).getTime();
        const isSubmissionCompletedToday =
          Boolean(submission?.isCompleted) && (submission as any)?.completedDate === todayStr;
        const isDone = Boolean(isSubmissionCompletedToday || (!resetAfterMidnight && comp?.completed));
        const validityDays = d.type === 'yaumiyah' ? 1 : 7;
        const postHaidLock =
          endedHaidToday && !isDone
            ? evaluatePostHaidTaskLock(
                { id: taskId, title: d.title, note: d.target },
                activeUser.haidEndedAt
              )
            : { isLocked: false, lockReason: undefined };

        const resolvedTargetHalaqah =
          resolveDirectiveHalaqah(d, registeredUsers) || activeUser.halaqah;

        return {
          id: taskId,
          directiveId: d.id,
          title: d.title,
          category: d.category,
          xp: isDone && comp?.xp !== undefined ? comp.xp : d.xp,
          completed: isDone,
          isAssigned: true,
          isRecitationTest: (d as any).isRecitationTest || false,
          isRecurring: d.isRecurring ?? false,
          type: d.type,
          validityDays: d.validityDays || validityDays,
          expiresAt: d.expiresAt || (getDirectiveExpiresAtMs(d) ? new Date(getDirectiveExpiresAtMs(d)!).toISOString() : undefined),
          note: (isDone && comp?.note) || d.target,
          targetHalaqah: resolvedTargetHalaqah,
          ...(postHaidLock.isLocked
            ? {
                isLocked: true,
                lockReason: postHaidLock.lockReason
              }
            : {})
        };
      });

    const nextTasks = [...patenTasks, ...ustadzTasks];
    setTasks((prev) => (JSON.stringify(prev) === JSON.stringify(nextTasks) ? prev : nextTasks));
  }, [
    standardAmalanItems,
    haidAmalanItems,
    ibadahDirectives,
    activeUser?.id,
    activeUser?.name,
    activeUser?.halaqah,
    activeUser?.supervisor,
    activeUser?.isHaidMode,
    activeUser?.haidStartedAt,
    activeUser?.haidEndedAt,
    activeUser?.haidLockedForDate,
    activeUser?.haidEndedAfterDzuhurDate,
    activeUser?.dailyCompletions,
    registeredUsers,
    directiveClockMs,
    currentLocalTodayStr,
    getEffectiveTodayCompletions
  ]);


  const [isNotificationsOpen, setIsNotificationsOpen] = useState<boolean>(false);
  const [unreadNotifCount, setUnreadNotifCount] = useState<number>(0);
  const [isAuthOpen, setIsAuthOpen] = useState<boolean>(false);
  const [isSheetsModalOpen, setIsSheetsModalOpen] = useState<boolean>(false);
  const [isDeptHXUnlocked, setIsDeptHXUnlocked] = useState<boolean>(() => {
    return activeUser?.role === 'dept-hx' || activeUser?.role === 'hq-admin';
  });
  const [isDeptHXPinModalOpen, setIsDeptHXPinModalOpen] = useState<boolean>(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const [totalXp, setTotalXp] = useState<number>(() => activeUser.totalXp);
  const [streakDays, setStreakDays] = useState<number>(() => activeUser.streakDays);
  const [currentRole, setCurrentRole] = useState<'member' | 'admin' | 'dept-hx' | 'hq-admin'>(
    () => activeUser.role
  );

  // Sync to localStorage
  useEffect(() => {
    try {
      localStorage.setItem('noorworship_registered_users_prod_v1', JSON.stringify(registeredUsers));
    } catch (e) {
      console.warn('Failed saving users to localStorage', e);
    }
  }, [registeredUsers]);

  useEffect(() => {
    try {
      localStorage.setItem('noorworship_active_user_prod_v1', JSON.stringify(activeUser));
    } catch (e) {
      console.warn('Failed saving active user to localStorage', e);
    }
  }, [activeUser]);

  // Evaluate & maintain annual score cycle (Jan 1 00:00 reset) & motivational year-end / new-year notifications
  const currentLocalYear = new Date(directiveClockMs).getFullYear();
  useEffect(() => {
    if (!activeUser?.id) return;
    const nowDate = new Date(directiveClockMs);
    const cycle = ensureUserYearlyScoreCycle(activeUser, nowDate);

    if (cycle.didRollover || cycle.user !== activeUser) {
      const rolledUser = cycle.user;
      if (
        cycle.didRollover ||
        rolledUser.totalXp !== activeUser.totalXp ||
        rolledUser.scoreYear !== activeUser.scoreYear ||
        rolledUser.lifetimeXp !== activeUser.lifetimeXp ||
        JSON.stringify(rolledUser.yearlyXpHistory || {}) !== JSON.stringify(activeUser.yearlyXpHistory || {})
      ) {
        setActiveUser(rolledUser);
      }
      if (rolledUser.totalXp !== totalXp) {
        setTotalXp(rolledUser.totalXp);
      }
      setRegisteredUsers((prev) => {
        let changed = false;
        const next = prev.map((u) => {
          if (u.id === rolledUser.id && JSON.stringify(u) !== JSON.stringify(rolledUser)) {
            changed = true;
            return rolledUser;
          }
          return u;
        });
        return changed ? next : prev;
      });
      if (rolledUser.role === 'member') {
        safeFirestoreWrite(() =>
          setDoc(
            doc(db, 'users', rolledUser.id),
            sanitizeFirestoreData({
              totalXp: rolledUser.totalXp,
              scoreYear: rolledUser.scoreYear,
              lifetimeXp: rolledUser.lifetimeXp,
              yearlyXpHistory: rolledUser.yearlyXpHistory
            }),
            { merge: true }
          )
        );
      }
      if (cycle.didRollover && rolledUser.role === 'member' && (cycle.archivedXp || 0) > 0) {
        showToast(
          `Bismillah! Skor Tahun Baru ${rolledUser.scoreYear} dimulai dari 0. Riwayat ${cycle.archivedYear} (${cycle.archivedXp?.toLocaleString('id-ID')} XP) tetap tersimpan di Dept HX.`
        );
      }
    }

    if (isLoggedIn && activeUser.role === 'member') {
      const notice = getYearlyResetNoticeInfo(cycle.user, nowDate);
      if (notice.milestoneKey !== 'none') {
        const sentFlagKey = `noorworship_yearly_notif_sent_${activeUser.id}_${notice.currentYear}_${notice.milestoneKey}`;
        let alreadySent = false;
        try {
          alreadySent = localStorage.getItem(sentFlagKey) === 'true';
        } catch {}

        if (!alreadySent) {
          try {
            localStorage.setItem(sentFlagKey, 'true');
          } catch {}
          pushNotification({
            id: `notif-yearly-reset-${activeUser.id}-${notice.currentYear}-${notice.milestoneKey}`,
            targetUserId: activeUser.id,
            recipientName: activeUser.name,
            targetRole: 'member',
            isGlobal: false,
            senderName: 'Sistem & Dept HX',
            title: notice.headline,
            message: `${notice.message} ${notice.encouragementQuote}`,
            type: 'reminder'
          }).catch(() => {});
        }
      }
    }
  }, [activeUser?.id, activeUser?.role, activeUser?.scoreYear, currentLocalTodayStr, currentLocalYear, isLoggedIn]);

  // Live Achievement Badges list & authoritative year-end Top 3 awards synced with Firestore
  const [appBadgesList, setAppBadgesList] = useState<AchievementBadge[]>(() => getStoredBadges());
  const [pendingBadgePopups, setPendingBadgePopups] = useState<AchievementBadge[]>([]);
  const [yearEndAwardsStore, setYearEndAwardsStore] = useState<YearEndAwardsStore | null>(null);
  const [hasLoadedYearEndAwards, setHasLoadedYearEndAwards] = useState<boolean>(false);
  const [hasLoadedCloudUsers, setHasLoadedCloudUsers] = useState<boolean>(false);
  const finalizingYearEndRef = useRef<Set<number>>(new Set());

  useEffect(() => {
    const unsub = onSnapshot(
      collection(db, 'badges'),
      (snap) => {
        const fetched: AchievementBadge[] = [];
        snap.forEach((docSnap) => {
          const b = { id: docSnap.id, ...docSnap.data() } as AchievementBadge;
          if (b && b.id) fetched.push(b);
        });
        if (fetched.length > 0) {
          const existingIds = new Set(fetched.map((b) => b.id));
          const missingDefaults = DEFAULT_ACHIEVEMENT_BADGES.filter((b) => !existingIds.has(b.id));
          const merged = missingDefaults.length > 0 ? [...fetched, ...missingDefaults] : fetched;
          setAppBadgesList(merged);
          saveStoredBadges(merged);
        }
      },
      () => {}
    );
    return () => unsub();
  }, []);

  useEffect(() => {
    const unsub = onSnapshot(
      doc(db, 'systemSettings', 'yearEndAwards'),
      (snap) => {
        if (snap.exists()) {
          setYearEndAwardsStore(snap.data() as YearEndAwardsStore);
        } else {
          setYearEndAwardsStore({});
        }
        setHasLoadedYearEndAwards(true);
      },
      () => {
        setHasLoadedYearEndAwards(true);
      }
    );
    return () => unsub();
  }, []);

  // Automatic year-end finalization at Dec 31 24:00 (executed cleanly starting Jan 1 00:00).
  // Awards exactly 1 winner for #1, 1 winner for #2, and 1 winner for #3 Global based on prevYear XP.
  useEffect(() => {
    if (!hasLoadedCloudUsers || !hasLoadedYearEndAwards || appBadgesList.length === 0) return;
    const prevYear = currentLocalYear - 1;
    if (yearEndAwardsStore?.awards?.[String(prevYear)]) return;
    if (finalizingYearEndRef.current.has(prevYear)) return;

    const members = registeredUsers.filter((u) => u && u.role === 'member' && u.id);
    if (members.length === 0) return;

    const winners = computeYearEndTop3Winners(
      members,
      prevYear,
      appBadgesList,
      attendanceSessions
    );
    if (winners.length === 0) return;

    finalizingYearEndRef.current.add(prevYear);

    const finalize = async () => {
      try {
        const awardedAtIso = `${prevYear}-12-31T23:59:59`;
        const winnerIdsByBadge = new Map<string, string>();
        const winnersPayload: Record<'1' | '2' | '3', YearEndAwardWinner | undefined> = {
          '1': undefined,
          '2': undefined,
          '3': undefined
        };

        winners.forEach((w) => {
          winnerIdsByBadge.set(w.badge.id, w.user.id);
          winnersPayload[String(w.rank) as '1' | '2' | '3'] = {
            userId: w.user.id,
            name: w.user.name,
            halaqah: w.user.halaqah || 'Tanpa Halaqah',
            xp: w.xp
          };
        });

        await safeFirestoreWrite(
          () =>
            setDoc(
              doc(db, 'systemSettings', 'yearEndAwards'),
              {
                latestAwardedYear: prevYear,
                awards: {
                  [String(prevYear)]: {
                    year: prevYear,
                    awardedAt: awardedAtIso,
                    winners: winnersPayload
                  }
                }
              },
              { merge: true }
            ),
          { force: true }
        );

        const top3Badges = appBadgesList.filter((b) => b.category === 'year-end-top3');
        for (const member of members) {
          const removePatch: Record<string, any> = {};
          top3Badges.forEach((b) => {
            if (
              winnerIdsByBadge.get(b.id) !== member.id &&
              (member.unlockedBadges?.[b.id] || member.unlockedBadgeXp?.[b.id] !== undefined)
            ) {
              removePatch[`unlockedBadges.${b.id}`] = deleteField();
              removePatch[`unlockedBadgeXp.${b.id}`] = deleteField();
            }
          });
          if (Object.keys(removePatch).length > 0) {
            await safeFirestoreWrite(() =>
              setDoc(doc(db, 'users', member.id), removePatch, { merge: true })
            );
          }
        }

        for (const w of winners) {
          await safeFirestoreWrite(() =>
            setDoc(
              doc(db, 'users', w.user.id),
              {
                unlockedBadges: { [w.badge.id]: awardedAtIso },
                unlockedBadgeXp: { [w.badge.id]: w.xp }
              },
              { merge: true }
            )
          );
        }
      } catch (err) {
        finalizingYearEndRef.current.delete(prevYear);
        console.warn('[YearEndAwards] Failed to finalize previous year top 3:', err);
      }
    };

    finalize();
  }, [
    hasLoadedCloudUsers,
    hasLoadedYearEndAwards,
    currentLocalYear,
    registeredUsers,
    appBadgesList,
    yearEndAwardsStore,
    attendanceSessions
  ]);

  // Compute current active member's global ranking (to display temporary live position)
  const activeUserGlobalRank = useMemo(() => {
    if (!activeUser || activeUser.role !== 'member') return undefined;
    const members = registeredUsers.filter((u) => u.role === 'member');
    const ranked = [...members]
      .map((u) => ({
        id: u.id,
        name: u.name,
        xp: getUserCurrentYearXp(u.id === activeUser.id ? activeUser : u),
        streak: (u.id === activeUser.id ? activeUser.streakDays : u.streakDays) || 0
      }))
      .sort((a, b) => {
        if (b.xp !== a.xp) return b.xp - a.xp;
        if (b.streak !== a.streak) return b.streak - a.streak;
        return (a.name || '').localeCompare(b.name || '', 'id');
      });
    const idx = ranked.findIndex((entry) => entry.id === activeUser.id);
    return idx >= 0 ? idx + 1 : undefined;
  }, [registeredUsers, activeUser]);

  // Show celebration popup on login (or right after earning a badge) for unseen unlocked badges
  useEffect(() => {
    if (isSplashVisible || !isLoggedIn || !activeUser?.id || activeUser.role !== 'member') {
      return;
    }
    if (appBadgesList.length === 0 || !hasLoadedYearEndAwards) return;

    const unseen = getUnseenUnlockedBadges(
      activeUser,
      appBadgesList,
      activeUserGlobalRank,
      yearEndAwardsStore
    );
    if (unseen.length > 0) {
      setPendingBadgePopups((prev) => {
        const prevIds = new Set(prev.map((b) => b.id));
        const nextIds = new Set(unseen.map((b) => b.id));
        if (prev.length === unseen.length && unseen.every((b) => prevIds.has(b.id))) {
          return prev;
        }
        if (prev.length > 0 && Array.from(prevIds).every((id) => nextIds.has(id)) && unseen.length > prev.length) {
          return unseen;
        }
        return unseen;
      });
    } else if (pendingBadgePopups.length > 0) {
      setPendingBadgePopups([]);
    }
  }, [
    isSplashVisible,
    isLoggedIn,
    hasLoadedYearEndAwards,
    yearEndAwardsStore,
    activeUser?.id,
    activeUser?.role,
    activeUser?.totalXp,
    activeUser?.streakDays,
    activeUser?.unlockedBadges,
    activeUser?.seenBadgePopups,
    activeUser?.monthlyAmalanCounts,
    appBadgesList,
    activeUserGlobalRank
  ]);

  const handleDismissBadgePopups = async (goToLeaderboard: boolean = false) => {
    const latestAward = getLatestYearEndAward(yearEndAwardsStore);
    const shownIds = pendingBadgePopups.map((b) => getYearEndPopupKey(b, latestAward?.year));
    setPendingBadgePopups([]);
    if (!activeUser?.id || shownIds.length === 0) {
      if (goToLeaderboard) setCurrentTab('leaderboard');
      return;
    }

    const mergedSeen = Array.from(
      new Set([
        ...getLocalSeenBadgeIds(activeUser.id),
        ...(Array.isArray(activeUser.seenBadgePopups) ? activeUser.seenBadgePopups : []),
        ...shownIds
      ])
    );

    saveLocalSeenBadgeIds(activeUser.id, mergedSeen);

    const updatedActive: ActiveUser = {
      ...activeUser,
      seenBadgePopups: mergedSeen
    };
    setActiveUser(updatedActive);
    setRegisteredUsers((prev) =>
      prev.map((u) => (u.id === activeUser.id ? { ...u, seenBadgePopups: mergedSeen } : u))
    );
    try {
      localStorage.setItem('noorworship_active_user_prod_v1', JSON.stringify(updatedActive));
    } catch {}

    await safeFirestoreWrite(() =>
      setDoc(doc(db, 'users', activeUser.id), { seenBadgePopups: mergedSeen }, { merge: true })
    );

    if (goToLeaderboard) {
      setCurrentTab('leaderboard');
    }
  };

  // Evaluate & maintain streak consistency on load / user switch / day rollover
  useEffect(() => {
    if (!activeUser?.id) return;
    if (activeUser.role === 'dept-hx' || activeUser.role === 'hq-admin') return;
    const evaluated = evaluateStreakOnLoad(activeUser);
    if (evaluated.currentStreak !== streakDays) {
      setStreakDays(evaluated.currentStreak);
    }
    const nextResetDate = evaluated.streakResetDate || activeUser.streakResetDate || '';
    if (
      evaluated.currentStreak !== activeUser.streakDays ||
      nextResetDate !== (activeUser.streakResetDate || '')
    ) {
      const streakPatch: Partial<ActiveUser> = {
        streakDays: evaluated.currentStreak,
        ...(nextResetDate ? { streakResetDate: nextResetDate } : {})
      };
      setActiveUser((prev) => {
        if (
          prev.streakDays === evaluated.currentStreak &&
          (prev.streakResetDate || '') === nextResetDate
        ) {
          return prev;
        }
        return {
          ...prev,
          ...streakPatch
        };
      });
      setRegisteredUsers((prev) => {
        let changed = false;
        const next = prev.map((u) => {
          if (
            u.id === activeUser.id &&
            (u.streakDays !== evaluated.currentStreak ||
              (u.streakResetDate || '') !== nextResetDate)
          ) {
            changed = true;
            return { ...u, ...streakPatch };
          }
          return u;
        });
        return changed ? next : prev;
      });
      if (activeUser.role === 'member') {
        safeFirestoreWrite(() =>
          setDoc(doc(db, 'users', activeUser.id), sanitizeFirestoreData(streakPatch), { merge: true })
        );
      }
    }
  }, [activeUser?.id, activeUser?.lastActiveDate, activeUser?.streakDays, activeUser?.streakResetDate, currentLocalTodayStr]);

  // Guard: Role-based strict tab enforcement
  useEffect(() => {
    const isHX = currentRole === 'dept-hx' || currentRole === 'hq-admin';
    const isUstadz = currentRole === 'admin';
    const isSantri = currentRole === 'member';

    if (isHX) {
      if (!isDeptHXUnlocked) {
        setIsDeptHXUnlocked(true);
      }
      // Dept HX accounts must never land on employee/worship or ustadz-specific tabs
      if (currentTab === 'worship' || currentTab === 'admin' || currentTab === 'students') {
        setCurrentTab('dept-hx');
      }
    } else if (isUstadz) {
      if (currentTab === 'worship' || currentTab === 'dept-hx' || currentTab === 'hq-admin') {
        setCurrentTab('admin');
      }
    } else if (isSantri) {
      if (currentTab === 'admin' || currentTab === 'students' || currentTab === 'dept-hx' || currentTab === 'hq-admin') {
        setCurrentTab('worship');
      }
    }
  }, [currentRole, currentTab, isDeptHXUnlocked]);

  // Google Sheets integration state
  const [googleUser, setGoogleUser] = useState<User | null>(null);
  const [googleToken, setGoogleToken] = useState<string | null>(null);
  const [spreadsheet, setSpreadsheet] = useState<SpreadsheetInfo | null>(null);
  const [isConnectingGoogle, setIsConnectingGoogle] = useState<boolean>(false);

  useEffect(() => {
    const unsubscribe = initAuth(
      async (user, token) => {
        setGoogleUser(user);
        if (token) {
          setGoogleToken(token);
          try {
            const sheetInfo = await findOrCreateSpreadsheet(token);
            setSpreadsheet(sheetInfo);
          } catch (e) {
            console.warn('Could not auto-fetch spreadsheet on load:', e);
          }
        }
      },
      () => {
        setGoogleUser(null);
        setGoogleToken(null);
        setSpreadsheet(null);
      }
    );
    return () => unsubscribe();
  }, []);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage((prev) => (prev === msg ? null : prev));
    }, 3200);
  };

  const handleRegisterUser = async (newUserData: {
    name: string;
    halaqah: string;
    halaqahCode: string;
    passcode: string;
    phone?: string;
    role: 'member' | 'admin';
    gender?: 'L' | 'P';
  }) => {
    const cleanRawName = newUserData.name.trim().replace(/\s+/g, ' ');
    const inferredGender = newUserData.gender || inferUstadzGender(cleanRawName);
    const formattedName =
      newUserData.role === 'admin'
        ? formatSupervisorDisplayName(cleanRawName, inferredGender)
        : cleanRawName;

    const targetKey = normalizePersonKey(formattedName, newUserData.role);
    const existingDuplicate = registeredUsers.find(
      (u) =>
        u.role !== 'dept-hx' &&
        u.role !== 'hq-admin' &&
        (normalizePersonKey(u.name, u.role) === targetKey ||
          u.name.trim().replace(/\s+/g, ' ').toLowerCase() === formattedName.toLowerCase())
    );

    if (existingDuplicate) {
      showToast(
        `❌ Nama "${formattedName}" sudah terdaftar di sistem (${existingDuplicate.halaqah || 'Terdaftar'}). Nama yang sama tidak dapat diinput dua kali!`
      );
      return;
    }

    const newUser: ActiveUser = {
      id: `user-${Date.now()}`,
      name: formattedName,
      halaqah: newUserData.halaqah,
      halaqahCode: newUserData.halaqahCode,
      passcode: newUserData.passcode,
      phone: newUserData.phone,
      avatar: BRAND_ASSETS.currentUserAvatar,
      role: newUserData.role,
      gender: inferredGender,
      totalXp: 0,
      scoreYear: getCurrentCalendarYear(),
      lifetimeXp: 0,
      yearlyXpHistory: { [String(getCurrentCalendarYear())]: 0 },
      streakDays: 0,
      assignedHalaqahBy: 'Dept HX',
      hxAssignmentId: `HX-${Date.now().toString().slice(-4)}`,
      hxStatus: 'Resmi Dept HX',
      supervisor: 'Ustadz/ah Pembimbing (SK Dept HX)'
    };

    setRegisteredUsers((prev) => deduplicateActiveUsers([newUser, ...prev]).unique);
    
    try {
      await setDoc(doc(db, 'users', newUser.id), sanitizeFirestoreData(newUser), { merge: true });
    } catch (e) {
      console.error('Error registering user in Firestore:', e);
    }

    setActiveUser(newUser);
    setTotalXp(newUser.totalXp);
    setStreakDays(newUser.streakDays);
    setCurrentRole(newUser.role);
    setIsLoggedIn(true);
    try {
      localStorage.setItem('noorworship_is_logged_in_prod_v1', 'true');
      localStorage.setItem('noorworship_active_user_prod_v1', JSON.stringify(newUser));
    } catch (e) {
      console.warn(e);
    }

    if (newUser.role === 'admin') {
      setCurrentTab('admin');
    } else {
      setCurrentTab('worship');
    }

    if (googleToken && spreadsheet) {
      try {
        await appendRow(googleToken, spreadsheet.id, 'RecitersRoster', [
          newUser.id,
          newUser.name,
          newUser.halaqah,
          newUser.role === 'admin' ? `${getUstadzTitle(newUser)} / Supervisor` : 'Karyawan Baru (Dept HX)',
          '0%',
          '0/0',
          newUser.streakDays,
          newUser.totalXp,
          `Terdaftar via Sistem (Kode Dept HX: ${newUser.halaqahCode})`
        ]);
        showToast(`Tersimpan otomatis di Google Sheets (RecitersRoster)!`);
      } catch (e) {
        console.error('Error logging new user to Sheets:', e);
      }
    }
  };

  const handleRegisterSantriByDeptHX = async (newUserData: {
    name: string;
    halaqah: string;
    halaqahCode: string;
    passcode: string;
    phone?: string;
    role: 'member' | 'admin';
    gender?: 'L' | 'P';
  }) => {
    const cleanRawName = newUserData.name.trim().replace(/\s+/g, ' ');
    const inferredGender = newUserData.gender || inferUstadzGender(cleanRawName);
    const formattedName =
      newUserData.role === 'admin'
        ? formatSupervisorDisplayName(cleanRawName, inferredGender)
        : cleanRawName;

    const targetKey = normalizePersonKey(formattedName, newUserData.role);
    const existingDuplicate = registeredUsers.find(
      (u) =>
        u.role !== 'dept-hx' &&
        u.role !== 'hq-admin' &&
        (normalizePersonKey(u.name, u.role) === targetKey ||
          u.name.trim().replace(/\s+/g, ' ').toLowerCase() === formattedName.toLowerCase())
    );

    if (existingDuplicate) {
      const hasActiveHalaqah =
        existingDuplicate.halaqah &&
        existingDuplicate.halaqah !== 'Tanpa Halaqah' &&
        existingDuplicate.halaqah !== 'Belum Ada Halaqah';
      if (hasActiveHalaqah) {
        showToast(
          `❌ Nama "${formattedName}" sudah terdaftar di "${existingDuplicate.halaqah}". Nama yang sama tidak dapat diinput dua kali!`
        );
        return;
      }

      // If existing user was in 'Tanpa Halaqah', update their existing record instead of creating a duplicate
      const reassignedUser: ActiveUser = {
        ...existingDuplicate,
        name: formattedName,
        halaqah: newUserData.halaqah,
        halaqahCode: newUserData.halaqahCode,
        passcode: newUserData.passcode || existingDuplicate.passcode || '1234',
        phone: newUserData.phone || existingDuplicate.phone,
        role: newUserData.role,
        gender: inferredGender
      };
      setRegisteredUsers((prev) =>
        deduplicateActiveUsers(prev.map((u) => (u.id === existingDuplicate.id ? reassignedUser : u))).unique
      );
      try {
        await setDoc(doc(db, 'users', reassignedUser.id), sanitizeFirestoreData(reassignedUser), { merge: true });
      } catch (e) {
        console.error('Error updating existing santri in Firestore:', e);
      }
      return;
    }

    const newUser: ActiveUser = {
      id: `user-${Date.now()}`,
      name: formattedName,
      halaqah: newUserData.halaqah,
      halaqahCode: newUserData.halaqahCode,
      passcode: newUserData.passcode || '1234',
      phone: newUserData.phone || '',
      avatar: BRAND_ASSETS.currentUserAvatar,
      role: newUserData.role,
      gender: inferredGender,
      totalXp: 0,
      scoreYear: getCurrentCalendarYear(),
      lifetimeXp: 0,
      yearlyXpHistory: { [String(getCurrentCalendarYear())]: 0 },
      streakDays: 0,
      assignedHalaqahBy: 'Dept HX',
      hxAssignmentId: `HX-${Date.now().toString().slice(-4)}`,
      hxStatus: 'Resmi Dept HX',
      supervisor: 'Ustadz/ah Pembimbing (SK Dept HX)'
    };

    setRegisteredUsers((prev) => deduplicateActiveUsers([newUser, ...prev]).unique);

    try {
      const rawDel = localStorage.getItem('noorworship_deleted_student_ids_prod_v1');
      if (rawDel) {
        const parsedDel = JSON.parse(rawDel);
        if (Array.isArray(parsedDel)) {
          const cleanNameLower = formattedName.trim().toLowerCase();
          const cleaned = parsedDel.filter(
            (x: string) => x !== newUser.id && String(x).trim().toLowerCase() !== cleanNameLower
          );
          localStorage.setItem('noorworship_deleted_student_ids_prod_v1', JSON.stringify(cleaned));
        }
      }
      const rawOv = localStorage.getItem('noorworship_user_halaqah_overrides_prod_v1');
      if (rawOv) {
        const parsedOv = JSON.parse(rawOv);
        if (parsedOv && typeof parsedOv === 'object' && parsedOv[newUser.id] !== undefined) {
          delete parsedOv[newUser.id];
          localStorage.setItem('noorworship_user_halaqah_overrides_prod_v1', JSON.stringify(parsedOv));
        }
      }
    } catch {}
    window.dispatchEvent(new Event('noorworship_halaqah_updated'));

    try {
      await setDoc(doc(db, 'users', newUser.id), sanitizeFirestoreData(newUser), { merge: true });
    } catch (e) {
      console.error('Error registering santri in Firestore:', e);
    }

    if (googleToken && spreadsheet) {
      try {
        await appendRow(googleToken, spreadsheet.id, 'RecitersRoster', [
          newUser.id,
          newUser.name,
          newUser.halaqah,
          newUser.role === 'admin' ? `${getUstadzTitle(newUser)} / Supervisor` : 'Karyawan Baru (Dept HX)',
          '0%',
          '0/0',
          newUser.streakDays,
          newUser.totalXp,
          `Didaftarkan Dept HX (Kode: ${newUser.halaqahCode})`
        ]);
        showToast(`Data karyawan "${newUser.name}" tersimpan di Google Sheets`);
      } catch (e) {
        console.error('Error logging new user to Sheets:', e);
      }
    }
  };

  const handleUpdateUserPasscode = async (
    userId: string,
    newPasscode: string,
    role?: 'member' | 'admin' | 'dept-hx',
    halaqahName?: string
  ) => {
    const cleanPin = newPasscode.trim();
    if (!cleanPin) return;

    setRegisteredUsers((prev) => {
      const exists = prev.some(
        (u) =>
          u.id === userId ||
          (role === 'dept-hx' && (u.role === 'dept-hx' || u.role === 'hq-admin')) ||
          (role === 'admin' && halaqahName && u.role === 'admin' && u.halaqah.toLowerCase() === halaqahName.toLowerCase())
      );

      if (exists) {
        return prev.map((u) => {
          const isMatch =
            u.id === userId ||
            (role === 'dept-hx' && (u.role === 'dept-hx' || u.role === 'hq-admin')) ||
            (role === 'admin' && halaqahName && u.role === 'admin' && u.halaqah.toLowerCase() === halaqahName.toLowerCase());
          if (isMatch) {
            setDoc(doc(db, 'users', u.id), { passcode: cleanPin }, { merge: true }).catch(() => {});
            return { ...u, passcode: cleanPin };
          }
          return u;
        });
      }

      if (role === 'admin' && halaqahName) {
        const newUstadzUser: ActiveUser = {
          id: userId,
          name: `Ustadz/ah ${halaqahName}`,
          halaqah: halaqahName,
          halaqahCode: 'HX-001',
          passcode: cleanPin,
          avatar: BRAND_ASSETS.currentUserAvatar,
          role: 'admin',
          totalXp: 0,
          streakDays: 0,
          supervisor: 'Departemen HX (Human Experience)',
          assignedHalaqahBy: 'Dept HX',
          hxAssignmentId: `HX-UST-${Date.now().toString().slice(-4)}`,
          hxStatus: 'Resmi Dept HX'
        };
        setDoc(doc(db, 'users', newUstadzUser.id), sanitizeFirestoreData(newUstadzUser), { merge: true }).catch(() => {});
        return [newUstadzUser, ...prev];
      }

      return prev;
    });

    if (
      activeUser &&
      (activeUser.id === userId ||
        (role === 'dept-hx' && (activeUser.role === 'dept-hx' || activeUser.role === 'hq-admin')))
    ) {
      setActiveUser((prev) => ({ ...prev, passcode: cleanPin }));
    }
  };

  const handleImportReciters = async (records: ImportedReciterRecord[]) => {
    if (!records || records.length === 0) return;

    let currentHalaqahs: any[] = [];
    try {
      const saved = localStorage.getItem('noorworship_unified_halaqahs_prod_v1');
      if (saved) currentHalaqahs = JSON.parse(saved);
      else currentHalaqahs = [...DEFAULT_BASE_HALAQAHS];
    } catch {
      currentHalaqahs = [...DEFAULT_BASE_HALAQAHS];
    }

    const createdOrUpdatedUsers: ActiveUser[] = [];
    const newHalaqahNames: string[] = [];
    const importedHalaqahLowerSet = new Set<string>();
    const importedUserLowerNames = new Set<string>();
    const seenExcelMemberKeys = new Set<string>();
    let skippedDuplicateRows = 0;

    for (const record of records) {
      if (!record.name || !record.name.trim()) continue;
      const cleanName = record.name.trim().replace(/\s+/g, ' ');
      const memberKey = normalizePersonKey(cleanName, 'member');
      if (seenExcelMemberKeys.has(memberKey)) {
        skippedDuplicateRows++;
        continue;
      }
      seenExcelMemberKeys.add(memberKey);

      const cleanHalaqah = (record.halaqah || 'Halaqah Utama').trim().replace(/\s+/g, ' ');
      const cleanSupervisor = formatSupervisorDisplayName(
        (record.supervisor || 'Ustadz/ah Pembimbing').trim().replace(/\s+/g, ' ')
      );
      const cleanPasscode = (record.passcode || '1234').trim();

      importedHalaqahLowerSet.add(cleanHalaqah.toLowerCase());
      importedUserLowerNames.add(cleanName.toLowerCase());

      let halaqahCode = 'HL-1001';
      const existingHalaqah = currentHalaqahs.find(
        (h) => h?.name && h.name.trim().toLowerCase() === cleanHalaqah.toLowerCase()
      );
      if (existingHalaqah) {
        halaqahCode = existingHalaqah.code;
        existingHalaqah.supervisor = cleanSupervisor;
      } else {
        const words = cleanHalaqah.split(/\s+/);
        const initials =
          words
            .map((w: string) => w[0])
            .join('')
            .toUpperCase()
            .slice(0, 3) || 'HL';
        const randomCode = `${initials}-${Math.floor(1000 + Math.random() * 9000)}`;
        halaqahCode = randomCode;
        currentHalaqahs.push({
          id: `halaqah-import-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
          name: cleanHalaqah,
          code: randomCode,
          supervisor: cleanSupervisor,
          schedule: 'Senin & Kamis 05:30 WIB',
          location: 'Masjid Perusahaan',
          department: 'Dept HX',
          description: `Halaqah ampuan ${cleanSupervisor}`,
          targetJuz: 'Juz 30 & Tahsin'
        });
        if (!newHalaqahNames.includes(cleanHalaqah)) {
          newHalaqahNames.push(cleanHalaqah);
        }
      }

      // Ensure Ustadz Pembimbing account is also registered/updated without duplicating by name
      const ustadzKey = normalizePersonKey(cleanSupervisor, 'admin');
      const existingUstadzInBatch = createdOrUpdatedUsers.find(
        (u) =>
          u.role === 'admin' &&
          (normalizePersonKey(u.name, 'admin') === ustadzKey ||
            u.halaqah.trim().toLowerCase() === cleanHalaqah.toLowerCase())
      );
      const existingUstadzInState = registeredUsers.find(
        (u) =>
          u.role === 'admin' &&
          (normalizePersonKey(u.name, 'admin') === ustadzKey ||
            u.halaqah.trim().toLowerCase() === cleanHalaqah.toLowerCase())
      );
      const existingUstadz = existingUstadzInBatch || existingUstadzInState;

      if (!existingUstadz && cleanSupervisor) {
        const ustadzUser: ActiveUser = {
          id: `user-ustadz-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
          name: cleanSupervisor,
          halaqah: cleanHalaqah,
          halaqahCode: halaqahCode,
          passcode: '1234',
          avatar: BRAND_ASSETS.currentUserAvatar,
          role: 'admin',
          totalXp: 0,
          streakDays: 0,
          assignedHalaqahBy: 'SK Dept HX',
          hxAssignmentId: `HX-UST-${Date.now().toString().slice(-4)}`,
          hxStatus: 'Resmi Dept HX',
          supervisor: 'Departemen HX (Human Experience)'
        };
        createdOrUpdatedUsers.push(ustadzUser);
        syncedUserIdsRef.current.add(ustadzUser.id);
      } else if (existingUstadz && !existingUstadzInBatch) {
        const updatedUstadz: ActiveUser = {
          ...existingUstadz,
          name: cleanSupervisor,
          halaqah: cleanHalaqah,
          halaqahCode: halaqahCode
        };
        createdOrUpdatedUsers.push(updatedUstadz);
        syncedUserIdsRef.current.add(updatedUstadz.id);
      }

      // Check if employee with same name already exists in registeredUsers
      const existingMember = registeredUsers.find(
        (u) => u.role === 'member' && normalizePersonKey(u.name, 'member') === memberKey
      );

      const memberUser: ActiveUser = existingMember
        ? {
            ...existingMember,
            name: cleanName,
            halaqah: cleanHalaqah,
            halaqahCode: halaqahCode,
            passcode: cleanPasscode,
            phone: record.phone || existingMember.phone || '',
            assignedHalaqahBy: 'Import Dept HX',
            hxStatus: 'Resmi Dept HX',
            supervisor: cleanSupervisor
          }
        : {
            id: `user-import-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
            name: cleanName,
            halaqah: cleanHalaqah,
            halaqahCode: halaqahCode,
            passcode: cleanPasscode,
            phone: record.phone || '',
            avatar: BRAND_ASSETS.currentUserAvatar,
            role: 'member',
            totalXp: 0,
            scoreYear: getCurrentCalendarYear(),
            lifetimeXp: 0,
            yearlyXpHistory: { [String(getCurrentCalendarYear())]: 0 },
            streakDays: 0,
            assignedHalaqahBy: 'Import Dept HX',
            hxAssignmentId: `HX-${Date.now().toString().slice(-4)}`,
            hxStatus: 'Resmi Dept HX',
            supervisor: cleanSupervisor
          };

      createdOrUpdatedUsers.push(memberUser);
      syncedUserIdsRef.current.add(memberUser.id);
    }

    if (createdOrUpdatedUsers.length > 0) {
      // 1. Remove imported halaqah names from deletedHalaqahNames in localStorage
      try {
        const savedDelH = localStorage.getItem('noorworship_deleted_halaqah_names_prod_v1');
        if (savedDelH) {
          const parsedDelH = JSON.parse(savedDelH);
          if (Array.isArray(parsedDelH)) {
            const cleanedDelH = parsedDelH.filter(
              (d: string) => !importedHalaqahLowerSet.has(d.trim().toLowerCase())
            );
            localStorage.setItem(
              'noorworship_deleted_halaqah_names_prod_v1',
              JSON.stringify(cleanedDelH)
            );
          }
        }
      } catch {}

      // 2. Remove imported user names/IDs from deletedStudentIds in localStorage
      try {
        const savedDelS = localStorage.getItem('noorworship_deleted_student_ids_prod_v1');
        if (savedDelS) {
          const parsedDelS = JSON.parse(savedDelS);
          if (Array.isArray(parsedDelS)) {
            const importedIdsSet = new Set(createdOrUpdatedUsers.map((u) => u.id));
            const cleanedDelS = parsedDelS.filter(
              (s: string) =>
                !importedIdsSet.has(s) && !importedUserLowerNames.has(s.trim().toLowerCase())
            );
            localStorage.setItem(
              'noorworship_deleted_student_ids_prod_v1',
              JSON.stringify(cleanedDelS)
            );
          }
        }
      } catch {}

      // 3. Clear any stale userHalaqahOverrides for imported users
      try {
        const savedOverrides = localStorage.getItem('noorworship_user_halaqah_overrides_prod_v1');
        if (savedOverrides) {
          const parsedOverrides = JSON.parse(savedOverrides);
          if (parsedOverrides && typeof parsedOverrides === 'object') {
            createdOrUpdatedUsers.forEach((u) => {
              delete parsedOverrides[u.id];
            });
            localStorage.setItem(
              'noorworship_user_halaqah_overrides_prod_v1',
              JSON.stringify(parsedOverrides)
            );
          }
        }
      } catch {}

      // 4. Update registeredUsers state immediately
      setRegisteredUsers((prev) => {
        const { unique } = deduplicateActiveUsers([
          ...createdOrUpdatedUsers,
          ...prev
        ]);
        return unique;
      });

      try {
        localStorage.setItem(
          'noorworship_unified_halaqahs_prod_v1',
          JSON.stringify(currentHalaqahs)
        );
      } catch (e) {
        console.warn(e);
      }

      // 5. Commit all imported users and halaqahs to Firestore in a single atomic batch if quota is available
      if (!isFirestoreQuotaExhausted()) {
        safeFirestoreWrite(async () => {
          const batch = writeBatch(db);
          createdOrUpdatedUsers.slice(0, 400).forEach((u) => {
            batch.set(doc(db, 'users', u.id), sanitizeFirestoreData(u), { merge: true });
          });
          currentHalaqahs.slice(0, 80).forEach((h) => {
            if (h && h.id && h.name) {
              batch.set(doc(db, 'halaqahs', h.id), sanitizeFirestoreData(h), { merge: true });
            }
          });
          await batch.commit();
        });
      }
      window.dispatchEvent(new Event('noorworship_halaqah_updated'));
      showToast(
        `Alhamdulillah! Berhasil mengimpor ${seenExcelMemberKeys.size} data karyawan unik${
          skippedDuplicateRows > 0 ? ` (${skippedDuplicateRows} nama ganda dilewati)` : ''
        }${
          newHalaqahNames.length > 0
            ? ` dan mendaftarkan ${newHalaqahNames.length} halaqah baru`
            : ''
        }.`
      );
    }
  };

  const handleExportAllReciters = () => {
    const amalanColumns = getExportAmalanColumns();
    const headers = [
      'No',
      'Nama Karyawan',
      'Kelompok Halaqah',
      'Status Akun',
      ...amalanColumns.map((col) => col.label),
      'Jumlah XP',
      'Streak (Hari)',
      'Kode Halaqah'
    ];
    const rows = registeredUsers
      .filter((u) => u.role !== 'dept-hx' && u.role !== 'hq-admin')
      .map((u, idx) => {
        const counts =
          u.role === 'member'
            ? getUserAmalanCountsForPeriod(u, 'current-year', amalanColumns)
            : {};
        return [
          idx + 1,
          u.name,
          u.halaqah,
          u.role === 'admin' ? `${getUstadzTitle(u)} / Pembimbing` : 'Karyawan Aktif',
          ...amalanColumns.map((col) =>
            u.role === 'member' ? counts[col.canonicalId] || 0 : '-'
          ),
          u.role === 'admin' ? '-' : getUserCurrentYearXp(u),
          u.role === 'admin' ? '-' : u.streakDays || 0,
          u.halaqahCode || '-'
        ];
      });
    downloadPerColumnCSV('Data_Karyawan_JejakTaqwa_Lokal', headers, rows, 'Karyawan');
    showToast('Alhamdulillah! Seluruh data karyawan & rincian pengerjaan amalan berhasil diekspor (.xlsx).');
  };

  const handleDeleteSantriByDeptHX = async (studentId: string) => {
    setRegisteredUsers((prev) => prev.filter((u) => u.id !== studentId));
    try {
      await deleteDoc(doc(db, 'users', studentId));
    } catch (e) {
      console.error('Error deleting user from Firestore:', e);
    }
  };

  const handleUpdateUserHalaqah = async (studentId: string, newHalaqah: string, newHalaqahCode?: string) => {
    setRegisteredUsers((prev) =>
      prev.map((u) => {
        if (u.id === studentId) {
          const updated = {
            ...u,
            halaqah: newHalaqah,
            ...(newHalaqahCode ? { halaqahCode: newHalaqahCode } : {})
          };
          setDoc(doc(db, 'users', studentId), sanitizeFirestoreData(updated), { merge: true }).catch((e) => {
            console.error('Error updating user halaqah in Firestore:', e);
          });
          return updated;
        }
        return u;
      })
    );
    if (activeUser && activeUser.id === studentId) {
      setActiveUser((prev) => ({
        ...prev,
        halaqah: newHalaqah,
        ...(newHalaqahCode ? { halaqahCode: newHalaqahCode } : {})
      }));
    }
    window.dispatchEvent(new Event('noorworship_halaqah_updated'));
  };

  const handleRenameHalaqahForAll = async (oldName: string, newName: string, newCode?: string) => {
    const cleanOld = (oldName || '').trim().toLowerCase();
    if (!cleanOld) return;
    setRegisteredUsers((prev) =>
      prev.map((u) => {
        if (u.halaqah && u.halaqah.trim().toLowerCase() === cleanOld) {
          const updated = {
            ...u,
            halaqah: newName,
            ...(newCode ? { halaqahCode: newCode } : {})
          };
          setDoc(doc(db, 'users', u.id), sanitizeFirestoreData(updated), { merge: true }).catch((e) => {
            console.error('Error renaming halaqah for user in Firestore:', e);
          });
          return updated;
        }
        return u;
      })
    );
    if (activeUser?.halaqah && activeUser.halaqah.trim().toLowerCase() === cleanOld) {
      setActiveUser((prev) => ({
        ...prev,
        halaqah: newName,
        ...(newCode ? { halaqahCode: newCode } : {})
      }));
    }
    window.dispatchEvent(new Event('noorworship_halaqah_updated'));
  };

  const handleUpdateUserProfileByDeptHX = async (payload: {
    id: string;
    role: 'member' | 'admin';
    name: string;
    halaqah?: string;
    halaqahCode?: string;
    phone?: string;
    gender?: 'L' | 'P';
    previousName?: string;
    previousHalaqah?: string;
  }): Promise<boolean> => {
    const cleanInputName = (payload.name || '').trim().replace(/\s+/g, ' ');
    if (!cleanInputName) {
      showToast('Nama lengkap tidak boleh kosong');
      return false;
    }

    const resolvedGender =
      payload.gender || inferUstadzGender(cleanInputName) || (payload.role === 'admin' ? 'L' : undefined);
    const finalName =
      payload.role === 'admin'
        ? formatSupervisorDisplayName(cleanInputName, resolvedGender)
        : cleanInputName;

    const targetHalaqah = (payload.halaqah || 'Tanpa Halaqah').trim().replace(/\s+/g, ' ');
    const isUnassignedHalaqah =
      !targetHalaqah ||
      targetHalaqah.toLowerCase() === 'tanpa halaqah' ||
      targetHalaqah.toLowerCase() === 'belum ada halaqah';
    const normalizedTargetHalaqah = isUnassignedHalaqah ? 'Tanpa Halaqah' : targetHalaqah;
    const targetHalaqahLower = normalizedTargetHalaqah.toLowerCase();
    const cleanPhone = (payload.phone || '').trim();

    // Prevent duplicate name collision with another account of the same role
    const targetKey = normalizePersonKey(finalName, payload.role);
    const duplicateUser = registeredUsers.find(
      (u) =>
        u.id !== payload.id &&
        u.role === payload.role &&
        (normalizePersonKey(u.name, u.role) === targetKey ||
          u.name.trim().replace(/\s+/g, ' ').toLowerCase() === finalName.toLowerCase())
    );
    if (duplicateUser) {
      showToast(
        `❌ Nama "${finalName}" sudah digunakan oleh akun lain (${duplicateUser.halaqah || 'Terdaftar'}).`
      );
      return false;
    }

    // Load local unified halaqahs so we can resolve codes/supervisors and keep halaqah supervisors synced
    let currentHalaqahs: any[] = [];
    try {
      const savedH = localStorage.getItem('noorworship_unified_halaqahs_prod_v1');
      if (savedH) {
        const parsedH = JSON.parse(savedH);
        if (Array.isArray(parsedH)) currentHalaqahs = parsedH;
      }
    } catch {}

    const matchedPreset = !isUnassignedHalaqah
      ? currentHalaqahs.find(
          (h) => h?.name && String(h.name).trim().toLowerCase() === targetHalaqahLower
        )
      : undefined;

    const resolvedCode = isUnassignedHalaqah
      ? '-'
      : payload.halaqahCode || matchedPreset?.code || 'HX-001';

    let resolvedSupervisorForMember = 'Ustadz/ah Pembimbing (SK Dept HX)';
    if (!isUnassignedHalaqah) {
      if (matchedPreset?.supervisor) {
        resolvedSupervisorForMember = formatSupervisorDisplayName(matchedPreset.supervisor);
      } else {
        const groupAdmin = registeredUsers.find(
          (u) =>
            u.role === 'admin' &&
            u.halaqah &&
            u.halaqah.trim().toLowerCase() === targetHalaqahLower
        );
        if (groupAdmin) {
          resolvedSupervisorForMember = formatSupervisorDisplayName(
            groupAdmin.name,
            groupAdmin.gender
          );
        }
      }
    }

    const previousHalaqahClean = (payload.previousHalaqah || '').trim();
    const previousHalaqahLower = previousHalaqahClean.toLowerCase();
    const previousNameKey = payload.previousName
      ? normalizePersonKey(payload.previousName, payload.role)
      : '';

    const isSyntheticUstadz = payload.id.startsWith('ustadz-grp-');
    const targetUserExists =
      !isSyntheticUstadz && registeredUsers.some((u) => u.id === payload.id);

    const updatedUsersToSync: ActiveUser[] = [];

    const nextRegisteredUsers = registeredUsers.map((u) => {
      if (targetUserExists && u.id === payload.id) {
        const updatedUser: ActiveUser = {
          ...u,
          name: finalName,
          halaqah: normalizedTargetHalaqah,
          halaqahCode: resolvedCode,
          phone: cleanPhone,
          ...(resolvedGender ? { gender: resolvedGender } : {}),
          supervisor:
            payload.role === 'admin' ? finalName : resolvedSupervisorForMember
        };
        updatedUsersToSync.push(updatedUser);
        return updatedUser;
      }

      // If an Ustadz/ah was edited, keep member supervisor fields in their halaqah synced
      if (payload.role === 'admin' && u.role === 'member') {
        const uHalaqahLower = (u.halaqah || '').trim().toLowerCase();
        const uSupKey = normalizePersonKey(u.supervisor, 'admin');
        const belongsToTargetHalaqah =
          !isUnassignedHalaqah && uHalaqahLower === targetHalaqahLower;
        const matchedPreviousSupervisor =
          Boolean(previousNameKey) &&
          uSupKey === previousNameKey &&
          (!previousHalaqahLower || uHalaqahLower === previousHalaqahLower);

        if (belongsToTargetHalaqah) {
          const updatedMember: ActiveUser = { ...u, supervisor: finalName };
          updatedUsersToSync.push(updatedMember);
          return updatedMember;
        }
        if (
          matchedPreviousSupervisor &&
          previousHalaqahLower &&
          previousHalaqahLower !== targetHalaqahLower
        ) {
          const updatedMember: ActiveUser = {
            ...u,
            supervisor: 'Ustadz/ah Pembimbing'
          };
          updatedUsersToSync.push(updatedMember);
          return updatedMember;
        }
      }

      return u;
    });

    setRegisteredUsers(deduplicateActiveUsers(nextRegisteredUsers).unique);
    try {
      localStorage.setItem(
        'noorworship_registered_users_prod_v1',
        JSON.stringify(deduplicateActiveUsers(nextRegisteredUsers).unique)
      );
    } catch {}

    // Clear stale userHalaqahOverrides for this user ID so edited halaqah shows immediately
    try {
      const rawOv = localStorage.getItem('noorworship_user_halaqah_overrides_prod_v1');
      if (rawOv) {
        const parsedOv = JSON.parse(rawOv);
        if (parsedOv && typeof parsedOv === 'object' && parsedOv[payload.id] !== undefined) {
          delete parsedOv[payload.id];
          localStorage.setItem(
            'noorworship_user_halaqah_overrides_prod_v1',
            JSON.stringify(parsedOv)
          );
        }
      }
    } catch {}

    // Sync activeUser if currently logged in as this user
    if (activeUser && targetUserExists && activeUser.id === payload.id) {
      const updatedActive: ActiveUser = {
        ...activeUser,
        name: finalName,
        halaqah: normalizedTargetHalaqah,
        halaqahCode: resolvedCode,
        phone: cleanPhone,
        ...(resolvedGender ? { gender: resolvedGender } : {}),
        supervisor: payload.role === 'admin' ? finalName : resolvedSupervisorForMember
      };
      setActiveUser(updatedActive);
      try {
        localStorage.setItem('noorworship_active_user_prod_v1', JSON.stringify(updatedActive));
      } catch {}
    }

    // Sync unified halaqahs list when editing an Ustadz/ah
    const updatedHalaqahsToSync: any[] = [];
    if (payload.role === 'admin' && currentHalaqahs.length > 0) {
      const nextHalaqahs = currentHalaqahs.map((h) => {
        if (!h || !h.name) return h;
        const hNameLower = String(h.name).trim().toLowerCase();
        const hSupKey = normalizePersonKey(h.supervisor, 'admin');

        if (!isUnassignedHalaqah && hNameLower === targetHalaqahLower) {
          const nextH = { ...h, supervisor: finalName };
          updatedHalaqahsToSync.push(nextH);
          return nextH;
        }
        if (
          previousHalaqahLower &&
          hNameLower === previousHalaqahLower &&
          previousHalaqahLower !== targetHalaqahLower &&
          (!previousNameKey || hSupKey === previousNameKey)
        ) {
          const nextH = { ...h, supervisor: 'Ustadz/ah Pembimbing' };
          updatedHalaqahsToSync.push(nextH);
          return nextH;
        }
        if (
          !previousHalaqahLower &&
          previousNameKey &&
          hSupKey === previousNameKey
        ) {
          const nextH = { ...h, supervisor: finalName };
          updatedHalaqahsToSync.push(nextH);
          return nextH;
        }
        return h;
      });
      try {
        localStorage.setItem(
          'noorworship_unified_halaqahs_prod_v1',
          JSON.stringify(nextHalaqahs)
        );
      } catch {}
    }

    // Persist changes to Firestore
    if (!isFirestoreQuotaExhausted()) {
      safeFirestoreWrite(
        async () => {
          const batch = writeBatch(db);
          updatedUsersToSync.slice(0, 200).forEach((u) => {
            batch.set(doc(db, 'users', u.id), sanitizeFirestoreData(u), { merge: true });
          });
          updatedHalaqahsToSync.slice(0, 50).forEach((h) => {
            if (h.id) {
              batch.set(doc(db, 'halaqahs', h.id), sanitizeFirestoreData(h), { merge: true });
            }
          });
          if (updatedUsersToSync.length > 0 || updatedHalaqahsToSync.length > 0) {
            await batch.commit();
          }
        },
        { force: true }
      );
    }

    window.dispatchEvent(new Event('noorworship_halaqah_updated'));
    showToast(
      `✅ Data ${payload.role === 'admin' ? 'Ustadz/ah' : 'Karyawan'} "${finalName}" berhasil diperbarui!`
    );
    return true;
  };

  const handleSelectUser = (selected: ActiveUser) => {
    const normalizedSelected = ensureUserYearlyScoreCycle(selected).user;
    setActiveUser(normalizedSelected);
    setTotalXp(normalizedSelected.totalXp);
    setStreakDays(normalizedSelected.streakDays);
    setCurrentRole(normalizedSelected.role);
    setIsLoggedIn(true);
    try {
      localStorage.setItem('noorworship_is_logged_in_prod_v1', 'true');
      localStorage.setItem('noorworship_active_user_prod_v1', JSON.stringify(normalizedSelected));
    } catch (e) {
      console.warn(e);
    }
    if (normalizedSelected.role === 'admin') {
      setCurrentTab('admin');
    } else if (normalizedSelected.role === 'dept-hx' || normalizedSelected.role === 'hq-admin') {
      setCurrentTab('dept-hx');
      setIsDeptHXUnlocked(true);
    } else {
      setCurrentTab('worship');
    }
  };

  const handleLogout = () => {
    setIsLoggedIn(false);
    try {
      localStorage.removeItem('noorworship_is_logged_in_prod_v1');
    } catch (e) {
      console.warn(e);
    }
    showToast('Anda telah keluar dari akun.');
  };

  const handleConnectGoogle = async () => {
    setIsConnectingGoogle(true);
    try {
      const res = await googleSignIn();
      if (res && res.accessToken) {
        setGoogleUser(res.user);
        setGoogleToken(res.accessToken);
        showToast('Memeriksa dan membuat spreadsheet di Google Drive Anda...');
        const sheetInfo = await findOrCreateSpreadsheet(res.accessToken);
        setSpreadsheet(sheetInfo);
        await syncRosterToSheets(res.accessToken, sheetInfo.id, ALL_RECITERS_DIRECTORY);
        showToast(`Terhubung! Spreadsheet "JejakTaqwa - Database & Rekap Halaqah" siap.`);
      }
    } catch (err: any) {
      console.error(err);
      showToast(`Gagal menghubungkan Google: ${err.message}`);
    } finally {
      setIsConnectingGoogle(false);
    }
  };

  const handleDisconnectGoogle = async () => {
    try {
      await logout();
      setGoogleUser(null);
      setGoogleToken(null);
      setSpreadsheet(null);
      showToast('Koneksi Google Sheets diputus.');
    } catch (err: any) {
      console.error(err);
      showToast(`Gagal logout: ${err.message}`);
    }
  };

  const handleToggleTask = async (
    taskId: string,
    extraDetails?: {
      earnedXp?: number;
      fastingNote?: string;
      isJamaah?: boolean;
      tilawahTierId?: TilawahTierId;
      tilawahTierLabel?: string;
      tilawahNote?: string;
    }
  ) => {
    const task = tasks.find((t) => t.id === taskId);
    if (!task) return;

    // Permanent lock: Once checked, cannot be un-checked
    if (task.completed) {
      showToast('Amalan yang telah dicentang tidak dapat dibatalkan (un-checklist) demi menjaga kejujuran.');
      return;
    }

    const localTodayStr = getLocalDateString();
    const personKey = normalizePersonKey(activeUser.name, activeUser.role);
    const userCompletions = {
      ...getEffectiveTodayCompletions(activeUser, registeredUsers, localTodayStr)
    };

    const existingShared = resolveSharedTaskCompletion(task, userCompletions);
    if (existingShared.isCompleted) {
      showToast('Amalan ini sudah ter-checklist hari ini dan tersinkronisasi otomatis.');
      return;
    }

    const finalXp = extraDetails?.earnedXp !== undefined ? extraDetails.earnedXp : task.xp;
    const fastingNoteStr = extraDetails?.fastingNote ? ` (Niat: ${extraDetails.fastingNote})` : '';
    const resolvedNote = extraDetails?.tilawahTierLabel
      ? `Dibaca hari ini: ${extraDetails.tilawahTierLabel}${
          extraDetails.tilawahNote ? ` (${extraDetails.tilawahNote})` : ''
        }`
      : (task.note || '') + fastingNoteStr;

    userCompletions[taskId] = {
      completed: true,
      xp: finalXp,
      note: resolvedNote,
      isJamaah: extraDetails?.isJamaah,
      ...(extraDetails?.tilawahTierId ? { tilawahTierId: extraDetails.tilawahTierId } : {}),
      ...(extraDetails?.tilawahTierLabel ? { tilawahTierLabel: extraDetails.tilawahTierLabel } : {}),
      completedAt: new Date().toISOString()
    };

    try {
      const serialized = JSON.stringify(userCompletions);
      localStorage.setItem(`noorworship_completions_${activeUser.id}_${localTodayStr}`, serialized);
      if (personKey) {
        localStorage.setItem(`noorworship_completions_${personKey}_${localTodayStr}`, serialized);
      }
    } catch (e) {}

    setTasks((prev) =>
      prev.map((t) =>
        t.id === taskId
          ? {
              ...t,
              completed: true,
              xp: finalXp,
              note: resolvedNote,
              ...(extraDetails?.tilawahTierId ? { tilawahTierId: extraDetails.tilawahTierId } : {}),
              ...(extraDetails?.tilawahTierLabel ? { tilawahTierLabel: extraDetails.tilawahTierLabel } : {})
            }
          : t
      )
    );

    const isMonitoringHx = activeUser.role === 'dept-hx' || activeUser.role === 'hq-admin';
    const streakResult = recordDailyActivityStreak(activeUser);
    const updatedDailyCompletions = mergeDailyCompletions(activeUser.dailyCompletions, {
      [localTodayStr]: userCompletions
    });
    const updatedMonthlyAmalanCounts = mergeMonthlyAmalanCounts(
      activeUser.monthlyAmalanCounts,
      computeMonthlyAmalanCountsFromDailyLogs(updatedDailyCompletions)
    );
    const isCheckingHaidTask = Boolean(task.isHaidTask || taskId.startsWith('haid-'));

    const userWithDelta = isMonitoringHx
      ? { ...activeUser, totalXp: 0, lifetimeXp: 0 }
      : applyXpDeltaToUser(activeUser, finalXp, new Date());
    const newXp = isMonitoringHx ? 0 : userWithDelta.totalXp;
    setTotalXp(newXp);
    setStreakDays(isMonitoringHx ? 0 : streakResult.streakDays);

    const updatedUser: ActiveUser = {
      ...userWithDelta,
      totalXp: newXp,
      streakDays: isMonitoringHx ? 0 : streakResult.streakDays,
      longestStreak: isMonitoringHx ? 0 : streakResult.longestStreak,
      lastActiveDate: streakResult.lastActiveDate,
      ...(streakResult.streakResetDate ? { streakResetDate: streakResult.streakResetDate } : {}),
      activeDates: streakResult.activeDates,
      dailyCompletions: updatedDailyCompletions,
      ...(updatedMonthlyAmalanCounts ? { monthlyAmalanCounts: updatedMonthlyAmalanCounts } : {}),
      ...(isCheckingHaidTask
        ? {
            isHaidMode: true,
            haidLockedForDate: localTodayStr
          }
        : {})
    };
    const userWithBadges = syncUserBadges(
      updatedUser,
      appBadgesList.length > 0 ? appBadgesList : getStoredBadges(),
      new Date().toISOString(),
      activeUserGlobalRank,
      newXp
    );
    const finalUser = userWithBadges.user;
    setActiveUser(finalUser);

    setRegisteredUsers((prev) =>
      prev.map((u) =>
        u.id === activeUser.id || (personKey && normalizePersonKey(u.name, u.role) === personKey)
          ? { ...finalUser, id: u.id }
          : u
      )
    );

    try {
      localStorage.setItem('noorworship_active_user_prod_v1', JSON.stringify(finalUser));
    } catch (e) {}

    await safeFirestoreWrite(
      () =>
        setDoc(
          doc(db, 'users', activeUser.id),
          sanitizeFirestoreData({
            totalXp: newXp,
            scoreYear: finalUser.scoreYear,
            lifetimeXp: finalUser.lifetimeXp,
            yearlyXpHistory: finalUser.yearlyXpHistory,
            monthlyXpHistory: finalUser.monthlyXpHistory,
            streakDays: streakResult.streakDays,
            longestStreak: streakResult.longestStreak,
            lastActiveDate: streakResult.lastActiveDate,
            ...(streakResult.streakResetDate ? { streakResetDate: streakResult.streakResetDate } : {}),
            activeDates: streakResult.activeDates,
            dailyCompletions: updatedDailyCompletions,
            ...(updatedMonthlyAmalanCounts ? { monthlyAmalanCounts: updatedMonthlyAmalanCounts } : {}),
            ...(finalUser.unlockedBadges ? { unlockedBadges: finalUser.unlockedBadges } : {}),
            ...(finalUser.unlockedBadgeXp ? { unlockedBadgeXp: finalUser.unlockedBadgeXp } : {}),
            ...(isCheckingHaidTask
              ? {
                  isHaidMode: true,
                  haidLockedForDate: localTodayStr
                }
              : {})
          }),
          { merge: true }
        ),
      { force: true }
    );

    if (task.directiveId) {
      const submissionRef = doc(db, `ibadahDirectives/${task.directiveId}/submissions`, activeUser.id);
      await safeFirestoreWrite(
        () =>
          setDoc(
            submissionRef,
            {
              studentId: activeUser.id,
              studentName: activeUser.name,
              studentAvatar: activeUser.avatar || '',
              halaqah: activeUser.halaqah || '',
              isCompleted: true,
              completedDate: localTodayStr,
              completedAt: new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }) + ' WIB'
            },
            { merge: true }
          ),
        { force: true }
      );
    }

    if (userWithBadges.newlyUnlocked.length > 0) {
      showToast(`🎉 Barakallahu fiik! Anda meraih Lencana "${userWithBadges.newlyUnlocked[0].title}"!`);
    } else if (streakResult.isNewDayStreak) {
      showToast(`${streakResult.statusMessage} (+${finalXp} XP "${task.title}")`);
    } else {
      showToast(`Alhamdulillah! +${finalXp} XP diraih untuk amalan "${task.title}" (terkunci)`);
    }

    if (googleToken && spreadsheet) {
      try {
        await logDailyTaskToSheets(googleToken, spreadsheet.id, task.title, task.category, finalXp, activeUser.name);
      } catch (e) {
        console.error('Error logging to Sheets:', e);
      }
    }
  };

  const handleAddTask = async (newTask: DailyTask) => {
    const conflictingStandard = findConflictingStandardAmalan(newTask.title);
    if (conflictingStandard) {
      showToast(
        `Amalan "${newTask.title}" sudah ada di Amalan Pasti Dept HX ("${conflictingStandard.title}"). Gunakan amalan lain.`
      );
      return;
    }

    // Amalan tambahan dari Ustadz/ah wajib dikunci khusus untuk halaqah ampuan Ustadz/ah tersebut
    const targetHalaqah =
      activeUser?.halaqah ||
      (newTask.targetHalaqah &&
      newTask.targetHalaqah !== 'Semua Halaqah' &&
      newTask.targetHalaqah !== 'Semua'
        ? newTask.targetHalaqah
        : 'Halaqah Al-Fajr');
    const directiveId = newTask.directiveId || `ibadah-${Date.now()}`;

    const taskWithDirective: DailyTask = {
      ...newTask,
      id: `task-directive-${directiveId}`,
      directiveId: directiveId,
      targetHalaqah: targetHalaqah,
      isAssigned: true
    };

    setTasks((prev) => [taskWithDirective, ...prev]);

    try {
      const taskType = newTask.type || 'yaumiyah';
      const validityDays = taskType === 'yaumiyah' ? 1 : 7;
      const now = new Date();
      const expDate = new Date(now.getTime() + validityDays * 24 * 60 * 60 * 1000);

      const newDirective = {
        id: directiveId,
        type: taskType,
        title: newTask.title,
        target: newTask.note || `Target amalan dari ${getUstadzTitle(activeUser)}`,
        xp: newTask.xp || 15,
        compliancePercent: 0,
        status: 'Aktif',
        category: newTask.category || 'Sunnah Harian',
        isRecurring: newTask.isRecurring ?? false,
        validityDays,
        expiresAt: newTask.expiresAt || expDate.toISOString(),
        targetHalaqah: targetHalaqah,
        createdBy: formatSupervisorDisplayName(activeUser?.name, activeUser?.gender),
        createdAt: newTask.createdAt || now.toISOString()
      };

      await setDoc(doc(db, 'ibadahDirectives', directiveId), newDirective, { merge: true });

      const studentMap = new Map<string, any>();
      const cleanTargetHalaqah = targetHalaqah.trim().toLowerCase();
      DEFAULT_HALAQAH_ROSTER.forEach((s) => {
        if ((s.halaqah || '').trim().toLowerCase() === cleanTargetHalaqah) {
          studentMap.set(s.id, s);
        }
      });
      if (registeredUsers && registeredUsers.length > 0) {
        registeredUsers.forEach((u) => {
          if (
            u.role === 'member' &&
            (u.halaqah || '').trim().toLowerCase() === cleanTargetHalaqah
          ) {
            studentMap.set(u.id, u);
          }
        });
      }

      for (const s of Array.from(studentMap.values())) {
        await setDoc(doc(db, `ibadahDirectives/${directiveId}/submissions`, s.id), {
          studentId: s.id,
          studentName: s.name,
          studentAvatar: s.avatar || '',
          halaqah: s.halaqah || targetHalaqah,
          isCompleted: false,
          notes: `Tugas baru diterbitkan ${getUstadzTitle(activeUser).toLowerCase()}`
        });
      }

      showToast(`Amalan "${newTask.title}" berhasil disiarkan khusus ke anggota ${targetHalaqah}!`);
    } catch (e) {
      console.error('Error saving task to Firestore:', e);
      showToast(`Amalan "${newTask.title}" ditambahkan untuk ${targetHalaqah}.`);
    }
  };

  const handleDeleteTask = (taskId: string) => {
    setTasks((prev) => prev.filter((t) => t.id !== taskId));
    showToast('Amalan halaqah berhasil dihapus.');
  };



  const handleSubmitRecitation = async (earnedXp: number, details?: { ayah: string; score: number; studentId?: string; studentName?: string }) => {
    const isDeptHX = activeUser.role === 'dept-hx' || activeUser.role === 'hq-admin';
    const isUstadz = activeUser.role === 'admin';
    const targetStudentId = details?.studentId;

    if (isDeptHX) {
      // Dept HX evaluation: Persisted to Firestore (recitationExams: totalScore + notes only),
      // strictly isolated from Klasemen Karyawan and daily Amalan Pasti checklist.
      return;
    } else if (isUstadz && targetStudentId) {
      // Ustadz evaluation: Adds XP to Karyawan for Klasemen & marks student streak!
      if (earnedXp > 0) {
        setRegisteredUsers((prev) =>
          prev.map((usr) => {
            if (usr.id === targetStudentId) {
              const studentStreak = recordDailyActivityStreak(usr);
              const studentWithXp = applyXpDeltaToUser(usr, earnedXp, new Date());
              const updatedStudent: ActiveUser = {
                ...studentWithXp,
                streakDays: studentStreak.streakDays,
                longestStreak: studentStreak.longestStreak,
                lastActiveDate: studentStreak.lastActiveDate,
                ...(studentStreak.streakResetDate ? { streakResetDate: studentStreak.streakResetDate } : {}),
                activeDates: studentStreak.activeDates
              };
              setDoc(doc(db, 'users', targetStudentId), sanitizeFirestoreData(updatedStudent), { merge: true }).catch((e) => {
                console.error('Error syncing student XP to Firestore:', e);
              });
              return updatedStudent;
            }
            return usr;
          })
        );
      }
      showToast(`Alhamdulillah! Nilai tilawah ${getUstadzTitle(activeUser)} untuk ${details?.studentName || 'Karyawan'} tersimpan.`);
      return;
    } else if (!isDeptHX && !isUstadz) {
      // Regular employee self-tilawah submission (guided by Ustadz)
      const streakResult = recordDailyActivityStreak(activeUser);
      const userWithXp = applyXpDeltaToUser(activeUser, earnedXp, new Date());
      const newXp = userWithXp.totalXp;
      setTotalXp(newXp);
      setStreakDays(streakResult.streakDays);

      const updatedUser: ActiveUser = {
        ...userWithXp,
        streakDays: streakResult.streakDays,
        longestStreak: streakResult.longestStreak,
        lastActiveDate: streakResult.lastActiveDate,
        ...(streakResult.streakResetDate ? { streakResetDate: streakResult.streakResetDate } : {}),
        activeDates: streakResult.activeDates
      };
      setActiveUser(updatedUser);

      setRegisteredUsers((prev) =>
        prev.map((u) => (u.id === activeUser.id ? updatedUser : u))
      );

      try {
        await setDoc(doc(db, 'users', activeUser.id), sanitizeFirestoreData(updatedUser), { merge: true });
        localStorage.setItem('noorworship_active_user_prod_v1', JSON.stringify(updatedUser));
      } catch (e) {}

      if (streakResult.isNewDayStreak) {
        showToast(`Alhamdulillah! ${streakResult.statusMessage} (+${earnedXp} XP Ujian Tilawah)`);
      }

      const todayStr = getLocalDateString();
      const userCompletionKey = `noorworship_completions_${activeUser.id}_${todayStr}`;
      let userCompletions: Record<string, DailyTaskCompletionRecord> = {};
      try {
        const raw = localStorage.getItem(userCompletionKey);
        if (raw) userCompletions = JSON.parse(raw);
      } catch (e) {}

      setTasks((prev) =>
        prev.map((t) => {
          if (isTilawahAmalan(t)) return t;
          const isRecitationTask =
            Boolean(t.isRecitationTest) ||
            Boolean(t.directiveId && t.directiveId.startsWith('ibadah-recitation-'));
          if (isRecitationTask) {
            userCompletions[t.id] = {
              completed: true,
              xp: t.xp,
              note: 'Telah disetor',
              completedAt: new Date().toISOString()
            };
            return { ...t, completed: true };
          }
          return t;
        })
      );
      try {
        localStorage.setItem(userCompletionKey, JSON.stringify(userCompletions));
      } catch (e) {}
    }
  };

  if (isSplashVisible) {
    return <SplashScreen isLoggedIn={isLoggedIn} activeUserName={activeUser?.name} onFinish={() => setIsSplashVisible(false)} />;
  }

  if (!isLoggedIn) {
    return (
      <>
        <AuthScreen registeredUsers={registeredUsers} onLoginSuccess={(user: ActiveUser) => handleSelectUser(user)} onRegisterNewUser={async (userData: any) => { await handleRegisterUser(userData); showToast(`Ahlan wa Sahlan, ${userData.name}! Pendaftaran berhasil.`); }} onShowToast={showToast} />
        {toastMessage && (
          <div className="fixed bottom-6 inset-x-4 mx-auto w-fit max-w-md z-[90] bg-[#293040] text-[#edf0ff] px-3.5 py-2 rounded-2xl shadow-xl flex items-center gap-2 transition-all animate-in fade-in slide-in-from-bottom-2 duration-200">
            <span className="material-symbols-outlined text-[17px] text-[#92f7c3] shrink-0">check_circle</span>
            <span className="text-xs font-semibold leading-snug line-clamp-2">{toastMessage}</span>
          </div>
        )}
      </>
    );
  }

  return (
    <div className="min-h-screen bg-[#f9f9ff] text-[#141b2b] flex flex-col font-sans selection:bg-[#c1ecd4] selection:text-[#012d1d]">
      <Header currentTab={currentTab} onOpenNotifications={() => setIsNotificationsOpen(true)} onOpenAuth={() => setIsAuthOpen(true)} onLogout={handleLogout} onOpenSplash={() => setIsSplashVisible(true)} onOpenSheets={() => setIsSheetsModalOpen(true)} isSheetsConnected={!!googleToken && !!spreadsheet} unreadCount={unreadNotifCount} currentRole={currentRole} activeUser={activeUser} />
      <main className="flex-1 flex flex-col w-full">
        {currentTab === 'worship' && (
          <WorshipScreen
            tasks={tasks}
            onToggleTask={handleToggleTask}
            onAddTask={handleAddTask}
            onDeleteTask={handleDeleteTask}
            totalXp={totalXp}
            streakDays={streakDays}
            onNavigateToRecitation={() => setCurrentTab('recitation')}
            onNavigateToLeaderboard={() => setCurrentTab('leaderboard')}
            onShowToast={showToast}
            activeUser={activeUser}
            registeredUsers={registeredUsers}
            onOpenAuth={() => setIsAuthOpen(true)}
            attendanceSessions={attendanceSessions}
            onUpdateHaidStatus={async (
              mode: 'start_haid' | 'cancel_haid' | 'end_haid',
              options?: { isAfterDzuhur?: boolean; dzuhurTimeStr?: string; periodLabel?: string }
            ) => {
              const localTodayStr = getLocalDateString();
              const personKey = normalizePersonKey(activeUser.name, activeUser.role);
              const userCompletions = getEffectiveTodayCompletions(
                activeUser,
                registeredUsers,
                localTodayStr
              );
              const hasCompletedHaidToday = Object.keys(userCompletions).some(
                (k) => k.startsWith('haid-') && Boolean(userCompletions[k]?.completed)
              );

              if (mode === 'cancel_haid' && hasCompletedHaidToday) {
                showToast(
                  '🔒 Anda sudah mencentang amalan di halaman Mutaba\'ah Haid hari ini. Tidak dapat kembali ke halaman semula tanpa tombol Selesai Haid.'
                );
                return;
              }

              const nowDate = new Date();
              const nowIso = nowDate.toISOString();
              const currentPeriod = getCurrentPrayerPeriod(nowDate);
              const resolvedPeriodLabel = options?.periodLabel || currentPeriod.periodLabel;
              const resolvedTimeStr = options?.dzuhurTimeStr || currentPeriod.timeStr;
              const hasPassedPriorWorship =
                options?.isAfterDzuhur ?? currentPeriod.hasPassedPriorWorship;

              const nextPatch: Partial<ActiveUser> =
                mode === 'start_haid'
                  ? {
                      isHaidMode: true,
                      haidStartedAt: nowIso
                    }
                  : mode === 'cancel_haid'
                  ? {
                      isHaidMode: false,
                      haidStartedAt: '',
                      haidEndedAt: '',
                      haidLockedForDate: '',
                      haidEndedAfterDzuhurDate: ''
                    }
                  : {
                      isHaidMode: false,
                      haidStartedAt: '',
                      haidEndedAt: nowIso,
                      haidEndedAfterDzuhurDate: hasPassedPriorWorship ? localTodayStr : ''
                    };

              const updatedUser: ActiveUser = {
                ...activeUser,
                ...nextPatch
              };
              setActiveUser(updatedUser);

              setRegisteredUsers((prev) => {
                const updatedList = prev.map((u) =>
                  u.id === activeUser.id ||
                  (personKey && normalizePersonKey(u.name, u.role) === personKey)
                    ? { ...u, ...nextPatch }
                    : u
                );
                try {
                  localStorage.setItem(
                    'noorworship_registered_users_prod_v1',
                    JSON.stringify(updatedList)
                  );
                } catch {}
                return updatedList;
              });

              try {
                localStorage.setItem('noorworship_active_user_prod_v1', JSON.stringify(updatedUser));
              } catch {}

              await safeFirestoreWrite(
                () =>
                  setDoc(
                    doc(db, 'users', activeUser.id),
                    sanitizeFirestoreData(nextPatch),
                    { merge: true }
                  ),
                { force: true }
              );

              if (mode === 'start_haid') {
                showToast(
                  `🌸 Mode Mutaba'ah Haid diaktifkan (patokan saat ini: ${resolvedPeriodLabel}). Jika belum mencentang amalan apa pun, Anda masih dapat kembali ke halaman semula.`
                );
              } else if (mode === 'cancel_haid') {
                showToast(
                  'Kembali ke halaman Amalan Ibadah semula (belum ada amalan haid yang dicentang).'
                );
              } else if (hasPassedPriorWorship) {
                showToast(
                  `Alhamdulillah, Selesai Haid tercatat pada ${resolvedPeriodLabel} (${resolvedTimeStr}). Amalan sebelum ${resolvedPeriodLabel} otomatis tidak dapat diisi hari ini.`
                );
              } else {
                showToast(
                  'Alhamdulillah, Selesai Haid tercatat. Daftar amalan kembali ke Amalan Ibadah Umum.'
                );
              }
            }}
          />
        )}
        {currentTab === 'recitation' && <RecitationScreen onBack={() => { if (currentRole === 'admin') setCurrentTab('admin'); else if (currentRole === 'dept-hx' || currentRole === 'hq-admin') setCurrentTab('dept-hx'); else setCurrentTab('worship'); }} onSubmitRecitation={handleSubmitRecitation} onShowToast={showToast} currentRole={currentRole} activeUser={activeUser} registeredUsers={registeredUsers} googleToken={googleToken} spreadsheetId={spreadsheet?.id} />}
        {currentTab === 'leaderboard' && <LeaderboardScreen userXp={totalXp} userStreak={streakDays} onShowToast={showToast} activeUser={activeUser} onOpenAuth={() => setIsAuthOpen(true)} registeredUsers={registeredUsers} attendanceSessions={attendanceSessions} yearEndAwardsStore={yearEndAwardsStore} />}
        {currentTab === 'admin' && <AdminScreen onShowToast={showToast} onOpenSheets={() => setIsSheetsModalOpen(true)} isSheetsConnected={!!googleToken && !!spreadsheet} onOpenAuth={() => setIsAuthOpen(true)} onAddHalaqahTask={handleAddTask} activeUser={activeUser} registeredUsers={registeredUsers} ibadahDirectives={ibadahDirectives} setIbadahDirectives={setIbadahDirectives} attendanceSessions={attendanceSessions} onSaveAttendanceSession={handleSaveAttendanceSession} onDeleteAttendanceSession={handleDeleteAttendanceSession} />}
        {currentTab === 'students' && <HalaqahStudentsScreen activeUser={activeUser} registeredUsers={registeredUsers} attendanceSessions={attendanceSessions} onShowToast={showToast} />}
        {(currentTab === 'dept-hx' || currentTab === 'hq-admin') && ((isDeptHXUnlocked || currentRole === 'dept-hx' || currentRole === 'hq-admin') ? <HQAdminScreen ibadahDirectives={ibadahDirectives} onShowToast={showToast} onOpenSheets={() => setIsSheetsModalOpen(true)} isSheetsConnected={!!googleToken && !!spreadsheet} registeredUsers={registeredUsers} onOpenRegister={() => setIsAuthOpen(true)} onRegisterSantri={handleRegisterSantriByDeptHX} onDeleteSantri={handleDeleteSantriByDeptHX} onUpdateUserHalaqah={handleUpdateUserHalaqah} onUpdateUserProfile={handleUpdateUserProfileByDeptHX} onRenameHalaqahForAll={handleRenameHalaqahForAll} onLockDeptHX={() => { setIsDeptHXUnlocked(false); setCurrentTab('leaderboard'); showToast('Akses Dept HX telah dikunci kembali.'); }} attendanceSessions={attendanceSessions} onSaveAttendanceSession={handleSaveAttendanceSession} onDeleteAttendanceSession={handleDeleteAttendanceSession} onUpdateUserPasscode={handleUpdateUserPasscode} /> : (
          <div className="flex-1 flex flex-col items-center justify-center p-6 text-center max-w-md mx-auto my-auto space-y-4 min-h-[55vh]">
            <div className="w-16 h-16 rounded-3xl bg-[#012d1d] text-[#fed488] flex items-center justify-center shadow-lg mx-auto"><span className="material-symbols-outlined text-[32px]" style={{ fontVariationSettings: "'FILL' 1" }}>admin_panel_settings</span></div>
            <div><span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-[#1b4332]/10 text-[#00452c] text-xs font-bold uppercase tracking-wider mb-2"><span className="material-symbols-outlined text-[14px]">lock</span>Area Terbatas</span><h2 className="text-xl font-bold text-[#141b2b]">Otorisasi Dept HX Diperlukan</h2><p className="text-xs text-[#717973] mt-1.5 max-w-sm leading-relaxed">Halaman ini memuat kewenangan penataan struktur halaqah, manajemen amalan, dan penerbitan SK pembimbing. Masukkan kode otorisasi untuk mengakses.</p></div>
            <div className="flex items-center gap-2.5 w-full max-w-xs pt-2"><button onClick={() => setCurrentTab(currentRole === 'admin' ? 'admin' : 'worship')} className="flex-1 py-2.5 rounded-full bg-[#f1f3ff] hover:bg-[#e4e7ff] text-[#414844] text-xs font-bold transition-colors cursor-pointer">Kembali</button><button onClick={() => setIsDeptHXPinModalOpen(true)} className="flex-1 py-2.5 rounded-full bg-[#012d1d] hover:bg-[#1b4332] text-white text-xs font-bold transition-all shadow-md active:scale-95 cursor-pointer flex items-center justify-center gap-1.5"><span className="material-symbols-outlined text-[16px]">key</span><span>Masukkan Kode</span></button></div>
          </div>
        ))}
      </main>
      <BottomNav currentTab={currentTab} currentRole={currentRole} onChangeTab={(tab: TabType) => { if (tab === 'dept-hx' || tab === 'hq-admin') { if (!isDeptHXUnlocked && currentRole !== 'dept-hx' && currentRole !== 'hq-admin') { setIsDeptHXPinModalOpen(true); return; } } if (tab === 'admin' && currentRole === 'member') { showToast('Menu Dashboard hanya dapat diakses oleh Ustadz/ah'); return; } if (tab === 'students' && currentRole === 'member') { showToast('Menu Karyawan hanya dapat diakses oleh Ustadz/ah'); return; } if (tab === 'worship' && currentRole !== 'member') { return; } setCurrentTab(tab); }} />
      <NotificationsModal
        isOpen={isNotificationsOpen}
        onClose={() => setIsNotificationsOpen(false)}
        activeUser={activeUser}
        onUnreadCountChange={setUnreadNotifCount}
        onAction={(action: string) => {
          if (action === 'open-recitation') {
            setCurrentTab('recitation');
          } else if (action === 'open-worship') {
            setCurrentTab('worship');
          } else if (action === 'open-admin') {
            setCurrentTab('admin');
          }
        }}
      />
      <AuthModal isOpen={isAuthOpen} onClose={() => setIsAuthOpen(false)} activeUser={activeUser} registeredUsers={registeredUsers} onRegisterUser={handleRegisterUser} onSelectUser={handleSelectUser} onShowToast={showToast} />
      <GoogleSheetsModal isOpen={isSheetsModalOpen} onClose={() => setIsSheetsModalOpen(false)} user={googleUser} spreadsheet={spreadsheet} onConnectGoogle={handleConnectGoogle} onDisconnectGoogle={handleDisconnectGoogle} isConnecting={isConnectingGoogle} accessToken={googleToken} onShowToast={showToast} onImportReciters={handleImportReciters} onExportAll={handleExportAllReciters} />
      <DeptHXPasscodeModal isOpen={isDeptHXPinModalOpen} onClose={() => { setIsDeptHXPinModalOpen(false); if (!isDeptHXUnlocked && (currentTab === 'dept-hx' || currentTab === 'hq-admin')) { setCurrentTab(currentRole === 'admin' ? 'admin' : 'worship'); } }} onSuccess={() => { setIsDeptHXUnlocked(true); setCurrentTab('dept-hx'); }} onShowToast={showToast} registeredUsers={registeredUsers} />
      <BadgeUnlockedModal
        isOpen={pendingBadgePopups.length > 0}
        badges={pendingBadgePopups}
        user={activeUser}
        globalRank={activeUserGlobalRank}
        yearEndAwardsStore={yearEndAwardsStore}
        onClose={() => handleDismissBadgePopups(false)}
        onViewLeaderboard={() => handleDismissBadgePopups(true)}
      />
      {toastMessage && (
        <div className="fixed bottom-20 inset-x-4 mx-auto w-fit max-w-md z-[90] bg-[#293040] text-[#edf0ff] px-3.5 py-2 rounded-2xl shadow-xl flex items-center gap-2 transition-all animate-in fade-in slide-in-from-bottom-2 duration-200">
          <span className="material-symbols-outlined text-[17px] text-[#92f7c3] shrink-0">check_circle</span>
          <span className="text-xs font-semibold leading-snug line-clamp-2">{toastMessage}</span>
        </div>
      )}
    </div>
  );
}
