import { ActiveUser } from '../types';
import { getUserCurrentYearXp, getUserXpForPeriod } from './scorePeriodService';

export interface AchievementBadge {
  id: string;
  title: string;
  description: string;
  icon: string; // Material symbol name e.g. 'military_tech', 'local_fire_department', 'star', etc.
  category: 'xp' | 'streak' | 'amalan' | 'special' | 'year-end-top3';
  targetValue: number;
  targetAmalanId?: string; // Optional specific amalan canonical id
  badgeColor?: string; // Optional styling accent
}

export const DEFAULT_ACHIEVEMENT_BADGES: AchievementBadge[] = [
  // Lencana Paling Eksklusif Akhir Tahun (Apresiasi Tertinggi Top 3 Global)
  {
    id: 'badge-top1-yearly',
    title: 'Juara 1 Global (Muttaqin Utama)',
    description: 'Apresiasi tertinggi & paling eksklusif akhir tahun untuk Karyawan Peringkat 1 Global dengan akumulasi nilai tertinggi se-Indonesia.',
    icon: 'workspace_premium',
    category: 'year-end-top3',
    targetValue: 1,
    badgeColor: '#b8860b'
  },
  {
    id: 'badge-top2-yearly',
    title: 'Juara 2 Global (Mujahid Teladan)',
    description: 'Apresiasi prestisius akhir tahun untuk Karyawan Peringkat 2 Global atas kesungguhan istiqomah ibadah tertinggi kedua nasional.',
    icon: 'military_tech',
    category: 'year-end-top3',
    targetValue: 2,
    badgeColor: '#708090'
  },
  {
    id: 'badge-top3-yearly',
    title: 'Juara 3 Global (Fursanul Khairat)',
    description: 'Apresiasi prestisius akhir tahun untuk Karyawan Peringkat 3 Global yang senantiasa berpacu dalam kebaikan (Fastabiqul Khairat).',
    icon: 'social_leaderboard',
    category: 'year-end-top3',
    targetValue: 3,
    badgeColor: '#a0522d'
  },
  // Lencana Istiqomah Harian (Streak)
  {
    id: 'badge-streak-7',
    title: 'Pejuang Istiqomah',
    description: 'Pertahankan streak mutabaah ibadah harian selama 7 hari berturut-turut.',
    icon: 'local_fire_department',
    category: 'streak',
    targetValue: 7,
    badgeColor: '#00452c'
  },
  {
    id: 'badge-streak-30',
    title: 'Muttaqin Sejati',
    description: 'Capai streak ibadah harian yang luar biasa hingga 30 hari tanpa putus.',
    icon: 'military_tech',
    category: 'streak',
    targetValue: 30,
    badgeColor: '#775a19'
  },
  // Lencana Akumulasi XP
  {
    id: 'badge-xp-500',
    title: 'Bintang Mutabaah I',
    description: 'Kumpulkan total 500 XP dari berbagai amalan ibadah wajib dan sunnah.',
    icon: 'star',
    category: 'xp',
    targetValue: 500,
    badgeColor: '#012d1d'
  },
  {
    id: 'badge-xp-2000',
    title: 'Bintang Mutabaah II',
    description: 'Raih prestasi tinggi dengan mengumpulkan total 2.000 XP mutabaah.',
    icon: 'workspace_premium',
    category: 'xp',
    targetValue: 2000,
    badgeColor: '#00452c'
  },
  // Lencana Pengerjaan Amalan Spesifik
  {
    id: 'badge-tilawah-10',
    title: 'Pegiat Al-Qur`an',
    description: 'Selesaikan pengerjaan amalan Tilawah Al-Qur`an sebanyak minimal 10 kali.',
    icon: 'menu_book',
    category: 'amalan',
    targetValue: 10,
    targetAmalanId: 'paten-tilawah',
    badgeColor: '#775a19'
  }
];

const STORAGE_KEY_BADGES = 'noorworship_stored_badges_prod_v1';

export function getStoredBadges(): AchievementBadge[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_BADGES);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        // Otomatis sinkronkan lencana bawaan baru jika belum ada di penyimpanan lokal
        const existingIds = new Set(parsed.map((b: AchievementBadge) => b.id));
        const missingDefaults = DEFAULT_ACHIEVEMENT_BADGES.filter((b) => !existingIds.has(b.id));
        if (missingDefaults.length > 0) {
          const merged = [...parsed, ...missingDefaults];
          localStorage.setItem(STORAGE_KEY_BADGES, JSON.stringify(merged));
          return merged;
        }
        return parsed;
      }
    }
  } catch {}
  return DEFAULT_ACHIEVEMENT_BADGES;
}

