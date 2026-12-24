import React, { useState, useEffect, useRef, useMemo } from 'react';
import { RECITATION_AYAHS, RecitationAyah, AyahWord } from '../data/recitationVerses';
import {
  IQRO_VOLUMES,
  IQRO_LESSONS,
  IqroLesson,
  getIqroLessonMaxLine,
  iqroLessonToRecitationAyah
} from '../data/iqroData';
import { ALL_QURAN_SURAHS, SurahCatalogItem } from '../data/surahCatalog';
import { getCachedSurahSync, loadSurahById } from '../services/quranSurahLoader';
import { ActiveUser } from '../types';
import { logRecitationToSheets } from '../services/googleSheets';
import { downloadPerColumnCSV } from '../services/csvExport';
import {
  runLocalTarteelModel,
  buildAcousticEvaluationResult,
  QuranEvaluationJSON,
  isArabicWordMatch,
  normalizeArabic,
  detectWordTajweedRules,
  DetectedTajweedRule
} from '../services/localEvaluator';
import { pushNotification } from '../services/notificationService';
import { PremiumInitialAvatar } from './PremiumInitialAvatar';
import { encodeFloat32ChunksToWav, decodeAudioBlobToWav } from '../services/audioWavEncoder';
import { getUstadzTitle, formatSupervisorDisplayName } from '../services/ustadzTitle';
import {
  readUnifiedHalaqahs,
  readUserHalaqahOverrides,
  readDeletedStudentIds,
  normalizeHalaqahName,
  isPlaceholderHalaqahName,
  resolveEffectiveUserHalaqah
} from '../services/halaqahUtils';
import {
  RecitationExamRecord,
  loadLocalRecitationExams,
  saveLocalRecitationExams,
  sortRecitationExamsNewestFirst,
  subscribeRecitationExams,
  saveRecitationExamToFirestore,
  deleteRecitationExamFromFirestore
} from '../services/recitationExamService';

export type { RecitationExamRecord };

export const exportRecitationExamToExcel = (
  records: RecitationExamRecord[],
  fileNamePrefix: string = 'Rekap_Nilai_Ujian_Tilawah_Karyawan'
) => {
  if (!records || records.length === 0) {
    return;
  }

  const headers = [
    'No',
    'Tanggal & Waktu Ujian',
    'ID Karyawan',
    'Nama Karyawan',
    'Halaqah / Kelompok',
    'Surah & Ayat',
    'Persentase Akhir (%)',
    'Predikat Nilai',
    'Penguji',
    'Peran Penguji',
    'Catatan Evaluasi'
  ];

  const rows = records.map((r, idx) => [
    idx + 1,
    r.evaluatedAt,
    r.studentId,
    r.studentName,
    r.halaqah,
    `${r.surah} ${r.ayah}`,
    `${r.totalScore}%`,
    r.predicate,
    r.examinerName,
    r.examinerRole,
    r.ustadzNotes || ''
  ]);

  const dateStr = new Date().toISOString().slice(0, 10);
  const filename = `${fileNamePrefix}_${dateStr}`;
  downloadPerColumnCSV(filename, headers, rows);
};

interface RecitationScreenProps {
  onBack: () => void;
  onSubmitRecitation: (earnedXp: number, details?: { ayah: string; score: number; studentId?: string; studentName?: string }) => void;
  onShowToast: (msg: string) => void;
  currentRole?: 'member' | 'admin' | 'dept-hx' | 'hq-admin';
  activeUser?: ActiveUser;
  registeredUsers?: ActiveUser[];
  googleToken?: string | null;
  spreadsheetId?: string | null;
}

