import React, { useState } from 'react';
import { ActiveUser } from '../types';
import {
  AchievementBadge,
  YearEndAwardsStore,
  getStoredBadges,
  checkUserUnlockedBadge,
  getUserBadgeUnlockDate,
  getUserBadgeUnlockXp,
  getBadgeRecipients,
  formatBadgeDate,
  formatBadgeXp,
  sortBadgesForDisplay
} from '../services/badgeService';
import { getUserCurrentYearXp, getYearlyResetNoticeInfo } from '../services/scorePeriodService';
import { BadgeDetailModal } from './BadgeDetailModal';

interface BadgesModalProps {
  isOpen: boolean;
  onClose: () => void;
  user?: ActiveUser | null;
  globalRank?: number;
  isHxMonitoring?: boolean;
  employees?: ActiveUser[];
  badgesOverride?: AchievementBadge[];
  globalRankMap?: Map<string, number>;
  yearEndAwardsStore?: YearEndAwardsStore | null;
}

export const BadgesModal: React.FC<BadgesModalProps> = ({
  isOpen,
  onClose,
  user,
  globalRank,
  isHxMonitoring = false,
  employees = [],
  badgesOverride,
  globalRankMap,
  yearEndAwardsStore
}) => {
  const [selectedBadgeForDetail, setSelectedBadgeForDetail] = useState<AchievementBadge | null>(null);

  if (!isOpen || (!user && !isHxMonitoring)) return null;

  const resetNotice = getYearlyResetNoticeInfo(user || undefined);
  const sourceBadges = badgesOverride && badgesOverride.length > 0 ? badgesOverride : getStoredBadges();
  const badges: AchievementBadge[] = sortBadgesForDisplay(
    sourceBadges,
    resetNotice.isNearReset,
    isHxMonitoring ? undefined : user,
    isHxMonitoring ? undefined : globalRank,
    yearEndAwardsStore
  );
  const unlockedCount = !isHxMonitoring && user
    ? badges.filter((b) => checkUserUnlockedBadge(user, b, globalRank, yearEndAwardsStore)).length
    : 0;

  return (
    <>
      <div className="fixed inset-0 z-[70] bg-[#141b2b]/60 backdrop-blur-md flex items-center justify-center p-3 sm:p-4 overflow-y-auto animate-in fade-in duration-200">
        <div className="bg-white rounded-3xl max-w-2xl w-full p-5 sm:p-6 shadow-2xl space-y-4 border border-[#1b4332]/10 max-h-[90vh] overflow-y-auto">
          {/* Header */}
          <div className="flex items-center justify-between pb-3 border-b border-[#f1f3ff]">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-2xl bg-[#012d1d] text-[#fed488] flex items-center justify-center shadow-sm shrink-0">
                <span className="material-symbols-outlined text-[26px]" style={{ fontVariationSettings: "'FILL' 1" }}>
                  military_tech
                </span>
              </div>
              <div>
                <h3 className="font-bold text-base text-[#141b2b]">
                  Lencana Pencapaian &amp; Penghargaan
                </h3>
                <p className="text-xs text-[#414844]">
                  {isHxMonitoring
                    ? `Monitoring peraih lencana karyawan (${badges.length} lencana aktif)`
                    : `Koleksi lencana istiqomah & prestasi ibadah Anda (${unlockedCount} dari ${badges.length} Diraih)`}
                </p>
              </div>
            </div>
            <button
              onClick={onClose}
              className="w-9 h-9 rounded-full bg-[#f1f3ff] hover:bg-[#e9edff] text-[#414844] flex items-center justify-center transition-colors cursor-pointer shrink-0"
              aria-label="Tutup"
            >
              <span className="material-symbols-outlined text-[18px]">close</span>
            </button>
          </div>

          {/* Badge Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-1">
            {badges.map((badge) => {
              const recipients = isHxMonitoring
                ? getBadgeRecipients(badge, employees, globalRankMap, yearEndAwardsStore)
                : [];
              const unlocked = !isHxMonitoring && user ? checkUserUnlockedBadge(user, badge, globalRank, yearEndAwardsStore) : false;
              const unlockDate = !isHxMonitoring && user ? getUserBadgeUnlockDate(user, badge, globalRank, yearEndAwardsStore) : undefined;
              const unlockXp = !isHxMonitoring && user ? getUserBadgeUnlockXp(user, badge, globalRank, undefined, yearEndAwardsStore) : undefined;
              const isYearEnd = badge.category === 'year-end-top3';
              const streak = user?.streakDays || 0;
              const xp = user ? getUserCurrentYearXp(user) : 0;

              let progressText = '';
              let requirementText = '';

              if (isYearEnd) {
                requirementText = `1 Pemenang #${badge.targetValue} Global (Akumulasi s/d 31 Des)`;
                progressText = isHxMonitoring
                  ? `${recipients.length} Karyawan`
                  : unlocked
                  ? 'Diraih 🏆'
                  : globalRank
                  ? `Sementara #${globalRank}`
                  : 'Tampil 1 Jan';
              } else if (badge.category === 'streak') {
                requirementText = `${badge.targetValue} Hari Streak`;
                progressText = isHxMonitoring ? `${recipients.length} Karyawan` : `${streak} / ${badge.targetValue} Hari`;
              } else if (badge.category === 'xp') {
                requirementText = `${badge.targetValue.toLocaleString('id-ID')} XP`;
                progressText = isHxMonitoring
                  ? `${recipients.length} Karyawan`
                  : `${xp.toLocaleString('id-ID')} / ${badge.targetValue.toLocaleString('id-ID')} XP`;
              } else if (badge.category === 'amalan') {
                requirementText = `${badge.targetValue}x Pengerjaan`;
                if (isHxMonitoring) {
                  progressText = `${recipients.length} Karyawan`;
                } else {
                  let total = 0;
                  if (badge.targetAmalanId && user?.monthlyAmalanCounts) {
                    Object.values(user.monthlyAmalanCounts).forEach((m) => {
                      total += Number(m[badge.targetAmalanId!]) || 0;
                    });
                  }
                  progressText = `${total} / ${badge.targetValue} Kali`;
                }
              } else {
                requirementText = 'Apresiasi Khusus';
                progressText = isHxMonitoring
                  ? `${recipients.length} Karyawan`
                  : unlocked
                  ? 'Dianugerahi'
                  : 'Terkunci';
              }

              return (
                <div
                  key={badge.id}
                  onClick={() => setSelectedBadgeForDetail(badge)}
                  className={`p-4 rounded-2xl border transition-all flex items-start gap-3.5 relative overflow-hidden cursor-pointer select-none hover:shadow-md ${
                    isHxMonitoring
                      ? isYearEnd
                        ? 'bg-gradient-to-br from-[#fffdf8] to-[#fff8eb] border-[#fed488] shadow-xs hover:border-[#785a1a]'
                        : 'bg-white border-[#1b4332]/15 shadow-xs hover:border-[#00452c]'
                      : unlocked
                      ? isYearEnd
                        ? 'bg-gradient-to-br from-[#fffdf8] to-[#fff8eb] border-[#fed488] shadow-sm hover:border-[#785a1a]'
                        : 'bg-gradient-to-br from-[#e9fbf2]/80 to-white border-[#00452c]/30 shadow-sm hover:border-[#00452c]'
                      : 'bg-[#fafafc] border-[#1b4332]/10 opacity-75 hover:opacity-100 hover:border-[#1b4332]/30'
                  }`}
                  title={isHxMonitoring ? 'Klik untuk melihat daftar karyawan peraih lencana ini' : 'Klik untuk melihat detail lencana ini'}
                >
                  <div
                    className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 shadow-xs ${
                      isHxMonitoring || unlocked
                        ? isYearEnd
                          ? 'bg-gradient-to-br from-[#fed488] to-[#785a1a] text-white'
                          : 'bg-[#012d1d] text-[#fed488]'
                        : 'bg-[#e4e6ed] text-[#717973]'
                    }`}
                    style={(isHxMonitoring || unlocked) && badge.badgeColor && !isYearEnd ? { backgroundColor: badge.badgeColor } : undefined}
                  >
                    <span
                      className="material-symbols-outlined text-[26px]"
                      style={{ fontVariationSettings: isHxMonitoring || unlocked ? "'FILL' 1" : "'FILL' 0" }}
                    >
                      {badge.icon || 'military_tech'}
                    </span>
                  </div>

                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-1 mb-0.5">
                      <h4 className="font-bold text-xs text-[#141b2b] truncate">
                        {badge.title}
                      </h4>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
                          isHxMonitoring
                            ? isYearEnd
                              ? 'bg-[#fff3d1] text-[#785a1a] border border-[#d4af37]/40'
                              : 'bg-[#f1f3ff] text-[#012d1d]'
                            : unlocked
                            ? isYearEnd
                              ? 'bg-[#fed488] text-[#785a1a]'
                              : 'bg-[#00452c] text-[#92f7c3]'
                            : 'bg-[#f1f3ff] text-[#717973]'
                        }`}
                      >
                        {isHxMonitoring
                          ? `${recipients.length} Peraih`
                          : unlocked
                          ? isYearEnd
                            ? '🏆 Eksklusif'
                            : 'Diraih 🌟'
                          : 'Terkunci'}
                      </span>
                    </div>

                    <p className="text-[11px] text-[#414844] leading-relaxed mb-2 line-clamp-2">
                      {badge.description}
                    </p>

                    <div className="flex items-center justify-between text-[10px] font-semibold pt-2 border-t border-[#1b4332]/10 text-[#717973]">
                      <span>Syarat: {requirementText}</span>
                      <span className={isHxMonitoring ? 'text-[#012d1d] font-bold' : unlocked ? 'text-[#00452c] font-bold' : 'text-[#717973]'}>
                        {progressText}
                      </span>
                    </div>

                    {!isHxMonitoring && unlocked && (unlockDate || typeof unlockXp === 'number') && (
                      <div
                        className={`flex flex-wrap items-center justify-between gap-1.5 text-[10px] font-bold mt-2 px-2.5 py-1.5 rounded-xl border ${
                          isYearEnd
                            ? 'bg-[#fff8eb] text-[#785a1a] border-[#d4af37]/40'
                            : 'bg-[#e9fbf2] text-[#00452c] border-[#00452c]/15'
                        }`}
                      >
                        <span className="inline-flex items-center gap-1">
                          <span className="material-symbols-outlined text-[13px]">event_available</span>
                          <span>{formatBadgeDate(unlockDate)}</span>
                        </span>
                        {typeof unlockXp === 'number' && (
                          <span className="inline-flex items-center gap-1 tabular-nums">
                            <span className="material-symbols-outlined text-[13px]">stars</span>
                            <span>{formatBadgeXp(unlockXp)}</span>
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Footer info */}
          <div className="p-3 rounded-2xl bg-[#fed488]/20 border border-[#775a19]/20 text-[11px] text-[#775a19] flex items-center gap-2">
            <span className="material-symbols-outlined text-[18px] shrink-0">info</span>
            <span>
              {isHxMonitoring
                ? 'Klik salah satu lencana untuk melihat daftar nama karyawan yang telah meraih lencana tersebut.'
                : 'Klik salah satu lencana untuk membuka rincian lengkap, syarat target, dan progres perolehan Anda.'}
            </span>
          </div>
        </div>
      </div>

      {/* Standalone Single Badge Detail Modal */}
      {selectedBadgeForDetail && (
        <BadgeDetailModal
          badge={selectedBadgeForDetail}
          isOpen={Boolean(selectedBadgeForDetail)}
          onClose={() => setSelectedBadgeForDetail(null)}
          user={isHxMonitoring ? undefined : user}
          globalRank={isHxMonitoring ? undefined : globalRank}
          isHxMonitoring={isHxMonitoring}
          yearEndAwardsStore={yearEndAwardsStore}
          recipients={
            isHxMonitoring
              ? getBadgeRecipients(selectedBadgeForDetail, employees, globalRankMap, yearEndAwardsStore)
              : undefined
          }
        />
      )}
    </>
  );
};