export function saveStoredBadges(badges: AchievementBadge[]): void {
  try {
    localStorage.setItem(STORAGE_KEY_BADGES, JSON.stringify(badges));
  } catch {}
}

export interface YearEndAwardWinner {
  userId: string;
  name: string;
  halaqah?: string;
  xp: number;
}

export interface YearEndAwardRecord {
  year: number;
  awardedAt: string; // `${year}-12-31T23:59:59`
  winners: {
    '1'?: YearEndAwardWinner;
    '2'?: YearEndAwardWinner;
    '3'?: YearEndAwardWinner;
  };
}

export interface YearEndAwardsStore {
  latestAwardedYear?: number;
  awards?: Record<string, YearEndAwardRecord>;
}

export function getLatestYearEndAward(
  store?: YearEndAwardsStore | null
): YearEndAwardRecord | undefined {
  if (!store?.awards) return undefined;
  if (store.latestAwardedYear && store.awards[String(store.latestAwardedYear)]) {
    return store.awards[String(store.latestAwardedYear)];
  }
  const years = Object.keys(store.awards)
    .map((y) => Number(y))
    .filter((y) => Number.isFinite(y))
    .sort((a, b) => b - a);
  if (years.length === 0) return undefined;
  return store.awards[String(years[0])];
}

export function computeYearEndTop3Winners(
  employees: ActiveUser[],
  targetYear: number,
  badges: AchievementBadge[]
): Array<{
  rank: 1 | 2 | 3;
  badge: AchievementBadge;
  user: ActiveUser;
  xp: number;
}> {
  const members = employees.filter((u) => u && u.role === 'member' && u.id);
  const ranked = members
    .map((u) => ({
      user: u,
      xp: getUserXpForPeriod(u, `year:${targetYear}`)
    }))
    .filter((entry) => entry.xp > 0)
    .sort((a, b) => {
      const xpDiff = b.xp - a.xp;
      if (xpDiff !== 0) return xpDiff;
      const streakDiff = (b.user.streakDays || 0) - (a.user.streakDays || 0);
      if (streakDiff !== 0) return streakDiff;
      return (a.user.name || '').localeCompare(b.user.name || '', 'id');
    })
    .slice(0, 3);

  const results: Array<{
    rank: 1 | 2 | 3;
    badge: AchievementBadge;
    user: ActiveUser;
    xp: number;
  }> = [];

  ranked.forEach((entry, idx) => {
    const rank = (idx + 1) as 1 | 2 | 3;
    const badge = badges.find(
      (b) => b.category === 'year-end-top3' && b.targetValue === rank
    );
    if (badge) {
      results.push({
        rank,
        badge,
        user: entry.user,
        xp: Math.round(entry.xp * 100) / 100
      });
    }
  });

  return results;
}

export function getYearEndPopupKey(badge: AchievementBadge, year?: number): string {
  if (badge.category === 'year-end-top3' && year) {
    return `${badge.id}@${year}`;
  }
  return badge.id;
}