export const RecitationScreen: React.FC<RecitationScreenProps> = ({
  onBack,
  onSubmitRecitation,
  onShowToast,
  currentRole = 'member',
  activeUser,
  registeredUsers,
  googleToken,
  spreadsheetId
}) => {
  const isDeptHX =
    currentRole === 'dept-hx' ||
    currentRole === 'hq-admin' ||
    activeUser?.role === 'dept-hx' ||
    activeUser?.role === 'hq-admin';
  const isExaminer = currentRole === 'admin' || isDeptHX;
  const [deptHxViewMode, setDeptHxViewMode] = useState<'studio' | 'students'>('studio');

  // Exam Records State (synced with Firestore recitationExams + local cache; stores final % & notes only)
  const [examRecords, setExamRecords] = useState<RecitationExamRecord[]>(() =>
    sortRecitationExamsNewestFirst(loadLocalRecitationExams())
  );

  useEffect(() => {
    saveLocalRecitationExams(examRecords);
  }, [examRecords]);

  useEffect(() => {
    const unsubscribe = subscribeRecitationExams((cloudRecords) => {
      setExamRecords((prev) => {
        const mergedMap = new Map<string, RecitationExamRecord>();
        cloudRecords.forEach((rec) => mergedMap.set(rec.id, rec));
        // Keep any unsynced local-only records created in the current session if offline
        prev.forEach((rec) => {
          if (!mergedMap.has(rec.id) && rec.id.startsWith('exam-local-')) {
            mergedMap.set(rec.id, rec);
          }
        });
        return sortRecitationExamsNewestFirst(Array.from(mergedMap.values()));
      });
    });
    return () => unsubscribe();
  }, []);

  // Selected Student for Examiner mode
  const [selectedStudent, setSelectedStudent] = useState<ActiveUser | null>(null);
  const [viewingStudentHistory, setViewingStudentHistory] = useState<ActiveUser | null>(null);
  const [isViewingReportModal, setIsViewingReportModal] = useState<boolean>(false);
  const [showSavedExamModal, setShowSavedExamModal] = useState<boolean>(false);
  const [studentSearchQuery, setStudentSearchQuery] = useState<string>('');
  const [studentHalaqahFilter, setStudentHalaqahFilter] = useState<string>('all');
  const [customUstadzNote, setCustomUstadzNote] = useState<string>('');
  const [halaqahSyncTick, setHalaqahSyncTick] = useState<number>(0);

  useEffect(() => {
    const handleSync = () => setHalaqahSyncTick((t) => t + 1);
    window.addEventListener('noorworship_halaqah_updated', handleSync);
    window.addEventListener('storage', handleSync);
    return () => {
      window.removeEventListener('noorworship_halaqah_updated', handleSync);
      window.removeEventListener('storage', handleSync);
    };
  }, []);

  // Candidate Students combined from registered users and default students
  const candidateStudents: ActiveUser[] = useMemo(() => {
    const overrides = readUserHalaqahOverrides();
    const deletedIds = readDeletedStudentIds();
    const list: ActiveUser[] = [];
    if (registeredUsers && registeredUsers.length > 0) {
      registeredUsers.forEach((reg) => {
        if (
          reg.role === 'member' &&
          !deletedIds.has(reg.id) &&
          !list.some((s) => s.id === reg.id || s.name === reg.name)
        ) {
          const effectiveHalaqah = resolveEffectiveUserHalaqah(reg, overrides);
          list.unshift({ ...reg, halaqah: effectiveHalaqah || reg.halaqah });
        }
      });
    }
    return list;
  }, [registeredUsers, halaqahSyncTick]);

  // Dynamic list of existing halaqahs (from unified halaqahs storage + active students)
  const availableHalaqahNames: string[] = useMemo(() => {
    let deletedNames = new Set<string>();
    try {
      const savedDel = localStorage.getItem('noorworship_deleted_halaqah_names_prod_v1');
      if (savedDel) {
        const parsed = JSON.parse(savedDel);
        if (Array.isArray(parsed)) {
          deletedNames = new Set(parsed.map((d: string) => normalizeHalaqahName(d)));
        }
      }
    } catch {}

    const map = new Map<string, string>();
    const addName = (raw?: string | null) => {
      const clean = (raw || '').trim();
      if (!clean || isPlaceholderHalaqahName(clean)) return;
      const key = normalizeHalaqahName(clean);
      if (deletedNames.has(key)) return;
      if (!map.has(key)) map.set(key, clean);
    };

    readUnifiedHalaqahs().forEach((h) => addName(h.name));
    candidateStudents.forEach((s) => addName(s.halaqah));

    return Array.from(map.values());
  }, [candidateStudents, halaqahSyncTick]);

  const [recapSelectedStudentNames, setRecapSelectedStudentNames] = useState<string[]>(() => candidateStudents.map(s => s.name));
  const [recapMonthFilter, setRecapMonthFilter] = useState<string>('all');

  // Filtered Students for Selection View
  const filteredStudents = useMemo(() => {
    return candidateStudents.filter((student) => {
      const matchSearch =
        student.name.toLowerCase().includes(studentSearchQuery.toLowerCase()) ||
        (student.halaqah && student.halaqah.toLowerCase().includes(studentSearchQuery.toLowerCase()));
      if (!matchSearch) return false;

      if (studentHalaqahFilter === 'all') return true;
      if (studentHalaqahFilter === 'tested') {
        return examRecords.some((r) => r.studentId === student.id || r.studentName === student.name);
      }
      if (studentHalaqahFilter === 'untested') {
        return !examRecords.some((r) => r.studentId === student.id || r.studentName === student.name);
      }
      return normalizeHalaqahName(student.halaqah) === normalizeHalaqahName(studentHalaqahFilter);
    });
  }, [candidateStudents, studentSearchQuery, studentHalaqahFilter, examRecords]);

  const handleSelectStudentForExam = (student: ActiveUser) => {
    setSelectedStudent(student);
    setDeptHxViewMode('studio');
    setIsEvaluated(false);
    setAudioEvalError(null);
    setEvalModeNotice(null);
    setIsSilenceDetected(false);
    setSelectedWord(null);
    setRecordedAudioUrl(null);
    setRecordedAudioBlob(null);
    setRecordSeconds(0);
    setIsSubmitted(false);
    setCustomUstadzNote('');
    onShowToast(`Sesi ujian mengaji untuk ${student.name} dimulai. Tekan mikrofon saat karyawan siap melantunkan.`);
  };
  // Cache of loaded full surahs (pre-seeded with bundled surahs, lazily populated for all 114 surahs)
  const [surahCache, setSurahCache] = useState<Record<string, RecitationAyah>>(() => {
    const initialMap: Record<string, RecitationAyah> = {};
    RECITATION_AYAHS.forEach((item) => {
      initialMap[item.id] = item;
    });
    return initialMap;
  });

  // Dept HX-exclusive Study Mode: Tilawah Al-Qur'an vs Iqro (Jilid 1–6)
  const [studyMode, setStudyMode] = useState<'quran' | 'iqro'>('quran');
  const activeStudyMode: 'quran' | 'iqro' = isDeptHX ? studyMode : 'quran';
  const [selectedIqroVolume, setSelectedIqroVolume] = useState<1 | 2 | 3 | 4 | 5 | 6>(1);
  const [selectedIqroLessonId, setSelectedIqroLessonId] = useState<string>(IQRO_LESSONS[0].id);
  const [startIqroLine, setStartIqroLine] = useState<number>(1);
  const [endIqroLine, setEndIqroLine] = useState<number>(() => getIqroLessonMaxLine(IQRO_LESSONS[0]));
  const [isIqroVolumeDropdownOpen, setIsIqroVolumeDropdownOpen] = useState<boolean>(false);
  const [isIqroLessonDropdownOpen, setIsIqroLessonDropdownOpen] = useState<boolean>(false);
  const [iqroLessonSearchQuery, setIqroLessonSearchQuery] = useState<string>('');
  const [openIqroLineDropdown, setOpenIqroLineDropdown] = useState<'start' | 'end' | null>(null);

  const iqroVolumeDropdownRef = useRef<HTMLDivElement | null>(null);
  const iqroLessonDropdownRef = useRef<HTMLDivElement | null>(null);
  const iqroLessonSearchInputRef = useRef<HTMLInputElement | null>(null);
  const activeIqroLessonItemRef = useRef<HTMLButtonElement | null>(null);
  const iqroLineRangeDropdownRef = useRef<HTMLDivElement | null>(null);

  // Target Ayah selection state (sorted 1..114, defaults to Surah 1 Al-Fatihah)
  const [selectedAyahId, setSelectedAyahId] = useState<string>(ALL_QURAN_SURAHS[0].id);
  const [surahSearchQuery, setSurahSearchQuery] = useState<string>('');
  const [surahFilterGroup, setSurahFilterGroup] = useState<'all' | 'juz30' | 'pilihan'>('all');
  const [isSurahDropdownOpen, setIsSurahDropdownOpen] = useState<boolean>(false);
  const [isLoadingSurah, setIsLoadingSurah] = useState<boolean>(false);
  const [startAyahNum, setStartAyahNum] = useState<number>(1);
  const [endAyahNum, setEndAyahNum] = useState<number>(ALL_QURAN_SURAHS[0].ayahNumber);
  const [openAyahDropdown, setOpenAyahDropdown] = useState<'start' | 'end' | null>(null);
  const [ayahDropdownSearch, setAyahDropdownSearch] = useState<string>('');

  const surahDropdownRef = useRef<HTMLDivElement | null>(null);
  const surahSearchInputRef = useRef<HTMLInputElement | null>(null);
  const activeSurahItemRef = useRef<HTMLButtonElement | null>(null);
  const ayahRangeDropdownRef = useRef<HTMLDivElement | null>(null);
  const ayahSearchInputRef = useRef<HTMLInputElement | null>(null);
  const activeAyahBtnRef = useRef<HTMLButtonElement | null>(null);

  // Close surah dropdown on outside click or Escape key
  useEffect(() => {
    if (!isSurahDropdownOpen) return;

    const handleClickOutside = (event: MouseEvent) => {
      if (surahDropdownRef.current && !surahDropdownRef.current.contains(event.target as Node)) {
        setIsSurahDropdownOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsSurahDropdownOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isSurahDropdownOpen]);

  // Close ayah range dropdown on outside click or Escape key
  useEffect(() => {
    if (!openAyahDropdown) return;

    const handleClickOutside = (event: MouseEvent) => {
      if (ayahRangeDropdownRef.current && !ayahRangeDropdownRef.current.contains(event.target as Node)) {
        setOpenAyahDropdown(null);
        setAyahDropdownSearch('');
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpenAyahDropdown(null);
        setAyahDropdownSearch('');
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [openAyahDropdown]);

  // Close Iqro dropdowns (Jilid, Halaman, Baris) on outside click or Escape key
  useEffect(() => {
    if (!isIqroVolumeDropdownOpen && !isIqroLessonDropdownOpen && !openIqroLineDropdown) return;

    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (isIqroVolumeDropdownOpen && iqroVolumeDropdownRef.current && !iqroVolumeDropdownRef.current.contains(target)) {
        setIsIqroVolumeDropdownOpen(false);
      }
      if (isIqroLessonDropdownOpen && iqroLessonDropdownRef.current && !iqroLessonDropdownRef.current.contains(target)) {
        setIsIqroLessonDropdownOpen(false);
        setIqroLessonSearchQuery('');
      }
      if (openIqroLineDropdown && iqroLineRangeDropdownRef.current && !iqroLineRangeDropdownRef.current.contains(target)) {
        setOpenIqroLineDropdown(null);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsIqroVolumeDropdownOpen(false);
        setIsIqroLessonDropdownOpen(false);
        setIqroLessonSearchQuery('');
        setOpenIqroLineDropdown(null);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isIqroVolumeDropdownOpen, isIqroLessonDropdownOpen, openIqroLineDropdown]);

  // Focus search input & scroll active Iqro page into view when Halaman dropdown opens
  useEffect(() => {
    if (!isIqroLessonDropdownOpen) return;
    const timer = window.setTimeout(() => {
      iqroLessonSearchInputRef.current?.focus();
      activeIqroLessonItemRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }, 35);
    return () => window.clearTimeout(timer);
  }, [isIqroLessonDropdownOpen]);

  // Focus search input & scroll active surah into view when dropdown opens
  useEffect(() => {
    if (!isSurahDropdownOpen) return;
    const timer = window.setTimeout(() => {
      surahSearchInputRef.current?.focus();
      activeSurahItemRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }, 40);
    return () => window.clearTimeout(timer);
  }, [isSurahDropdownOpen]);

  // Scroll active ayah into view when ayah range dropdown opens
  useEffect(() => {
    if (!openAyahDropdown) return;
    const timer = window.setTimeout(() => {
      if (baseSurah.ayahNumber > 15) {
        ayahSearchInputRef.current?.focus();
      }
      activeAyahBtnRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }, 35);
    return () => window.clearTimeout(timer);
  }, [openAyahDropdown]);

  // Strip any leading numbers like "114. " or "[114] " from surah names
  const formatCleanSurahName = (rawName: string): string => {
    return (rawName || '').replace(/^\s*(?:\[\d+\]\s*|\d+\.\s*)+/, '').trim();
  };

  // Normalize Latin surah search query so "al baqoroh" matches "Al-Baqarah"
  const normalizeSurahLatinSearch = (text: string): string => {
    return (text || '')
      .toLowerCase()
      .replace(/ayat\s*\d+(?:\s*[-–]\s*\d+)?/g, '')
      .replace(/\b\d+\s*[-–]\s*\d+\b/g, '')
      .replace(/surah|surat|qs/g, '')
      .replace(/['’`\-_\s]/g, '')
      .replace(/o/g, 'a')
      .replace(/sy/g, 'sh')
      .replace(/ts/g, 'th')
      .replace(/dz/g, 'dh')
      .replace(/kh/g, 'k')
      .replace(/q/g, 'k');
  };

  const FEATURED_SURAH_NUMBERS = useMemo(
    () => new Set([1, 2, 18, 32, 36, 55, 56, 67, 78, 87, 93, 94, 97, 108, 112, 113, 114]),
    []
  );

  const filteredSurahs: SurahCatalogItem[] = useMemo(() => {
    const baseList = ALL_QURAN_SURAHS.filter((item) => {
      if (surahFilterGroup === 'juz30') return item.surahNumber >= 78;
      if (surahFilterGroup === 'pilihan') return FEATURED_SURAH_NUMBERS.has(item.surahNumber);
      return true;
    });

    if (!surahSearchQuery.trim()) return baseList;
    const rawQ = surahSearchQuery.toLowerCase().trim();
    const cleanedQueryWithoutRange = rawQ
      .replace(/ayat\s*\d+(?:\s*[-–]\s*\d+)?/g, '')
      .replace(/\b\d+\s*[-–]\s*\d+\b/g, '')
      .trim();
    const normQ = normalizeSurahLatinSearch(rawQ);
    const numericOnly = /^\d+$/.test(rawQ) ? parseInt(rawQ, 10) : null;

    return baseList.filter((item) => {
      if (numericOnly !== null) {
        return item.surahNumber === numericOnly || String(item.surahNumber).startsWith(rawQ);
      }
      const cleanName = formatCleanSurahName(item.surahName).toLowerCase();
      const normName = normalizeSurahLatinSearch(cleanName);
      return (
        (cleanedQueryWithoutRange.length > 0 && cleanName.includes(cleanedQueryWithoutRange)) ||
        cleanName.includes(rawQ) ||
        (normQ.length > 0 && normName.includes(normQ)) ||
        item.revelationType.toLowerCase().includes(rawQ) ||
        item.surahArabic.includes(rawQ)
      );
    });
  }, [surahSearchQuery, surahFilterGroup, FEATURED_SURAH_NUMBERS]);

  const selectedCatalogSurah: SurahCatalogItem = useMemo(() => {
    return ALL_QURAN_SURAHS.find((s) => s.id === selectedAyahId) || ALL_QURAN_SURAHS[0];
  }, [selectedAyahId]);

  const baseSurah: RecitationAyah = useMemo(() => {
    return (
      surahCache[selectedAyahId] ||
      getCachedSurahSync(selectedAyahId) ||
      RECITATION_AYAHS.find((a) => a.id === 'surah-001') ||
      RECITATION_AYAHS[0]
    );
  }, [selectedAyahId, surahCache]);

  const effectiveStartAyah = Math.max(1, Math.min(startAyahNum, baseSurah.ayahNumber));
  const effectiveEndAyah = Math.max(effectiveStartAyah, Math.min(endAyahNum, baseSurah.ayahNumber));

  const quranTargetAyah: RecitationAyah = useMemo(() => {
    const cleanName = formatCleanSurahName(baseSurah.surahName);
    const filteredWords = baseSurah.words.filter((w) => {
      const aNum = w.ayahNumber || 1;
      const isWaqafSymbolOnly = /^[\u06D6-\u06ED\u06DD\u06DE\u06E9]+$/.test(w.arabic);
      return aNum >= effectiveStartAyah && aNum <= effectiveEndAyah && !isWaqafSymbolOnly;
    });

    const filteredAyahItems = (baseSurah.ayahs || []).filter(
      (a) => a.numberInSurah >= effectiveStartAyah && a.numberInSurah <= effectiveEndAyah
    );

    const rangeTranslation =
      filteredAyahItems.length > 0
        ? filteredAyahItems.map((a) => `(${a.numberInSurah}) ${a.translation}`).join(' ')
        : baseSurah.translation;

    const selectedAyahCount = effectiveEndAyah - effectiveStartAyah + 1;

    return {
      ...baseSurah,
      surahName: cleanName,
      ayahNumber: selectedAyahCount,
      words: filteredWords,
      ayahs: filteredAyahItems,
      translation: rangeTranslation,
      idealDurationMinSec: Math.max(6, selectedAyahCount * 3),
      idealDurationMaxSec: Math.max(18, selectedAyahCount * 8)
    };
  }, [baseSurah, effectiveStartAyah, effectiveEndAyah]);

  const iqroLessonsForVolume: IqroLesson[] = useMemo(() => {
    return IQRO_LESSONS.filter((lesson) => lesson.volume === selectedIqroVolume);
  }, [selectedIqroVolume]);

  const filteredIqroLessons: IqroLesson[] = useMemo(() => {
    const q = iqroLessonSearchQuery.trim().toLowerCase();
    if (!q) return iqroLessonsForVolume;
    const cleanNum = q.replace(/^(hal\.?|halaman)\s*/i, '').trim();
    const numericOnly = /^\d+$/.test(cleanNum) ? parseInt(cleanNum, 10) : null;
    return iqroLessonsForVolume.filter((lesson) => {
      const pageNumMatch = lesson.pageLabel.match(/\d+/);
      const pageNum = pageNumMatch ? parseInt(pageNumMatch[0], 10) : null;
      if (numericOnly !== null && pageNum !== null) {
        return pageNum === numericOnly || String(pageNum).startsWith(cleanNum);
      }
      return (
        lesson.pageLabel.toLowerCase().includes(q) ||
        lesson.title.toLowerCase().includes(q) ||
        lesson.focusRule.toLowerCase().includes(q)
      );
    });
  }, [iqroLessonsForVolume, iqroLessonSearchQuery]);

  const currentIqroVolumeMeta = useMemo(() => {
    return IQRO_VOLUMES.find((v) => v.volume === selectedIqroVolume) || IQRO_VOLUMES[0];
  }, [selectedIqroVolume]);

  const currentIqroLesson: IqroLesson = useMemo(() => {
    return (
      IQRO_LESSONS.find((lesson) => lesson.id === selectedIqroLessonId) ||
      iqroLessonsForVolume[0] ||
      IQRO_LESSONS[0]
    );
  }, [selectedIqroLessonId, iqroLessonsForVolume]);

  const iqroMaxLine = useMemo(() => getIqroLessonMaxLine(currentIqroLesson), [currentIqroLesson]);
  const effectiveStartIqroLine = Math.max(1, Math.min(startIqroLine, iqroMaxLine));
  const effectiveEndIqroLine = Math.max(effectiveStartIqroLine, Math.min(endIqroLine, iqroMaxLine));

  const iqroTargetAyah: RecitationAyah = useMemo(() => {
    return iqroLessonToRecitationAyah(
      currentIqroLesson,
      effectiveStartIqroLine,
      effectiveEndIqroLine
    );
  }, [currentIqroLesson, effectiveStartIqroLine, effectiveEndIqroLine]);

  const currentAyah: RecitationAyah = activeStudyMode === 'iqro' ? iqroTargetAyah : quranTargetAyah;
  const currentTargetKey =
    activeStudyMode === 'iqro'
      ? `iqro:${currentIqroLesson.id}:${effectiveStartIqroLine}-${effectiveEndIqroLine}:${currentAyah.words.length}`
      : `quran:${currentAyah.id}:${effectiveStartAyah}-${effectiveEndAyah}:${currentAyah.words.length}`;

  const activeAyahRangeLabel = useMemo(() => {
    if (activeStudyMode === 'iqro') {
      const barisLabel =
        effectiveStartIqroLine === effectiveEndIqroLine
          ? `Baris ${effectiveStartIqroLine}`
          : `Baris ${effectiveStartIqroLine}–${effectiveEndIqroLine}`;
      return `${currentIqroLesson.pageLabel} · ${barisLabel} · ${currentIqroLesson.title}`;
    }
    if (effectiveStartAyah === effectiveEndAyah) {
      return `Ayat ${effectiveStartAyah}`;
    }
    return `Ayat ${effectiveStartAyah}–${effectiveEndAyah} (${effectiveEndAyah - effectiveStartAyah + 1} Ayat)`;
  }, [
    activeStudyMode,
    currentIqroLesson,
    effectiveStartIqroLine,
    effectiveEndIqroLine,
    effectiveStartAyah,
    effectiveEndAyah
  ]);

  // AI-detected surah name (populated if audio/speech matches a different surah)
  const [detectedSurahName, setDetectedSurahName] = useState<string | null>(null);

  // Dynamic Ayah Words (populated with evaluation results only after recording)
  const [evaluatedWords, setEvaluatedWords] = useState<AyahWord[]>(currentAyah.words);

  // Automatic Tajwid detection per word for the active Surah / Iqro target
  const surahTajweedByWord: DetectedTajweedRule[][] = useMemo(() => {
    return currentAyah.words.map((w, idx) => {
      const currentVerseNum = w.ayahNumber || 1;
      const nextWord = currentAyah.words[idx + 1];
      const prevWord = idx > 0 ? currentAyah.words[idx - 1] : undefined;
      const isLineOrVerseEnd = !nextWord || (nextWord.ayahNumber || 1) !== currentVerseNum;
      const isEndOfVerse =
        activeStudyMode === 'iqro'
          ? Boolean(currentIqroLesson.allowEndWaqaf && isLineOrVerseEnd)
          : isLineOrVerseEnd;
      const sameAyahPrevWord =
        prevWord && (prevWord.ayahNumber || 1) === currentVerseNum ? prevWord.arabic : undefined;
      const sameAyahNextWord = !isLineOrVerseEnd ? nextWord?.arabic : undefined;
      return detectWordTajweedRules(w.arabic, sameAyahNextWord, isEndOfVerse, sameAyahPrevWord);
    });
  }, [currentAyah, activeStudyMode, currentIqroLesson.allowEndWaqaf]);

  // Distinct detected Tajwid rules summary across the entire active Surah
  const surahDistinctTajweedRules: DetectedTajweedRule[] = useMemo(() => {
    const map = new Map<string, DetectedTajweedRule>();
    surahTajweedByWord.flat().forEach((rule) => {
      if (!map.has(rule.name)) {
        map.set(rule.name, rule);
      }
    });
    return Array.from(map.values());
  }, [surahTajweedByWord]);

  const resetCurrentTargetSession = () => {
    if (isPlayingSheikh) {
      if (sheikhAudioRef.current) {
        sheikhAudioRef.current.pause();
      }
      if ('speechSynthesis' in window) {
        try {
          window.speechSynthesis.cancel();
        } catch {}
      }
      setIsPlayingSheikh(false);
    }
    if (isPlayingUserAudio && userAudioRef.current) {
      userAudioRef.current.pause();
      setIsPlayingUserAudio(false);
    }
    clearEvaluationState();
    setAudioEvalError(null);
    setEvalModeNotice(null);
    setDetectedSurahName(null);
    setRecordedAudioUrl(null);
    setRecordedAudioBlob(null);
    setRecordSeconds(0);
    setIsSubmitted(false);
  };

  const handleSwitchStudyMode = (nextMode: 'quran' | 'iqro') => {
    if (!isDeptHX || nextMode === activeStudyMode) return;
    if (isRecording) {
      onShowToast('Hentikan rekaman terlebih dahulu sebelum mengganti mode latihan.');
      return;
    }
    resetCurrentTargetSession();
    setStudyMode(nextMode);
    setIsSurahDropdownOpen(false);
    setOpenAyahDropdown(null);
    setIsIqroVolumeDropdownOpen(false);
    setIsIqroLessonDropdownOpen(false);
    setOpenIqroLineDropdown(null);
    if (nextMode === 'iqro') {
      setUstadzFeedback(currentIqroLesson.guideSummary);
      onShowToast(`Mode Iqro aktif: ${currentIqroLesson.volumeTitle} (${currentIqroLesson.pageLabel}).`);
    } else {
      setUstadzFeedback(quranTargetAyah.ustadzNote);
      onShowToast(`Mode Tilawah Al-Qur'an aktif: ${quranTargetAyah.surahName}.`);
    }
  };

  const handleSelectIqroVolume = (vol: 1 | 2 | 3 | 4 | 5 | 6) => {
    if (isRecording) {
      onShowToast('Hentikan rekaman terlebih dahulu sebelum mengganti jilid Iqro.');
      return;
    }
    const firstLessonInVol = IQRO_LESSONS.find((l) => l.volume === vol) || IQRO_LESSONS[0];
    const maxLine = getIqroLessonMaxLine(firstLessonInVol);
    resetCurrentTargetSession();
    setSelectedIqroVolume(vol);
    setSelectedIqroLessonId(firstLessonInVol.id);
    setStartIqroLine(1);
    setEndIqroLine(maxLine);
    setIsIqroVolumeDropdownOpen(false);
    setIsIqroLessonDropdownOpen(false);
    setIqroLessonSearchQuery('');
    setOpenIqroLineDropdown(null);
    setUstadzFeedback(firstLessonInVol.guideSummary);
    onShowToast(`Target: ${firstLessonInVol.volumeTitle} (${firstLessonInVol.pageLabel} · Baris 1–${maxLine}).`);
  };

  const handleSelectIqroLesson = (lesson: IqroLesson) => {
    if (isRecording) {
      onShowToast('Hentikan rekaman terlebih dahulu sebelum mengganti halaman Iqro.');
      return;
    }
    const maxLine = getIqroLessonMaxLine(lesson);
    resetCurrentTargetSession();
    setSelectedIqroVolume(lesson.volume);
    setSelectedIqroLessonId(lesson.id);
    setStartIqroLine(1);
    setEndIqroLine(maxLine);
    setIsIqroLessonDropdownOpen(false);
    setIqroLessonSearchQuery('');
    setOpenIqroLineDropdown(null);
    setUstadzFeedback(lesson.guideSummary);
    onShowToast(`Target: ${lesson.volumeTitle} (${lesson.pageLabel} · Baris 1–${maxLine}).`);
  };

  const handleChangeIqroLineRange = (newStart: number, newEnd: number) => {
    if (isRecording) {
      onShowToast('Hentikan rekaman terlebih dahulu sebelum mengubah rentang baris.');
      return;
    }
    const clampedStart = Math.max(1, Math.min(newStart, iqroMaxLine));
    const clampedEnd = Math.max(clampedStart, Math.min(newEnd, iqroMaxLine));
    resetCurrentTargetSession();
    setStartIqroLine(clampedStart);
    setEndIqroLine(clampedEnd);
    setUstadzFeedback(currentIqroLesson.guideSummary);
  };

  const handleChangeAyahRange = (newStart: number, newEnd: number) => {
    if (isRecording) {
      onShowToast('Hentikan rekaman terlebih dahulu sebelum mengubah rentang ayat.');
      return;
    }
    const clampedStart = Math.max(1, Math.min(newStart, baseSurah.ayahNumber));
    const clampedEnd = Math.max(clampedStart, Math.min(newEnd, baseSurah.ayahNumber));
    setStartAyahNum(clampedStart);
    setEndAyahNum(clampedEnd);
    clearEvaluationState();
    setAudioEvalError(null);
    setEvalModeNotice(null);
    setRecordedAudioUrl(null);
    setRecordedAudioBlob(null);
    setRecordSeconds(0);
    setIsSubmitted(false);
  };

  // Switch Surah handler (supports all 114 surahs with lazy dataset loading)
  const handleSelectAyah = async (
    ayahId: string,
    customStart?: number,
    customEnd?: number,
    closeDropdown: boolean = true
  ) => {
    if (isRecording) {
      onShowToast('Hentikan rekaman terlebih dahulu sebelum mengganti surah.');
      return;
    }
    if (isPlayingSheikh && sheikhAudioRef.current) {
      sheikhAudioRef.current.pause();
      setIsPlayingSheikh(false);
    }
    if (isPlayingUserAudio && userAudioRef.current) {
      userAudioRef.current.pause();
      setIsPlayingUserAudio(false);
    }

    let chosen = surahCache[ayahId] || getCachedSurahSync(ayahId);
    if (!chosen) {
      setIsLoadingSurah(true);
      try {
        chosen = await loadSurahById(ayahId);
        setSurahCache((prev) => ({ ...prev, [chosen!.id]: chosen! }));
      } catch (err) {
        console.error('Gagal memuat surah:', err);
        onShowToast('Gagal memuat ayat surah. Periksa koneksi lalu coba lagi.');
        setIsLoadingSurah(false);
        return;
      } finally {
        setIsLoadingSurah(false);
      }
    }

    if (chosen) {
      // If user typed a range in search query like "al baqoroh ayat 1-5", apply that range;
      // otherwise default long surahs (>10 ayahs) to Ayat 1-5 and short surahs to all ayahs
      const rangeMatch = surahSearchQuery.match(/(\d+)\s*[-–]\s*(\d+)/);
      const defaultStart =
        customStart !== undefined
          ? customStart
          : rangeMatch
          ? Math.max(1, Math.min(parseInt(rangeMatch[1], 10), chosen.ayahNumber))
          : 1;
      const defaultEnd =
        customEnd !== undefined
          ? customEnd
          : rangeMatch
          ? Math.max(defaultStart, Math.min(parseInt(rangeMatch[2], 10), chosen.ayahNumber))
          : chosen.ayahNumber > 10
          ? Math.min(5, chosen.ayahNumber)
          : chosen.ayahNumber;

      setSelectedAyahId(chosen.id);
      setStartAyahNum(defaultStart);
      setEndAyahNum(defaultEnd);
      setUstadzFeedback(chosen.ustadzNote);
      clearEvaluationState();
      setAudioEvalError(null);
      setEvalModeNotice(null);
      setDetectedSurahName(null);
      setRecordedAudioUrl(null);
      setRecordedAudioBlob(null);
      setRecordSeconds(0);
      setIsSubmitted(false);
      if (closeDropdown) {
        setIsSurahDropdownOpen(false);
        setSurahSearchQuery('');
      }
      const cleanChosenName = formatCleanSurahName(chosen.surahName);
      onShowToast(
        `🎯 Target: ${chosen.surahNumber}. ${cleanChosenName} (Ayat ${defaultStart}${defaultEnd !== defaultStart ? `–${defaultEnd}` : ''}). Silakan dengarkan Qari atau tekan mikrofon.`
      );
    }
  };

  // Selected word for diagnostic inspection & corrective guidance
  const [selectedWord, setSelectedWord] = useState<AyahWord | null>(null);
  const [filterMode, setFilterMode] = useState<'all' | 'needs-correction' | 'fluent'>('all');

  // Audio Recording States
  const [isRecording, setIsRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [recordedAudioUrl, setRecordedAudioUrl] = useState<string | null>(null);
  const [recordedAudioBlob, setRecordedAudioBlob] = useState<Blob | null>(null);
  const [isPlayingUserAudio, setIsPlayingUserAudio] = useState(false);
  const [userAudioCurrentTime, setUserAudioCurrentTime] = useState(0);

  // Sheikh reference audio
  const [isPlayingSheikh, setIsPlayingSheikh] = useState(false);

  // Evaluation States
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analysisStep, setAnalysisStep] = useState<string>('');
  const [isEvaluated, setIsEvaluated] = useState(false); // Controls showing evaluation results
  const [audioEvalError, setAudioEvalError] = useState<string | null>(null);
  const [evalModeNotice, setEvalModeNotice] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSubmitted, setIsSubmitted] = useState(false);
  const [speedMode, setSpeedMode] = useState<'1.0x (Tartil)' | '1.25x (Hadar)' | '0.8x (Tahqiq)'>('1.0x (Tartil)');
  const lastAudioDurationRef = useRef<number>(12);
  const lastBrowserTranscriptRef = useRef<string>('');

  useEffect(() => {
    if (!isEvaluated) {
      setEvaluatedWords((prev) => (prev === currentAyah.words ? prev : currentAyah.words));
    }
  }, [currentAyah, isEvaluated]);

  // Measured scores (populated after actual evaluation)
  const [overallScore, setOverallScore] = useState<number>(0);
  const [makhrajScore, setMakhrajScore] = useState<number>(0);
  const [tajweedScore, setTajweedScore] = useState<number>(0);
  const [fluencyScore, setFluencyScore] = useState<number>(0);
  const [ringOffset, setRingOffset] = useState<number>(125.6);
  const [ustadzFeedback, setUstadzFeedback] = useState<string>(currentAyah.ustadzNote);

  // Live Speech Recognition transcript (Web Speech API / Groq transcript input)
  const [speechTranscript, setSpeechTranscript] = useState<string>('');
  const speechTranscriptRef = useRef<string>('');
  const [evaluationJson, setEvaluationJson] = useState<QuranEvaluationJSON | null>(null);
  const [evaluatedTargetKey, setEvaluatedTargetKey] = useState<string | null>(null);
  const [evalVersion, setEvalVersion] = useState<number>(0);
  const evalRequestIdRef = useRef<number>(0);
  const evalAbortControllerRef = useRef<AbortController | null>(null);
  const [showRawJsonOutput, setShowRawJsonOutput] = useState<boolean>(true);

  const clearEvaluationState = (resetWordsToCurrent: boolean = true) => {
    evalRequestIdRef.current += 1;
    if (evalAbortControllerRef.current) {
      try {
        evalAbortControllerRef.current.abort();
      } catch {}
      evalAbortControllerRef.current = null;
    }
    setIsEvaluated(false);
    setEvaluationJson(null);
    setEvaluatedTargetKey(null);
    setSelectedWord(null);
    if (resetWordsToCurrent) {
      setEvaluatedWords(currentAyah.words);
    }
    setSpeechTranscript('');
    speechTranscriptRef.current = '';
    setCustomUstadzNote('');
    setIsSilenceDetected(false);
    setFilterMode('all');
    setEvalVersion((v) => v + 1);
  };

  // Single-word phonetic playback
  const [isPlayingPhonetic, setIsPlayingPhonetic] = useState(false);

  // Audio Spectrum Bars
  const [visualizerBars, setVisualizerBars] = useState<number[]>([
    12, 18, 25, 38, 22, 34, 48, 29, 36, 24, 40, 52, 60, 44, 28, 16, 32, 22, 14, 28, 20, 10, 16, 8,
  ]);

  // Voice activity & silence detection
  const maxVolumeRef = useRef<number>(0);
  const voicedFramesCountRef = useRef<number>(0);
  const [liveVoiceDetected, setLiveVoiceDetected] = useState<boolean>(false);
  const [micPermissionError, setMicPermissionError] = useState<string | null>(null);
  const [isSilenceDetected, setIsSilenceDetected] = useState<boolean>(false);

  // Audio References
  const audioContextRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const scriptProcessorRef = useRef<ScriptProcessorNode | null>(null);
  const zeroGainRef = useRef<GainNode | null>(null);
  const pcmChunksRef = useRef<Float32Array[]>([]);
  const pcmSampleRateRef = useRef<number>(16000);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const animationFrameRef = useRef<number | null>(null);
  const sheikhAudioRef = useRef<HTMLAudioElement | null>(null);
  const userAudioRef = useRef<HTMLAudioElement | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const speechRecognitionRef = useRef<any>(null);
  const isRecordingActiveRef = useRef<boolean>(false);
  const isStartingRecordingRef = useRef<boolean>(false);
  const isStoppingRecordingRef = useRef<boolean>(false);
  const recordingStartTimeRef = useRef<number>(0);
  const recordedMimeTypeRef = useRef<string>('audio/webm');
  const alternateAudioBlobRef = useRef<{ blob: Blob; mimeType: string } | null>(null);
  const mediaRecorderStopPromiseRef = useRef<Promise<void> | null>(null);
  const committedSpeechSegmentsRef = useRef<string[]>([]);
  const currentSessionTranscriptRef = useRef<string>('');
  const speechEndedPromiseResolveRef = useRef<(() => void) | null>(null);

  // Clean up any active mic / recorder / recognition resources safely
  const releaseAudioCaptureResources = () => {
    if (animationFrameRef.current) {
      cancelAnimationFrame(animationFrameRef.current);
      animationFrameRef.current = null;
    }
    if (speechRecognitionRef.current) {
      try {
        speechRecognitionRef.current.onresult = null;
        speechRecognitionRef.current.onerror = null;
        speechRecognitionRef.current.onend = null;
        speechRecognitionRef.current.stop();
      } catch {}
      speechRecognitionRef.current = null;
    }
    if (scriptProcessorRef.current) {
      try {
        scriptProcessorRef.current.onaudioprocess = null;
        scriptProcessorRef.current.disconnect();
      } catch {}
      scriptProcessorRef.current = null;
    }
    if (zeroGainRef.current) {
      try {
        zeroGainRef.current.disconnect();
      } catch {}
      zeroGainRef.current = null;
    }
    if (mediaRecorderRef.current) {
      try {
        if (mediaRecorderRef.current.state !== 'inactive') {
          mediaRecorderRef.current.stop();
        }
      } catch {}
      mediaRecorderRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {}
      });
      mediaStreamRef.current = null;
    }
    analyserRef.current = null;
    if (audioContextRef.current && audioContextRef.current.state !== 'closed') {
      audioContextRef.current.close().catch(() => {});
    }
    audioContextRef.current = null;
  };

  // Initialize Sheikh Audio Element (only when target has MP3 audio URL, e.g. Al-Qur'an mode)
  useEffect(() => {
    if (!currentAyah.sheikhAudioUrl) {
      sheikhAudioRef.current = null;
      return () => {
        if ('speechSynthesis' in window) {
          try {
            window.speechSynthesis.cancel();
          } catch {}
        }
        isRecordingActiveRef.current = false;
        if (timerRef.current) clearInterval(timerRef.current);
        if (userAudioRef.current) {
          userAudioRef.current.pause();
        }
        releaseAudioCaptureResources();
      };
    }

    const audio = new Audio(currentAyah.sheikhAudioUrl);
    audio.onended = () => setIsPlayingSheikh(false);
    audio.onerror = () => setIsPlayingSheikh(false);
    sheikhAudioRef.current = audio;

    return () => {
      audio.pause();
      isRecordingActiveRef.current = false;
      if (timerRef.current) clearInterval(timerRef.current);
      if (userAudioRef.current) {
        userAudioRef.current.pause();
      }
      releaseAudioCaptureResources();
    };
  }, [currentAyah.sheikhAudioUrl]);

  // Sync ring offset when score changes
  useEffect(() => {
    const circumference = 125.6;
    const offset = circumference - (circumference * overallScore) / 100;
    setRingOffset((prev) => (prev === offset ? prev : offset));
  }, [overallScore]);

  // Recording Timer
  useEffect(() => {
    if (isRecording) {
      timerRef.current = setInterval(() => {
        setRecordSeconds((prev) => Math.min(60, prev + 1));
      }, 1000);
    } else {
      if (timerRef.current) clearInterval(timerRef.current);
    }
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [isRecording]);

  // Safely auto-stop at 60s outside state updater
  useEffect(() => {
    if (isRecording && recordSeconds >= 60 && !isStoppingRecordingRef.current) {
      stopRecordingAndAnalyze();
    }
  }, [isRecording, recordSeconds]);

  // Sheikh / Iqro Example audio toggle
  const handleToggleSheikh = () => {
    if (activeStudyMode === 'iqro' || !currentAyah.sheikhAudioUrl) {
      if (isPlayingSheikh) {
        if ('speechSynthesis' in window) {
          try {
            window.speechSynthesis.cancel();
          } catch {}
        }
        setIsPlayingSheikh(false);
        onShowToast('Contoh bacaan Iqro dijeda');
        return;
      }

      if (userAudioRef.current && isPlayingUserAudio) {
        userAudioRef.current.pause();
        setIsPlayingUserAudio(false);
      }

      if ('speechSynthesis' in window) {
        try {
          window.speechSynthesis.cancel();
          const iqroText = currentAyah.words.map((item) => item.arabic).join(' ، ');
          const utterance = new SpeechSynthesisUtterance(iqroText);
          utterance.lang = 'ar-SA';
          utterance.rate = 0.72;
          utterance.onend = () => setIsPlayingSheikh(false);
          utterance.onerror = () => setIsPlayingSheikh(false);
          setIsPlayingSheikh(true);
          window.speechSynthesis.speak(utterance);
          onShowToast(
            `Memutar contoh bacaan ${currentIqroLesson.volumeTitle} (${currentIqroLesson.pageLabel} · Baris ${
              effectiveStartIqroLine === effectiveEndIqroLine
                ? effectiveStartIqroLine
                : `${effectiveStartIqroLine}–${effectiveEndIqroLine}`
            })...`
          );
        } catch {
          setIsPlayingSheikh(false);
          onShowToast('Perangkat ini tidak mendukung pemutaran suara otomatis. Ketuk tiap huruf untuk mendengar.');
        }
      } else {
        onShowToast('Browser belum mendukung suara contoh otomatis.');
      }
      return;
    }

    if (!sheikhAudioRef.current) return;

    if (isPlayingSheikh) {
      sheikhAudioRef.current.pause();
      setIsPlayingSheikh(false);
      onShowToast('Audio panduan Qari dijeda');
    } else {
      if (userAudioRef.current && isPlayingUserAudio) {
        userAudioRef.current.pause();
        setIsPlayingUserAudio(false);
      }

      sheikhAudioRef.current
        .play()
        .then(() => {
          setIsPlayingSheikh(true);
          onShowToast(`Memutar panduan tilawah Syaikh Misyari Rasyid: ${currentAyah.surahName}`);
        })
        .catch(() => {
          setIsPlayingSheikh(true);
          onShowToast(`Memutar panduan tilawah ${currentAyah.surahName}...`);
          setTimeout(() => setIsPlayingSheikh(false), 5000);
        });
    }
  };

  // Play User's Own Recorded Audio
  const handleToggleUserAudio = () => {
    if (!recordedAudioUrl) {
      onShowToast('Belum ada rekaman suara. Tekan tombol mikrofon untuk merekam tilawah Anda.');
      return;
    }

    if (isPlayingUserAudio && userAudioRef.current) {
      userAudioRef.current.pause();
      setIsPlayingUserAudio(false);
      onShowToast('Pemutaran rekaman dijeda');
      return;
    }

    if (sheikhAudioRef.current && isPlayingSheikh) {
      sheikhAudioRef.current.pause();
      setIsPlayingSheikh(false);
    }

    const audio = userAudioRef.current || new Audio(recordedAudioUrl);
    userAudioRef.current = audio;
    audio.src = recordedAudioUrl;
    try {
      audio.load();
    } catch {}

    audio.ontimeupdate = () => {
      setUserAudioCurrentTime(audio.currentTime);
    };

    audio.onended = () => {
      setIsPlayingUserAudio(false);
      setUserAudioCurrentTime(0);
    };

    audio
      .play()
      .then(() => {
        setIsPlayingUserAudio(true);
        onShowToast('Memutar hasil rekaman tilawah suara Anda...');
      })
      .catch((e) => {
        console.warn('Playback error', e);
        onShowToast('Gagal memutar audio rekaman');
      });
  };

  // Isolated Word Pronunciation (Correct Target Audio)
  const handlePlayIsolatedPhonetic = (word: AyahWord) => {
    setIsPlayingPhonetic(true);
    onShowToast(`Mendengarkan contoh benar: ${word.transliteration || word.arabic} (${word.tajweedRuleName || word.tag})`);

    if ('speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(word.arabic);
        utterance.lang = 'ar-SA';
        utterance.rate = 0.75;
        utterance.onend = () => setIsPlayingPhonetic(false);
        utterance.onerror = () => setIsPlayingPhonetic(false);
        window.speechSynthesis.speak(utterance);
      } catch {
        setTimeout(() => setIsPlayingPhonetic(false), 1800);
      }
    } else {
      setTimeout(() => setIsPlayingPhonetic(false), 1800);
    }
  };

  // Start Real Microphone Recording & Acoustic Spectrum Analysis
  // Mobile-aware: On Android/iOS, running SpeechRecognition AND getUserMedia concurrently spawns
  // 2 hardware mic recorders ("ada 2 record"), causing the phone OS to reject or corrupt the recording.
  // Therefore on mobile devices we use ONLY ONE recorder (getUserMedia + MediaRecorder), and let
  // /api/tilawah/evaluate-audio transcribe & evaluate the actual audio directly!
  const startRecording = async () => {
    if (isStartingRecordingRef.current || isRecordingActiveRef.current || isAnalyzing) {
      return;
    }
    isStartingRecordingRef.current = true;

    try {
      // Ensure any prior mic stream / recorder / recognition is completely released first
      releaseAudioCaptureResources();

      if (sheikhAudioRef.current && isPlayingSheikh) {
        sheikhAudioRef.current.pause();
        setIsPlayingSheikh(false);
      }
      if (userAudioRef.current && isPlayingUserAudio) {
        userAudioRef.current.pause();
        setIsPlayingUserAudio(false);
      }
      if (recordedAudioUrl) {
        try {
          URL.revokeObjectURL(recordedAudioUrl);
        } catch {}
      }

      setRecordSeconds(0);
      setRecordedAudioUrl(null);
      setRecordedAudioBlob(null);
      clearEvaluationState();
      setSpeechTranscript('');
      speechTranscriptRef.current = '';
      lastBrowserTranscriptRef.current = '';
      committedSpeechSegmentsRef.current = [];
      currentSessionTranscriptRef.current = '';
      audioChunksRef.current = [];
      pcmChunksRef.current = [];
      alternateAudioBlobRef.current = null;
      mediaRecorderStopPromiseRef.current = null;
      setAudioEvalError(null);
      setEvalModeNotice(null);
      setMicPermissionError(null);
      setLiveVoiceDetected(false);
      setIsSubmitted(false);
      maxVolumeRef.current = 0;
      voicedFramesCountRef.current = 0;
      recordingStartTimeRef.current = Date.now();
      isRecordingActiveRef.current = true;

      const SpeechRecognition =
        (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
      const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
      const isMobileDevice =
        /Android|iPhone|iPad|iPod|Mobile|Tablet/i.test(ua) ||
        (typeof navigator !== 'undefined' && navigator.maxTouchPoints > 1 && /Mac/i.test(navigator.platform || ''));
      const hasSpeechRecognition = Boolean(SpeechRecognition);
      const hasGetUserMedia = Boolean(
        typeof navigator !== 'undefined' && navigator.mediaDevices && navigator.mediaDevices.getUserMedia
      );

      // Synchronously create & resume AudioContext inside user-gesture before awaiting getUserMedia
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      let audioCtx: AudioContext | null = null;
      if (AudioCtx && hasGetUserMedia) {
        try {
          audioCtx = new AudioCtx();
          pcmSampleRateRef.current = audioCtx.sampleRate || 44100;
          if (audioCtx.state === 'suspended') {
            audioCtx.resume().catch(() => {});
          }
          audioContextRef.current = audioCtx;
        } catch (ctxErr) {
          console.warn('AudioContext init warning:', ctxErr);
        }
      }

      const chooseBestAlternativeText = (resultItem: any): string => {
        return (resultItem[0]?.transcript || '').trim();
      };

      const deduplicateSegments = (segments: string[], mergeAcrossSessions: boolean = false): string => {
        const deduped: string[] = [];
        for (const rawSeg of segments) {
          const seg = rawSeg.trim();
          if (!seg) continue;
          const normSeg = normalizeArabic(seg);
          if (!normSeg) continue;

          if (deduped.length > 0) {
            const prev = deduped[deduped.length - 1];
            const normPrev = normalizeArabic(prev);
            if (normSeg.startsWith(normPrev)) {
              deduped[deduped.length - 1] = seg;
              continue;
            }
            if (mergeAcrossSessions ? normPrev === normSeg : (normPrev === normSeg || normPrev.endsWith(normSeg))) {
              continue;
            }
          }
          deduped.push(seg);
        }
        return deduped.join(' ').trim();
      };

      const startSingleSpeechRecognition = () => {
        if (!hasSpeechRecognition) return false;
        try {
          const recognition = new SpeechRecognition();
          recognition.continuous = !isMobileDevice;
          recognition.interimResults = true;
          recognition.maxAlternatives = 1;
          recognition.lang = 'ar-SA';

          const markVoiceActive = () => {
            maxVolumeRef.current = Math.max(maxVolumeRef.current, 45);
            voicedFramesCountRef.current += 6;
            setLiveVoiceDetected(true);
          };

          recognition.onaudiostart = markVoiceActive;
          recognition.onsoundstart = markVoiceActive;
          recognition.onspeechstart = markVoiceActive;

          recognition.onresult = (event: any) => {
            markVoiceActive();
            const rawSessionParts: string[] = [];
            for (let i = 0; i < event.results.length; ++i) {
              const bestAlt = chooseBestAlternativeText(event.results[i]);
              if (bestAlt) {
                rawSessionParts.push(bestAlt);
              }
            }

            const sessionClean = deduplicateSegments(rawSessionParts, false);
            currentSessionTranscriptRef.current = sessionClean;

            const combined = deduplicateSegments(
              [...committedSpeechSegmentsRef.current, sessionClean],
              true
            );
            if (combined) {
              speechTranscriptRef.current = combined;
              setSpeechTranscript(combined);
            }
          };

          recognition.onerror = (event: any) => {
            if (event?.error && event.error !== 'no-speech' && event.error !== 'aborted') {
              console.warn('SpeechRecognition warning:', event.error);
            }
          };

          recognition.onend = () => {
            if (currentSessionTranscriptRef.current.trim()) {
              committedSpeechSegmentsRef.current = [
                ...committedSpeechSegmentsRef.current,
                currentSessionTranscriptRef.current.trim(),
              ];
              currentSessionTranscriptRef.current = '';
              const updatedFull = deduplicateSegments(committedSpeechSegmentsRef.current, true);
              if (updatedFull) {
                speechTranscriptRef.current = updatedFull;
                setSpeechTranscript(updatedFull);
              }
            }

            if (isRecordingActiveRef.current) {
              setTimeout(() => {
                if (!isRecordingActiveRef.current) return;
                try {
                  recognition.start();
                } catch {}
              }, 50);
            } else if (speechEndedPromiseResolveRef.current) {
              const resolve = speechEndedPromiseResolveRef.current;
              speechEndedPromiseResolveRef.current = null;
              resolve();
            }
          };

          speechRecognitionRef.current = recognition;
          recognition.start();
          return true;
        } catch (e) {
          console.warn('SpeechRecognition start error:', e);
          return false;
        }
      };

      // Step 1: Acquire hardware microphone via getUserMedia
      let stream: MediaStream | null = null;
      let capturedMicErrName = '';
      if (hasGetUserMedia) {
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            audio: {
              echoCancellation: true,
              noiseSuppression: true,
              autoGainControl: true,
            },
          });
        } catch (micErr: any) {
          capturedMicErrName = micErr?.name || '';
          console.warn('Microphone constraint request fallback:', micErr);
          try {
            stream = await navigator.mediaDevices.getUserMedia({ audio: true });
            capturedMicErrName = '';
          } catch (basicMicErr: any) {
            capturedMicErrName = basicMicErr?.name || capturedMicErrName;
            console.warn('Microphone basic permission request:', basicMicErr);
          }
        }
      } else {
        capturedMicErrName = 'NotSupportedError';
      }

      if (!isRecordingActiveRef.current) {
        if (stream) stream.getTracks().forEach((t) => t.stop());
        if (audioCtx && audioCtx.state !== 'closed') audioCtx.close().catch(() => {});
        return;
      }

      let mediaRecorderStarted = false;
      let pcmCaptureActive = false;

      if (stream) {
        mediaStreamRef.current = stream;

        if (audioCtx) {
          try {
            if (audioCtx.state === 'suspended') {
              await audioCtx.resume();
            }
            pcmSampleRateRef.current = audioCtx.sampleRate || 44100;

            const analyser = audioCtx.createAnalyser();
            analyser.fftSize = 256;
            analyser.smoothingTimeConstant = 0.6;
            analyserRef.current = analyser;
            const source = audioCtx.createMediaStreamSource(stream);
            source.connect(analyser);

            // Direct Float32 PCM capture routed through a zero-gain node to audioCtx.destination
            // so Chrome/Safari mobile reliably pumps onaudioprocess with 0 speaker feedback.
            if (typeof audioCtx.createScriptProcessor === 'function') {
              try {
                const processor = audioCtx.createScriptProcessor(4096, 1, 1);
                const zeroGain = audioCtx.createGain();
                zeroGain.gain.value = 0;

                processor.onaudioprocess = (audioEvent) => {
                  if (!isRecordingActiveRef.current) return;
                  const inputData = audioEvent.inputBuffer.getChannelData(0);
                  if (!inputData || inputData.length === 0) return;

                  // Copy PCM chunk
                  pcmChunksRef.current.push(new Float32Array(inputData));

                  // Measure instantaneous time-domain peak amplitude directly from PCM
                  let blockPeak = 0;
                  for (let i = 0; i < inputData.length; i += 4) {
                    const absVal = Math.abs(inputData[i]);
                    if (absVal > blockPeak) blockPeak = absVal;
                  }
                  const scaledVol = Math.round(blockPeak * 100);
                  if (scaledVol > maxVolumeRef.current) {
                    maxVolumeRef.current = scaledVol;
                  }
                  if (blockPeak >= 0.015) {
                    voicedFramesCountRef.current += 1;
                    if (voicedFramesCountRef.current >= 2) {
                      setLiveVoiceDetected(true);
                    }
                  }
                };

                source.connect(processor);
                processor.connect(zeroGain);
                zeroGain.connect(audioCtx.destination);
                scriptProcessorRef.current = processor;
                zeroGainRef.current = zeroGain;
                pcmCaptureActive = true;
              } catch (procErr) {
                console.warn('ScriptProcessor PCM setup notice:', procErr);
              }
            }

            const freqLength = analyser.frequencyBinCount;
            const freqData = new Uint8Array(freqLength);
            const timeData = new Uint8Array(analyser.fftSize);

            const updateSpectrum = () => {
              if (!analyserRef.current || !isRecordingActiveRef.current) return;
              analyserRef.current.getByteTimeDomainData(timeData);
              analyserRef.current.getByteFrequencyData(freqData);

              // Time-domain peak deviation (accurate on phone mics even at moderate distance)
              let maxDeviation = 0;
              for (let i = 0; i < timeData.length; i += 2) {
                const dev = Math.abs(timeData[i] - 128);
                if (dev > maxDeviation) maxDeviation = dev;
              }
              const timeScaled = Math.round((maxDeviation / 128) * 100);
              if (timeScaled > maxVolumeRef.current) {
                maxVolumeRef.current = timeScaled;
              }
              if (maxDeviation >= 4) {
                voicedFramesCountRef.current += 1;
                if (voicedFramesCountRef.current >= 3) {
                  setLiveVoiceDetected(true);
                }
              }

              // Animate 24 visual bars combining frequency + time amplitude
              const bars: number[] = [];
              const step = Math.max(1, Math.floor(freqLength / 24));
              const voiceBoost = Math.min(28, Math.round(maxDeviation * 0.9));
              for (let i = 0; i < 24; i++) {
                const fVal = freqData[Math.min(freqLength - 1, i * step)] || 0;
                const barHeight = Math.max(8, Math.min(60, Math.round((fVal / 255) * 44 + voiceBoost * 0.5 + 8)));
                bars.push(barHeight);
              }

              setVisualizerBars(bars);
              animationFrameRef.current = requestAnimationFrame(updateSpectrum);
            };

            updateSpectrum();
          } catch (visErr) {
            console.warn('Audio visualizer init warning:', visErr);
          }
        }

        if (typeof MediaRecorder !== 'undefined') {
          try {
            const preferredMimeTypes = [
              'audio/webm;codecs=opus',
              'audio/webm',
              'audio/mp4;codecs=mp4a.40.2',
              'audio/mp4',
              'audio/ogg;codecs=opus',
              'audio/ogg',
            ];
            const supportedMimeType =
              typeof MediaRecorder.isTypeSupported === 'function'
                ? preferredMimeTypes.find((t) => MediaRecorder.isTypeSupported(t)) || ''
                : '';

            const recorder = supportedMimeType
              ? new MediaRecorder(stream, { mimeType: supportedMimeType })
              : new MediaRecorder(stream);

            const resolvedMime = (recorder.mimeType || supportedMimeType || 'audio/webm').split(';')[0];
            recordedMimeTypeRef.current = resolvedMime;
            audioChunksRef.current = [];

            let resolveStopPromise: (() => void) | null = null;
            mediaRecorderStopPromiseRef.current = new Promise<void>((resolve) => {
              resolveStopPromise = resolve;
            });

            recorder.ondataavailable = (e) => {
              if (e.data && e.data.size > 0) {
                audioChunksRef.current.push(e.data);
              }
            };

            recorder.onstop = () => {
              if (audioChunksRef.current.length > 0) {
                const rawMime = recorder.mimeType || recordedMimeTypeRef.current || 'audio/webm';
                const cleanMime = rawMime.split(';')[0].trim() || 'audio/webm';
                recordedMimeTypeRef.current = cleanMime;
                const audioBlob = new Blob(audioChunksRef.current, { type: cleanMime });
                setRecordedAudioBlob(audioBlob);
                const url = URL.createObjectURL(audioBlob);
                setRecordedAudioUrl(url);
              }
              if (resolveStopPromise) {
                resolveStopPromise();
                resolveStopPromise = null;
              }
            };

            recorder.onerror = () => {
              if (resolveStopPromise) {
                resolveStopPromise();
                resolveStopPromise = null;
              }
            };

            // Start single-stream recorder without 250ms slices (avoids fragmented MP4/WebM header issues on Android & iOS Safari)
            recorder.start();
            mediaRecorderRef.current = recorder;
            mediaRecorderStarted = true;
          } catch (recErr) {
            console.warn('MediaRecorder init error:', recErr);
          }
        }
      }

      // Step 2: Run SpeechRecognition ONLY on desktop for live visual preview, OR as fallback if audio capture failed.
      let speechStarted = false;
      if ((!isMobileDevice && mediaRecorderStarted) || (!mediaRecorderStarted && !pcmCaptureActive)) {
        speechStarted = startSingleSpeechRecognition();
      }

      if (!mediaRecorderStarted && !pcmCaptureActive && !speechStarted) {
        isRecordingActiveRef.current = false;
        releaseAudioCaptureResources();
        const friendlyMicError =
          capturedMicErrName === 'NotAllowedError' || capturedMicErrName === 'PermissionDeniedError'
            ? 'Izin mikrofon ditolak oleh browser HP Anda. Tekan ikon gembok/pengaturan di bilah alamat browser -> Izinkan Mikrofon, lalu coba tekan Rekam Suara lagi.'
            : capturedMicErrName === 'NotFoundError' || capturedMicErrName === 'DevicesNotFoundError'
            ? 'Perangkat mikrofon tidak ditemukan atau sedang dipakai oleh aplikasi lain (telepon/rekaman layar).'
            : 'Browser tidak dapat mengakses mikrofon pada halaman ini. Jika memakai tampilan pratinjau, buka aplikasi di tab baru Chrome (Android) atau Safari (iPhone).';
        setMicPermissionError(friendlyMicError);
        onShowToast(`⚠️ ${friendlyMicError}`);
        return;
      }

      recordingStartTimeRef.current = Date.now();
      setIsRecording(true);
      onShowToast(`Mikrofon aktif! Bacalah ${currentAyah.surahName} secara berurutan dengan suara jelas.`);
    } catch (err: any) {
      console.error('Audio capture error', err);
      isRecordingActiveRef.current = false;
      releaseAudioCaptureResources();
      setMicPermissionError('Gagal membuka mikrofon. Pastikan izin mikrofon aktif dan tidak ada aplikasi lain yang menggunakan mikrofon.');
      onShowToast('⚠️ Gagal membuka mikrofon. Pastikan tidak ada aplikasi lain yang memakai mikrofon.');
    } finally {
      isStartingRecordingRef.current = false;
    }
  };

  // Convert Blob to Base64 helper
  const blobToBase64 = (blob: Blob): Promise<string> => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        const result = reader.result as string;
        resolve(result);
      };
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  };

  const applyEvaluationDataToState = (
    data: ReturnType<typeof runLocalTarteelModel>,
    targetKeySnapshot: string = currentTargetKey,
    requestId?: number
  ) => {
    if (requestId !== undefined && requestId !== evalRequestIdRef.current) {
      return;
    }
    setAudioEvalError(null);
    setIsSilenceDetected(false);
    setOverallScore(data.overallScore);
    setMakhrajScore(data.makhrajScore);
    setTajweedScore(data.tajweedScore);
    setFluencyScore(data.fluencyScore);
    const nextTranscript = data.transcribedArabic || '';
    setSpeechTranscript(nextTranscript);
    speechTranscriptRef.current = nextTranscript;
    if (data.evaluationJson) {
      setEvaluationJson(data.evaluationJson);
      setEvaluatedTargetKey(targetKeySnapshot);
      setCustomUstadzNote(data.evaluationJson.ringkasan_saran || '');
    } else {
      setEvaluationJson(null);
      setEvaluatedTargetKey(null);
    }
    if (data.detectedSurah) {
      setDetectedSurahName(data.detectedSurah);
    }
    if (data.ustadzFeedback) {
      setUstadzFeedback(data.ustadzFeedback);
    }
    if (Array.isArray(data.words) && data.words.length > 0) {
      setEvaluatedWords(data.words);
      const faultyWord = data.words.find(
        (w) => w.status === 'error' || w.status === 'warning'
      );
      setSelectedWord(faultyWord || null);
    } else {
      setEvaluatedWords(currentAyah.words);
      setSelectedWord(null);
    }
    setFilterMode('all');
    setEvalVersion((v) => v + 1);
    setIsEvaluated(true);
    setIsSubmitted(false);

    const statusLabel =
      data.evaluationJson?.status_kelulusan || (data.overallScore >= 85 ? 'Lulus' : 'Perlu Perbaikan');
    onShowToast(`Evaluasi Selesai! Persentase Akhir: ${data.overallScore}% (${statusLabel}).`);
  };

  // Evaluate a specific transcript directly (either from microphone speech recognition or manual input)
  const applyTranscriptEvaluation = (
    transcriptToEvaluate: string,
    durationSec: number = 12,
    targetKeySnapshot: string = currentTargetKey,
    requestId?: number
  ) => {
    const cleanText = (transcriptToEvaluate || '').trim();
    const data = runLocalTarteelModel(currentAyah, durationSec, cleanText, true, 60, {
      isIqroMode: activeStudyMode === 'iqro',
      allowEndWaqaf: activeStudyMode === 'iqro' ? Boolean(currentIqroLesson.allowEndWaqaf) : false,
    });
    applyEvaluationDataToState(data, targetKeySnapshot, requestId);
  };

  // Shared helper to send recorded audio to /api/tilawah/evaluate-audio without losing audio on transient errors
  const analyzeRecordedAudio = async (
    base64Audio: string | null,
    audioMimeType: string,
    capturedTranscript: string,
    duration: number
  ) => {
    // Immediately clear previous evaluation highlights & cancel any stale in-flight request
    clearEvaluationState();
    const requestId = evalRequestIdRef.current;
    const targetKeySnapshot = currentTargetKey;
    const targetAyahSnapshot = currentAyah;
    const isIqroSnapshot = activeStudyMode === 'iqro';
    const allowEndWaqafSnapshot = isIqroSnapshot ? Boolean(currentIqroLesson.allowEndWaqaf) : false;

    setIsAnalyzing(true);
    setAudioEvalError(null);
    setEvalModeNotice(null);
    setAnalysisStep(
      isIqroSnapshot
        ? 'Memeriksa makhraj huruf, harakat (Fathah, Kasrah, Dhammah, Tanwin, Sukun, Tasydid), dan panjang-pendek bacaan Iqro...'
        : 'Memeriksa ketepatan harakat (Fathah, Kasrah, Dhammah, Sukun, Tasydid), makhraj & tajwid dari suara Anda...'
    );

    const sendSingleEvalRequest = async (b64: string, mime: string) => {
      const controller = new AbortController();
      evalAbortControllerRef.current = controller;
      const fetchTimeout = window.setTimeout(() => controller.abort(), 38000);
      const approxKb = Math.max(1, Math.round((b64.length * 0.75) / 1024));
      try {
        const response = await fetch('/api/tilawah/evaluate-audio', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            audioBase64: b64,
            mimeType: mime,
            surahName: isIqroSnapshot
              ? targetAyahSnapshot.surahName
              : `${targetAyahSnapshot.surahName} (${activeAyahRangeLabel})`,
            targetWords: targetAyahSnapshot.words.map((w) => w.arabic),
            browserTranscript: capturedTranscript,
            userRole: currentRole,
            isHxSession: isDeptHX,
            readingMode: activeStudyMode,
            allowEndWaqaf: allowEndWaqafSnapshot,
          }),
        });

        if (response.redirected && /accounts\.google\.com|login/i.test(response.url || '')) {
          return {
            ok: false as const,
            errorMsg: 'Sesi masuk Anda belum aktif atau sudah habis. Silakan muat ulang halaman lalu coba kembali.',
          };
        }

        const contentType = response.headers.get('content-type') || '';
        if (response.ok) {
          if (!contentType.includes('application/json')) {
            return {
              ok: false as const,
              errorMsg: 'Halaman pemeriksaan suara perlu dimuat ulang agar terhubung kembali dengan lancar.',
            };
          }
          const payload = await response.json();
          return { ok: true as const, payload };
        }

        let errDetail = '';
        let isQuotaExhausted = response.status === 429;
        try {
          if (contentType.includes('application/json')) {
            const errJson = await response.json();
            if (typeof errJson?.error === 'string') errDetail = errJson.error;
            if (errJson?.isQuotaExhausted) isQuotaExhausted = true;
          } else {
            const txt = (await response.text()).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
            if (txt) errDetail = txt.slice(0, 120);
          }
        } catch {}

        if (isQuotaExhausted) {
          return {
            ok: false as const,
            errorMsg:
              errDetail ||
              'Batas pemakaian pemeriksaan suara otomatis untuk hari ini sudah penuh. Rekaman suara Anda masih tersimpan aman—silakan coba tekan tombol "Analisis Ulang Rekaman Ini" beberapa saat lagi atau lanjutkan kembali esok hari.',
          };
        }

        if (response.status === 413) {
          errDetail = 'Ukuran rekaman suara terlalu panjang atau besar. Coba rekam ayat lebih singkat lalu ulangi.';
        } else if (response.status === 401 || response.status === 403) {
          errDetail = 'Akses pemeriksaan suara memerlukan sesi masuk yang masih aktif. Muat ulang halaman lalu coba lagi.';
        } else if (response.status === 503) {
          errDetail = 'Layanan pemeriksa bacaan sedang dalam penyiapan sementara. Silakan coba lagi sebentar lagi.';
        }

        return {
          ok: false as const,
          errorMsg: errDetail
            ? errDetail
            : `Pemeriksaan suara belum dapat diselesaikan saat ini (${mime}, ${approxKb}KB). Silakan coba analisis ulang.`,
        };
      } catch (apiErr: any) {
        if (apiErr?.name === 'AbortError') {
          return {
            ok: false as const,
            errorMsg: 'Waktu pemeriksaan suara melebihi batas tunggu karena sinyal kurang stabil. Rekaman Anda aman—silakan tekan "Analisis Ulang Rekaman Ini".',
          };
        }
        return {
          ok: false as const,
          errorMsg: 'Koneksi ke server pemeriksa suara terputus sementara. Periksa jaringan internet Anda lalu tekan "Analisis Ulang Rekaman Ini".',
        };
      } finally {
        window.clearTimeout(fetchTimeout);
      }
    };

    try {
      let transcriptForEval = capturedTranscript;
      let audioEndpointUnavailable = false;
      let serverErrorMessage = '';

      if (base64Audio) {
        let attemptResult = await sendSingleEvalRequest(base64Audio, audioMimeType);

        // Automatic alternate-format fallback (e.g., if compressed audio/mp4 or webm failed on HP, retry with compact WAV!)
        if (!attemptResult.ok && alternateAudioBlobRef.current) {
          const alt = alternateAudioBlobRef.current;
          if (alt.mimeType !== audioMimeType && alt.blob.size > 44) {
            try {
              setAnalysisStep('Mengonversi format audio HP dan mencoba analisis ulang otomatis...');
              const altB64 = await blobToBase64(alt.blob);
              const retryRes = await sendSingleEvalRequest(altB64, alt.mimeType);
              if (retryRes.ok) {
                attemptResult = retryRes;
              } else {
                serverErrorMessage = retryRes.errorMsg;
              }
            } catch {}
          }
        }

        if (requestId !== evalRequestIdRef.current) {
          return;
        }

        if (attemptResult.ok) {
          const acousticPayload = attemptResult.payload;
          const fallbackNotice =
            acousticPayload?.modeInfo?.usedFallbackModel &&
            typeof acousticPayload?.modeInfo?.userNotice === 'string'
              ? acousticPayload.modeInfo.userNotice.trim()
              : '';

          if (Array.isArray(acousticPayload?.detail_kata) && acousticPayload.detail_kata.length > 0) {
            const mergedResult = buildAcousticEvaluationResult(
              targetAyahSnapshot,
              acousticPayload,
              capturedTranscript,
              {
                isIqroMode: isIqroSnapshot,
                allowEndWaqaf: allowEndWaqafSnapshot,
              }
            );
            applyEvaluationDataToState(mergedResult, targetKeySnapshot, requestId);
            if (fallbackNotice) {
              setEvalModeNotice(fallbackNotice);
            }
            return;
          }
          if (acousticPayload?.useLocalAlignmentWithTranscript && typeof acousticPayload.transcribedText === 'string') {
            const serverTranscript = acousticPayload.transcribedText.trim();
            if (!serverTranscript && !capturedTranscript) {
              setIsSilenceDetected(true);
              setOverallScore(0);
              setMakhrajScore(0);
              setTajweedScore(0);
              setFluencyScore(0);
              setRingOffset(125.6);
              setEvaluationJson(null);
              setEvaluatedTargetKey(null);
              setIsEvaluated(true);
              onShowToast('⚠️ Suara bacaan Al-Qur\'an belum terdengar jelas pada rekaman. Silakan ulangi dengan suara lebih jelas.');
              return;
            }
            if (fallbackNotice) {
              setEvalModeNotice(fallbackNotice);
            }
            transcriptForEval = serverTranscript || capturedTranscript;
          }
        } else {
          audioEndpointUnavailable = true;
          if (!serverErrorMessage) {
            serverErrorMessage = attemptResult.errorMsg;
          }
        }
      }

      if (requestId !== evalRequestIdRef.current) {
        return;
      }

      // Never grade 0% ("Terlewat semua") when audio WAS recorded but server analysis failed
      if (!transcriptForEval && audioEndpointUnavailable && base64Audio) {
        const errMsg =
          serverErrorMessage ||
          'Server analisis suara sedang tidak merespons atau koneksi terputus. Rekaman suara Anda masih tersimpan aman — tekan "Analisis Ulang Rekaman Ini" untuk mencoba lagi tanpa merekam ulang.';
        setAudioEvalError(errMsg);
        setIsEvaluated(false);
        onShowToast('⚠️ Pemeriksaan suara belum selesai. Rekaman Anda aman—tekan "Analisis Ulang Rekaman Ini".');
        return;
      }

      setAnalysisStep('Mengevaluasi kata demi kata dan ketepatan harakat secara berurutan...');
      await new Promise((r) => setTimeout(r, 250));
      if (requestId !== evalRequestIdRef.current) {
        return;
      }
      applyTranscriptEvaluation(transcriptForEval, duration, targetKeySnapshot, requestId);
    } finally {
      if (requestId === evalRequestIdRef.current) {
        evalAbortControllerRef.current = null;
        setIsAnalyzing(false);
      }
    }
  };

  const handleRetryAudioAnalysis = async () => {
    if (!recordedAudioBlob || isAnalyzing || isRecording) {
      onShowToast('Rekaman audio belum tersedia. Silakan rekam suara terlebih dahulu.');
      return;
    }
    try {
      const base64Audio = await blobToBase64(recordedAudioBlob);
      const mimeType = recordedAudioBlob.type || recordedMimeTypeRef.current || 'audio/webm';
      await analyzeRecordedAudio(
        base64Audio,
        mimeType,
        lastBrowserTranscriptRef.current || speechTranscriptRef.current || '',
        lastAudioDurationRef.current || Math.max(1, recordSeconds)
      );
    } catch (e) {
      console.warn('Retry audio analysis failed:', e);
      onShowToast('Gagal membaca ulang file audio rekaman. Silakan rekam ulang.');
    }
  };

  // Stop Recording and Run Word-by-Word + Harakat Recitation Analyzer
  const stopRecordingAndAnalyze = async () => {
    if (isStoppingRecordingRef.current) return;
    isStoppingRecordingRef.current = true;
    isRecordingActiveRef.current = false;
    setIsRecording(false);

    const elapsedSeconds = recordingStartTimeRef.current
      ? Math.max(1, Math.round((Date.now() - recordingStartTimeRef.current) / 1000))
      : Math.max(1, recordSeconds);

    if (animationFrameRef.current) {
      cancelAnimationFrame(animationFrameRef.current);
      animationFrameRef.current = null;
    }

    try {
      // 1. Stop MediaRecorder FIRST and wait for onstop so the final audio chunk & header flush cleanly
      //    BEFORE stopping the MediaStream hardware tracks (critical on Android/iOS!)
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        const stopPromise = mediaRecorderStopPromiseRef.current;
        try {
          mediaRecorderRef.current.stop();
        } catch (e) {
          console.warn('MediaRecorder stop error:', e);
        }
        if (stopPromise) {
          await Promise.race([
            stopPromise,
            new Promise<void>((resolve) => setTimeout(resolve, 1800)),
          ]);
        }
      }
      mediaRecorderRef.current = null;
      mediaRecorderStopPromiseRef.current = null;

      // 2. Disconnect PCM script processor & safely stop hardware tracks + close AudioContext
      if (scriptProcessorRef.current) {
        try {
          scriptProcessorRef.current.onaudioprocess = null;
          scriptProcessorRef.current.disconnect();
        } catch {}
        scriptProcessorRef.current = null;
      }
      if (zeroGainRef.current) {
        try {
          zeroGainRef.current.disconnect();
        } catch {}
        zeroGainRef.current = null;
      }
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach((track) => {
          try {
            track.stop();
          } catch {}
        });
        mediaStreamRef.current = null;
      }
      analyserRef.current = null;
      if (audioContextRef.current && audioContextRef.current.state !== 'closed') {
        audioContextRef.current.close().catch(() => {});
      }
      audioContextRef.current = null;

      // 3. Wait for SpeechRecognition (if running) to flush its final event
      if (speechRecognitionRef.current) {
        const waitForSpeechEnd = new Promise<void>((resolve) => {
          speechEndedPromiseResolveRef.current = resolve;
          setTimeout(() => {
            if (speechEndedPromiseResolveRef.current === resolve) {
              speechEndedPromiseResolveRef.current = null;
              resolve();
            }
          }, 700);
        });
        try {
          speechRecognitionRef.current.stop();
        } catch {}
        await waitForSpeechEnd;
        speechRecognitionRef.current = null;
      }

      const duration = Math.max(1, recordSeconds, elapsedSeconds);
      const peakVolume = maxVolumeRef.current;
      const voicedFrames = voicedFramesCountRef.current;
      const capturedTranscript = (
        speechTranscriptRef.current ||
        [...committedSpeechSegmentsRef.current, currentSessionTranscriptRef.current].join(' ') ||
        speechTranscript ||
        ''
      ).trim();

      lastAudioDurationRef.current = duration;
      lastBrowserTranscriptRef.current = capturedTranscript;

      // 4. Assemble BOTH compact compressed MediaRecorder Blob (~40-150KB) AND compact WAV (12kHz or 8kHz).
      //    Prefer compressed MediaRecorder Blob FIRST on mobile so upload stays <200KB (prevents 413/timeout),
      //    and store compact WAV in alternateAudioBlobRef for automatic retry if a mobile codec fails!
      const totalMediaBytes = audioChunksRef.current.reduce((sum, c) => sum + (c?.size || 0), 0);
      const rawMediaMime = recordedMimeTypeRef.current || 'audio/webm';
      const rawMediaBlob =
        totalMediaBytes > 0 ? new Blob(audioChunksRef.current, { type: rawMediaMime }) : null;

      const targetWavRate = duration > 25 ? 8000 : 12000;
      let compactWavBlob: Blob | null = null;
      let measuredPcmPeak = 0;
      let hasMeasuredPcm = false;

      if (pcmChunksRef.current.length > 0) {
        const wavRes = encodeFloat32ChunksToWav(pcmChunksRef.current, pcmSampleRateRef.current, targetWavRate);
        pcmChunksRef.current = [];
        if (wavRes && wavRes.wavBlob.size > 44) {
          hasMeasuredPcm = true;
          measuredPcmPeak = wavRes.peakAmplitude;
          if (wavRes.peakAmplitude > 0.001) {
            compactWavBlob = wavRes.wavBlob;
          }
        }
      }

      // If PCM capture was skipped/empty (e.g. suspended AudioContext), try decoding MediaRecorder Blob once for silence check + WAV backup
      if (!compactWavBlob && rawMediaBlob) {
        const decodedWav = await decodeAudioBlobToWav(rawMediaBlob);
        if (decodedWav && decodedWav.wavBlob.size > 44) {
          hasMeasuredPcm = true;
          measuredPcmPeak = Math.max(measuredPcmPeak, decodedWav.peakAmplitude);
          if (decodedWav.peakAmplitude > 0.001 || voicedFrames > 0) {
            compactWavBlob = decodedWav.wavBlob;
          }
        }
      }

      let uploadBlob: Blob | null = null;
      let uploadMimeType = rawMediaMime;
      alternateAudioBlobRef.current = null;

      if (rawMediaBlob && rawMediaBlob.size >= 400 && rawMediaBlob.size <= 900 * 1024) {
        uploadBlob = rawMediaBlob;
        uploadMimeType = rawMediaMime;
        if (compactWavBlob) {
          alternateAudioBlobRef.current = { blob: compactWavBlob, mimeType: 'audio/wav' };
        }
      } else if (compactWavBlob) {
        uploadBlob = compactWavBlob;
        uploadMimeType = 'audio/wav';
        if (rawMediaBlob && rawMediaBlob.size > 0) {
          alternateAudioBlobRef.current = { blob: rawMediaBlob, mimeType: rawMediaMime };
        }
      } else if (rawMediaBlob) {
        uploadBlob = rawMediaBlob;
        uploadMimeType = rawMediaMime;
      }

      // Ensure playback & retry button always have a valid playable Blob
      if (uploadBlob) {
        setRecordedAudioBlob(uploadBlob);
        recordedMimeTypeRef.current = uploadMimeType;
        if (!rawMediaBlob) {
          const wavUrl = URL.createObjectURL(uploadBlob);
          setRecordedAudioUrl(wavUrl);
        }
      }

      const hardwareCompletelySilent =
        hasMeasuredPcm &&
        measuredPcmPeak < 0.002 &&
        peakVolume < 4 &&
        voicedFrames === 0 &&
        capturedTranscript.length === 0;

      const noAudioAtAll = !uploadBlob && !capturedTranscript;

      if (hardwareCompletelySilent || noAudioAtAll) {
        setIsAnalyzing(false);
        setAudioEvalError(null);
        const silentData = runLocalTarteelModel(currentAyah, 0, '', false, 0, {
          isIqroMode: activeStudyMode === 'iqro',
          allowEndWaqaf: activeStudyMode === 'iqro' ? Boolean(currentIqroLesson.allowEndWaqaf) : false,
        });
        setIsSilenceDetected(true);
        setOverallScore(0);
        setMakhrajScore(0);
        setTajweedScore(0);
        setFluencyScore(0);
        setRingOffset(125.6);
        setEvaluationJson(silentData.evaluationJson || null);
        setUstadzFeedback(silentData.ustadzFeedback);
        setEvaluatedWords(silentData.words);
        setSelectedWord(null);
        setIsEvaluated(true);
        onShowToast('⚠️ Suara tidak terdeteksi oleh mikrofon HP. Pastikan mikrofon tidak tertutup/bisu lalu rekam ulang.');
        return;
      }

      let base64Audio: string | null = null;
      if (uploadBlob) {
        try {
          base64Audio = await blobToBase64(uploadBlob);
        } catch (e) {
          console.warn('Base64 conversion failed', e);
        }
      }

      await analyzeRecordedAudio(base64Audio, uploadMimeType, capturedTranscript, duration);
    } finally {
      isStoppingRecordingRef.current = false;
    }
  };

  // Toggle Recording
  const toggleRecording = () => {
    if (isStartingRecordingRef.current || isStoppingRecordingRef.current || isAnalyzing) {
      return;
    }
    if (isRecording) {
      stopRecordingAndAnalyze();
    } else {
      startRecording();
    }
  };

  // Retest entire ayah (call startRecording synchronously to preserve mobile user-gesture token)
  const handleRetest = () => {
    if (recordedAudioUrl) {
      try {
        URL.revokeObjectURL(recordedAudioUrl);
      } catch {}
    }
    clearEvaluationState();
    setAudioEvalError(null);
    setEvalModeNotice(null);
    setRecordedAudioUrl(null);
    setRecordedAudioBlob(null);
    setRecordSeconds(0);
    setRingOffset(125.6);
    onShowToast(`Menyiapkan pengujian ulang untuk ${currentAyah.surahName}...`);
    startRecording();
  };

  const handleDeleteExamRecord = async (examId: string) => {
    setExamRecords((prev) => prev.filter((r) => r.id !== examId));
    const deletedCloud = await deleteRecitationExamFromFirestore(examId);
    onShowToast(
      deletedCloud
        ? 'Catatan ujian tilawah dihapus dari database.'
        : 'Catatan ujian dihapus dari tampilan lokal.'
    );
  };

  // Submit Recitation: persists ONLY persentase akhir (totalScore) and catatan (ustadzNotes) to Firestore
  const handleSubmit = async () => {
    if (!isEvaluated || isSilenceDetected || !evaluationJson) {
      onShowToast(
        isExaminer
          ? 'Silakan rekam tilawah karyawan secara jelas terlebih dahulu sebelum menyimpan penilaian.'
          : 'Silakan lantunkan ayat secara jelas terlebih dahulu sebelum mengirim setoran.'
      );
      return;
    }
    if (isSubmitted) {
      onShowToast('Nilai ujian tilawah ini sudah tersimpan.');
      return;
    }
    setIsSubmitting(true);

    const finalPercent = Math.max(0, Math.min(100, Math.round(evaluationJson.skor_akurasi ?? overallScore)));
    const gradePredicate =
      finalPercent >= 95
        ? 'Mumtaz (Istimewa)'
        : finalPercent >= 88
        ? 'Jayyid Jiddan (Sangat Baik)'
        : finalPercent >= 75
        ? 'Jayyid (Baik)'
        : 'Perlu Perbaikan';

    const finalNotes = (customUstadzNote.trim() || evaluationJson.ringkasan_saran || ustadzFeedback || '').trim();
    const now = new Date();
    const timeFormatted = `${now.toISOString().slice(0, 10)} ${now.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })} WIB`;

    if (isExaminer && (selectedStudent || isDeptHX)) {
      const targetId = selectedStudent?.id || activeUser?.id || 'user-dept-hx';
      const targetName = selectedStudent?.name || 'Uji Coba Mandiri Dept HX';
      const targetHalaqah = selectedStudent?.halaqah || 'Dept HX Pusat';
      const targetMaterialTitle =
        activeStudyMode === 'iqro' ? currentIqroLesson.volumeTitle : currentAyah.surahName;
      const targetMaterialDetail = activeAyahRangeLabel;

      const newExamRecord: RecitationExamRecord = {
        id: `exam-${Date.now()}`,
        studentId: targetId,
        studentName: targetName,
        halaqah: targetHalaqah,
        examinerName: formatSupervisorDisplayName(activeUser?.name, activeUser?.gender),
        examinerRole: isDeptHX
          ? 'Dept HX Pusat'
          : `${getUstadzTitle(activeUser)} Pembimbing`,
        surah: targetMaterialTitle,
        ayah: targetMaterialDetail,
        totalScore: finalPercent,
        predicate: gradePredicate,
        ustadzNotes: finalNotes,
        evaluatedAt: timeFormatted,
        createdAt: now.toISOString()
      };

      const { savedToCloud, sanitized } = await saveRecitationExamToFirestore(newExamRecord);
      setExamRecords((prev) =>
        sortRecitationExamsNewestFirst([sanitized, ...prev.filter((r) => r.id !== sanitized.id)])
      );

      if (googleToken && spreadsheetId) {
        try {
          await logRecitationToSheets(
            googleToken,
            spreadsheetId,
            targetName,
            `${targetMaterialTitle} (${targetMaterialDetail})`,
            `${finalPercent}% (${gradePredicate})`,
            '-',
            '-',
            '-',
            gradePredicate,
            finalNotes
          );
        } catch (e) {
          console.warn('Sheets sync error:', e);
        }
      }

      setIsSubmitting(false);
      setIsSubmitted(true);
      setShowSavedExamModal(true);

      onSubmitRecitation(0, {
        ayah: `${targetMaterialTitle} (${targetMaterialDetail})`,
        score: finalPercent,
        studentId: selectedStudent?.id,
        studentName: targetName
      });

      if (selectedStudent && !isDeptHX) {
        await pushNotification({
          targetUserId: selectedStudent.id,
          recipientName: selectedStudent.name,
          targetHalaqah: selectedStudent.halaqah,
          senderName: formatSupervisorDisplayName(activeUser?.name, activeUser?.gender),
          title: `Hasil Ujian Tilawah: ${currentAyah.surahName}`,
          message: `Nilai ujian tilawah Anda: ${finalPercent}% (${gradePredicate}). ${finalNotes}`,
          type: 'assignment',
        });
      }

      onShowToast(
        savedToCloud
          ? `Alhamdulillah! Persentase akhir (${finalPercent}%) & catatan untuk ${targetName} berhasil disimpan ke database.`
          : `Persentase akhir (${finalPercent}%) & catatan disimpan lokal (menunggu sinkronisasi cloud).`
      );
    } else {
      setTimeout(() => {
        setIsSubmitting(false);
        setIsSubmitted(true);
        onSubmitRecitation(150, {
          ayah: currentAyah.surahName,
          score: finalPercent
        });
        onShowToast(
          `Alhamdulillah! Nilai tilawah ${finalPercent}% (${currentAyah.surahName}) tersimpan!`
        );
      }, 700);
    }
  };

  const formatTimer = (secs: number) => {
    const s = secs % 60;
    return `00:${s < 10 ? '0' : ''}${s} / 00:45`;
  };

  const formatAudioTime = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  };

  // Counts of words by status
  const errorWords = evaluatedWords.filter((w) => w.status === 'error');
  const warningWords = evaluatedWords.filter((w) => w.status === 'warning');
  const fluentWords = evaluatedWords.filter((w) => w.status === 'perfect' || w.status === 'correct');
  const needsCorrectionWords = [...errorWords, ...warningWords];

  const filteredExamRecords = useMemo(() => {
    return examRecords.filter(r => {
      const matchStudent = recapSelectedStudentNames.length === 0 || recapSelectedStudentNames.includes(r.studentName);
      const matchMonth = recapMonthFilter === 'all' || r.evaluatedAt.startsWith(recapMonthFilter);
      return matchStudent && matchMonth;
    });
  }, [examRecords, recapSelectedStudentNames, recapMonthFilter]);

  const renderReportModal = () => (
    <div className="fixed inset-0 z-[60] bg-[#141b2b]/50 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4">
      <div className="w-full max-w-2xl bg-white rounded-2xl shadow-2xl flex flex-col max-h-[90vh] overflow-hidden animate-in zoom-in-95 duration-150">
        {/* Modal Header */}
        <div className="p-4 sm:p-5 border-b border-[#f1f3ff] flex items-center justify-between bg-[#f9f9ff]">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#c1ecd4] flex items-center justify-center text-[#012d1d] shrink-0">
              <span className="material-symbols-outlined text-[20px]">table_chart</span>
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-bold text-[#141b2b]">
                Buku Rekapitulasi Nilai Ujian Tilawah
              </h3>
              <p className="text-xs text-[#414844]">
                Hasil penilaian mengaji karyawan yang dapat diekspor langsung ke Microsoft Excel (.csv)
              </p>
            </div>
          </div>
          <button
            onClick={() => setIsViewingReportModal(false)}
            className="w-8 h-8 rounded-full bg-[#f1f3ff] hover:bg-[#e9edff] flex items-center justify-center text-[#414844] cursor-pointer"
          >
            <span className="material-symbols-outlined text-[18px]">close</span>
          </button>
        </div>

        {/* Modal Body / Table */}
        <div className="p-4 overflow-y-auto flex-1 space-y-3">
          {/* Filter Controls for Export */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 p-3 bg-[#f1f3ff]/70 rounded-xl border border-[#1b4332]/8">
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-[11px] font-bold text-[#141b2b]">Pilih Karyawan (Multi-Pilih):</label>
                <div className="flex gap-2 text-[10px]">
                  <button
                    type="button"
                    onClick={() => setRecapSelectedStudentNames(candidateStudents.map(s => s.name))}
                    className="text-[#00452c] font-bold hover:underline cursor-pointer"
                  >
                    Pilih Semua
                  </button>
                  <span className="text-gray-300">|</span>
                  <button
                    type="button"
                    onClick={() => setRecapSelectedStudentNames([])}
                    className="text-red-600 font-bold hover:underline cursor-pointer"
                  >
                    Hapus Semua
                  </button>
                </div>
              </div>
              <div className="max-h-32 overflow-y-auto bg-white p-2 rounded-lg border border-[#1b4332]/15 space-y-1 no-scrollbar">
                {candidateStudents.map(s => {
                  const isChecked = recapSelectedStudentNames.includes(s.name);
                  return (
                    <label key={s.id} className="flex items-center gap-2 text-xs text-[#141b2b] cursor-pointer hover:bg-[#f1f3ff] p-1 rounded">
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={(e) => {
                          if (e.target.checked) {
                            setRecapSelectedStudentNames(prev => [...prev, s.name]);
                          } else {
                            setRecapSelectedStudentNames(prev => prev.filter(name => name !== s.name));
                          }
                        }}
                        className="rounded accent-[#012d1d] w-3.5 h-3.5"
                      />
                      <span className="truncate">{s.name} <span className="text-[10px] text-gray-500">({s.halaqah})</span></span>
                    </label>
                  );
                })}
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-[#141b2b] mb-1">Pilih Bulan Ujian:</label>
              <select
                value={recapMonthFilter}
                onChange={(e) => setRecapMonthFilter(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-lg bg-white text-xs font-semibold text-[#141b2b] border border-[#1b4332]/15 focus:outline-none"
              >
                <option value="all">Semua Bulan</option>
                {Array.from(new Set(examRecords.map(r => r.evaluatedAt.slice(0, 7)))).map(m => (
                  <option key={m} value={m}>Bulan: {m}</option>
                ))}
              </select>
            </div>
          </div>


          <div className="flex items-center justify-between flex-wrap gap-2">
            <span className="text-xs font-bold text-[#141b2b]">
              Menampilkan {filteredExamRecords.length} dari {examRecords.length} Data Ujian
            </span>
            <button
              onClick={() => {
                if (filteredExamRecords.length === 0) {
                  onShowToast('Tidak ada data ujian yang sesuai dengan filter.');
                  return;
                }
                exportRecitationExamToExcel(filteredExamRecords, 'Rekap_Nilai_Ujian_Tilawah_Filtered');
                onShowToast(`File Excel Sheet (.xlsx) dengan ${filteredExamRecords.length} data berhasil diunduh!`);
              }}
              className="px-3.5 py-1.5 rounded-full bg-[#00452c] hover:bg-[#012d1d] text-white text-xs font-bold transition-colors flex items-center gap-1.5 cursor-pointer shadow-xs"
            >
              <span className="material-symbols-outlined text-[16px]">download</span>
              <span>Export Sheet (.xlsx) ({filteredExamRecords.length})</span>
            </button>
          </div>

          <div className="border border-[#1b4332]/10 rounded-xl overflow-hidden shadow-xs">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#f1f3ff] text-[#012d1d] font-bold border-b border-[#1b4332]/10">
                  <tr>
                    <th className="py-2.5 px-3">Karyawan / Peserta</th>
                    <th className="py-2.5 px-3">Ayat</th>
                    <th className="py-2.5 px-3 text-center">Persentase Akhir</th>
                    <th className="py-2.5 px-3">Catatan Evaluasi</th>
                    <th className="py-2.5 px-3">Waktu</th>
                    {isDeptHX && <th className="py-2.5 px-3 text-center">Aksi</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#f1f3ff]">
                  {filteredExamRecords.length === 0 ? (
                    <tr>
                      <td colSpan={isDeptHX ? 6 : 5} className="py-8 text-center text-gray-500 text-xs">
                        Tidak ada riwayat ujian yang cocok dengan pilihan karyawan dan bulan tersebut.
                      </td>
                    </tr>
                  ) : (
                    filteredExamRecords.map((r, i) => (
                      <tr key={r.id || i} className="hover:bg-[#f9f9ff] transition-colors align-top">
                        <td className="py-2.5 px-3">
                          <div className="font-bold text-[#141b2b]">{r.studentName}</div>
                          <div className="text-[10px] text-[#717973]">{r.halaqah}</div>
                        </td>
                        <td className="py-2.5 px-3 text-[#414844]">{r.surah} ({r.ayah})</td>
                        <td className="py-2.5 px-3 text-center">
                          <span className="font-bold text-[#00452c] block">{r.totalScore}%</span>
                          <span className="px-2 py-0.5 rounded-full bg-[#c1ecd4] text-[#002114] text-[10px] font-bold inline-block mt-0.5">
                            {r.predicate.split(' ')[0]}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-[11px] text-[#414844] max-w-[220px]">
                          <p className="line-clamp-2">{r.ustadzNotes || '-'}</p>
                        </td>
                        <td className="py-2.5 px-3 text-[11px] text-[#717973] whitespace-nowrap">{r.evaluatedAt.split(' ')[0]}</td>
                        {isDeptHX && (
                          <td className="py-2.5 px-3 text-center">
                            <button
                              type="button"
                              onClick={() => handleDeleteExamRecord(r.id)}
                              className="p-1 rounded-lg text-[#717973] hover:text-[#ba1a1a] hover:bg-red-50 transition-colors cursor-pointer"
                              title="Hapus catatan ini"
                            >
                              <span className="material-symbols-outlined text-[16px]">delete</span>
                            </button>
                          </td>
                        )}
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>


        {/* Modal Footer */}
        <div className="p-3.5 sm:p-4 border-t border-[#f1f3ff] bg-[#f9f9ff] flex items-center justify-between gap-2 flex-wrap">
          <span className="text-[11px] text-[#414844]">
            Tersinkron ke database (Persentase Akhir &amp; Catatan) • Kompatibel Excel/Sheets.
          </span>
          <button
            onClick={() => setIsViewingReportModal(false)}
            className="px-5 py-2 rounded-full bg-[#012d1d] hover:bg-[#1b4332] text-white text-xs font-bold cursor-pointer transition-colors shadow-xs"
          >
            Tutup
          </button>
        </div>
      </div>
    </div>
  );

  const renderSavedExamModal = () => (
    <div className="fixed inset-0 z-[60] bg-[#141b2b]/50 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white rounded-2xl p-5 shadow-2xl space-y-4 animate-in zoom-in-95 duration-150">
        <div className="flex items-center justify-between pb-3 border-b border-[#f1f3ff]">
          <div className="flex items-center gap-2">
            <span className="w-8 h-8 rounded-full bg-[#c1ecd4] flex items-center justify-center text-[#00452c]">
              <span className="material-symbols-outlined text-[18px]">verified</span>
            </span>
            <div>
              <h3 className="font-bold text-sm text-[#141b2b]">Hasil Ujian Tersimpan ke Database</h3>
              <p className="text-xs text-[#414844]">
                {selectedStudent ? `${selectedStudent.name} (${selectedStudent.halaqah})` : 'Uji Coba Mandiri Dept HX'}
              </p>
            </div>
          </div>
          <button
            onClick={() => setShowSavedExamModal(false)}
            className="w-7 h-7 rounded-full bg-[#f1f3ff] flex items-center justify-center text-[#414844] cursor-pointer"
          >
            <span className="material-symbols-outlined text-[16px]">close</span>
          </button>
        </div>

        {/* Score Card Summary: Only Persentase Akhir & Catatan saved */}
        <div className="p-3.5 rounded-xl bg-[#f9f9ff] border border-[#1b4332]/8 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs text-[#414844] font-medium">Persentase Akhir</span>
            <span className="text-lg font-bold text-[#00452c]">
              {overallScore}% • {overallScore >= 95 ? 'Mumtaz' : overallScore >= 88 ? 'Jayyid Jiddan' : overallScore >= 75 ? 'Jayyid' : 'Perlu Perbaikan'}
            </span>
          </div>
          <div className="pt-2 border-t border-[#f1f3ff] text-left space-y-1">
            <span className="text-[10px] font-bold text-[#414844] uppercase tracking-wider block">
              Catatan yang Disimpan:
            </span>
            <p className="text-xs text-[#141b2b] leading-relaxed bg-white p-2.5 rounded-lg border border-[#1b4332]/10">
              {customUstadzNote.trim() || evaluationJson?.ringkasan_saran || ustadzFeedback}
            </p>
          </div>
        </div>

        <div className="space-y-2">
          <button
            onClick={() => {
              setShowSavedExamModal(false);
              setSelectedStudent(null);
            }}
            className="w-full py-2.5 rounded-full bg-[#012d1d] hover:bg-[#1b4332] text-white text-xs font-bold transition-colors flex items-center justify-center gap-1.5 shadow-sm cursor-pointer"
          >
            <span className="material-symbols-outlined text-[16px]">group</span>
            <span>Uji Karyawan Lainnya</span>
          </button>

          <button
            onClick={() => {
              exportRecitationExamToExcel(examRecords);
              onShowToast('File Excel (.csv) berhasil diunduh!');
            }}
            className="w-full py-2.5 rounded-full bg-[#fed488] hover:bg-[#fed488]/90 text-[#775a19] text-xs font-bold transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <span className="material-symbols-outlined text-[16px]">file_download</span>
            <span>Download Rekap Nilai ke Excel</span>
          </button>

          <button
            onClick={() => setShowSavedExamModal(false)}
            className="w-full py-2 rounded-full bg-[#f1f3ff] text-[#414844] text-xs font-medium hover:bg-[#e9edff] cursor-pointer"
          >
            Tetap di Sesi Karyawan Ini
          </button>
        </div>
      </div>
    </div>
  );

  const renderStudentHistoryModal = () => {
    if (!viewingStudentHistory) return null;
    const student = viewingStudentHistory;
    const history = examRecords.filter(
      (r) => r.studentId === student.id || r.studentName === student.name
    );
    const totalExams = history.length;
    const avgScore =
      totalExams > 0
        ? Math.round(history.reduce((acc, c) => acc + c.totalScore, 0) / totalExams)
        : 0;
    const highestScore = totalExams > 0 ? Math.max(...history.map((h) => h.totalScore)) : 0;

    return (
      <div className="fixed inset-0 z-[60] bg-[#141b2b]/50 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 animate-in fade-in duration-150">
        <div className="w-full max-w-2xl bg-white rounded-3xl shadow-2xl flex flex-col max-h-[90vh] overflow-hidden animate-in zoom-in-95 duration-150 border border-[#1b4332]/10">
          {/* Modal Header */}
          <div className="p-4 sm:p-5 border-b border-[#f1f3ff] bg-gradient-to-r from-[#012d1d] to-[#1b4332] text-white flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <PremiumInitialAvatar
                name={student.name}
                className="w-12 h-12 rounded-full ring-2 ring-[#c1ecd4] shrink-0"
              />
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="font-bold text-base text-white truncate">{student.name}</h3>
                  <span className="px-2 py-0.5 rounded-full bg-white/20 text-[#c1ecd4] text-[10px] font-bold shrink-0">
                    {student.halaqah || 'Halaqah Al-Fajr'}
                  </span>
                </div>
                <p className="text-xs text-[#86af99] truncate mt-0.5">
                  Pembimbing: {formatSupervisorDisplayName(student.supervisor)} • Riwayat Lengkap Ujian Tilawah
                </p>
              </div>
            </div>
            <button
              onClick={() => setViewingStudentHistory(null)}
              className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
              title="Tutup Riwayat"
            >
              <span className="material-symbols-outlined text-[18px]">close</span>
            </button>
          </div>

          {/* Quick Metrics Bar */}
          <div className="grid grid-cols-3 gap-2 p-3 sm:p-4 bg-[#f9f9ff] border-b border-[#1b4332]/5 text-center">
            <div className="p-2.5 rounded-2xl bg-white border border-[#1b4332]/5 shadow-2xs">
              <span className="text-[10px] font-semibold text-[#717973] uppercase tracking-wider block">
                Total Ujian
              </span>
              <span className="text-base sm:text-lg font-bold text-[#141b2b]">
                {totalExams} <span className="text-xs font-normal text-[#414844]">kali</span>
              </span>
            </div>
            <div className="p-2.5 rounded-2xl bg-white border border-[#1b4332]/5 shadow-2xs">
              <span className="text-[10px] font-semibold text-[#717973] uppercase tracking-wider block">
                Rata-rata Nilai
              </span>
              <span className="text-base sm:text-lg font-bold text-[#00452c]">
                {totalExams > 0 ? `${avgScore}%` : '-'}
              </span>
            </div>
            <div className="p-2.5 rounded-2xl bg-white border border-[#1b4332]/5 shadow-2xs">
              <span className="text-[10px] font-semibold text-[#717973] uppercase tracking-wider block">
                Nilai Tertinggi
              </span>
              <span className="text-base sm:text-lg font-bold text-[#775a19]">
                {totalExams > 0 ? `${highestScore}%` : '-'}
              </span>
            </div>
          </div>

          {/* Body: History List or Empty State */}
          <div className="p-4 sm:p-5 overflow-y-auto space-y-3 flex-1">
            <div className="flex items-center justify-between pb-1 flex-wrap gap-2">
              <div className="flex items-center gap-1.5">
                <span className="material-symbols-outlined text-[18px] text-[#012d1d]">history</span>
                <h4 className="text-xs sm:text-sm font-bold text-[#141b2b]">
                  Daftar Riwayat Ujian &amp; Penilaian ({totalExams})
                </h4>
              </div>
              {totalExams > 0 && (
                <button
                  onClick={() => {
                    const cleanName = student.name.replace(/\s+/g, '_');
                    exportRecitationExamToExcel(history, `Riwayat_Ujian_${cleanName}`);
                    onShowToast(`Riwayat ujian ${student.name} berhasil diunduh ke Excel!`);
                  }}
                  className="inline-flex items-center gap-1 text-[11px] font-bold text-[#00452c] hover:text-[#012d1d] bg-[#c1ecd4]/70 hover:bg-[#c1ecd4] px-3 py-1 rounded-full transition-colors cursor-pointer shadow-2xs"
                >
                  <span className="material-symbols-outlined text-[14px]">file_download</span>
                  <span>Unduh Excel Karyawan Ini</span>
                </button>
              )}
            </div>

            {totalExams === 0 ? (
              <div className="py-10 text-center space-y-3.5 bg-[#f9f9ff] rounded-2xl border border-dashed border-[#1b4332]/15 p-6">
                <div className="w-14 h-14 rounded-full bg-[#edf0ff] text-[#012d1d] flex items-center justify-center mx-auto shadow-2xs">
                  <span className="material-symbols-outlined text-[28px]">history_edu</span>
                </div>
                <div>
                  <h5 className="text-sm font-bold text-[#141b2b]">Belum Ada Riwayat Ujian</h5>
                  <p className="text-xs text-[#717973] max-w-sm mx-auto mt-1 leading-relaxed">
                    Karyawan {student.name} belum memiliki catatan pengujian tilawah. Klik tombol di bawah untuk memulai sesi tes tilawah perdana.
                  </p>
                </div>
                <button
                  onClick={() => {
                    setViewingStudentHistory(null);
                    handleSelectStudentForExam(student);
                  }}
                  className="px-4 py-2 rounded-full bg-[#012d1d] hover:bg-[#1b4332] text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm cursor-pointer transition-transform active:scale-95"
                >
                  <span className="material-symbols-outlined text-[16px]">mic</span>
                  <span>Mulai Ujian Perdana Karyawan Ini</span>
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                {history.map((record, index) => (
                  <div
                    key={record.id || index}
                    className="p-3.5 sm:p-4 rounded-2xl bg-white border border-[#1b4332]/10 hover:border-[#012d1d]/30 shadow-xs hover:shadow-sm transition-all space-y-2.5"
                  >
                    <div className="flex items-start justify-between gap-2 flex-wrap">
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="px-2.5 py-0.5 rounded-lg bg-[#edf0ff] text-[#012d1d] text-xs font-bold">
                            {record.surah} ({record.ayah})
                          </span>
                          <span className="text-[11px] text-[#717973] flex items-center gap-1">
                            <span className="material-symbols-outlined text-[13px]">schedule</span>
                            {record.evaluatedAt}
                          </span>
                        </div>
                        <p className="text-xs text-[#414844] mt-1 flex items-center gap-1">
                          <span className="material-symbols-outlined text-[14px] text-[#717973]">person</span>
                          <span>Penguji: <strong className="text-[#141b2b]">{record.examinerName}</strong> ({record.examinerRole})</span>
                        </p>
                      </div>

                      <div className="text-right shrink-0">
                        <span className="px-2.5 py-1 rounded-full bg-[#c1ecd4] text-[#002114] text-xs font-bold inline-block shadow-2xs">
                          {record.totalScore}% • {record.predicate}
                        </span>
                      </div>
                    </div>

                    {/* Ustadz / HX Note */}
                    {record.ustadzNotes && (
                      <div className="p-2.5 rounded-xl bg-[#fff9eb] border border-[#fed488]/40 text-xs text-[#775a19] flex items-start gap-2">
                        <span className="material-symbols-outlined text-[16px] text-[#775a19] shrink-0 mt-0.5">
                          rate_review
                        </span>
                        <p className="leading-relaxed">
                          <span className="font-bold">Catatan Evaluasi:</span> &ldquo;{record.ustadzNotes}&rdquo;
                        </p>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Modal Footer */}
          <div className="p-3.5 sm:p-4 border-t border-[#f1f3ff] bg-[#f9f9ff] flex items-center justify-between gap-2">
            <button
              onClick={() => setViewingStudentHistory(null)}
              className="px-4 py-2 rounded-full bg-white hover:bg-[#e9edff] text-[#414844] text-xs font-bold border border-[#1b4332]/10 transition-colors cursor-pointer"
            >
              Tutup
            </button>
            <div className="flex items-center gap-2">
              <button
                onClick={() => {
                  setViewingStudentHistory(null);
                  handleSelectStudentForExam(student);
                }}
                className="px-4 py-2 rounded-full bg-[#012d1d] hover:bg-[#1b4332] text-white text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer shadow-sm active:scale-95"
              >
                <span className="material-symbols-outlined text-[16px]">mic</span>
                <span>{totalExams > 0 ? 'Mulai Ujian Baru' : 'Mulai Ujian Karyawan Ini'}</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  };

  const isTilawahTemporarilyLocked = !isDeptHX;
  if (isTilawahTemporarilyLocked) {
    return (
      <div className="flex flex-col w-full px-4 md:px-6 py-6 max-w-2xl mx-auto pb-28">
        <div className="bg-white rounded-3xl p-6 sm:p-8 shadow-sm border border-[#1b4332]/10 text-center space-y-4">
          <div className="w-16 h-16 rounded-2xl bg-[#f1f3ff] text-[#012d1d] flex items-center justify-center mx-auto shadow-inner border border-[#1b4332]/10">
            <span className="material-symbols-outlined text-[34px] text-[#775a19]">lock</span>
          </div>
          <div className="space-y-1.5">
            <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-amber-100 text-amber-900 text-[11px] font-bold uppercase tracking-wider">
              <span className="material-symbols-outlined text-[13px]">lock</span>
              Fitur Dikunci Sementara
            </span>
            <h2 className="text-lg sm:text-xl font-extrabold text-[#141b2b]">
              Studio &amp; Penilaian Tilawah Sedang Dikunci
            </h2>
            <p className="text-xs sm:text-sm text-[#414844] max-w-md mx-auto leading-relaxed">
              Fitur ujian tilawah, setoran ayat, serta perhitungan persentase tajwid untuk akun <strong>Karyawan</strong> dan <strong>Ustadz/ah</strong> saat ini masih dikunci sementara selama tahap uji coba &amp; penyempurnaan di akun <strong>Departemen HX</strong>.
            </p>
          </div>
          <div className="pt-2">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-2xl bg-[#012d1d] hover:bg-[#1b4332] text-white text-xs font-bold shadow-sm transition-all cursor-pointer active:scale-95"
            >
              <span className="material-symbols-outlined text-[16px]">arrow_back</span>
              <span>Kembali ke Halaman Utama</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  // 1. Examiner Initial View: SELECT SANTRI FIRST (For Ustadz when unlocked, or when Dept HX switches to 'students' tab)
  if (isExaminer && !selectedStudent && (!isDeptHX || deptHxViewMode === 'students')) {
    return (
      <div className="flex flex-col w-full px-4 md:px-6 py-3 space-y-4 max-w-4xl mx-auto pb-28">
        {/* Top Breadcrumb & Actions Bar */}
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2 flex-wrap">
            {isDeptHX && (
              <button
                onClick={() => setDeptHxViewMode('studio')}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#012d1d] hover:bg-[#1b4332] text-white text-xs font-bold shadow-sm transition-all cursor-pointer"
              >
                <span className="material-symbols-outlined text-[16px]">mic</span>
                <span>Buka Studio Uji Coba Tilawah (Dept HX)</span>
              </button>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setIsViewingReportModal(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#fed488] hover:bg-[#fed488]/90 text-[#775a19] text-xs font-bold shadow-sm transition-all cursor-pointer"
            >
              <span className="material-symbols-outlined text-[18px]">table_chart</span>
              <span>Rekap Nilai &amp; Export Excel</span>
              <span className="px-1.5 py-0.2 rounded-full bg-[#775a19] text-[#fed488] text-[10px]">
                {examRecords.length}
              </span>
            </button>
          </div>
        </div>

        {/* Header Hero Banner */}
        <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#012d1d] via-[#0b3824] to-[#1b4332] text-white p-5 shadow-md">
          <div className="absolute -right-12 -top-12 w-44 h-44 rounded-full bg-[#00452c]/50 blur-2xl pointer-events-none" />
          <div className="absolute -left-10 -bottom-10 w-36 h-36 rounded-full bg-[#fed488]/20 blur-xl pointer-events-none" />

          <div className="relative z-10 flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white/15 text-[#92f7c3] text-[11px] font-bold uppercase tracking-wider backdrop-blur-md">
                <span className="material-symbols-outlined text-[14px]">school</span>
                Ujian &amp; Penilaian Tilawah Karyawan
              </span>
              <span className="text-xs text-[#86af99] font-medium hidden sm:inline">
                Penguji: {formatSupervisorDisplayName(activeUser?.name, activeUser?.gender)}
              </span>
            </div>

            <h2 className="text-xl sm:text-2xl font-bold text-white tracking-tight">
              Pilih Karyawan yang Akan Diuji
            </h2>
            <p className="text-xs sm:text-sm text-[#c1ecd4]/90 max-w-xl leading-relaxed">
              Pilih karyawan halaqah di bawah untuk memulai sesi pengujian hafalan, makhraj, tajwid &amp; kelancaran. Nilai akhir akan tercatat rapi dan dapat langsung diekspor ke format Microsoft Excel.
            </p>
          </div>
        </div>

        {/* Search & Filter Bar */}
        <div className="space-y-2.5">
          <div className="relative">
            <span className="material-symbols-outlined absolute left-3.5 top-1/2 -translate-y-1/2 text-[18px] text-[#717973]">
              search
            </span>
            <input
              type="text"
              value={studentSearchQuery}
              onChange={(e) => setStudentSearchQuery(e.target.value)}
              placeholder="Cari karyawan berdasarkan nama atau kelompok halaqah..."
              className="w-full pl-10 pr-4 py-2.5 rounded-2xl bg-white border border-[#1b4332]/10 text-xs sm:text-sm text-[#141b2b] placeholder:text-[#717973] shadow-sm focus:outline-none focus:border-[#012d1d]"
            />
            {studentSearchQuery && (
              <button
                onClick={() => setStudentSearchQuery('')}
                className="absolute right-3.5 top-1/2 -translate-y-1/2 text-[#717973] hover:text-[#141b2b]"
              >
                <span className="material-symbols-outlined text-[16px]">close</span>
              </button>
            )}
          </div>

          {/* Filter Pills */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
            <button
              onClick={() => setStudentHalaqahFilter('all')}
              className={`px-3 py-1 rounded-full text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                studentHalaqahFilter === 'all'
                  ? 'bg-[#012d1d] text-white shadow-xs'
                  : 'bg-white text-[#414844] hover:bg-[#e9edff] border border-[#1b4332]/5'
              }`}
            >
              Semua Karyawan ({candidateStudents.length})
            </button>
            {availableHalaqahNames.map((halName) => {
              const isSelected = normalizeHalaqahName(studentHalaqahFilter) === normalizeHalaqahName(halName);
              const count = candidateStudents.filter(
                (s) => normalizeHalaqahName(s.halaqah) === normalizeHalaqahName(halName)
              ).length;
              return (
                <button
                  key={halName}
                  onClick={() => setStudentHalaqahFilter(halName)}
                  className={`px-3 py-1 rounded-full text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer inline-flex items-center gap-1 ${
                    isSelected
                      ? 'bg-[#012d1d] text-white shadow-xs'
                      : 'bg-white text-[#414844] hover:bg-[#e9edff] border border-[#1b4332]/5'
                  }`}
                >
                  <span>{halName}</span>
                  <span
                    className={`px-1.5 py-0.2 rounded-full text-[10px] ${
                      isSelected ? 'bg-white/20 text-white' : 'bg-[#e9edff] text-[#012d1d]'
                    }`}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
            <button
              onClick={() => setStudentHalaqahFilter('tested')}
              className={`px-3 py-1 rounded-full text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                studentHalaqahFilter === 'tested'
                  ? 'bg-[#00452c] text-white shadow-xs'
                  : 'bg-white text-[#414844] hover:bg-[#e9edff] border border-[#1b4332]/5'
              }`}
            >
              ✓ Sudah Diuji
            </button>
            <button
              onClick={() => setStudentHalaqahFilter('untested')}
              className={`px-3 py-1 rounded-full text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                studentHalaqahFilter === 'untested'
                  ? 'bg-[#775a19] text-white shadow-xs'
                  : 'bg-white text-[#414844] hover:bg-[#e9edff] border border-[#1b4332]/5'
              }`}
            >
              ⏳ Belum Diuji
            </button>
          </div>
        </div>

        {/* Student Cards Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {filteredStudents.map((student) => {
            const studentExams = examRecords.filter(
              (r) => r.studentId === student.id || r.studentName === student.name
            );
            const latestExam = studentExams[0];

            return (
              <div
                key={student.id}
                className="p-4 rounded-2xl bg-white border border-[#1b4332]/8 shadow-sm hover:shadow-md transition-all flex flex-col justify-between gap-3 group"
              >
                <div className="flex items-start gap-3">
                  <PremiumInitialAvatar
                    name={student.name}
                    className="w-12 h-12 rounded-full ring-2 ring-[#c1ecd4] shrink-0"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-1">
                      <h3 className="text-sm font-bold text-[#141b2b] truncate group-hover:text-[#012d1d]">
                        {student.name}
                      </h3>
                      {latestExam ? (
                        <span className="px-2 py-0.5 rounded-full bg-[#c1ecd4] text-[#002114] text-[10px] font-bold shrink-0">
                          {latestExam.totalScore}% • {latestExam.predicate.split(' ')[0]}
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-full bg-[#f1f3ff] text-[#717973] text-[10px] font-semibold shrink-0">
                          Belum Diuji
                        </span>
                      )}
                    </div>

                    <p className="text-xs text-[#414844] mt-0.5 truncate">
                      {student.halaqah || 'Halaqah Al-Fajr'}
                    </p>

                    {latestExam ? (
                      <div className="flex items-center gap-1.5 mt-1.5 text-[11px] text-[#00452c] flex-wrap">
                        <span className="material-symbols-outlined text-[14px]">check_circle</span>
                        <span>Terakhir: {latestExam.evaluatedAt.split(' ')[0]} ({latestExam.surah})</span>
                        <span className="px-1.5 py-0.2 rounded-full bg-[#00452c]/10 text-[10px] font-bold">
                          {studentExams.length}x tes
                        </span>
                      </div>
                    ) : (
                      <p className="text-[11px] text-[#775a19] mt-1.5 flex items-center gap-1">
                        <span className="material-symbols-outlined text-[14px]">hourglass_empty</span>
                        <span>Belum ada riwayat tes • Siap diuji</span>
                      </p>
                    )}
                  </div>
                </div>

                <div className="pt-2.5 border-t border-[#f1f3ff] flex items-center justify-between gap-2 flex-wrap">
                  {/* Riwayat Ujian / Tes Button */}
                  <button
                    onClick={() => setViewingStudentHistory(student)}
                    className="px-3 py-1.5 rounded-full bg-[#f1f3ff] hover:bg-[#e4e7ff] text-[#012d1d] text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer border border-[#1b4332]/10 active:scale-95"
                    title={`Lihat riwayat ujian karyawan ${student.name}`}
                  >
                    <span className="material-symbols-outlined text-[15px] text-[#00452c]">history</span>
                    <span>Riwayat Tes</span>
                    <span className="min-w-4.5 px-1 h-4.5 rounded-full bg-white text-[10px] font-bold flex items-center justify-center text-[#012d1d] shadow-2xs border border-[#1b4332]/10">
                      {studentExams.length}
                    </span>
                  </button>

                  {/* Mulai Ujian / Uji Ulang Button */}
                  <button
                    onClick={() => handleSelectStudentForExam(student)}
                    className="px-3.5 py-1.5 rounded-full bg-[#012d1d] hover:bg-[#1b4332] text-white text-xs font-bold transition-all flex items-center gap-1 cursor-pointer shadow-xs active:scale-95 ml-auto"
                  >
                    <span className="material-symbols-outlined text-[15px]">mic</span>
                    <span>{latestExam ? 'Uji Ulang' : 'Mulai Ujian'}</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {/* Modal Rekap & Export Excel */}
        {isViewingReportModal && renderReportModal()}
        {viewingStudentHistory && renderStudentHistoryModal()}
      </div>
    );
  }

  return (
    <div className="flex flex-col w-full px-4 md:px-6 py-3 space-y-4 max-w-4xl mx-auto pb-28">
      {/* Examiner Active Student Session Top Banner */}
      {isExaminer && selectedStudent ? (
        <div className="p-3 sm:p-3.5 rounded-2xl bg-gradient-to-r from-[#012d1d] to-[#1b4332] text-white shadow-md flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 w-full sm:w-auto sm:flex-1">
            <PremiumInitialAvatar
              name={selectedStudent.name}
              className="w-10 h-10 sm:w-12 sm:h-12 rounded-full ring-2 ring-white/30 shrink-0"
            />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-[10px] font-bold uppercase tracking-wider text-[#92f7c3]">
                  Sesi Ujian Karyawan
                </span>
                <span className="px-2 py-0.2 rounded-full bg-white/20 text-[10px] font-bold truncate max-w-[160px] sm:max-w-none">
                  {selectedStudent.halaqah}
                </span>
              </div>
              <h2 className="text-sm sm:text-base font-bold text-white truncate">
                {selectedStudent.name}
              </h2>
              <p className="text-[11px] sm:text-xs text-[#86af99] truncate">
                Penguji: {formatSupervisorDisplayName(activeUser?.name, activeUser?.gender)} • Target: {currentAyah.surahName}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap w-full sm:w-auto justify-end shrink-0">
            <button
              onClick={() => setViewingStudentHistory(selectedStudent)}
              className="px-2.5 py-1.5 rounded-full bg-white/15 hover:bg-white/25 text-white text-xs font-bold transition-all flex items-center gap-1 cursor-pointer shrink-0"
              title={`Lihat Riwayat Ujian ${selectedStudent.name}`}
            >
              <span className="material-symbols-outlined text-[16px]">history</span>
              <span className="hidden sm:inline">Riwayat Karyawan</span>
            </button>
            <button
              onClick={() => {
                setSelectedStudent(null);
                if (isDeptHX) setDeptHxViewMode('students');
              }}
              className="px-2.5 sm:px-3 py-1.5 rounded-full bg-white/15 hover:bg-white/25 text-white text-[11px] sm:text-xs font-bold transition-all flex items-center gap-1 cursor-pointer shrink-0 whitespace-nowrap"
            >
              <span className="material-symbols-outlined text-[15px] sm:text-[16px]">swap_horiz</span>
              <span>Ganti Karyawan</span>
            </button>
            <button
              onClick={() => setIsViewingReportModal(true)}
              className="px-2.5 py-1.5 rounded-full bg-[#fed488] hover:bg-[#fed488]/90 text-[#775a19] text-xs font-bold transition-all flex items-center gap-1 cursor-pointer shrink-0"
              title="Lihat Rekap & Export Excel"
            >
              <span className="material-symbols-outlined text-[16px]">table_chart</span>
              <span className="hidden sm:inline">Excel</span>
            </button>
          </div>
        </div>
      ) : isDeptHX ? (
        /* Dept HX Sandbox & Testing Control Header */
        <div className="p-3.5 sm:p-4 rounded-2xl bg-gradient-to-r from-[#012d1d] via-[#0b3824] to-[#1b4332] text-white shadow-md flex flex-col sm:flex-row sm:items-center justify-between gap-3 border border-[#c1ecd4]/20">
          <div className="flex items-start sm:items-center gap-3 min-w-0 flex-1">
            <div className="w-10 h-10 rounded-xl bg-[#fed488] text-[#012d1d] flex items-center justify-center shrink-0 shadow-xs">
              <span className="material-symbols-outlined text-[22px]">science</span>
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="px-2 py-0.5 rounded-full bg-[#92f7c3]/20 text-[#92f7c3] text-[10px] font-bold uppercase tracking-wider">
                  Mode Uji Coba Eksklusif Dept HX
                </span>
                <span className="px-2 py-0.5 rounded-full bg-amber-400/20 text-[#fed488] text-[10px] font-bold">
                  🔒 Karyawan &amp; Ustadz/ah Masih Dikunci
                </span>
              </div>
              <h2 className="text-sm sm:text-base font-bold text-white mt-0.5">
                Studio Tilawah &amp; Evaluasi Tajwid AI
              </h2>
              <p className="text-[11px] text-[#c1ecd4]/90 leading-snug">
                Uji coba mandiri fitur rekaman tilawah, koreksi tajwid/makhraj per kata, atau pilih karyawan untuk simulasi penilaian.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap justify-end shrink-0">
            <button
              onClick={() => setDeptHxViewMode('students')}
              className="px-3 py-1.5 rounded-full bg-[#c1ecd4] hover:bg-[#a0dbb9] text-[#002114] text-xs font-bold transition-all flex items-center gap-1 cursor-pointer shadow-xs"
            >
              <span className="material-symbols-outlined text-[15px]">groups</span>
              <span>Uji Karyawan ({candidateStudents.length})</span>
            </button>
            <button
              onClick={() => setIsViewingReportModal(true)}
              className="px-3 py-1.5 rounded-full bg-[#fed488] hover:bg-[#fed488]/90 text-[#775a19] text-xs font-bold transition-all flex items-center gap-1 cursor-pointer shadow-xs"
              title="Lihat Rekap & Export Excel"
            >
              <span className="material-symbols-outlined text-[15px]">table_chart</span>
              <span>Rekap ({examRecords.length})</span>
            </button>
          </div>
        </div>
      ) : (
        /* Top Breadcrumb Bar for Student */
        <div className="flex items-center justify-between flex-wrap gap-2">
          <button
            onClick={onBack}
            className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-full bg-white hover:bg-[#e9edff] text-[11px] sm:text-xs font-semibold text-[#012d1d] shadow-sm transition-colors border border-[#1b4332]/5 cursor-pointer shrink-0 whitespace-nowrap"
          >
            <span className="material-symbols-outlined text-[16px] sm:text-[18px]">arrow_back</span>
            <span>Kembali ke Ibadah</span>
          </button>
          <div className="flex items-center gap-2 min-w-0">
            <span className="inline-flex items-center gap-1 text-[10px] sm:text-[11px] font-bold text-[#00452c] bg-[#c1ecd4] px-2.5 py-0.5 rounded-full whitespace-nowrap shrink-0">
              <span className="material-symbols-outlined text-[12px] sm:text-[13px]">verified</span>
              Uji Tilawah Halaqah
            </span>
            <span className="text-xs text-[#414844] font-medium hidden sm:inline truncate">
              {currentAyah.surahName}
            </span>
          </div>
        </div>
      )}

      {/* Dept HX Exclusive Study Mode Switcher: Tilawah Al-Qur'an vs Iqro (Jilid 1–6) */}
      {isDeptHX && (
        <div className="bg-white rounded-2xl p-1.5 shadow-sm border border-[#1b4332]/12 flex items-center justify-between gap-1.5 flex-wrap">
          <div className="grid grid-cols-2 gap-1.5 w-full sm:w-auto sm:flex-1">
            <button
              type="button"
              onClick={() => handleSwitchStudyMode('quran')}
              className={`flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                activeStudyMode === 'quran'
                  ? 'bg-[#012d1d] text-[#fed488] shadow-xs'
                  : 'bg-[#f8f9ff] text-[#414844] hover:bg-[#eff7f3] hover:text-[#012d1d]'
              }`}
            >
              <span className="material-symbols-outlined text-[17px]">menu_book</span>
              <span>Tilawah Al-Qur&apos;an</span>
            </button>
            <button
              type="button"
              onClick={() => handleSwitchStudyMode('iqro')}
              className={`flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                activeStudyMode === 'iqro'
                  ? 'bg-[#012d1d] text-[#fed488] shadow-xs'
                  : 'bg-[#f8f9ff] text-[#414844] hover:bg-[#eff7f3] hover:text-[#012d1d]'
              }`}
            >
              <span className="material-symbols-outlined text-[17px]">auto_stories</span>
              <span>Iqro (Jilid 1–6)</span>
            </button>
          </div>
          <span className="hidden md:inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-[#00452c]">
            <span className="material-symbols-outlined text-[14px]">verified_user</span>
            <span>Khusus Dept HX</span>
          </span>
        </div>
      )}

      {/* Target Selector Card: Either Iqro Jilid 1-6 (Dept HX only) OR 114 Surah Al-Qur'an */}
      {activeStudyMode === 'iqro' && isDeptHX ? (
        <div className="bg-white rounded-2xl p-3.5 sm:p-4 shadow-sm border border-[#1b4332]/10 space-y-3">
          {/* Dropdown 1: Pilih Jilid Iqro (1–6) — gaya serupa Pemilih Surah */}
          <div className="relative" ref={iqroVolumeDropdownRef}>
            <button
              type="button"
              onClick={() => {
                setIsIqroLessonDropdownOpen(false);
                setOpenIqroLineDropdown(null);
                setIsIqroVolumeDropdownOpen((prev) => !prev);
              }}
              aria-expanded={isIqroVolumeDropdownOpen}
              aria-haspopup="listbox"
              className="w-full flex items-center justify-between gap-3 px-4 py-3 bg-[#012d1d] hover:bg-[#053825] border border-[#1b4332]/30 rounded-2xl text-left transition-all cursor-pointer group focus:outline-none focus:ring-2 focus:ring-[#00452c]/50"
            >
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-[#fed488]/12 border border-[#fed488]/25 flex items-center justify-center shrink-0">
                  <span className="text-sm font-bold text-[#fed488] tabular-nums">
                    {String(currentIqroVolumeMeta.volume).padStart(2, '0')}
                  </span>
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-[15px] font-bold text-[#fed488] truncate tracking-tight">
                      {currentIqroVolumeMeta.title}
                    </span>
                  </div>
                  <p className="text-[11px] text-[#c1ecd4]/85 font-medium truncate mt-0.5">
                    {currentIqroVolumeMeta.subtitle} · {iqroLessonsForVolume.length} Halaman Materi
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-3 shrink-0">
                <span
                  className="font-amiri text-xl sm:text-2xl text-[#fed488]/95 leading-none hidden xs:inline"
                  dir="rtl"
                >
                  {currentIqroVolumeMeta.arabicSample}
                </span>
                <span
                  className={`material-symbols-outlined text-[22px] text-[#fed488] transition-transform duration-200 ${
                    isIqroVolumeDropdownOpen ? 'rotate-180' : ''
                  }`}
                >
                  expand_more
                </span>
              </div>
            </button>

            {isIqroVolumeDropdownOpen && (
              <div
                role="listbox"
                aria-label="Daftar Jilid Iqro 1–6"
                className="absolute left-0 right-0 top-[calc(100%+8px)] z-50 bg-white rounded-2xl border border-[#1b4332]/15 shadow-[0_20px_50px_-14px_rgba(1,45,29,0.22)] overflow-hidden"
              >
                <div className="px-4 py-2.5 bg-[#f8f9ff] border-b border-[#1b4332]/10 flex items-center justify-between">
                  <span className="text-xs font-bold text-[#012d1d]">Pilih Jilid Iqro (1–6)</span>
                  <span className="text-[11px] text-[#414844]">Klik untuk memilih jilid</span>
                </div>
                <div className="max-h-[320px] overflow-y-auto divide-y divide-[#f1f3ff]">
                  {IQRO_VOLUMES.map((vol) => {
                    const isSelectedVol = vol.volume === selectedIqroVolume;
                    const volLessonCount = IQRO_LESSONS.filter((l) => l.volume === vol.volume).length;
                    return (
                      <button
                        key={`iqro-vol-opt-${vol.volume}`}
                        type="button"
                        role="option"
                        aria-selected={isSelectedVol}
                        onClick={() => handleSelectIqroVolume(vol.volume)}
                        className={`w-full px-4 py-3 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer ${
                          isSelectedVol
                            ? 'bg-[#eff7f3] border-l-[3px] border-l-[#00452c]'
                            : 'hover:bg-[#f8f9ff] border-l-[3px] border-l-transparent'
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span
                            className={`w-7 text-center text-xs font-bold tabular-nums shrink-0 ${
                              isSelectedVol ? 'text-[#00452c]' : 'text-[#414844]/70'
                            }`}
                          >
                            {vol.volume}.
                          </span>
                          <div className="min-w-0">
                            <span
                              className={`text-[13px] font-bold block truncate ${
                                isSelectedVol ? 'text-[#012d1d]' : 'text-[#141b2b]'
                              }`}
                            >
                              {vol.title}
                            </span>
                            <p className="text-[11px] text-[#414844]/85 truncate mt-0.5">
                              {vol.subtitle} · {volLessonCount} Halaman
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-2.5 shrink-0">
                          <span
                            className={`font-amiri text-xl leading-none ${
                              isSelectedVol ? 'text-[#00452c]' : 'text-[#141b2b]/85'
                            }`}
                            dir="rtl"
                          >
                            {vol.arabicSample}
                          </span>
                          {isSelectedVol && (
                            <span className="material-symbols-outlined text-[18px] text-[#00452c]">
                              check_circle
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

          {/* Row 2: Dropdown Halaman + Dropdown Rentang Baris + Summary Badge (serupa baris Pilih Ayat) */}
          <div className="pt-2 border-t border-[#f1f3ff] flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[11px] font-bold text-[#012d1d] inline-flex items-center gap-1">
                <span className="material-symbols-outlined text-[15px] text-[#00452c]">tune</span>
                Pilih Halaman &amp; Baris:
              </span>

              {/* Dropdown 2: Halaman / Materi */}
              <div className="relative" ref={iqroLessonDropdownRef}>
                <button
                  type="button"
                  onClick={() => {
                    setIsIqroVolumeDropdownOpen(false);
                    setOpenIqroLineDropdown(null);
                    setIsIqroLessonDropdownOpen((prev) => !prev);
                  }}
                  aria-expanded={isIqroLessonDropdownOpen}
                  aria-haspopup="listbox"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#012d1d] hover:bg-[#053825] border border-[#1b4332]/30 text-xs font-bold text-[#fed488] shadow-xs transition-all cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#00452c]/40 max-w-[235px] sm:max-w-[290px]"
                >
                  <span className="text-[10px] font-medium text-[#c1ecd4]/85 shrink-0">
                    {currentIqroLesson.pageLabel}
                  </span>
                  <span className="text-[#fed488]/60 shrink-0">·</span>
                  <span className="truncate">{currentIqroLesson.title}</span>
                  <span
                    className={`material-symbols-outlined text-[15px] text-[#fed488]/90 shrink-0 transition-transform duration-150 ${
                      isIqroLessonDropdownOpen ? 'rotate-180' : ''
                    }`}
                  >
                    expand_more
                  </span>
                </button>

                {isIqroLessonDropdownOpen && (
                  <div
                    role="listbox"
                    aria-label={`Daftar Halaman ${currentIqroLesson.volumeTitle}`}
                    className="absolute left-0 top-[calc(100%+6px)] z-50 w-72 sm:w-88 bg-white rounded-2xl border border-[#1b4332]/15 shadow-[0_18px_42px_-12px_rgba(1,45,29,0.24)] overflow-hidden"
                  >
                    <div className="p-2.5 bg-[#f8f9ff] border-b border-[#1b4332]/10 space-y-2">
                      <div className="flex items-center justify-between gap-2 px-0.5">
                        <span className="text-[11px] font-bold text-[#012d1d]">
                          Pilih Halaman ({currentIqroLesson.volumeTitle})
                        </span>
                        <span className="text-[10px] font-semibold text-[#00452c]">
                          {iqroLessonsForVolume.length} Halaman · 6 Baris/Hal
                        </span>
                      </div>
                      <div className="relative">
                        <span className="material-symbols-outlined absolute left-2.5 top-1/2 -translate-y-1/2 text-[15px] text-[#414844]">
                          search
                        </span>
                        <input
                          ref={iqroLessonSearchInputRef}
                          type="text"
                          value={iqroLessonSearchQuery}
                          onChange={(e) => setIqroLessonSearchQuery(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && filteredIqroLessons.length > 0) {
                              e.preventDefault();
                              handleSelectIqroLesson(filteredIqroLessons[0]);
                            }
                          }}
                          placeholder="Cari halaman 1–30 atau topik (cth: 15, Qalqalah)..."
                          className="w-full pl-8 pr-7 py-1.5 bg-white border border-[#1b4332]/15 rounded-lg text-[11px] text-[#141b2b] placeholder-[#414844]/60 focus:outline-none focus:ring-2 focus:ring-[#00452c]"
                        />
                        {iqroLessonSearchQuery && (
                          <button
                            type="button"
                            onClick={() => setIqroLessonSearchQuery('')}
                            className="absolute right-2 top-1/2 -translate-y-1/2 text-[#414844] hover:text-[#141b2b] cursor-pointer"
                            aria-label="Hapus pencarian halaman"
                          >
                            <span className="material-symbols-outlined text-[14px]">close</span>
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="max-h-72 overflow-y-auto divide-y divide-[#f1f3ff]">
                      {filteredIqroLessons.length === 0 ? (
                        <div className="py-6 px-3 text-center text-[11px] text-[#414844]">
                          Halaman tidak ditemukan. Ketik angka 1–{iqroLessonsForVolume.length} atau topik materi.
                        </div>
                      ) : (
                        filteredIqroLessons.map((lesson) => {
                          const isSelectedLesson = lesson.id === currentIqroLesson.id;
                          const lessonMaxLine = getIqroLessonMaxLine(lesson);
                          return (
                            <button
                              key={lesson.id}
                              ref={isSelectedLesson ? activeIqroLessonItemRef : undefined}
                              type="button"
                              role="option"
                              aria-selected={isSelectedLesson}
                              onClick={() => handleSelectIqroLesson(lesson)}
                              className={`w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left transition-colors cursor-pointer ${
                                isSelectedLesson
                                  ? 'bg-[#eff7f3] border-l-[3px] border-l-[#00452c]'
                                  : 'hover:bg-[#f8f9ff] border-l-[3px] border-l-transparent'
                              }`}
                            >
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <span className="text-[11px] font-bold text-[#00452c]">
                                    {lesson.pageLabel}
                                  </span>
                                  <span className="text-[10px] text-[#414844]">
                                    · {lessonMaxLine} Baris ({lesson.items.length} butir)
                                  </span>
                                </div>
                                <p
                                  className={`text-xs font-semibold truncate mt-0.5 ${
                                    isSelectedLesson ? 'text-[#012d1d]' : 'text-[#141b2b]'
                                  }`}
                                >
                                  {lesson.title}
                                </p>
                                <p className="text-[10px] text-[#414844]/85 truncate mt-0.5">
                                  {lesson.focusRule}
                                </p>
                              </div>
                              {isSelectedLesson && (
                                <span className="material-symbols-outlined text-[18px] text-[#00452c] shrink-0">
                                  check_circle
                                </span>
                              )}
                            </button>
                          );
                        })
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* Dropdown 3: Rentang Baris (Start Baris s/d End Baris) */}
              <div
                ref={iqroLineRangeDropdownRef}
                className="relative inline-flex items-center gap-1.5 bg-[#f8f9ff] p-1 rounded-xl border border-[#1b4332]/15 shadow-2xs"
              >
                {/* Baris Mulai Dropdown */}
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => {
                      setIsIqroVolumeDropdownOpen(false);
                      setIsIqroLessonDropdownOpen(false);
                      setOpenIqroLineDropdown((prev) => (prev === 'start' ? null : 'start'));
                    }}
                    aria-expanded={openIqroLineDropdown === 'start'}
                    aria-haspopup="listbox"
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#012d1d] hover:bg-[#053825] border border-[#1b4332]/30 text-xs font-bold text-[#fed488] shadow-xs transition-all cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#00452c]/40"
                  >
                    <span className="text-[10px] font-medium text-[#c1ecd4]/80">Baris</span>
                    <span className="tabular-nums">{effectiveStartIqroLine}</span>
                    <span
                      className={`material-symbols-outlined text-[15px] text-[#fed488]/90 transition-transform duration-150 ${
                        openIqroLineDropdown === 'start' ? 'rotate-180' : ''
                      }`}
                    >
                      expand_more
                    </span>
                  </button>

                  {openIqroLineDropdown === 'start' && (
                    <div
                      role="listbox"
                      aria-label="Pilih Baris Awal"
                      className="absolute left-0 top-[calc(100%+6px)] z-50 w-56 bg-white rounded-2xl border border-[#1b4332]/15 shadow-[0_18px_42px_-12px_rgba(1,45,29,0.24)] overflow-hidden"
                    >
                      <div className="px-3 py-2 bg-[#f8f9ff] border-b border-[#1b4332]/10 flex items-center justify-between gap-2">
                        <span className="text-[11px] font-bold text-[#012d1d]">Baris Mulai</span>
                        <span className="text-[10px] font-medium text-[#414844]">
                          1–{iqroMaxLine}
                        </span>
                      </div>
                      <div className="p-2 grid grid-cols-3 gap-1.5">
                        {Array.from({ length: iqroMaxLine }, (_, i) => i + 1).map((lineNum) => {
                          const isActive = lineNum === effectiveStartIqroLine;
                          return (
                            <button
                              key={`iqro-start-line-${lineNum}`}
                              type="button"
                              role="option"
                              aria-selected={isActive}
                              onClick={() => {
                                handleChangeIqroLineRange(
                                  lineNum,
                                  Math.max(lineNum, effectiveEndIqroLine)
                                );
                                setOpenIqroLineDropdown(null);
                              }}
                              className={`py-1.5 rounded-lg text-xs font-bold tabular-nums transition-colors cursor-pointer ${
                                isActive
                                  ? 'bg-[#012d1d] text-[#fed488] shadow-xs'
                                  : 'bg-[#f8f9ff] text-[#141b2b] hover:bg-[#eff7f3] hover:text-[#00452c]'
                              }`}
                            >
                              Baris {lineNum}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>

                <span className="text-[11px] text-[#414844] font-semibold px-0.5 select-none">s/d</span>

                {/* Baris Akhir Dropdown */}
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => {
                      setIsIqroVolumeDropdownOpen(false);
                      setIsIqroLessonDropdownOpen(false);
                      setOpenIqroLineDropdown((prev) => (prev === 'end' ? null : 'end'));
                    }}
                    aria-expanded={openIqroLineDropdown === 'end'}
                    aria-haspopup="listbox"
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#012d1d] hover:bg-[#053825] border border-[#1b4332]/30 text-xs font-bold text-[#fed488] shadow-xs transition-all cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#00452c]/40"
                  >
                    <span className="text-[10px] font-medium text-[#c1ecd4]/80">Baris</span>
                    <span className="tabular-nums">{effectiveEndIqroLine}</span>
                    <span
                      className={`material-symbols-outlined text-[15px] text-[#fed488]/90 transition-transform duration-150 ${
                        openIqroLineDropdown === 'end' ? 'rotate-180' : ''
                      }`}
                    >
                      expand_more
                    </span>
                  </button>

                  {openIqroLineDropdown === 'end' && (
                    <div
                      role="listbox"
                      aria-label="Pilih Baris Akhir"
                      className="absolute left-0 sm:left-auto sm:right-0 top-[calc(100%+6px)] z-50 w-56 bg-white rounded-2xl border border-[#1b4332]/15 shadow-[0_18px_42px_-12px_rgba(1,45,29,0.24)] overflow-hidden"
                    >
                      <div className="px-3 py-2 bg-[#f8f9ff] border-b border-[#1b4332]/10 flex items-center justify-between gap-2">
                        <span className="text-[11px] font-bold text-[#012d1d]">Baris Akhir</span>
                        <span className="text-[10px] font-medium text-[#414844]">
                          {effectiveStartIqroLine}–{iqroMaxLine}
                        </span>
                      </div>
                      <div className="p-2 grid grid-cols-3 gap-1.5">
                        {Array.from(
                          { length: iqroMaxLine - effectiveStartIqroLine + 1 },
                          (_, i) => effectiveStartIqroLine + i
                        ).map((lineNum) => {
                          const isActive = lineNum === effectiveEndIqroLine;
                          return (
                            <button
                              key={`iqro-end-line-${lineNum}`}
                              type="button"
                              role="option"
                              aria-selected={isActive}
                              onClick={() => {
                                handleChangeIqroLineRange(effectiveStartIqroLine, lineNum);
                                setOpenIqroLineDropdown(null);
                              }}
                              className={`py-1.5 rounded-lg text-xs font-bold tabular-nums transition-colors cursor-pointer ${
                                isActive
                                  ? 'bg-[#012d1d] text-[#fed488] shadow-xs'
                                  : 'bg-[#f8f9ff] text-[#141b2b] hover:bg-[#eff7f3] hover:text-[#00452c]'
                              }`}
                            >
                              Baris {lineNum}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Quick Baris Presets + Panduan Latin Toggle */}
              <div className="flex items-center gap-1 flex-wrap">
                {iqroMaxLine >= 6 && (
                  <button
                    type="button"
                    onClick={() => handleChangeIqroLineRange(1, 3)}
                    className={`px-2 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                      effectiveStartIqroLine === 1 && effectiveEndIqroLine === 3
                        ? 'bg-[#00452c] text-white'
                        : 'bg-[#f1f3ff] text-[#012d1d] hover:bg-[#e9edff]'
                    }`}
                  >
                    Baris 1–3
                  </button>
                )}
                {iqroMaxLine > 1 && (
                  <button
                    type="button"
                    onClick={() => handleChangeIqroLineRange(1, iqroMaxLine)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                      effectiveStartIqroLine === 1 && effectiveEndIqroLine === iqroMaxLine
                        ? 'bg-[#00452c] text-white'
                        : 'bg-[#f1f3ff] text-[#012d1d] hover:bg-[#e9edff]'
                    }`}
                  >
                    Semua ({iqroMaxLine} Baris)
                  </button>
                )}
              </div>
            </div>

            <span className="text-[11px] font-bold text-[#00452c] bg-[#c1ecd4]/60 px-2.5 py-1 rounded-full">
              {currentIqroLesson.volumeTitle} · {currentIqroLesson.pageLabel} ·{' '}
              {effectiveStartIqroLine === effectiveEndIqroLine
                ? `Baris ${effectiveStartIqroLine}`
                : `Baris ${effectiveStartIqroLine}–${effectiveEndIqroLine}`}{' '}
              · {currentAyah.words.length} butir
            </span>
          </div>
        </div>
      ) : (
        /* Compact Surah & Ayah Range Selection Bar */
        <div className="bg-white rounded-2xl p-3.5 sm:p-4 shadow-sm border border-[#1b4332]/10 space-y-3">
        {/* Custom Elegant 114-Surah Selector Dropdown */}
        <div className="relative" ref={surahDropdownRef}>
          <button
            type="button"
            onClick={() => setIsSurahDropdownOpen((prev) => !prev)}
            aria-expanded={isSurahDropdownOpen}
            aria-haspopup="listbox"
            className="w-full flex items-center justify-between gap-3 px-4 py-3 bg-[#012d1d] hover:bg-[#053825] border border-[#1b4332]/30 rounded-2xl text-left transition-all cursor-pointer group focus:outline-none focus:ring-2 focus:ring-[#00452c]/50"
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-[#fed488]/12 border border-[#fed488]/25 flex items-center justify-center shrink-0">
                <span className="text-sm font-bold text-[#fed488] tabular-nums">
                  {String(selectedCatalogSurah.surahNumber).padStart(2, '0')}
                </span>
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-[15px] font-bold text-[#fed488] truncate tracking-tight">
                    {selectedCatalogSurah.surahName}
                  </span>
                  {isLoadingSurah && (
                    <span className="material-symbols-outlined text-[15px] text-[#fed488] animate-spin">
                      progress_activity
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-[#c1ecd4]/80 font-medium truncate mt-0.5">
                  {selectedCatalogSurah.revelationType} · {selectedCatalogSurah.ayahNumber} Ayat ·{' '}
                  {selectedCatalogSurah.wordCount.toLocaleString('id-ID')} Kata
                </p>
              </div>
            </div>

            <div className="flex items-center gap-3 shrink-0">
              <span
                className="font-amiri text-xl sm:text-2xl text-[#fed488]/95 leading-none hidden xs:inline"
                dir="rtl"
              >
                {selectedCatalogSurah.surahArabic}
              </span>
              <span
                className={`material-symbols-outlined text-[22px] text-[#fed488] transition-transform duration-200 ${
                  isSurahDropdownOpen ? 'rotate-180' : ''
                }`}
              >
                expand_more
              </span>
            </div>
          </button>

          {isSurahDropdownOpen && (
            <div
              role="listbox"
              aria-label="Daftar 114 Surah Al-Qur'an"
              className="absolute left-0 right-0 top-[calc(100%+8px)] z-50 bg-white rounded-2xl border border-[#1b4332]/15 shadow-[0_20px_50px_-14px_rgba(1,45,29,0.22)] overflow-hidden"
            >
              {/* Search & Filter Header */}
              <div className="p-3 bg-[#f8f9ff] border-b border-[#1b4332]/10 space-y-2.5">
                <div className="relative">
                  <span className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-[18px] text-[#414844]">
                    search
                  </span>
                  <input
                    ref={surahSearchInputRef}
                    type="text"
                    value={surahSearchQuery}
                    onChange={(e) => setSurahSearchQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && filteredSurahs.length > 0) {
                        e.preventDefault();
                        handleSelectAyah(filteredSurahs[0].id);
                      }
                    }}
                    placeholder="Cari nama surah, nomor 1–114, atau ayat (cth: Yasin 1-10)..."
                    className="w-full pl-9 pr-9 py-2.5 bg-white border border-[#1b4332]/15 rounded-xl text-xs text-[#141b2b] placeholder-[#414844]/60 focus:outline-none focus:ring-2 focus:ring-[#00452c]"
                  />
                  {surahSearchQuery && (
                    <button
                      type="button"
                      onClick={() => setSurahSearchQuery('')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#414844] hover:text-[#141b2b] p-0.5 cursor-pointer"
                      aria-label="Bersihkan pencarian"
                    >
                      <span className="material-symbols-outlined text-[16px]">close</span>
                    </button>
                  )}
                </div>

                {/* Filter Tabs (Clean Typographic Segmentation) */}
                <div className="flex items-center gap-4 border-b border-[#1b4332]/8 px-1">
                  {[
                    { key: 'all', label: 'Semua Surah (114)' },
                    { key: 'juz30', label: 'Juz 30 (78–114)' },
                    { key: 'pilihan', label: 'Surah Pilihan' }
                  ].map((tab) => {
                    const isActiveTab = surahFilterGroup === tab.key;
                    return (
                      <button
                        key={tab.key}
                        type="button"
                        onClick={() => setSurahFilterGroup(tab.key as 'all' | 'juz30' | 'pilihan')}
                        className={`pb-2 text-[11px] font-semibold transition-colors border-b-2 -mb-[1px] cursor-pointer whitespace-nowrap ${
                          isActiveTab
                            ? 'border-[#00452c] text-[#012d1d]'
                            : 'border-transparent text-[#414844]/75 hover:text-[#012d1d]'
                        }`}
                      >
                        {tab.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Scrollable Ordered Surah List (1 -> 114) */}
              <div className="max-h-[340px] overflow-y-auto divide-y divide-[#f1f3ff]">
                {filteredSurahs.length === 0 ? (
                  <div className="py-10 px-4 text-center space-y-1.5">
                    <span className="material-symbols-outlined text-[28px] text-[#414844]/40">
                      menu_book
                    </span>
                    <p className="text-xs font-semibold text-[#141b2b]">
                      Surah tidak ditemukan
                    </p>
                    <p className="text-[11px] text-[#414844]">
                      Coba ketik nomor 1–114 atau nama latin seperti Al-Kahfi, Yasin, atau Al-Mulk.
                    </p>
                  </div>
                ) : (
                  filteredSurahs.map((item) => {
                    const isSelected = item.id === selectedAyahId;
                    return (
                      <button
                        key={item.id}
                        ref={isSelected ? activeSurahItemRef : undefined}
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        onClick={() => handleSelectAyah(item.id)}
                        className={`w-full px-4 py-3 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-[#eff7f3] border-l-[3px] border-l-[#00452c]'
                            : 'hover:bg-[#f8f9ff] border-l-[3px] border-l-transparent'
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span
                            className={`w-8 text-center text-xs font-bold tabular-nums shrink-0 ${
                              isSelected ? 'text-[#00452c]' : 'text-[#414844]/70'
                            }`}
                          >
                            {item.surahNumber}.
                          </span>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span
                                className={`text-[13px] font-bold truncate ${
                                  isSelected ? 'text-[#012d1d]' : 'text-[#141b2b]'
                                }`}
                              >
                                {item.surahName}
                              </span>
                            </div>
                            <p className="text-[11px] text-[#414844]/80 truncate mt-0.5">
                              {item.revelationType} · {item.ayahNumber} Ayat ·{' '}
                              {item.wordCount.toLocaleString('id-ID')} Kata
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-2.5 shrink-0">
                          <span
                            className={`font-amiri text-xl leading-none ${
                              isSelected ? 'text-[#00452c]' : 'text-[#141b2b]/85'
                            }`}
                            dir="rtl"
                          >
                            {item.surahArabic}
                          </span>
                          {isSelected && (
                            <span className="material-symbols-outlined text-[18px] text-[#00452c]">
                              check_circle
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })
                )}
              </div>

              {/* Quiet Footer Summary */}
              <div className="px-4 py-2 bg-[#f8f9ff] border-t border-[#1b4332]/10 flex items-center justify-between text-[11px] text-[#414844]">
                <span>
                  Menampilkan {filteredSurahs.length} dari {ALL_QURAN_SURAHS.length} surah (Urut 1–114)
                </span>
                <span className="hidden sm:inline text-[#414844]/70">
                  Enter untuk pilih · Esc tutup
                </span>
              </div>
            </div>
          )}
        </div>

        {/* Ayah Range Selector Row (Tentukan Jumlah / Batas Ayat, misal Ayat 1-5) */}
        <div className="pt-2 border-t border-[#f1f3ff] flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-[11px] font-bold text-[#012d1d] inline-flex items-center gap-1">
              <span className="material-symbols-outlined text-[15px] text-[#00452c]">tune</span>
              Pilih Ayat:
            </span>

            <div
              ref={ayahRangeDropdownRef}
              className="relative inline-flex items-center gap-1.5 bg-[#f8f9ff] p-1 rounded-xl border border-[#1b4332]/15 shadow-2xs"
            >
              {/* Start Ayah Custom Dropdown */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setAyahDropdownSearch('');
                    setOpenAyahDropdown((prev) => (prev === 'start' ? null : 'start'));
                  }}
                  aria-expanded={openAyahDropdown === 'start'}
                  aria-haspopup="listbox"
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#012d1d] hover:bg-[#053825] border border-[#1b4332]/30 text-xs font-bold text-[#fed488] shadow-xs transition-all cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#00452c]/40"
                >
                  <span className="text-[10px] font-medium text-[#c1ecd4]/80">Ayat</span>
                  <span className="tabular-nums">{effectiveStartAyah}</span>
                  <span
                    className={`material-symbols-outlined text-[15px] text-[#fed488]/90 transition-transform duration-150 ${
                      openAyahDropdown === 'start' ? 'rotate-180' : ''
                    }`}
                  >
                    expand_more
                  </span>
                </button>

                {openAyahDropdown === 'start' && (() => {
                  const allStartNums = Array.from({ length: baseSurah.ayahNumber }, (_, i) => i + 1);
                  const filteredNums = ayahDropdownSearch.trim()
                    ? allStartNums.filter((n) => String(n).includes(ayahDropdownSearch.trim()))
                    : allStartNums;
                  return (
                    <div
                      role="listbox"
                      aria-label="Pilih Ayat Awal"
                      className="absolute left-0 top-[calc(100%+6px)] z-50 w-64 bg-white rounded-2xl border border-[#1b4332]/15 shadow-[0_18px_42px_-12px_rgba(1,45,29,0.24)] overflow-hidden"
                    >
                      <div className="px-3 py-2 bg-[#f8f9ff] border-b border-[#1b4332]/10 flex items-center justify-between gap-2">
                        <span className="text-[11px] font-bold text-[#012d1d]">Ayat Mulai</span>
                        <span className="text-[10px] font-medium text-[#414844]">
                          1–{baseSurah.ayahNumber}
                        </span>
                      </div>
                      {baseSurah.ayahNumber > 15 && (
                        <div className="p-2 border-b border-[#f1f3ff] bg-white">
                          <div className="relative">
                            <span className="material-symbols-outlined absolute left-2.5 top-1/2 -translate-y-1/2 text-[15px] text-[#414844]/70">
                              search
                            </span>
                            <input
                              ref={ayahSearchInputRef}
                              type="text"
                              inputMode="numeric"
                              value={ayahDropdownSearch}
                              onChange={(e) => setAyahDropdownSearch(e.target.value.replace(/[^0-9]/g, ''))}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' && filteredNums.length > 0) {
                                  e.preventDefault();
                                  const picked = filteredNums[0];
                                  handleChangeAyahRange(picked, Math.max(picked, effectiveEndAyah));
                                  setOpenAyahDropdown(null);
                                  setAyahDropdownSearch('');
                                }
                              }}
                              placeholder="Cari nomor ayat..."
                              className="w-full pl-8 pr-3 py-1.5 bg-[#f8f9ff] border border-[#1b4332]/15 rounded-lg text-xs text-[#141b2b] placeholder-[#414844]/60 focus:outline-none focus:ring-1 focus:ring-[#00452c]"
                            />
                          </div>
                        </div>
                      )}
                      <div className="p-2 grid grid-cols-5 gap-1 max-h-52 overflow-y-auto">
                        {filteredNums.length === 0 ? (
                          <p className="col-span-5 py-4 text-center text-[11px] text-[#414844]">
                            Ayat tidak ditemukan
                          </p>
                        ) : (
                          filteredNums.map((num) => {
                            const isActive = num === effectiveStartAyah;
                            return (
                              <button
                                key={`start-opt-${num}`}
                                ref={isActive ? activeAyahBtnRef : undefined}
                                type="button"
                                role="option"
                                aria-selected={isActive}
                                onClick={() => {
                                  handleChangeAyahRange(num, Math.max(num, effectiveEndAyah));
                                  setOpenAyahDropdown(null);
                                  setAyahDropdownSearch('');
                                }}
                                className={`py-1.5 rounded-lg text-xs font-bold tabular-nums transition-colors cursor-pointer ${
                                  isActive
                                    ? 'bg-[#012d1d] text-[#fed488] shadow-xs'
                                    : 'bg-[#f8f9ff] text-[#141b2b] hover:bg-[#eff7f3] hover:text-[#00452c]'
                                }`}
                              >
                                {num}
                              </button>
                            );
                          })
                        )}
                      </div>
                    </div>
                  );
                })()}
              </div>

              <span className="text-[11px] text-[#414844] font-semibold px-0.5 select-none">s/d</span>

              {/* End Ayah Custom Dropdown */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setAyahDropdownSearch('');
                    setOpenAyahDropdown((prev) => (prev === 'end' ? null : 'end'));
                  }}
                  aria-expanded={openAyahDropdown === 'end'}
                  aria-haspopup="listbox"
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#012d1d] hover:bg-[#053825] border border-[#1b4332]/30 text-xs font-bold text-[#fed488] shadow-xs transition-all cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#00452c]/40"
                >
                  <span className="text-[10px] font-medium text-[#c1ecd4]/80">Ayat</span>
                  <span className="tabular-nums">{effectiveEndAyah}</span>
                  <span
                    className={`material-symbols-outlined text-[15px] text-[#fed488]/90 transition-transform duration-150 ${
                      openAyahDropdown === 'end' ? 'rotate-180' : ''
                    }`}
                  >
                    expand_more
                  </span>
                </button>

                {openAyahDropdown === 'end' && (() => {
                  const allEndNums = Array.from(
                    { length: baseSurah.ayahNumber - effectiveStartAyah + 1 },
                    (_, i) => effectiveStartAyah + i
                  );
                  const filteredNums = ayahDropdownSearch.trim()
                    ? allEndNums.filter((n) => String(n).includes(ayahDropdownSearch.trim()))
                    : allEndNums;
                  return (
                    <div
                      role="listbox"
                      aria-label="Pilih Ayat Akhir"
                      className="absolute left-0 sm:left-auto sm:right-0 top-[calc(100%+6px)] z-50 w-64 bg-white rounded-2xl border border-[#1b4332]/15 shadow-[0_18px_42px_-12px_rgba(1,45,29,0.24)] overflow-hidden"
                    >
                      <div className="px-3 py-2 bg-[#f8f9ff] border-b border-[#1b4332]/10 flex items-center justify-between gap-2">
                        <span className="text-[11px] font-bold text-[#012d1d]">Ayat Akhir</span>
                        <span className="text-[10px] font-medium text-[#414844]">
                          {effectiveStartAyah}–{baseSurah.ayahNumber}
                        </span>
                      </div>
                      {allEndNums.length > 15 && (
                        <div className="p-2 border-b border-[#f1f3ff] bg-white">
                          <div className="relative">
                            <span className="material-symbols-outlined absolute left-2.5 top-1/2 -translate-y-1/2 text-[15px] text-[#414844]/70">
                              search
                            </span>
                            <input
                              ref={ayahSearchInputRef}
                              type="text"
                              inputMode="numeric"
                              value={ayahDropdownSearch}
                              onChange={(e) => setAyahDropdownSearch(e.target.value.replace(/[^0-9]/g, ''))}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' && filteredNums.length > 0) {
                                  e.preventDefault();
                                  const picked = filteredNums[0];
                                  handleChangeAyahRange(effectiveStartAyah, picked);
                                  setOpenAyahDropdown(null);
                                  setAyahDropdownSearch('');
                                }
                              }}
                              placeholder="Cari nomor ayat..."
                              className="w-full pl-8 pr-3 py-1.5 bg-[#f8f9ff] border border-[#1b4332]/15 rounded-lg text-xs text-[#141b2b] placeholder-[#414844]/60 focus:outline-none focus:ring-1 focus:ring-[#00452c]"
                            />
                          </div>
                        </div>
                      )}
                      <div className="p-2 grid grid-cols-5 gap-1 max-h-52 overflow-y-auto">
                        {filteredNums.length === 0 ? (
                          <p className="col-span-5 py-4 text-center text-[11px] text-[#414844]">
                            Ayat tidak ditemukan
                          </p>
                        ) : (
                          filteredNums.map((num) => {
                            const isActive = num === effectiveEndAyah;
                            return (
                              <button
                                key={`end-opt-${num}`}
                                ref={isActive ? activeAyahBtnRef : undefined}
                                type="button"
                                role="option"
                                aria-selected={isActive}
                                onClick={() => {
                                  handleChangeAyahRange(effectiveStartAyah, num);
                                  setOpenAyahDropdown(null);
                                  setAyahDropdownSearch('');
                                }}
                                className={`py-1.5 rounded-lg text-xs font-bold tabular-nums transition-colors cursor-pointer ${
                                  isActive
                                    ? 'bg-[#012d1d] text-[#fed488] shadow-xs'
                                    : 'bg-[#f8f9ff] text-[#141b2b] hover:bg-[#eff7f3] hover:text-[#00452c]'
                                }`}
                              >
                                {num}
                              </button>
                            );
                          })
                        )}
                      </div>
                    </div>
                  );
                })()}
              </div>
            </div>

            {/* Quick Ayah Range Presets */}
            <div className="flex items-center gap-1 flex-wrap">
              {baseSurah.ayahNumber >= 5 && (
                <button
                  type="button"
                  onClick={() => handleChangeAyahRange(1, 5)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                    effectiveStartAyah === 1 && effectiveEndAyah === 5
                      ? 'bg-[#00452c] text-white'
                      : 'bg-[#f1f3ff] text-[#012d1d] hover:bg-[#e9edff]'
                  }`}
                >
                  Ayat 1–5
                </button>
              )}
              {baseSurah.ayahNumber >= 10 && (
                <button
                  type="button"
                  onClick={() => handleChangeAyahRange(1, 10)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                    effectiveStartAyah === 1 && effectiveEndAyah === 10
                      ? 'bg-[#00452c] text-white'
                      : 'bg-[#f1f3ff] text-[#012d1d] hover:bg-[#e9edff]'
                  }`}
                >
                  Ayat 1–10
                </button>
              )}
              {baseSurah.surahNumber === 2 && (
                <>
                  <button
                    type="button"
                    onClick={() => handleChangeAyahRange(255, 255)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                      effectiveStartAyah === 255 && effectiveEndAyah === 255
                        ? 'bg-[#00452c] text-white'
                        : 'bg-[#f1f3ff] text-[#012d1d] hover:bg-[#e9edff]'
                    }`}
                  >
                    Ayat Kursi (255)
                  </button>
                  <button
                    type="button"
                    onClick={() => handleChangeAyahRange(284, 286)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                      effectiveStartAyah === 284 && effectiveEndAyah === 286
                        ? 'bg-[#00452c] text-white'
                        : 'bg-[#f1f3ff] text-[#012d1d] hover:bg-[#e9edff]'
                    }`}
                  >
                    Ayat 284–286
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => handleChangeAyahRange(1, baseSurah.ayahNumber)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                  effectiveStartAyah === 1 && effectiveEndAyah === baseSurah.ayahNumber
                    ? 'bg-[#00452c] text-white'
                    : 'bg-[#f1f3ff] text-[#012d1d] hover:bg-[#e9edff]'
                }`}
              >
                Semua ({baseSurah.ayahNumber} Ayat)
              </button>
            </div>
          </div>

          <span className="text-[11px] font-bold text-[#00452c] bg-[#c1ecd4]/60 px-2.5 py-1 rounded-full">
            surat {selectedCatalogSurah.surahName} - Ayat{' '}
            {effectiveStartAyah === effectiveEndAyah
              ? effectiveStartAyah
              : `${effectiveStartAyah} sampai ${effectiveEndAyah}`}{' '}
            - {currentAyah.words.length} kata
          </span>
        </div>
      </div>
      )}

      {/* Main Target Ayah / Iqro & Recitation Input Card */}
      <section className="bg-white rounded-2xl p-4 sm:p-5 shadow-sm border border-[#1b4332]/10 space-y-4">
        {/* Header: Audio Reference */}
        <div className="flex items-center justify-between gap-2 flex-wrap pb-3 border-b border-[#f1f3ff]">
          {activeStudyMode === 'iqro' ? (
            <div className="text-xs font-bold text-[#012d1d]">
              {currentIqroLesson.volumeTitle} · {currentIqroLesson.pageLabel}
            </div>
          ) : (
            <div />
          )}

          {activeStudyMode !== 'iqro' && (
            <button
              type="button"
              onClick={handleToggleSheikh}
              className={`inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-full transition-all cursor-pointer ${
                isPlayingSheikh
                  ? 'bg-[#00452c] text-white shadow-xs'
                  : 'bg-[#f1f3ff] text-[#012d1d] hover:bg-[#e9edff]'
              }`}
            >
              <span className="material-symbols-outlined text-[16px]">
                {isPlayingSheikh ? 'pause_circle' : 'volume_up'}
              </span>
              <span>
                {isPlayingSheikh ? 'Jeda Qari' : 'Contoh Qari'}
              </span>
            </button>
          )}
        </div>

        {/* Target Arabic Text (Iqro Baris-grouped Tiles OR Quran Ayah Flow) */}
        {(() => {
          const activeEvalJson =
            isEvaluated &&
            evaluationJson &&
            evaluatedTargetKey === currentTargetKey &&
            evaluationJson.detail_kata.length === currentAyah.words.length
              ? evaluationJson
              : null;

          return activeStudyMode === 'iqro' ? (
          <div className="py-1 space-y-3" key={`iqro-grid-${currentTargetKey}-v${evalVersion}`}>
            {(currentAyah.ayahs || []).map((lineGroup) => {
              const lineWords = currentAyah.words
                .map((word, globalIdx) => ({ word, globalIdx }))
                .filter(({ word }) => (word.ayahNumber || 1) === lineGroup.numberInSurah);

              return (
                <div
                  key={`iqro-line-${currentIqroLesson.id}-${lineGroup.numberInSurah}-v${evalVersion}`}
                  className="p-3 rounded-2xl bg-[#f8f9ff] border border-[#1b4332]/10 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold text-[#00452c] bg-[#c1ecd4]/60 px-2 py-0.5 rounded-md">
                      Baris {lineGroup.numberInSurah}
                    </span>
                    <span className="text-[10px] text-[#414844]">
                      Baca berurutan dari kanan ke kiri →
                    </span>
                  </div>

                  <div className="flex flex-wrap justify-start gap-2.5 sm:gap-3 pt-1" dir="rtl">
                    {lineWords.map(({ word: w, globalIdx }) => {
                      const evalItem = activeEvalJson ? activeEvalJson.detail_kata[globalIdx] : null;
                      const isSelected = Boolean(activeEvalJson && selectedWord?.id === w.id);

                      const tileStyle = !evalItem
                        ? 'bg-white border-[#1b4332]/15 text-[#141b2b] hover:border-[#00452c]/50 hover:bg-[#eff7f3]'
                        : evalItem.status === 'benar'
                        ? 'bg-[#c1ecd4]/65 border-[#00452c]/30 text-[#00452c]'
                        : evalItem.status === 'terlewat'
                        ? 'bg-[#fed488]/65 border-[#775a19]/35 text-[#785a1a]'
                        : 'bg-[#ffdad6]/80 border-[#ba1a1a]/35 text-[#ba1a1a]';

                      return (
                        <button
                          key={`${w.id}-v${evalVersion}`}
                          type="button"
                          onClick={() => {
                            handlePlayIsolatedPhonetic(w);
                            if (activeEvalJson) {
                              setSelectedWord((prev) =>
                                prev?.id === w.id ? null : evaluatedWords[globalIdx] || w
                              );
                            }
                          }}
                          className={`min-w-[68px] sm:min-w-[82px] px-3 py-2.5 rounded-xl border transition-all flex flex-col items-center justify-center gap-1 cursor-pointer ${tileStyle} ${
                            isSelected ? 'ring-2 ring-[#00452c] scale-105' : ''
                          }`}
                          title={w.audioHint || w.transliteration}
                        >
                          <span className="font-amiri text-3xl sm:text-4xl leading-snug">
                            {w.arabic}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="py-2 text-right space-y-3" dir="rtl" key={`quran-grid-${currentTargetKey}-v${evalVersion}`}>
            {currentAyah.surahNumber !== 1 && currentAyah.surahNumber !== 9 && effectiveStartAyah === 1 && (
              <div className="text-center pb-2 border-b border-[#f1f3ff]">
                <span className="font-amiri text-xl sm:text-2xl text-[#00452c]">
                  بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ
                </span>
              </div>
            )}

            <p className="font-amiri text-2xl sm:text-3xl text-[#141b2b] tracking-wide flex flex-wrap justify-start items-center gap-y-3.5 gap-x-2 leading-[56px]">
              {currentAyah.words.map((w, idx) => {
                const evalItem = activeEvalJson ? activeEvalJson.detail_kata[idx] : null;
                const isSelected = Boolean(activeEvalJson && selectedWord?.id === w.id);

                const statusStyle = !evalItem
                  ? 'text-[#141b2b]'
                  : evalItem.status === 'benar'
                  ? 'bg-[#c1ecd4]/60 text-[#00452c] px-2 py-0.5 rounded-xl border border-[#00452c]/20 cursor-pointer'
                  : evalItem.status === 'terlewat'
                  ? 'bg-[#fed488]/70 text-[#785a1a] px-2 py-0.5 rounded-xl border border-[#775a19]/30 cursor-pointer'
                  : 'bg-[#ffdad6]/80 text-[#ba1a1a] px-2 py-0.5 rounded-xl border border-[#ba1a1a]/30 cursor-pointer';

                const currentVerseNum = w.ayahNumber || 1;
                const nextWord = currentAyah.words[idx + 1];
                const isEndOfVerse = !nextWord || (nextWord.ayahNumber || 1) !== currentVerseNum;

                return (
                  <React.Fragment key={`${w.id}-v${evalVersion}`}>
                    <span
                      onClick={() => {
                        if (activeEvalJson) {
                          setSelectedWord((prev) =>
                            prev?.id === w.id ? null : evaluatedWords[idx] || w
                          );
                        }
                      }}
                      className={`inline-block transition-all font-amiri ${statusStyle} ${
                        isSelected ? 'ring-2 ring-[#00452c] scale-105' : ''
                      }`}
                    >
                      {w.arabic}
                    </span>
                    {isEndOfVerse && (
                      <span className="inline-flex items-center justify-center min-w-8 h-8 px-1.5 rounded-full bg-[#e9edff] text-[#012d1d] font-bold text-xs select-none mx-0.5">
                        ۝{currentVerseNum}
                      </span>
                    )}
                  </React.Fragment>
                );
              })}
            </p>
          </div>
        );
        })()}

        {/* Translation (Quran mode only) */}
        {activeStudyMode !== 'iqro' && (
          <p className="text-xs text-[#414844] italic border-t border-[#f1f3ff] pt-2.5 leading-relaxed max-h-28 overflow-y-auto">
            {`"${currentAyah.translation}"`}
          </p>
        )}

        {/* Microphone Recording Bar */}
        <div className="p-3.5 sm:p-4 rounded-2xl bg-[#f8f9ff] border border-[#00452c]/15 space-y-2.5">
          <div className="flex items-center justify-between gap-2.5 flex-wrap">
            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={toggleRecording}
                disabled={isAnalyzing}
                className={`inline-flex items-center gap-2 px-4 py-2 rounded-full text-xs font-bold shadow-sm transition-all cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed ${
                  isRecording
                    ? 'bg-[#ba1a1a] text-white animate-pulse ring-4 ring-[#ffdad6]'
                    : 'bg-[#ba1a1a] text-white hover:bg-[#93000a]'
                }`}
              >
                <span className="material-symbols-outlined text-[18px]">
                  {isRecording ? 'stop' : 'mic'}
                </span>
                <span>
                  {isRecording
                    ? `Hentikan & Evaluasi (${formatTimer(recordSeconds)})`
                    : 'Rekam Suara'}
                </span>
              </button>

              {recordedAudioUrl && !isRecording && (
                <button
                  type="button"
                  onClick={handleToggleUserAudio}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white border border-[#1b4332]/15 text-[#012d1d] text-xs font-semibold hover:bg-[#e9edff] cursor-pointer"
                >
                  <span className="material-symbols-outlined text-[16px]">
                    {isPlayingUserAudio ? 'pause' : 'play_arrow'}
                  </span>
                  <span>{isPlayingUserAudio ? 'Jeda Rekaman' : 'Putar Rekaman'}</span>
                </button>
              )}

              {isEvaluated && !isRecording && (
                <button
                  type="button"
                  onClick={handleRetest}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-white border border-[#1b4332]/15 text-[#414844] text-xs font-semibold hover:bg-[#f1f3ff] cursor-pointer"
                >
                  <span className="material-symbols-outlined text-[15px]">replay</span>
                  <span>Ulangi</span>
                </button>
              )}
            </div>

            <span className="text-[11px] text-[#414844]">
              {isRecording
                ? liveVoiceDetected
                  ? 'Suara Anda terdengar — terus lanjutkan bacaan...'
                  : activeStudyMode === 'iqro'
                  ? 'Menunggu suara... Silakan mulai membaca materi Iqro'
                  : 'Menunggu suara... Silakan mulai membaca ayat'
                : activeStudyMode === 'iqro'
                ? 'Tekan tombol mikrofon lalu bacalah butir Iqro di atas secara berurutan'
                : 'Tekan tombol mikrofon lalu bacalah ayat di atas'}
            </span>
          </div>

          {isRecording && (
            <div className="pt-2 border-t border-[#1b4332]/10 flex items-center justify-between gap-3">
              <div className="flex items-center gap-1 h-8 flex-1 overflow-hidden">
                {visualizerBars.map((barH, i) => {
                  const barHeightClass =
                    barH >= 50
                      ? 'h-7'
                      : barH >= 42
                      ? 'h-6'
                      : barH >= 34
                      ? 'h-5'
                      : barH >= 26
                      ? 'h-4'
                      : barH >= 18
                      ? 'h-3'
                      : barH >= 12
                      ? 'h-2'
                      : 'h-1';
                  return (
                    <span
                      key={i}
                      className={`flex-1 rounded-full transition-all duration-75 ${barHeightClass} ${
                        liveVoiceDetected ? 'bg-[#00452c]' : 'bg-[#707973]/40'
                      }`}
                    />
                  );
                })}
              </div>
              <span
                className={`text-[11px] font-bold shrink-0 px-2.5 py-1 rounded-lg ${
                  liveVoiceDetected
                    ? 'bg-[#c1ecd4] text-[#00452c]'
                    : 'bg-[#e9edff] text-[#414844]'
                }`}
              >
                {liveVoiceDetected ? 'Suara Masuk' : 'Siap Mendengar'}
              </span>
            </div>
          )}

          {micPermissionError && !isRecording && (
            <div className="p-3 rounded-xl bg-[#ffdad6]/70 border border-[#ba1a1a]/30 flex items-start gap-2.5">
              <span className="material-symbols-outlined text-[#ba1a1a] text-[18px] shrink-0 mt-0.5">
                mic_off
              </span>
              <p className="text-xs text-[#73000a] leading-relaxed font-medium">
                {micPermissionError}
              </p>
            </div>
          )}

          {speechTranscript && (
            <div className="pt-2 border-t border-[#1b4332]/10 flex items-baseline justify-between gap-2 flex-wrap">
              <span className="text-[11px] font-semibold text-[#00452c]">
                Suara Terbaca:
              </span>
              <p className="font-amiri text-lg text-[#012d1d]" dir="rtl">
                {speechTranscript}
              </p>
            </div>
          )}
        </div>
      </section>

      {/* AI Analyzing Spinner */}
      {isAnalyzing && (
        <section className="bg-white rounded-2xl p-4 shadow-sm border border-[#00452c]/20 flex items-center justify-center gap-3">
          <span className="material-symbols-outlined text-[24px] text-[#00452c] animate-spin">
            progress_activity
          </span>
          <span className="text-xs font-bold text-[#012d1d]">
            {analysisStep || 'Menganalisis bacaan kata demi kata...'}
          </span>
        </section>
      )}

      {/* Audio Analysis Error Recovery Card (Prevents false 0% on mobile/network failure) */}
      {!isAnalyzing && audioEvalError && (
        <section className="bg-[#fff8ec] rounded-2xl p-4 sm:p-5 shadow-sm border border-[#fed488] space-y-3 animate-in fade-in">
          <div className="flex items-start gap-3">
            <span className="material-symbols-outlined text-[#785a1a] text-[24px] shrink-0 mt-0.5">
              cloud_off
            </span>
            <div className="space-y-1 flex-1">
              <h4 className="text-xs sm:text-sm font-bold text-[#785a1a]">
                Rekaman Tersimpan, Tetapi Analisis Audio Belum Berhasil
              </h4>
              <p className="text-xs text-[#414844] leading-relaxed">
                {audioEvalError}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            {recordedAudioBlob && (
              <button
                type="button"
                onClick={handleRetryAudioAnalysis}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#012d1d] hover:bg-[#1b4332] text-white text-xs font-bold cursor-pointer shadow-xs"
              >
                <span className="material-symbols-outlined text-[16px]">refresh</span>
                <span>Analisis Ulang Rekaman Ini</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleRetest}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border border-[#1b4332]/15 text-[#414844] text-xs font-bold hover:bg-[#f1f3ff] cursor-pointer"
            >
              <span className="material-symbols-outlined text-[15px]">mic</span>
              <span>Rekam Ulang</span>
            </button>
          </div>
        </section>
      )}

      {/* Single Clean Evaluation Results Card */}
      {isEvaluated && (
        <section className="bg-white rounded-2xl p-4 sm:p-5 shadow-sm border border-[#1b4332]/10 space-y-4 animate-in fade-in">
          {isSilenceDetected ? (
            <div className="bg-[#ffdad6] border border-[#ba1a1a]/30 p-3.5 rounded-xl flex items-center justify-between gap-3 flex-wrap">
              <div className="flex items-center gap-2.5">
                <span className="material-symbols-outlined text-[#ba1a1a] text-[24px]">
                  volume_off
                </span>
                <div>
                  <h4 className="text-xs sm:text-sm font-bold text-[#ba1a1a]">
                    Suara Tidak Terdeteksi (0%)
                  </h4>
                  <p className="text-xs text-[#414844]">
                    Pastikan mikrofon aktif dan izinkan akses suara di browser lalu klik Coba Lagi.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleRetest}
                className="px-3 py-1.5 rounded-xl bg-[#ba1a1a] text-white text-xs font-bold hover:bg-[#93000a] cursor-pointer"
              >
                Coba Lagi
              </button>
            </div>
          ) : (
            evaluationJson &&
            evaluatedTargetKey === currentTargetKey &&
            evaluationJson.detail_kata.length === currentAyah.words.length && (
              <>
                {evalModeNotice && (
                  <div className="p-3 rounded-xl bg-[#fff8ec] border border-[#fed488] flex items-start gap-2.5">
                    <span className="material-symbols-outlined text-[18px] text-[#785a1a] shrink-0 mt-0.5">
                      info
                    </span>
                    <div className="text-xs text-[#414844] leading-relaxed">
                      <span className="font-bold text-[#785a1a] block">
                        Menggunakan Mesin Suara Cadangan Otomatis
                      </span>
                      <span>{evalModeNotice}</span>
                    </div>
                  </div>
                )}

                {/* Top Summary Bar: Skor Akurasi & Status Kelulusan */}
                <div className="flex items-center justify-between gap-3 flex-wrap pb-3 border-b border-[#f1f3ff]">
                  <div className="flex items-center gap-3">
                    <div
                      className={`w-12 h-12 rounded-2xl flex flex-col items-center justify-center font-bold ${
                        evaluationJson.status_kelulusan === 'Lulus'
                          ? 'bg-[#c1ecd4] text-[#00452c]'
                          : 'bg-[#ffdad6] text-[#ba1a1a]'
                      }`}
                    >
                      <span className="text-base leading-none">{evaluationJson.skor_akurasi}%</span>
                      <span className="text-[9px] uppercase tracking-wider mt-0.5">Skor</span>
                    </div>
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="text-sm sm:text-base font-bold text-[#012d1d]">
                          Hasil Evaluasi Bacaan
                        </h3>
                        <span
                          className={`px-2.5 py-0.5 rounded-full text-xs font-bold ${
                            evaluationJson.status_kelulusan === 'Lulus'
                              ? 'bg-[#c1ecd4] text-[#00452c]'
                              : 'bg-[#ffdad6] text-[#ba1a1a]'
                          }`}
                        >
                          {evaluationJson.status_kelulusan}
                        </span>
                      </div>
                      <p className="text-xs text-[#414844] mt-0.5">
                        {
                          evaluationJson.detail_kata.filter((d) => d.status === 'benar').length
                        }{' '}
                        dari {evaluationJson.detail_kata.length}{' '}
                        {activeStudyMode === 'iqro' ? 'butir Iqro' : 'kata'} sesuai target (Batas kelulusan: 85%)
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleSubmit}
                      disabled={isSubmitting || isSubmitted}
                      className={`px-3.5 py-1.5 rounded-xl text-white text-xs font-bold cursor-pointer inline-flex items-center gap-1.5 ${
                        isSubmitted
                          ? 'bg-[#00452c]'
                          : 'bg-[#012d1d] hover:bg-[#1b4332]'
                      }`}
                    >
                      <span className="material-symbols-outlined text-[15px]">
                        {isSubmitted ? 'verified' : 'save'}
                      </span>
                      <span>{isSubmitted ? 'Tersimpan' : 'Simpan ke Rekap'}</span>
                    </button>
                  </div>
                </div>

                {/* 4-Metric Score Breakdown: Skor Akurasi, Skor Tajwid/Kaidah, Makharijul Huruf, Kelancaran */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div className="p-2.5 rounded-xl bg-[#f8f9ff] border border-[#1b4332]/10">
                    <span className="text-[10px] font-bold text-[#414844] uppercase">
                      {activeStudyMode === 'iqro' ? 'Akurasi Butir' : 'Akurasi Kata'}
                    </span>
                    <div className="text-base font-bold text-[#012d1d] mt-0.5">
                      {evaluationJson.skor_akurasi}%
                    </div>
                  </div>
                  <div className="p-2.5 rounded-xl bg-[#c1ecd4]/35 border border-[#00452c]/20">
                    <span className="text-[10px] font-bold text-[#00452c] uppercase">
                      {activeStudyMode === 'iqro' ? 'Kaidah & Harakat' : 'Kaidah Tajwid'}
                    </span>
                    <div className="text-base font-bold text-[#00452c] mt-0.5">
                      {tajweedScore}%
                    </div>
                  </div>
                  <div className="p-2.5 rounded-xl bg-[#f8f9ff] border border-[#1b4332]/10">
                    <span className="text-[10px] font-bold text-[#414844] uppercase">
                      Makharijul Huruf
                    </span>
                    <div className="text-base font-bold text-[#012d1d] mt-0.5">
                      {makhrajScore}%
                    </div>
                  </div>
                  <div className="p-2.5 rounded-xl bg-[#f8f9ff] border border-[#1b4332]/10">
                    <span className="text-[10px] font-bold text-[#414844] uppercase">
                      {activeStudyMode === 'iqro' ? 'Kelancaran' : 'Kelancaran (Tartil)'}
                    </span>
                    <div className="text-base font-bold text-[#012d1d] mt-0.5">
                      {fluencyScore}%
                    </div>
                  </div>
                </div>

                {/* Filter Bar for Word Evaluation Table */}
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-1.5">
                    {[
                      {
                        key: 'all' as const,
                        label: `Semua ${activeStudyMode === 'iqro' ? 'Butir' : 'Kata'} (${evaluationJson.detail_kata.length})`
                      },
                      {
                        key: 'needs-correction' as const,
                        label: `Perlu Koreksi (${evaluationJson.detail_kata.filter((d) => d.status !== 'benar').length})`
                      },
                      {
                        key: 'fluent' as const,
                        label: `Benar (${evaluationJson.detail_kata.filter((d) => d.status === 'benar').length})`
                      }
                    ].map((tab) => (
                      <button
                        key={tab.key}
                        type="button"
                        onClick={() => setFilterMode(tab.key)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                          filterMode === tab.key
                            ? 'bg-[#012d1d] text-white'
                            : 'bg-[#f1f3ff] text-[#414844] hover:bg-[#e9edff]'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                  <span className="text-[11px] text-[#414844]">
                    Klik {activeStudyMode === 'iqro' ? 'butir' : 'kata'} untuk mendengar &amp; melihat detail koreksi
                  </span>
                </div>

                {/* Word-by-Word Evaluation & Tajwid (Mobile Cards + Desktop Table) */}
                <div className="rounded-xl border border-[#1b4332]/15 overflow-hidden">
                  <div className="max-h-[540px] md:max-h-[420px] overflow-y-auto md:overflow-x-auto">
                    {(() => {
                      const visibleRows = evaluationJson.detail_kata
                        .map((item, idx) => ({ item, idx }))
                        .filter(({ item }) => {
                          if (filterMode === 'needs-correction' && item.status === 'benar') return false;
                          if (filterMode === 'fluent' && item.status !== 'benar') return false;
                          return true;
                        });

                      if (visibleRows.length === 0) {
                        return (
                          <div className="py-8 px-4 text-center bg-[#f8f9ff]/60 space-y-1">
                            <span className="material-symbols-outlined text-[24px] text-[#00452c]">
                              task_alt
                            </span>
                            <p className="text-xs font-semibold text-[#141b2b]">
                              Tidak ada {activeStudyMode === 'iqro' ? 'butir' : 'kata'} pada kategori filter ini
                            </p>
                            <p className="text-[11px] text-[#414844]">
                              Pilih filter &quot;Semua {activeStudyMode === 'iqro' ? 'Butir' : 'Kata'}&quot; untuk melihat seluruh rincian.
                            </p>
                          </div>
                        );
                      }

                      return (
                        <>
                          {/* Mobile View: Per-Row Card Layout */}
                          <div className="md:hidden p-2.5 space-y-2.5 bg-[#f8f9ff]/70">
                            {visibleRows.map(({ item, idx }) => {
                              const tajwidRules = item.daftar_tajwid || surahTajweedByWord[idx] || [];
                              const targetWordObj = evaluatedWords[idx] || currentAyah.words[idx];
                              const isRowSelected =
                                selectedWord && targetWordObj && selectedWord.id === targetWordObj.id;
                              const statusMeta =
                                item.status === 'benar'
                                  ? {
                                      label: 'Benar',
                                      icon: 'check_circle',
                                      badgeClass: 'bg-[#c1ecd4]/75 text-[#00452c]',
                                      cardClass: 'bg-white border-[#1b4332]/12 hover:bg-[#f8f9ff]',
                                      readBoxClass: 'bg-[#f8f9ff] border-[#1b4332]/10 text-[#141b2b]'
                                    }
                                  : item.status === 'terlewat'
                                  ? {
                                      label: 'Terlewat',
                                      icon: 'warning',
                                      badgeClass: 'bg-[#fed488]/65 text-[#785a1a]',
                                      cardClass: 'bg-[#fff8ec]/75 border-[#fed488] hover:bg-[#fef1d8]/80',
                                      readBoxClass: 'bg-[#fed488]/25 border-[#785a1a]/20 text-[#785a1a]'
                                    }
                                  : {
                                      label: 'Salah',
                                      icon: 'error',
                                      badgeClass: 'bg-[#ffdad6]/85 text-[#ba1a1a]',
                                      cardClass: 'bg-[#fff5f4]/80 border-[#ba1a1a]/25 hover:bg-[#ffe9e6]/80',
                                      readBoxClass: 'bg-[#ffdad6]/40 border-[#ba1a1a]/25 text-[#ba1a1a]'
                                    };

                              return (
                                <button
                                  key={`mobile-${item.kata_target}-${idx}`}
                                  type="button"
                                  onClick={() => {
                                    if (targetWordObj) {
                                      handlePlayIsolatedPhonetic(targetWordObj);
                                      setSelectedWord((prev) =>
                                        prev?.id === targetWordObj.id ? null : targetWordObj
                                      );
                                    }
                                  }}
                                  className={`w-full text-left rounded-xl border p-3.5 space-y-3 transition-colors cursor-pointer ${
                                    isRowSelected
                                      ? 'ring-2 ring-[#00452c] bg-[#eff7f3]/75 border-[#00452c]/30'
                                      : statusMeta.cardClass
                                  }`}
                                >
                                  {/* Card Header: Number + Status + Tap Action Hint */}
                                  <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#1b4332]/10">
                                    <div className="flex items-center gap-2">
                                      <span className="text-xs font-bold text-[#414844] tabular-nums">
                                        #{idx + 1}
                                      </span>
                                      <span
                                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold ${statusMeta.badgeClass}`}
                                      >
                                        <span className="material-symbols-outlined text-[13px]">
                                          {statusMeta.icon}
                                        </span>
                                        <span>{statusMeta.label}</span>
                                      </span>
                                    </div>
                                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#00452c]">
                                      <span className="material-symbols-outlined text-[15px]">
                                        volume_up
                                      </span>
                                      <span>{isRowSelected ? 'Terpilih' : 'Dengar'}</span>
                                    </span>
                                  </div>

                                  {/* Kata / Butir Target vs Terbaca */}
                                  <div className="grid grid-cols-2 gap-2">
                                    <div className="rounded-lg bg-[#f8f9ff] border border-[#1b4332]/10 px-2.5 py-2">
                                      <span className="block text-[10px] font-semibold uppercase tracking-wide text-[#414844]">
                                        {activeStudyMode === 'iqro' ? 'Butir Target' : 'Kata Target'}
                                      </span>
                                      <p
                                        className="font-amiri text-xl leading-relaxed text-[#012d1d] text-right mt-0.5"
                                        dir="rtl"
                                      >
                                        {item.kata_target}
                                      </p>
                                    </div>
                                    <div className={`rounded-lg border px-2.5 py-2 ${statusMeta.readBoxClass}`}>
                                      <span className="block text-[10px] font-semibold uppercase tracking-wide text-[#414844]">
                                        {activeStudyMode === 'iqro' ? 'Suara Terbaca' : 'Kata Terbaca'}
                                      </span>
                                      {item.kata_terbaca === '-' ? (
                                        <p className="text-xs font-semibold text-[#785a1a] mt-2 text-right">
                                          Tidak terbaca (-)
                                        </p>
                                      ) : (
                                        <p
                                          className="font-amiri text-xl leading-relaxed text-right mt-0.5"
                                          dir="rtl"
                                        >
                                          {item.kata_terbaca}
                                        </p>
                                      )}
                                    </div>
                                  </div>

                                  {/* Deteksi Hukum Tajwid */}
                                  <div className="space-y-1">
                                    <span className="block text-[10px] font-bold uppercase tracking-wide text-[#414844]">
                                      {activeStudyMode === 'iqro' ? 'Fokus Kaidah Iqro' : 'Deteksi Hukum Tajwid'}
                                    </span>
                                    {tajwidRules.length > 0 ? (
                                      <div className="flex flex-wrap gap-1.5">
                                        {tajwidRules.map((rule, rIdx) => (
                                          <span
                                            key={`m-${rule.name}-${rIdx}`}
                                            className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-bold border ${rule.colorClass}`}
                                            title={rule.description}
                                          >
                                            {rule.name}
                                          </span>
                                        ))}
                                      </div>
                                    ) : (
                                      <p className="text-xs text-[#414844]">
                                        {targetWordObj?.tajweedRuleName || item.hukum_tajwid || 'Makhraj & Tartil Dasar'}
                                      </p>
                                    )}
                                  </div>

                                  {/* Evaluasi Tajwid & Makhraj */}
                                  <div className="pt-2 border-t border-[#1b4332]/10 space-y-0.5">
                                    <span className="block text-[10px] font-bold uppercase tracking-wide text-[#414844]">
                                      Evaluasi Tajwid &amp; Makhraj
                                    </span>
                                    {item.catatan_kesalahan ? (
                                      <p className="text-xs text-[#141b2b] leading-relaxed">
                                        {item.catatan_kesalahan}
                                      </p>
                                    ) : (
                                      <p className="text-xs text-[#00452c] font-medium leading-relaxed">
                                        Pelafalan &amp; kaidah {targetWordObj?.tajweedRuleName || item.hukum_tajwid || 'bacaan'} sudah tepat
                                      </p>
                                    )}
                                  </div>
                                </button>
                              );
                            })}
                          </div>

                          {/* Desktop View: Full Table */}
                          <div className="hidden md:block">
                            <table className="w-full text-left border-collapse text-xs">
                              <thead className="sticky top-0 z-10">
                                <tr className="bg-[#f8f9ff] text-[#414844] border-b border-[#1b4332]/10 text-[11px]">
                                  <th className="py-2.5 px-3 font-bold w-10">#</th>
                                  <th className="py-2.5 px-3 font-bold text-right">
                                    {activeStudyMode === 'iqro' ? 'Butir Target' : 'Kata Target'}
                                  </th>
                                  <th className="py-2.5 px-3 font-bold text-right">
                                    {activeStudyMode === 'iqro' ? 'Suara Terbaca' : 'Kata Terbaca'}
                                  </th>
                                  <th className="py-2.5 px-3 font-bold">
                                    {activeStudyMode === 'iqro' ? 'Fokus Kaidah Iqro' : 'Deteksi Hukum Tajwid'}
                                  </th>
                                  <th className="py-2.5 px-3 font-bold">Status</th>
                                  <th className="py-2.5 px-3 font-bold">Evaluasi Tajwid &amp; Makhraj</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-[#1b4332]/10">
                                {visibleRows.map(({ item, idx }) => {
                                  const tajwidRules = item.daftar_tajwid || surahTajweedByWord[idx] || [];
                                  const targetWordObj = evaluatedWords[idx] || currentAyah.words[idx];
                                  const isRowSelected =
                                    selectedWord && targetWordObj && selectedWord.id === targetWordObj.id;
                                  return (
                                    <tr
                                      key={`${item.kata_target}-${idx}`}
                                      onClick={() => {
                                        if (targetWordObj) {
                                          handlePlayIsolatedPhonetic(targetWordObj);
                                          setSelectedWord((prev) =>
                                            prev?.id === targetWordObj.id ? null : targetWordObj
                                          );
                                        }
                                      }}
                                      className={`cursor-pointer transition-colors ${
                                        isRowSelected
                                          ? 'ring-2 ring-inset ring-[#00452c] bg-[#c1ecd4]/25'
                                          : item.status === 'benar'
                                          ? 'bg-white hover:bg-[#f8f9ff]'
                                          : item.status === 'terlewat'
                                          ? 'bg-[#fff8ec] hover:bg-[#fef1d8]'
                                          : 'bg-[#fff5f4] hover:bg-[#ffe9e6]'
                                      }`}
                                    >
                                      <td className="py-2.5 px-3 font-semibold text-[#414844] tabular-nums">
                                        {idx + 1}
                                      </td>
                                      <td className="py-2.5 px-3 font-amiri text-lg text-[#012d1d] text-right" dir="rtl">
                                        {item.kata_target}
                                      </td>
                                      <td className="py-2.5 px-3 font-amiri text-lg text-[#141b2b] text-right" dir="rtl">
                                        {item.kata_terbaca}
                                      </td>
                                      <td className="py-2.5 px-3">
                                        {tajwidRules.length > 0 ? (
                                          <div className="flex flex-wrap gap-1">
                                            {tajwidRules.map((rule, rIdx) => (
                                              <span
                                                key={`${rule.name}-${rIdx}`}
                                                className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold border ${rule.colorClass}`}
                                                title={rule.description}
                                              >
                                                {rule.name}
                                              </span>
                                            ))}
                                          </div>
                                        ) : (
                                          <span className="text-[11px] text-[#414844]">
                                            {item.hukum_tajwid || 'Makhraj & Tartil Dasar'}
                                          </span>
                                        )}
                                      </td>
                                      <td className="py-2.5 px-3">
                                        <span
                                          className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold uppercase ${
                                            item.status === 'benar'
                                              ? 'bg-[#c1ecd4] text-[#00452c]'
                                              : item.status === 'terlewat'
                                              ? 'bg-[#fed488] text-[#785a1a]'
                                              : 'bg-[#ffdad6] text-[#ba1a1a]'
                                          }`}
                                        >
                                          {item.status}
                                        </span>
                                      </td>
                                      <td className="py-2.5 px-3 text-xs text-[#414844]">
                                        {item.catatan_kesalahan ? (
                                          <span>{item.catatan_kesalahan}</span>
                                        ) : (
                                          <span className="text-[#00452c] font-medium">
                                            Lafaz &amp; kaidah {item.hukum_tajwid || 'tajwid'} sudah tepat
                                          </span>
                                        )}
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                        </>
                      );
                    })()}
                  </div>
                </div>

                {/* Ringkasan Saran AI + Catatan Evaluasi yang Disimpan */}
                <div className="p-3.5 rounded-xl bg-[#f1f3ff] border border-[#00452c]/15 space-y-2.5">
                  <div className="flex items-start gap-2.5">
                    <span className="material-symbols-outlined text-[18px] text-[#00452c] shrink-0 mt-0.5">
                      tips_and_updates
                    </span>
                    <div className="text-xs text-[#141b2b] leading-relaxed">
                      <span className="font-bold text-[#012d1d]">Saran Perbaikan Tajwid &amp; Makhraj: </span>
                      {evaluationJson.ringkasan_saran}
                    </div>
                  </div>
                  <div className="pt-2 border-t border-[#00452c]/10 space-y-1.5">
                    <label className="text-[11px] font-bold text-[#012d1d] block">
                      Catatan Evaluasi (Disimpan ke Database bersama Persentase Akhir {evaluationJson.skor_akurasi}%):
                    </label>
                    <textarea
                      value={customUstadzNote}
                      onChange={(e) => setCustomUstadzNote(e.target.value)}
                      rows={2}
                      disabled={isSubmitted}
                      placeholder="Tambahkan atau sesuaikan catatan evaluasi sebelum menekan Simpan ke Rekap..."
                      className="w-full px-3 py-2 rounded-xl border border-[#1b4332]/15 bg-white text-xs text-[#141b2b] focus:outline-none focus:border-[#00452c] disabled:opacity-70"
                    />
                  </div>
                </div>
              </>
            )
          )}
        </section>
      )}

      {/* Modals for Examiner */}
      {isViewingReportModal && renderReportModal()}
      {showSavedExamModal && renderSavedExamModal()}
      {viewingStudentHistory && renderStudentHistoryModal()}
    </div>
  );
};
