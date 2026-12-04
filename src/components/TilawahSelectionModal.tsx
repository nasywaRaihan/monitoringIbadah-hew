import React, { useEffect, useMemo, useState } from 'react';
import { DailyTask, TilawahTierConfig, TilawahTierId } from '../types';
import {
  DEFAULT_TILAWAH_TIERS,
  formatXpValue,
  sanitizeTilawahTiers
} from '../services/amalanPaten';

interface TilawahSelectionModalProps {
  isOpen: boolean;
  onClose: () => void;
  task: DailyTask | null;
  onSelectTilawahTier: (tier: TilawahTierConfig, customNote?: string) => void;
}

const TIER_ORDER_INDEX: Record<TilawahTierId, number> = {
  'kurang-1-lembar': 1,
  '1-lembar': 2,
  '2-lembar': 3,
  '3-lembar': 4,
  '4-lembar': 5,
  '5-lembar-lebih': 6
};

export const TilawahSelectionModal: React.FC<TilawahSelectionModalProps> = ({
  isOpen,
  onClose,
  task,
  onSelectTilawahTier
}) => {
  const tiers = useMemo(
    () => sanitizeTilawahTiers(task?.tilawahTiers || DEFAULT_TILAWAH_TIERS),
    [task?.tilawahTiers]
  );

  const [selectedTierId, setSelectedTierId] = useState<TilawahTierId>('1-lembar');

  useEffect(() => {
    if (!isOpen || !task) return;
    if (task.completed && task.tilawahTierId) {
      setSelectedTierId(task.tilawahTierId);
    } else if (task.completed && task.tilawahTierLabel) {
      const byLabel = tiers.find(
        (t) => t.label.toLowerCase() === task.tilawahTierLabel?.toLowerCase()
      );
      setSelectedTierId(byLabel?.id || '1-lembar');
    } else {
      setSelectedTierId('1-lembar');
    }
  }, [isOpen, task?.id, task?.completed, task?.tilawahTierId, task?.tilawahTierLabel, tiers]);

  if (!isOpen || !task) return null;

  const isCompletedView = Boolean(task.completed);

  const resolvedCompletedTier = (() => {
    if (!isCompletedView) return null;
    if (task.tilawahTierId) {
      return tiers.find((t) => t.id === task.tilawahTierId) || null;
    }
    if (task.tilawahTierLabel) {
      return (
        tiers.find((t) => t.label.toLowerCase() === task.tilawahTierLabel?.toLowerCase()) || null
      );
    }
    const matchedByXp = tiers.find((t) => Math.abs(t.xp - Number(task.xp)) < 0.05);
    return matchedByXp || tiers[1];
  })();

  const activeTier =
    (isCompletedView ? resolvedCompletedTier : tiers.find((t) => t.id === selectedTierId)) ||
    tiers[1] ||
    tiers[0];

  const filledSegments = TIER_ORDER_INDEX[activeTier.id] || 2;

  const handleConfirmSelection = () => {
    if (isCompletedView) {
      onClose();
      return;
    }
    onSelectTilawahTier(activeTier);
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[60] bg-[#141b2b]/65 backdrop-blur-md flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-lg bg-white rounded-3xl p-4 sm:p-6 shadow-2xl border border-[#1b4332]/12 animate-in zoom-in-95 duration-200 my-auto flex flex-col space-y-4 max-h-[90vh] overflow-y-auto"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 pb-3.5 border-b border-[#f1f3ff]">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-2xl bg-gradient-to-br from-[#012d1d] to-[#00452c] text-[#fed488] flex items-center justify-center shrink-0 shadow-sm">
              <span
                className="material-symbols-outlined text-[24px] sm:text-[26px]"
                style={{ fontVariationSettings: "'FILL' 1" }}
              >
                menu_book
              </span>
            </div>
            <div className="min-w-0">
              <p className="text-[11px] font-semibold text-[#775a19] tracking-wide">
                {isCompletedView
                  ? "Catatan Tilawah Hari Ini · Tercatat"
                  : "Mutaba'ah Harian · Tilawah Al-Qur'an"}
              </p>
              <h3 className="font-bold text-base sm:text-lg text-[#141b2b] leading-snug mt-0.5">
                {isCompletedView
                  ? "Tilawah Hari Ini Sudah Tercatat"
                  : "Berapa lembar yang sudah dibaca hari ini?"}
              </h3>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup jendela tilawah"
            className="w-9 h-9 rounded-full bg-[#f1f3ff] hover:bg-[#e4e7ff] text-[#414844] flex items-center justify-center transition-colors cursor-pointer shrink-0 min-w-[40px] min-h-[40px]"
          >
            <span className="material-symbols-outlined text-[18px]">close</span>
          </button>
        </div>

        {/* Highlight Summary Card */}
        <div className="rounded-2xl bg-gradient-to-br from-[#012d1d] via-[#063826] to-[#00452c] text-white p-4 shadow-sm border border-[#c1ecd4]/15 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <span className="text-[11px] text-[#c1ecd4] font-medium block">
                {isCompletedView ? 'Capaian Tilawah Hari Ini' : 'Pilihan Lembar Tilawah'}
              </span>
              <p className="text-base sm:text-lg font-bold text-white tracking-tight mt-0.5 truncate">
                {task.tilawahTierLabel && isCompletedView
                  ? task.tilawahTierLabel
                  : activeTier.label}
              </p>
              <p className="text-[11px] text-[#dce2f7]/85 mt-0.5 truncate">
                {activeTier.sublabel}
              </p>
            </div>
            <div className="text-right shrink-0 pl-3 border-l border-white/15">
              <span className="text-[10px] text-[#c1ecd4] block font-medium">Poin XP</span>
              <span className="text-xl sm:text-2xl font-extrabold text-[#fed488] tabular-nums leading-tight">
                +{formatXpValue(isCompletedView ? task.xp : activeTier.xp)}
              </span>
              <span className="text-[10px] text-[#fed488]/90 font-semibold block">XP</span>
            </div>
          </div>

          {/* 6-Step Mushaf Intensity Bar */}
          <div className="space-y-1.5">
            <div className="grid grid-cols-6 gap-1.5" aria-hidden="true">
              {tiers.map((tier, idx) => {
                const isActiveSeg = idx + 1 <= filledSegments;
                return (
                  <div
                    key={tier.id}
                    className={`h-1.5 rounded-full transition-all duration-200 ${
                      isActiveSeg ? 'bg-[#fed488]' : 'bg-white/15'
                    }`}
                  />
                );
              })}
            </div>
            <div className="flex items-center justify-between text-[10px] text-[#c1ecd4]/80 font-medium tabular-nums">
              <span>&lt; 1 Lembar</span>
              <span>Level {filledSegments} dari 6</span>
              <span>≥ 5 Lembar</span>
            </div>
          </div>
        </div>

        {/* Read-only completed note vs. Interactive 6-tier selector */}
        {isCompletedView ? (
          <div className="space-y-3">
            {task.note && (
              <div className="p-3.5 rounded-2xl bg-[#f9f9ff] border border-[#1b4332]/10 space-y-1">
                <span className="text-[11px] font-bold text-[#012d1d] block">
                  Keterangan Tercatat:
                </span>
                <p className="text-xs text-[#414844] leading-relaxed">{task.note}</p>
              </div>
            )}

            <div className="p-3 rounded-2xl bg-[#f1f3ff] border border-[#1b4332]/10 text-xs text-[#414844] flex items-start gap-2.5">
              <span className="material-symbols-outlined text-[18px] text-[#00452c] shrink-0 mt-0.5">
                lock
              </span>
              <p className="text-[11px] leading-relaxed">
                Amalan tilawah hari ini sudah dicentang dan dikunci permanen untuk menjaga kejujuran mutaba&apos;ah. Besok hari akan terbuka kembali untuk pencatatan baru.
              </p>
            </div>
          </div>
        ) : (
          <>
            {/* 6 Tier Options Grid */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-[#141b2b]">Pilih Jumlah Lembar Bacaan</span>
                <span className="text-[11px] text-[#717973] tabular-nums">
                  {tiers.length} tingkat poin
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {tiers.map((tier) => {
                  const isSelected = tier.id === selectedTierId;
                  return (
                    <button
                      key={tier.id}
                      type="button"
                      onClick={() => setSelectedTierId(tier.id)}
                      className={`w-full text-left p-3 rounded-2xl border transition-all cursor-pointer flex items-center justify-between gap-2.5 min-h-[60px] active:scale-[0.99] ${
                        isSelected
                          ? 'bg-[#e9fbf2] border-[#00452c] text-[#002114] shadow-xs'
                          : 'bg-[#f9f9ff] border-[#1b4332]/10 text-[#141b2b] hover:bg-white hover:border-[#00452c]/35'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 transition-colors ${
                            isSelected
                              ? 'border-[#00452c] bg-[#00452c] text-white'
                              : 'border-[#717973]/60 bg-white'
                          }`}
                        >
                          {isSelected && (
                            <span className="material-symbols-outlined text-[13px]">check</span>
                          )}
                        </div>
                        <div className="min-w-0">
                          <span className="text-xs font-bold block leading-snug truncate">
                            {tier.label}
                          </span>
                          <span className="text-[11px] text-[#717973] block leading-tight truncate mt-0.5">
                            {tier.sublabel}
                          </span>
                        </div>
                      </div>

                      <span
                        className={`text-xs font-extrabold tabular-nums shrink-0 ${
                          isSelected ? 'text-[#00452c]' : 'text-[#775a19]'
                        }`}
                      >
                        +{formatXpValue(tier.xp)} XP
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </>
        )}

        {/* Footer Actions */}
        <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center gap-2 pt-1 border-t border-[#f1f3ff]">
          {isCompletedView ? (
            <button
              type="button"
              onClick={onClose}
              className="w-full py-3 px-4 rounded-xl bg-[#012d1d] hover:bg-[#1b4332] text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-sm transition-all cursor-pointer min-h-[44px]"
            >
              Tutup
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={onClose}
                className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-[#f1f3ff] hover:bg-[#e4e7ff] text-xs font-bold text-[#414844] transition-colors cursor-pointer min-h-[44px] flex items-center justify-center"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleConfirmSelection}
                className="w-full flex-1 py-3 px-4 rounded-xl bg-[#00452c] hover:bg-[#012d1d] text-white text-xs font-bold flex items-center justify-center gap-2 shadow-md active:scale-[0.99] transition-all cursor-pointer min-h-[46px]"
              >
                <span className="material-symbols-outlined text-[18px] text-[#fed488]">
                  menu_book
                </span>
                <span className="truncate">
                  Lanjut Konfirmasi · {activeTier.label} (+{formatXpValue(activeTier.xp)} XP)
                </span>
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