export function checkUserUnlockedBadge(
  user: ActiveUser,
  badge: AchievementBadge,
  _globalRank?: number,
  yearEndAwardsStore?: YearEndAwardsStore | null
): boolean {
  if (!user) return false;

  // 1. Lencana eksklusif akhir tahun Top 3 Global:
  // HANYA diberikan di akhir tahun (31 Des pukul 24:00) & tampil mulai 1 Januari
  // sebagai hasil resmi tahun sebelumnya — tepat 1 orang per peringkat (#1, #2, #3).
  // DILARANG auto-unlock dari peringkat sementara di tengah tahun!
  if (badge.category === 'year-end-top3') {
    const rankKey = String(badge.targetValue) as '1' | '2' | '3';
    const latestAward = getLatestYearEndAward(yearEndAwardsStore);
    if (latestAward) {
      return latestAward.winners?.[rankKey]?.userId === user.id;
    }
    // Jika data resmi yearEndAwards sudah dimuat dan belum ada penetapan akhir tahun,
    // pastikan tidak ada pemenang prematur dari bug tengah tahun sebelumnya.
    if (yearEndAwardsStore !== undefined && yearEndAwardsStore !== null) {
      return false;
    }
    return Boolean(user.monthlyAmalanCounts?.__specialBadges?.[badge.id]);
  }

  // 2. Jika sudah tercatat permanen di profil pengguna (lencana reguler)
  if (user.unlockedBadges && user.unlockedBadges[badge.id]) {
    return true;
  }

  // 3. Evaluasi streak
  if (badge.category === 'streak') {
    const streak = user.streakDays || 0;
    return streak >= badge.targetValue;
  }

  // 4. Evaluasi XP
  if (badge.category === 'xp') {
    const currentXp = getUserCurrentYearXp(user);
    const lifetimeXp = user.lifetimeXp || user.totalXp || 0;
    return currentXp >= badge.targetValue || lifetimeXp >= badge.targetValue;
  }

  // 5. Evaluasi amalan spesifik
  if (badge.category === 'amalan') {
    const targetId = badge.targetAmalanId;
    if (!targetId || !user.monthlyAmalanCounts) return false;
    let totalCount = 0;
    Object.values(user.monthlyAmalanCounts).forEach((monthMap) => {
      if (monthMap && typeof monthMap === 'object') {
        totalCount += Number(monthMap[targetId]) || 0;
      }
    });
    return totalCount >= badge.targetValue;
  }

  // 6. Evaluasi lencana khusus / admin
  if (badge.category === 'special') {
    return Boolean(user.monthlyAmalanCounts?.__specialBadges?.[badge.id]);
  }

  return false;
}

export function getUserBadgeUnlockDate(
  user: ActiveUser,
  badge: AchievementBadge,
  globalRank?: number,
  yearEndAwardsStore?: YearEndAwardsStore | null
): string | undefined {
  if (!user) return undefined;
  if (badge.category === 'year-end-top3') {
    const latestAward = getLatestYearEndAward(yearEndAwardsStore);
    const rankKey = String(badge.targetValue) as '1' | '2' | '3';
    if (latestAward && latestAward.winners?.[rankKey]?.userId === user.id) {
      return latestAward.awardedAt || `${latestAward.year}-12-31T23:59:59`;
    }
    if (checkUserUnlockedBadge(user, badge, globalRank, yearEndAwardsStore)) {
      return user.unlockedBadges?.[badge.id];
    }
    return undefined;
  }
  if (user.unlockedBadges && user.unlockedBadges[badge.id]) {
    return user.unlockedBadges[badge.id];
  }
  if (checkUserUnlockedBadge(user, badge, globalRank, yearEndAwardsStore)) {
    return user.lastActiveDate || new Date().toISOString().slice(0, 10);
  }
  return undefined;
}

export function getUserBadgeUnlockXp(
  user: ActiveUser,
  badge: AchievementBadge,
  globalRank?: number,
  xpSnapshotOverride?: number,
  yearEndAwardsStore?: YearEndAwardsStore | null
): number | undefined {
  if (!user) return undefined;
  if (badge.category === 'year-end-top3') {
    const latestAward = getLatestYearEndAward(yearEndAwardsStore);
    const rankKey = String(badge.targetValue) as '1' | '2' | '3';
    if (latestAward && latestAward.winners?.[rankKey]?.userId === user.id) {
      return latestAward.winners[rankKey]?.xp;
    }
    if (!checkUserUnlockedBadge(user, badge, globalRank, yearEndAwardsStore)) {
      return undefined;
    }
  }
  const recorded = user.unlockedBadgeXp?.[badge.id];
  if (typeof recorded === 'number' && Number.isFinite(recorded) && recorded >= 0) {
    return recorded;
  }
  if (checkUserUnlockedBadge(user, badge, globalRank, yearEndAwardsStore)) {
    if (typeof xpSnapshotOverride === 'number' && Number.isFinite(xpSnapshotOverride) && xpSnapshotOverride >= 0) {
      return Math.round(xpSnapshotOverride * 100) / 100;
    }
    return getUserCurrentYearXp(user);
  }
  return undefined;
}

export function formatBadgeXp(xp?: number): string {
  if (typeof xp !== 'number' || !Number.isFinite(xp)) return '0 XP';
  return `${Math.round(xp).toLocaleString('id-ID')} XP`;
}

