import React from 'react';
import { ActiveUser } from '../types';
import {
  AchievementBadge,
  checkUserUnlockedBadge,
  getUserBadgeUnlockDate,
  getUserBadgeUnlockXp,
  formatBadgeDate,
  formatBadgeXp
} from '../services/badgeService';
import { getUserCurrentYearXp } from '../services/scorePeriodService';

interface BadgeDetailModalProps {
  badge: AchievementBadge | null;
  isOpen: boolean;
  onClose: () => void;
  user?: ActiveUser | null;
  globalRank?: number;
}

export const BadgeDetailModal: React.FC<BadgeDetailModalProps> = ({
  badge,
  isOpen,
  onClose,
  user,
  globalRank
}) => {
  if (!isOpen || !badge) return null;

  const unlocked = user ? checkUserUnlockedBadge(user, badge, globalRank) : false;
  const unlockDate = user ? getUserBadgeUnlockDate(user, badge, globalRank) : undefined;
  const unlockXp = user ? getUserBadgeUnlockXp(user, badge, globalRank) : undefined;
  const isYearEnd = badge.category === 'year-end-top3';

  // Calculate user progress
  const streak = user?.streakDays || 0;
  const xp = user ? getUserCurrentYearXp(user) : 0;
  let amalanCount = 0;
  if (badge.category === 'amalan' && badge.targetAmalanId && user?.monthlyAmalanCounts) {
    Object.values(user.monthlyAmalanCounts).forEach((m) => {
      amalanCount += Number(m[badge.targetAmalanId!]) || 0;
    });
  }

  let progressPercentage = 0;
  let progressLabel = '';
  let requirementLabel = '';

  if (isYearEnd) {
    requirementLabel = `Peringkat #${badge.targetValue} Tertinggi Global (Akhir Tahun)`;
    if (unlocked) {
      progressPercentage = 100;
      progressLabel = `Peringkat #${badge.targetValue} Global (Terpenuhi)`;
    } else if (globalRank) {
      progressPercentage = globalRank <= badge.targetValue ? 100 : Math.max(10, Math.round((badge.targetValue / globalRank) * 100));
      progressLabel = `Peringkat #${globalRank} Global saat ini`;
    } else {
      progressPercentage = 0;
      progressLabel = 'Belum masuk klasemen global';
    }
  } else if (badge.category === 'streak') {
    requirementLabel = `${badge.targetValue} Hari Istiqomah Mutabaah`;
    progressPercentage = Math.min(100, Math.round((streak / badge.targetValue) * 100));
    progressLabel = `${streak} dari ${badge.targetValue} Hari (${progressPercentage}%)`;
  } else if (badge.category === 'xp') {
    requirementLabel = `${badge.targetValue.toLocaleString('id-ID')} Total XP Ibadah`;
    progressPercentage = Math.min(100, Math.round((xp / badge.targetValue) * 100));
    progressLabel = `${xp.toLocaleString('id-ID')} dari ${badge.targetValue.toLocaleString('id-ID')} XP (${progressPercentage}%)`;
  } else if (badge.category === 'amalan') {
    requirementLabel = `${badge.targetValue}x Pengerjaan Amalan Terdata`;
    progressPercentage = Math.min(100, Math.round((amalanCount / badge.targetValue) * 100));
    progressLabel = `${amalanCount} dari ${badge.targetValue} Kali (${progressPercentage}%)`;
  } else {
    requirementLabel = 'Apresiasi Khusus Dewan Pengawas / Dept HX';
    progressPercentage = unlocked ? 100 : 0;
    progressLabel = unlocked ? 'Telah Dianugerahi' : 'Belum Dianugerahi';
  }

  const getCategoryBadgeInfo = () => {
    switch (badge.category) {
      case 'year-end-top3':
        return {
          title: 'Lencana Eksklusif Akhir Tahun',
          icon: 'workspace_premium',
          bg: 'bg-[#fff8eb] text-[#785a1a] border border-[#fed488]',
          badgePill: 'bg-[#fed488] text-[#785a1a]'
        };
      case 'streak':
        return {
          title: 'Lencana Istiqomah Harian',
          icon: 'local_fire_department',
          bg: 'bg-[#fef2f2] text-[#991b1b] border border-[#fecaca]',
          badgePill: 'bg-[#fee2e2] text-[#991b1b]'
        };
      case 'xp':
        return {
          title: 'Lencana Akumulasi XP',
          icon: 'stars',
          bg: 'bg-[#eff6ff] text-[#1e40af] border border-[#bfdbfe]',
          badgePill: 'bg-[#dbeafe] text-[#1e40af]'
        };
      case 'amalan':
        return {
          title: 'Lencana Pengerjaan Amalan',
          icon: 'menu_book',
          bg: 'bg-[#f0fdf4] text-[#166534] border border-[#bbf7d0]',
          badgePill: 'bg-[#dcfce7] text-[#166534]'
        };
      default:
        return {
          title: 'Lencana Kehormatan Khusus',
          icon: 'award_star',
          bg: 'bg-[#faf5ff] text-[#6b21a8] border border-[#e9d5ff]',
          badgePill: 'bg-[#f3e8ff] text-[#6b21a8]'
        };
    }
  };

  const catInfo = getCategoryBadgeInfo();

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[75] bg-[#141b2b]/60 backdrop-blur-md flex items-center justify-center p-4 animate-in fade-in duration-200"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-md bg-white rounded-3xl p-5 sm:p-6 shadow-2xl border transition-all space-y-4 animate-in zoom-in-95 duration-150 relative overflow-hidden ${
          isYearEnd
            ? 'border-[#fed488] ring-2 ring-[#fed488]/40'
            : 'border-[#1b4332]/15'
        }`}
      >
        {/* Subtle Decorative Background for Year-End Badges */}
        {isYearEnd && (
          <div className="absolute top-0 right-0 left-0 h-2 bg-gradient-to-r from-[#fed488] via-[#e9c176] to-[#785a1a]" />
        )}

        {/* Modal Header */}
        <div className="flex items-start justify-between gap-3 pt-1">
          <div className="flex items-center gap-2">
            <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold ${catInfo.bg}`}>
              <span className="material-symbols-outlined text-[14px]">{catInfo.icon}</span>
              <span>{catInfo.title}</span>
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-[#f1f3ff] hover:bg-[#e4e7ff] text-[#414844] flex items-center justify-center transition-colors cursor-pointer shrink-0"
            aria-label="Tutup Detail"
          >
            <span className="material-symbols-outlined text-[18px]">close</span>
          </button>
        </div>

        {/* Badge Hero Visual */}
        <div className="flex flex-col items-center text-center pt-2">
          <div className="relative mb-3">
            <div
              className={`w-20 h-20 sm:w-24 sm:h-24 rounded-3xl flex items-center justify-center shadow-lg transition-transform ${
                unlocked
                  ? isYearEnd
                    ? 'bg-gradient-to-br from-[#fed488] via-[#d4af37] to-[#785a1a] text-white ring-4 ring-[#fed488]/40'
                    : 'bg-[#012d1d] text-[#fed488] ring-4 ring-[#012d1d]/15'
                  : 'bg-[#e4e6ed] text-[#717973]'
              }`}
              style={unlocked && badge.badgeColor && !isYearEnd ? { backgroundColor: badge.badgeColor } : undefined}
            >
              <span
                className="material-symbols-outlined text-[42px] sm:text-[48px]"
                style={{ fontVariationSettings: unlocked ? "'FILL' 1" : "'FILL' 0" }}
              >
                {badge.icon || 'military_tech'}
              </span>
            </div>

            {/* Floating Status Emblem */}
            <div
              className={`absolute -bottom-2 -right-2 px-2.5 py-0.5 rounded-full text-[10px] font-extrabold flex items-center gap-1 shadow-md border ${
                unlocked
                  ? 'bg-[#00452c] text-[#92f7c3] border-[#00452c]'
                  : 'bg-white text-[#717973] border-gray-200'
              }`}
            >
              <span
                className="material-symbols-outlined text-[12px]"
                style={{ fontVariationSettings: unlocked ? "'FILL' 1" : "'FILL' 0" }}
              >
                {unlocked ? 'verified' : 'lock'}
              </span>
              <span>{unlocked ? 'Diraih' : 'Terkunci'}</span>
            </div>
          </div>

          <h3 className="text-lg sm:text-xl font-bold text-[#141b2b] tracking-tight leading-snug">
            {badge.title}
          </h3>

          <p className="text-xs text-[#414844] mt-1.5 leading-relaxed max-w-sm">
            {badge.description}
          </p>
        </div>

        {/* Date Acquired & XP Snapshot Banner (if unlocked) */}
        {unlocked && (
          <div
            className={`p-3 rounded-2xl border space-y-2 text-xs ${
              isYearEnd
                ? 'bg-[#fff8eb] border-[#d4af37]/50'
                : 'bg-[#e9fbf2] border-[#00452c]/20'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className={`flex items-center gap-2 font-bold ${isYearEnd ? 'text-[#785a1a]' : 'text-[#00452c]'}`}>
                <span className="material-symbols-outlined text-[18px]">event_available</span>
                <span>Tanggal Diraih</span>
              </div>
              <span className="font-extrabold text-[#012d1d] tabular-nums">
                {formatBadgeDate(unlockDate)}
              </span>
            </div>
            {typeof unlockXp === 'number' && (
              <div
                className={`flex items-center justify-between gap-2 pt-2 border-t ${
                  isYearEnd ? 'border-[#d4af37]/25' : 'border-[#00452c]/15'
                }`}
              >
                <div className={`flex items-center gap-2 font-bold ${isYearEnd ? 'text-[#785a1a]' : 'text-[#00452c]'}`}>
                  <span className="material-symbols-outlined text-[18px]">stars</span>
                  <span>{isYearEnd ? 'Poin XP Tercatat' : 'XP Saat Meraih'}</span>
                </div>
                <span className="font-extrabold text-[#012d1d] tabular-nums">
                  {formatBadgeXp(unlockXp)}
                </span>
              </div>
            )}
          </div>
        )}

        {/* Requirements & Realtime Progress Card */}
        <div className="p-4 rounded-2xl bg-[#f8f9ff] border border-[#1b4332]/10 space-y-2.5 text-xs">
          <div className="flex items-center justify-between">
            <span className="text-[#717973] font-semibold">Syarat Memperoleh:</span>
            <span className="font-bold text-[#141b2b] text-right">{requirementLabel}</span>
          </div>

          <div className="space-y-1 pt-1">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-[#414844] font-medium">Progres Anda:</span>
              <span className={`font-bold tabular-nums ${unlocked ? 'text-[#00452c]' : 'text-[#775a19]'}`}>
                {progressLabel}
              </span>
            </div>

            {/* Progress Bar */}
            <div className="w-full h-2 rounded-full bg-[#e4e7ff] overflow-hidden">
              <div
                className={`h-full transition-all duration-500 rounded-full ${
                  unlocked
                    ? 'bg-[#00452c]'
                    : isYearEnd
                    ? 'bg-[#fed488]'
                    : 'bg-[#775a19]'
                }`}
                style={{ width: `${Math.min(100, Math.max(0, progressPercentage))}%` }}
              />
            </div>
          </div>
        </div>

        {/* Exclusive Tips / Hikmah Note */}
        <div
          className={`p-3 rounded-2xl text-[11px] leading-relaxed flex items-start gap-2.5 ${
            isYearEnd
              ? 'bg-[#fff8ef] border border-[#fed488]/80 text-[#785a1a]'
              : 'bg-emerald-50/70 border border-emerald-200/60 text-emerald-950'
          }`}
        >
          <span className="material-symbols-outlined text-[18px] shrink-0 mt-0.5">
            {isYearEnd ? 'emoji_events' : 'lightbulb'}
          </span>
          <div>
            <strong className="block font-bold mb-0.5">
              {isYearEnd ? 'Prestasi Eksklusif Akhir Tahun:' : 'Kunci Istiqomah:'}
            </strong>
            <span>
              {isYearEnd
                ? 'Lencana ini merupakan penghargaan tertinggi tahunan bagi 3 karyawan terbaik nasional. Terus tingkatkan amalan harian, presensi tepat waktu, dan tilawah untuk mempertahankan posisi podium global Anda hingga pergantian tahun!'
                : 'Istiqomah dalam amal yang sedikit namun berkelanjutan lebih dicintai Allah SWT. Jadikan mutabaah harian sebagai sarana mendekatkan diri dan Fastabiqul Khairat.'}
            </span>
          </div>
        </div>

        {/* Action Button */}
        <button
          type="button"
          onClick={onClose}
          className="w-full py-3 rounded-2xl bg-[#012d1d] hover:bg-[#1b4332] text-white text-xs font-bold transition-all shadow-sm cursor-pointer"
        >
          Tutup Detail Lencana
        </button>
      </div>
    </div>
  );
};
