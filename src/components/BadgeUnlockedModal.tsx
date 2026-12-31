import React from 'react';
import { ActiveUser } from '../types';
import {
  AchievementBadge,
  YearEndAwardsStore,
  getUserBadgeUnlockDate,
  getUserBadgeUnlockXp,
  formatBadgeDate,
  formatBadgeXp
} from '../services/badgeService';

interface BadgeUnlockedModalProps {
  isOpen: boolean;
  badges: AchievementBadge[];
  user?: ActiveUser | null;
  globalRank?: number;
  yearEndAwardsStore?: YearEndAwardsStore | null;
  onClose: () => void;
  onViewLeaderboard?: () => void;
}

export const BadgeUnlockedModal: React.FC<BadgeUnlockedModalProps> = ({
  isOpen,
  badges,
  user,
  globalRank,
  yearEndAwardsStore,
  onClose,
  onViewLeaderboard
}) => {
  if (!isOpen || !user || badges.length === 0) return null;

  const isSingle = badges.length === 1;
  const hasExclusive = badges.some((b) => b.category === 'year-end-top3');
  const leadBadge = badges[0];

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[85] bg-[#0b1324]/70 backdrop-blur-md flex items-center justify-center p-4 animate-in fade-in duration-200"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-md bg-white rounded-3xl overflow-hidden shadow-2xl border animate-in zoom-in-95 duration-200 ${
          hasExclusive ? 'border-[#d4af37]' : 'border-[#00452c]/25'
        }`}
      >
        {/* Celebratory Header Banner */}
        <div
          className={`relative px-5 pt-6 pb-5 text-center ${
            hasExclusive
              ? 'bg-gradient-to-br from-[#012d1d] via-[#1b4332] to-[#59410b] text-white'
              : 'bg-gradient-to-br from-[#012d1d] to-[#0f5132] text-white'
          }`}
        >
          {/* Decorative subtle ring pattern */}
          <div className="absolute -right-8 -top-8 w-28 h-28 rounded-full border-4 border-[#fed488]/15 pointer-events-none" />
          <div className="absolute -left-6 -bottom-10 w-24 h-24 rounded-full border-4 border-[#c1ecd4]/15 pointer-events-none" />

          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup"
            className="absolute top-3.5 right-3.5 w-8 h-8 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center transition-colors cursor-pointer"
          >
            <span className="material-symbols-outlined text-[18px]">close</span>
          </button>

          <div className="relative z-10 flex flex-col items-center">
            <div className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#fed488] text-[#6e4f0e] text-[10px] font-extrabold uppercase tracking-wider mb-3 shadow-xs">
              <span className="material-symbols-outlined text-[13px]" style={{ fontVariationSettings: "'FILL' 1" }}>
                {hasExclusive ? 'emoji_events' : 'auto_awesome'}
              </span>
              <span>
                {isSingle
                  ? hasExclusive
                    ? 'Penghargaan Eksklusif!'
                    : 'Lencana Baru Terbuka!'
                  : `${badges.length} Lencana Baru Terbuka!`}
              </span>
            </div>

            {isSingle && (
              <div
                className={`w-20 h-20 rounded-3xl flex items-center justify-center shadow-xl mb-3 ring-4 ${
                  leadBadge.category === 'year-end-top3'
                    ? 'bg-gradient-to-br from-[#fed488] via-[#d4af37] to-[#785a1a] text-white ring-[#fed488]/40'
                    : 'bg-white/15 text-[#fed488] ring-white/20 backdrop-blur-sm'
                }`}
                style={
                  leadBadge.badgeColor && leadBadge.category !== 'year-end-top3'
                    ? { backgroundColor: leadBadge.badgeColor }
                    : undefined
                }
              >
                <span
                  className="material-symbols-outlined text-[42px]"
                  style={{ fontVariationSettings: "'FILL' 1" }}
                >
                  {leadBadge.icon || 'military_tech'}
                </span>
              </div>
            )}

            <h3 className="text-lg sm:text-xl font-extrabold tracking-tight leading-snug">
              {isSingle ? `Barakallah, ${leadBadge.title}!` : `Barakallah, ${user.name}!`}
            </h3>
            <p className="text-xs text-[#d6f5e5] mt-1 max-w-xs leading-relaxed">
              {isSingle
                ? 'Selamat! Konsistensi ibadah Anda berhasil membuka pencapaian baru.'
                : 'MasyaAllah, Anda berhasil meraih beberapa lencana pencapaian baru.'}
            </p>
          </div>
        </div>

        {/* Badge Details Body */}
        <div className="p-5 space-y-3 max-h-[48vh] overflow-y-auto">
          {badges.map((badge) => {
            const isYearEnd = badge.category === 'year-end-top3';
            const unlockDate = getUserBadgeUnlockDate(user, badge, globalRank, yearEndAwardsStore);
            const unlockXp = getUserBadgeUnlockXp(user, badge, globalRank, undefined, yearEndAwardsStore);

            return (
              <div
                key={badge.id}
                className={`p-3.5 rounded-2xl border space-y-2.5 ${
                  isYearEnd
                    ? 'bg-[#fffaf0] border-[#d4af37]/60'
                    : 'bg-[#f4fcf7] border-[#00452c]/15'
                }`}
              >
                <div className="flex items-start gap-3">
                  {!isSingle && (
                    <div
                      className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 shadow-xs ${
                        isYearEnd
                          ? 'bg-gradient-to-br from-[#fed488] to-[#785a1a] text-white'
                          : 'bg-[#012d1d] text-[#fed488]'
                      }`}
                      style={
                        badge.badgeColor && !isYearEnd
                          ? { backgroundColor: badge.badgeColor }
                          : undefined
                      }
                    >
                      <span
                        className="material-symbols-outlined text-[22px]"
                        style={{ fontVariationSettings: "'FILL' 1" }}
                      >
                        {badge.icon || 'military_tech'}
                      </span>
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    {!isSingle && (
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <h4 className="text-xs sm:text-sm font-bold text-[#141b2b] leading-snug">
                          {badge.title}
                        </h4>
                        {isYearEnd && (
                          <span className="px-1.5 py-0.5 rounded-full bg-[#fed488] text-[#6e4f0e] text-[9px] font-extrabold uppercase">
                            Eksklusif
                          </span>
                        )}
                      </div>
                    )}
                    <p className="text-xs text-[#414844] leading-relaxed">
                      {badge.description}
                    </p>
                  </div>
                </div>

                <div
                  className={`flex flex-wrap items-center justify-between gap-2 pt-2 border-t text-[11px] font-bold ${
                    isYearEnd
                      ? 'border-[#d4af37]/25 text-[#785a1a]'
                      : 'border-[#00452c]/10 text-[#00452c]'
                  }`}
                >
                  <span className="inline-flex items-center gap-1">
                    <span className="material-symbols-outlined text-[15px]">event_available</span>
                    <span>{formatBadgeDate(unlockDate)}</span>
                  </span>
                  {typeof unlockXp === 'number' && (
                    <span className="inline-flex items-center gap-1 tabular-nums">
                      <span className="material-symbols-outlined text-[15px]">stars</span>
                      <span>{formatBadgeXp(unlockXp)}</span>
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Action Buttons */}
        <div className="px-5 pb-5 pt-1 flex items-center gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 py-2.5 rounded-2xl bg-[#f1f3ff] hover:bg-[#e4e7ff] text-[#414844] text-xs font-bold transition-colors cursor-pointer"
          >
            Tutup
          </button>
          {onViewLeaderboard && (
            <button
              type="button"
              onClick={onViewLeaderboard}
              className="flex-1 py-2.5 rounded-2xl bg-[#012d1d] hover:bg-[#1b4332] text-white text-xs font-bold transition-all shadow-sm cursor-pointer inline-flex items-center justify-center gap-1.5"
            >
              <span className="material-symbols-outlined text-[16px]" style={{ fontVariationSettings: "'FILL' 1" }}>
                military_tech
              </span>
              <span>Lihat Lencana</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