export function formatBadgeDate(dateStr?: string): string {
  if (!dateStr) return 'Tercatat';
  try {
    if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
      const [y, m, d] = dateStr.split('-').map(Number);
      const dateObj = new Date(y, m - 1, d);
      return dateObj.toLocaleDateString('id-ID', {
        day: 'numeric',
        month: 'short',
        year: 'numeric'
      });
    }
    const d = new Date(dateStr);
    if (!isNaN(d.getTime())) {
      return d.toLocaleDateString('id-ID', {
        day: 'numeric',
        month: 'short',
        year: 'numeric'
      });
    }
  } catch {}
  return dateStr;
}

function parseBadgeTimestamp(dateStr?: string): number {
  if (!dateStr) return 0;
  const parsed = Date.parse(dateStr);
  return Number.isFinite(parsed) ? parsed : 0;
}

export interface BadgeRecipient {
  user: ActiveUser;
  unlockDate?: string;
  unlockXp?: number;
  globalRank?: number;
}

export function getBadgeRecipients(
  badge: AchievementBadge,
  employees: ActiveUser[],
  globalRankMap?: Map<string, number>,
  yearEndAwardsStore?: YearEndAwardsStore | null
): BadgeRecipient[] {
  // Untuk 3 lencana eksklusif akhir tahun, pastikan tepat 1 pemenang resmi per peringkat
  if (badge.category === 'year-end-top3') {
    const latestAward = getLatestYearEndAward(yearEndAwardsStore);
    const rankKey = String(badge.targetValue) as '1' | '2' | '3';
    if (latestAward) {
      const winner = latestAward.winners?.[rankKey];
      if (!winner?.userId) return [];
      const matchedUser =
        employees.find((emp) => emp.id === winner.userId) ||
        ({
          id: winner.userId,
          name: winner.name,
          halaqah: winner.halaqah || 'Tanpa Halaqah',
          role: 'member',
          totalXp: 0,
          streakDays: 0
        } as ActiveUser);
      return [
        {
          user: matchedUser,
          unlockDate: latestAward.awardedAt || `${latestAward.year}-12-31T23:59:59`,
          unlockXp: winner.xp,
          globalRank: badge.targetValue
        }
      ];
    }
    if (yearEndAwardsStore !== undefined && yearEndAwardsStore !== null) {
      return [];
    }
  }

  const recipients: BadgeRecipient[] = [];
  employees.forEach((emp) => {
    const rank = globalRankMap?.get(emp.id);
    if (checkUserUnlockedBadge(emp, badge, rank, yearEndAwardsStore)) {
      recipients.push({
        user: emp,
        unlockDate: getUserBadgeUnlockDate(emp, badge, rank, yearEndAwardsStore),
        unlockXp: getUserBadgeUnlockXp(emp, badge, rank, undefined, yearEndAwardsStore),
        globalRank: rank
      });
    }
  });
  const sorted = recipients.sort((a, b) => {
    const dateDiff = parseBadgeTimestamp(b.unlockDate) - parseBadgeTimestamp(a.unlockDate);
    if (dateDiff !== 0) return dateDiff;
    const xpDiff = (b.unlockXp || 0) - (a.unlockXp || 0);
    if (xpDiff !== 0) return xpDiff;
    return (a.user.name || '').localeCompare(b.user.name || '', 'id');
  });
  return badge.category === 'year-end-top3' ? sorted.slice(0, 1) : sorted;
}

/**
 * Sorts badges for display:
 * - When approaching the year-end reset (H-14 to 31 Dec), Top 1, 2, and 3 Global badges
 *   are pinned at the very front (1 -> 2 -> 3).
 * - Unlocked badges appear first, ordered by most recently earned (newest timestamp first).
 * - Locked badges follow in their original order.
 */
export function sortBadgesForDisplay(
  badges: AchievementBadge[],
  isNearReset: boolean,
  user?: ActiveUser | null,
  globalRank?: number,
  yearEndAwardsStore?: YearEndAwardsStore | null
): AchievementBadge[] {
  const pinnedTop3 = isNearReset
    ? badges
        .filter((b) => b.category === 'year-end-top3')
        .sort((a, b) => (a.targetValue || 99) - (b.targetValue || 99))
    : [];
  const pinnedIds = new Set(pinnedTop3.map((b) => b.id));
  const remaining = badges.filter((b) => !pinnedIds.has(b.id));

  if (!user) {
    return [...pinnedTop3, ...remaining];
  }

  const unlocked: { badge: AchievementBadge; ts: number; idx: number }[] = [];
  const locked: AchievementBadge[] = [];

  remaining.forEach((badge, idx) => {
    if (checkUserUnlockedBadge(user, badge, globalRank, yearEndAwardsStore)) {
      const dateStr =
        getUserBadgeUnlockDate(user, badge, globalRank, yearEndAwardsStore) ||
        user.unlockedBadges?.[badge.id];
      unlocked.push({ badge, ts: parseBadgeTimestamp(dateStr), idx });
    } else {
      locked.push(badge);
    }
  });

  unlocked.sort((a, b) => {
    if (b.ts !== a.ts) return b.ts - a.ts;
    return a.idx - b.idx;
  });

  return [...pinnedTop3, ...unlocked.map((entry) => entry.badge), ...locked];
}

