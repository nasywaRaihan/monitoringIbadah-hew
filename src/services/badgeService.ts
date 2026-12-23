import { ActiveUser } from '../types';
import { getUserCurrentYearXp } from './scorePeriodService';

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

export function checkUserUnlockedBadge(
  user: ActiveUser,
  badge: AchievementBadge,
  globalRank?: number
): boolean {
  if (!user) return false;

  // 1. Jika sudah tercatat permanen di profil pengguna
  if (user.unlockedBadges && user.unlockedBadges[badge.id]) {
    return true;
  }

  // 2. Evaluasi lencana eksklusif akhir tahun untuk Top 3 Global
  if (badge.category === 'year-end-top3') {
    if (typeof globalRank === 'number' && globalRank > 0) {
      return globalRank === badge.targetValue;
    }
    return Boolean(user.monthlyAmalanCounts?.__specialBadges?.[badge.id]);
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
  globalRank?: number
): string | undefined {
  if (!user) return undefined;
  if (user.unlockedBadges && user.unlockedBadges[badge.id]) {
    return user.unlockedBadges[badge.id];
  }
  if (checkUserUnlockedBadge(user, badge, globalRank)) {
    return user.lastActiveDate || new Date().toISOString().slice(0, 10);
  }
  return undefined;
}

export function getUserBadgeUnlockXp(
  user: ActiveUser,
  badge: AchievementBadge,
  globalRank?: number,
  xpSnapshotOverride?: number
): number | undefined {
  if (!user) return undefined;
  const recorded = user.unlockedBadgeXp?.[badge.id];
  if (typeof recorded === 'number' && Number.isFinite(recorded) && recorded >= 0) {
    return recorded;
  }
  if (checkUserUnlockedBadge(user, badge, globalRank)) {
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

/**
 * Sorts badges for display. When approaching the year-end reset (H-14 to 31 Dec),
 * exclusive Top 1, 2, and 3 Global badges are always placed at the very front.
 */
export function sortBadgesForDisplay(
  badges: AchievementBadge[],
  isNearReset: boolean
): AchievementBadge[] {
  if (!isNearReset) {
    return badges;
  }
  const top3Badges = badges
    .filter((b) => b.category === 'year-end-top3')
    .sort((a, b) => (a.targetValue || 99) - (b.targetValue || 99));
  const otherBadges = badges.filter((b) => b.category !== 'year-end-top3');
  return [...top3Badges, ...otherBadges];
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
  const todayStr = currentDateStr || new Date().toISOString().slice(0, 10);
  const resolvedXp =
    typeof earnedXpSnapshot === 'number' && Number.isFinite(earnedXpSnapshot)
      ? Math.max(0, Math.round(earnedXpSnapshot * 100) / 100)
      : getUserCurrentYearXp(user);
  let changed = false;

  badges.forEach((badge) => {
    if (!currentMap[badge.id]) {
      if (checkUserUnlockedBadge(user, badge, globalRank)) {
        const unlockDate = user.lastActiveDate || todayStr;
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