const SEEN_BADGE_POPUPS_PREFIX = 'noorworship_seen_badge_popups_v1_';

export function getLocalSeenBadgeIds(userId?: string): string[] {
  if (!userId) return [];
  try {
    const raw = localStorage.getItem(`${SEEN_BADGE_POPUPS_PREFIX}${userId}`);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.filter((id): id is string => typeof id === 'string');
      }
    }
  } catch {}
  return [];
}

export function saveLocalSeenBadgeIds(userId: string, ids: string[]): void {
  if (!userId) return;
  try {
    const unique = Array.from(new Set(ids));
    localStorage.setItem(`${SEEN_BADGE_POPUPS_PREFIX}${userId}`, JSON.stringify(unique));
  } catch {}
}

export function getUnseenUnlockedBadges(
  user: ActiveUser,
  badges: AchievementBadge[],
  globalRank?: number,
  yearEndAwardsStore?: YearEndAwardsStore | null
): AchievementBadge[] {
  if (!user || !user.id) return [];
  const latestAward = getLatestYearEndAward(yearEndAwardsStore);
  const seenSet = new Set([
    ...getLocalSeenBadgeIds(user.id),
    ...(Array.isArray(user.seenBadgePopups) ? user.seenBadgePopups : [])
  ]);

  const unseen = badges
    .filter((badge) => {
      if (!checkUserUnlockedBadge(user, badge, globalRank, yearEndAwardsStore)) return false;
      const popupKey = getYearEndPopupKey(badge, latestAward?.year);
      return !seenSet.has(popupKey);
    })
    .map((badge) => ({
      badge,
      ts: parseBadgeTimestamp(
        getUserBadgeUnlockDate(user, badge, globalRank, yearEndAwardsStore)
      )
    }));

  unseen.sort((a, b) => b.ts - a.ts);
  return unseen.map((item) => item.badge);
}

export function syncUserBadges(
  user: ActiveUser,
  badges: AchievementBadge[],
  currentDateStr?: string,
  globalRank?: number,
  earnedXpSnapshot?: number
): { user: ActiveUser; newlyUnlocked: AchievementBadge[] } {
  if (!user) return { user, newlyUnlocked: [] };
  const currentMap = { ...(user.unlockedBadges || {}) };
  const currentXpMap = { ...(user.unlockedBadgeXp || {}) };
  const newlyUnlocked: AchievementBadge[] = [];
  const nowIso = new Date().toISOString();
  const resolvedXp =
    typeof earnedXpSnapshot === 'number' && Number.isFinite(earnedXpSnapshot)
      ? Math.max(0, Math.round(earnedXpSnapshot * 100) / 100)
      : getUserCurrentYearXp(user);
  let changed = false;

  badges.forEach((badge) => {
    // Jangan pernah auto-berikan lencana Top 3 Global saat mengerjakan amalan harian!
    // Lencana tersebut hanya diberikan otomatis pada akhir tahun (31 Des 24:00 -> tampil 1 Jan).
    if (badge.category === 'year-end-top3') {
      return;
    }

    if (!currentMap[badge.id]) {
      if (checkUserUnlockedBadge(user, badge, globalRank)) {
        // Store full ISO timestamp so badges unlocked on the same day sort newest-first accurately
        const unlockDate =
          currentDateStr && currentDateStr.includes('T') ? currentDateStr : nowIso;
        currentMap[badge.id] = unlockDate;
        currentXpMap[badge.id] = resolvedXp;
        newlyUnlocked.push(badge);
        changed = true;
      }
    } else if (currentXpMap[badge.id] === undefined) {
      currentXpMap[badge.id] = resolvedXp;
      changed = true;
    }
  });

  if (changed) {
    return {
      user: {
        ...user,
        unlockedBadges: currentMap,
        unlockedBadgeXp: currentXpMap
      },
      newlyUnlocked
    };
  }
  return { user, newlyUnlocked: [] };
}
