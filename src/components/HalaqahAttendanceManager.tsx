import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
  ActiveUser,
  HalaqahAttendanceSession,
  MemberAttendance,
  AttendanceStatus,
  UstadzAttendanceStatus,
  ArrivalTimeCategory
} from '../types';
import { PremiumInitialAvatar } from './PremiumInitialAvatar';
import { getUstadzTitle, formatSupervisorDisplayName } from '../services/ustadzTitle';
import {
  getHalaqahMembersForSupervisor,
  readUserHalaqahOverrides,
  readDeletedStudentIds,
  readUnifiedHalaqahs
} from '../services/halaqahUtils';

const INDONESIAN_MONTHS = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember'
];

const INDONESIAN_DAYS_SHORT = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
const INDONESIAN_DAYS_FULL = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];

const formatIndonesianDateFull = (isoDate: string): string => {
  if (!isoDate || isoDate === '-') return '-';
  const parts = isoDate.split('-').map(Number);
  if (parts.length !== 3 || parts.some(isNaN)) return isoDate;
  const [year, month, day] = parts;
  const d = new Date(year, month - 1, day);
  const dayName = INDONESIAN_DAYS_FULL[d.getDay()] || '';
  const monthName = INDONESIAN_MONTHS[month - 1] || '';
  return `${dayName}, ${day} ${monthName} ${year}`;
};

const formatDateDDMMYYYY = (isoDate: string): string => {
  if (!isoDate || isoDate === '-') return '-';
  const match = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (match) {
    return `${match[3]}-${match[2]}-${match[1]}`;
  }
  return isoDate;
};

const HALAQAH_TIME_PRESETS = [
  { time: '09:00 WIB', label: '09:00', icon: 'wb_sunny' },
  { time: '13:00 WIB', label: '13:00', icon: 'sunny' },
  { time: '15:00 WIB', label: '15:00', icon: 'partly_cloudy_day' },
  { time: '15:30 WIB', label: '15:30', icon: 'schedule' }
];

const ARRIVAL_CATEGORY_OPTIONS: Array<{
  val: ArrivalTimeCategory;
  label: string;
  shortLabel: string;
  xp: number;
  activeCls: string;
  badgeCls: string;
}> = [
  {
    val: 'tepat_waktu',
    label: 'Datang Tepat Waktu',
    shortLabel: 'Tepat Waktu',
    xp: 15,
    activeCls: 'bg-[#00452c] text-white border-[#00452c] shadow-2xs',
    badgeCls: 'bg-emerald-100 text-emerald-900 border-emerald-200'
  },
  {
    val: 'pertengahan',
    label: 'Pertengahan',
    shortLabel: 'Pertengahan',
    xp: 13,
    activeCls: 'bg-amber-600 text-white border-amber-600 shadow-2xs',
    badgeCls: 'bg-amber-100 text-amber-900 border-amber-200'
  },
  {
    val: 'akhir_waktu',
    label: 'Akhir Waktu',
    shortLabel: 'Akhir Waktu',
    xp: 11,
    activeCls: 'bg-orange-600 text-white border-orange-600 shadow-2xs',
    badgeCls: 'bg-orange-100 text-orange-900 border-orange-200'
  }
];

export const formatArrivalCategoryLabel = (cat?: ArrivalTimeCategory): string => {
  if (cat === 'pertengahan') return 'Pertengahan';
  if (cat === 'akhir_waktu') return 'Akhir Waktu';
  return 'Datang Tepat Waktu';
};

export const calculateAttendanceXp = (
  status?: AttendanceStatus | string,
  arrivalCategory?: ArrivalTimeCategory | string
): number => {
  if (status === 'hadir') {
    if (arrivalCategory === 'pertengahan') return 13;
    if (arrivalCategory === 'akhir_waktu') return 11;
    return 15;
  }
  if (status === 'izin' || status === 'sakit') {
    return 5;
  }
  return 0;
};

interface HalaqahAttendanceManagerProps {
  activeUser: ActiveUser;
  registeredUsers: ActiveUser[];
  attendanceSessions: HalaqahAttendanceSession[];
  onSaveSession: (session: HalaqahAttendanceSession) => void;
  onDeleteSession?: (sessionId: string) => void;
  onShowToast: (msg: string) => void;
}

export const HalaqahAttendanceManager: React.FC<HalaqahAttendanceManagerProps> = ({
  activeUser,
  registeredUsers,
  attendanceSessions,
  onSaveSession,
  onDeleteSession,
  onShowToast
}) => {
  const [userHalaqahOverrides, setUserHalaqahOverrides] = useState<Record<string, string>>(() =>
    readUserHalaqahOverrides()
  );
  const [deletedStudentIds, setDeletedStudentIds] = useState<string[]>(() =>
    Array.from(readDeletedStudentIds())
  );
  const [unifiedHalaqahs, setUnifiedHalaqahs] = useState(() => readUnifiedHalaqahs());

  useEffect(() => {
    const refreshFromStorage = () => {
      setUserHalaqahOverrides(readUserHalaqahOverrides());
      setDeletedStudentIds(Array.from(readDeletedStudentIds()));
      setUnifiedHalaqahs(readUnifiedHalaqahs());
    };
    window.addEventListener('noorworship_halaqah_updated', refreshFromStorage);
    window.addEventListener('storage', refreshFromStorage);
    return () => {
      window.removeEventListener('noorworship_halaqah_updated', refreshFromStorage);
      window.removeEventListener('storage', refreshFromStorage);
    };
  }, []);

  const { members: halaqahMembers, context: supervisorContext } = useMemo(
    () =>
      getHalaqahMembersForSupervisor(activeUser, registeredUsers, {
        overrides: userHalaqahOverrides,
        deletedIds: new Set(deletedStudentIds),
        unifiedHalaqahs
      }),
    [activeUser, registeredUsers, userHalaqahOverrides, deletedStudentIds, unifiedHalaqahs]
  );

  // Target Halaqah that this Ustadz/ah leads
  const effectiveSupervisor = supervisorContext.effectiveActiveUser || activeUser;
  const targetHalaqah = supervisorContext.canonicalHalaqahName || activeUser.halaqah || 'Halaqah Al-Fajr';
  const ustadzRoleLabel = getUstadzTitle(effectiveSupervisor);
  const ustadzDisplayName = formatSupervisorDisplayName(effectiveSupervisor.name, effectiveSupervisor.gender);

  // View state: 'create' for taking attendance, 'history' for past records
  const [activeSubTab, setActiveSubTab] = useState<'create' | 'history'>('create');

  // Form State: Sesi Presensi
  const todayStr = new Date().toISOString().split('T')[0];
  const [sessionDate, setSessionDate] = useState<string>(todayStr);
  const [sessionTime, setSessionTime] = useState<string>('09:00 WIB');
  const [sessionTitle, setSessionTitle] = useState<string>('Pertemuan ke- 1: Perkenalan');
  const [sessionLocation, setSessionLocation] = useState<string>('Masjid Herba Emas');

  // Premium Calendar & Time Picker Pop-up States
  const [isDatePickerOpen, setIsDatePickerOpen] = useState<boolean>(false);
  const [isTimePickerOpen, setIsTimePickerOpen] = useState<boolean>(false);
  const datePickerRef = useRef<HTMLDivElement | null>(null);
  const timePickerRef = useRef<HTMLDivElement | null>(null);

  const initialDateParts = useMemo(() => {
    const parts = (sessionDate || todayStr).split('-').map(Number);
    if (parts.length === 3 && !parts.some(isNaN)) {
      return { year: parts[0], month: parts[1] - 1 };
    }
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() };
  }, [sessionDate, todayStr]);

  const [calendarViewYear, setCalendarViewYear] = useState<number>(initialDateParts.year);
  const [calendarViewMonth, setCalendarViewMonth] = useState<number>(initialDateParts.month);

  // Sync calendar month/year view when sessionDate changes externally
  useEffect(() => {
    const parts = (sessionDate || todayStr).split('-').map(Number);
    if (parts.length === 3 && !parts.some(isNaN)) {
      setCalendarViewYear(parts[0]);
      setCalendarViewMonth(parts[1] - 1);
    }
  }, [sessionDate, todayStr]);

  // Parse hour and minute from sessionTime (e.g. "09:00 WIB")
  const parsedTimeParts = useMemo(() => {
    const match = (sessionTime || '09:00 WIB').match(/(\d{1,2}):(\d{2})/);
    if (match) {
      const h = Math.max(0, Math.min(23, parseInt(match[1], 10)));
      const m = Math.max(0, Math.min(59, parseInt(match[2], 10)));
      return {
        hour: String(h).padStart(2, '0'),
        minute: String(m).padStart(2, '0')
      };
    }
    return { hour: '09', minute: '00' };
  }, [sessionTime]);

  const handleSelectHourMinute = (newHour: string, newMinute: string) => {
    setSessionTime(`${newHour}:${newMinute} WIB`);
  };

  // Close popups when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        isDatePickerOpen &&
        datePickerRef.current &&
        !datePickerRef.current.contains(event.target as Node)
      ) {
        setIsDatePickerOpen(false);
      }
      if (
        isTimePickerOpen &&
        timePickerRef.current &&
        !timePickerRef.current.contains(event.target as Node)
      ) {
        setIsTimePickerOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isDatePickerOpen, isTimePickerOpen]);

  // Build calendar days matrix for current calendarViewYear & calendarViewMonth
  const calendarDaysGrid = useMemo(() => {
    const firstDayOfWeek = new Date(calendarViewYear, calendarViewMonth, 1).getDay();
    const daysInMonth = new Date(calendarViewYear, calendarViewMonth + 1, 0).getDate();
    const daysInPrevMonth = new Date(calendarViewYear, calendarViewMonth, 0).getDate();

    const cells: Array<{
      dateStr: string;
      dayNum: number;
      isCurrentMonth: boolean;
    }> = [];

    // Leading days from previous month
    const prevMonth = calendarViewMonth === 0 ? 11 : calendarViewMonth - 1;
    const prevYear = calendarViewMonth === 0 ? calendarViewYear - 1 : calendarViewYear;
    for (let i = firstDayOfWeek - 1; i >= 0; i--) {
      const d = daysInPrevMonth - i;
      const mStr = String(prevMonth + 1).padStart(2, '0');
      const dStr = String(d).padStart(2, '0');
      cells.push({
        dateStr: `${prevYear}-${mStr}-${dStr}`,
        dayNum: d,
        isCurrentMonth: false
      });
    }

    // Current month days
    const currMStr = String(calendarViewMonth + 1).padStart(2, '0');
    for (let d = 1; d <= daysInMonth; d++) {
      const dStr = String(d).padStart(2, '0');
      cells.push({
        dateStr: `${calendarViewYear}-${currMStr}-${dStr}`,
        dayNum: d,
        isCurrentMonth: true
      });
    }

    // Trailing days from next month to complete 6 rows (42 cells) or 5 rows (35 cells)
    const totalCells = cells.length > 35 ? 42 : 35;
    const nextMonth = calendarViewMonth === 11 ? 0 : calendarViewMonth + 1;
    const nextYear = calendarViewMonth === 11 ? calendarViewYear + 1 : calendarViewYear;
    const nextMStr = String(nextMonth + 1).padStart(2, '0');
    let nextDay = 1;
    while (cells.length < totalCells) {
      const dStr = String(nextDay).padStart(2, '0');
      cells.push({
        dateStr: `${nextYear}-${nextMStr}-${dStr}`,
        dayNum: nextDay,
        isCurrentMonth: false
      });
      nextDay++;
    }

    return cells;
  }, [calendarViewYear, calendarViewMonth]);

  const handlePrevMonth = () => {
    if (calendarViewMonth === 0) {
      setCalendarViewMonth(11);
      setCalendarViewYear((y) => y - 1);
    } else {
      setCalendarViewMonth((m) => m - 1);
    }
  };

  const handleNextMonth = () => {
    if (calendarViewMonth === 11) {
      setCalendarViewMonth(0);
      setCalendarViewYear((y) => y + 1);
    } else {
      setCalendarViewMonth((m) => m + 1);
    }
  };

  // Form State: Presensi Ustadz
  const [ustadzStatus, setUstadzStatus] = useState<UstadzAttendanceStatus>('hadir');
  const [ustadzArrivalCategory, setUstadzArrivalCategory] = useState<ArrivalTimeCategory>('tepat_waktu');
  const [ustadzNotes, setUstadzNotes] = useState<string>('Materi: Adab Penuntut Ilmu & Muraqabah Tartil Ayat');
  const [penggantiName, setPenggantiName] = useState<string>('');
  const [penggantiKeterangan, setPenggantiKeterangan] = useState<string>('');
  const [ustadzConfirmed, setUstadzConfirmed] = useState<boolean>(true);

  // Edit Mode State
  const [editingSessionId, setEditingSessionId] = useState<string | null>(null);

  // Delete Mode State
  const [sessionToDelete, setSessionToDelete] = useState<HalaqahAttendanceSession | null>(null);

  // Form State: Presensi Anggota (Map of userId -> MemberAttendance)
  const [memberRecords, setMemberRecords] = useState<
    Record<string, { status: AttendanceStatus; arrivalCategory: ArrivalTimeCategory; notes: string }>
  >(() => {
    const initial: Record<
      string,
      { status: AttendanceStatus; arrivalCategory: ArrivalTimeCategory; notes: string }
    > = {};
    halaqahMembers.forEach((m) => {
      initial[m.id] = { status: 'hadir', arrivalCategory: 'tepat_waktu', notes: '' };
    });
    return initial;
  });

  // Automation for Izin/Sakit
  React.useEffect(() => {
    if (ustadzStatus === 'izin' || ustadzStatus === 'sakit') {
      setUstadzNotes('-');
      setSessionTitle('Tidak Ada Halaqah');
      setSessionLocation('-');
      setSessionTime('-');
    } else {
      // Restore defaults if switching back from Izin/Sakit (optional, but good for UX)
      if (sessionTitle === 'Tidak Ada Halaqah') setSessionTitle('Pertemuan ke- 1: Perkenalan');
      if (sessionLocation === '-') setSessionLocation('Masjid Herba Emas');
      if (sessionTime === '-') setSessionTime('09:00 WIB');
      if (ustadzNotes === '-') setUstadzNotes('Materi: Adab Penuntut Ilmu & Muraqabah Tartil Ayat');
    }

    if (ustadzStatus !== 'pengganti') {
      setPenggantiName('');
      setPenggantiKeterangan('');
    }
  }, [ustadzStatus]);

  // Re-sync members if new members are added to halaqah
  React.useEffect(() => {
    setMemberRecords((prev) => {
      let changed = false;
      const updated = { ...prev };
      halaqahMembers.forEach((m) => {
        if (!updated[m.id]) {
          updated[m.id] = { status: 'hadir', arrivalCategory: 'tepat_waktu', notes: '' };
          changed = true;
        }
      });
      return changed ? updated : prev;
    });
  }, [halaqahMembers]);

  // History filtering
  const [historySearch, setHistorySearch] = useState('');
  const [selectedHistorySession, setSelectedHistorySession] = useState<HalaqahAttendanceSession | null>(null);

  // Quick Action: Mark all members as present
  const handleMarkAll = (status: AttendanceStatus) => {
    setMemberRecords((prev) => {
      const updated = { ...prev };
      halaqahMembers.forEach((m) => {
        updated[m.id] = {
          ...(updated[m.id] || { arrivalCategory: 'tepat_waktu', notes: '' }),
          status
        };
      });
      return updated;
    });
    onShowToast(`Semua anggota halaqah ditandai "${status.toUpperCase()}"`);
  };

  // Edit Session Logic
  const handleEditSession = (session: HalaqahAttendanceSession) => {
    setEditingSessionId(session.id);
    setSessionDate(session.date);
    setSessionTime(session.timeStr);
    setSessionTitle(session.sessionTitle);
    setSessionLocation(session.location);
    setUstadzStatus(session.ustadzStatus);
    setUstadzArrivalCategory(session.ustadzArrivalCategory || 'tepat_waktu');
    setUstadzNotes(session.ustadzNotes || '');
    setPenggantiName(session.ustadzPenggantiName || '');
    setPenggantiKeterangan(session.ustadzPenggantiKeterangan || '');
    
    // Populate member records
    const newRecords: Record<
      string,
      { status: AttendanceStatus; arrivalCategory: ArrivalTimeCategory; notes: string }
    > = {};
    session.members.forEach((m) => {
      newRecords[m.userId] = {
        status: m.status,
        arrivalCategory: m.arrivalCategory || 'tepat_waktu',
        notes: m.notes || ''
      };
    });
    setMemberRecords(newRecords);
    
    setActiveSubTab('create');
    onShowToast(`Memuat sesi "${session.sessionTitle}" untuk diedit.`);
  };

  const handleCancelEdit = () => {
    setEditingSessionId(null);
    setSessionDate(todayStr);
    setSessionTime('09:00 WIB');
    setSessionTitle('Pertemuan ke- 1: Perkenalan');
    setSessionLocation('Masjid Herba Emas');
    setUstadzStatus('hadir');
    setUstadzArrivalCategory('tepat_waktu');
    setUstadzNotes('Materi: Adab Penuntut Ilmu & Muraqabah Tartil Ayat');
    setPenggantiName('');
    setPenggantiKeterangan('');
    
    // Reset member records
    const initial: Record<
      string,
      { status: AttendanceStatus; arrivalCategory: ArrivalTimeCategory; notes: string }
    > = {};
    halaqahMembers.forEach((m) => {
      initial[m.id] = { status: 'hadir', arrivalCategory: 'tepat_waktu', notes: '' };
    });
    setMemberRecords(initial);
    
    onShowToast('Edit dibatalkan.');
  };

  // Toggle single member status
  const handleMemberStatusChange = (userId: string, newStatus: AttendanceStatus) => {
    setMemberRecords((prev) => ({
      ...prev,
      [userId]: {
        ...(prev[userId] || { arrivalCategory: 'tepat_waktu', notes: '' }),
        status: newStatus
      }
    }));
  };

  // Toggle single member arrival time category
  const handleMemberArrivalCategoryChange = (userId: string, newCat: ArrivalTimeCategory) => {
    setMemberRecords((prev) => ({
      ...prev,
      [userId]: {
        ...(prev[userId] || { status: 'hadir', notes: '' }),
        arrivalCategory: newCat
      }
    }));
  };

  // Update member note
  const handleMemberNoteChange = (userId: string, note: string) => {
    setMemberRecords((prev) => ({
      ...prev,
      [userId]: {
        ...(prev[userId] || { status: 'hadir', arrivalCategory: 'tepat_waktu' }),
        notes: note
      }
    }));
  };

  // Calculated Stats for Current Form
  const currentStats = useMemo(() => {
    let hadir = 0;
    let izin = 0;
    let sakit = 0;
    let alpa = 0;
    halaqahMembers.forEach((m) => {
      const rec = memberRecords[m.id];
      const st = rec?.status || 'hadir';
      if (st === 'hadir') hadir++;
      else if (st === 'izin') izin++;
      else if (st === 'sakit') sakit++;
      else if (st === 'alpa') alpa++;
    });
    const total = halaqahMembers.length || 1;
    const rate = Math.round((hadir / total) * 100);
    return { hadir, izin, sakit, alpa, total: halaqahMembers.length, rate };
  }, [halaqahMembers, memberRecords]);

  // Save Attendance Session
  const handleSubmitAttendance = (e: React.FormEvent) => {
    e.preventDefault();

    if (!sessionTitle.trim()) {
      onShowToast('Mohon masukkan judul / nama sesi halaqah');
      return;
    }

    const membersPayload: MemberAttendance[] = halaqahMembers.map((m) => {
      const rec = memberRecords[m.id] || {
        status: 'hadir',
        arrivalCategory: 'tepat_waktu',
        notes: ''
      };
      return {
        userId: m.id,
        userName: m.name,
        userAvatar: m.avatar || '',
        status: rec.status,
        ...(rec.status === 'hadir'
          ? { arrivalCategory: rec.arrivalCategory || 'tepat_waktu' }
          : {}),
        notes: rec.notes.trim() || '',
        markedAt: `${new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })} WIB`,
        xpAwarded: calculateAttendanceXp(rec.status, rec.arrivalCategory)
      };
    });

    const newSession: HalaqahAttendanceSession = {
      id: editingSessionId || `att-${Date.now()}`,
      halaqahName: targetHalaqah || 'Tanpa Nama',
      halaqahCode: activeUser.halaqahCode || 'HF-4092',
      date: sessionDate || todayStr,
      timeStr: (ustadzStatus === 'izin' || ustadzStatus === 'sakit') ? '-' : (sessionTime || '-'),
      sessionTitle: (ustadzStatus === 'izin' || ustadzStatus === 'sakit') ? 'Tidak Ada Halaqah' : (sessionTitle.trim() || 'Pertemuan ke- 1: Perkenalan'),
      location: (ustadzStatus === 'izin' || ustadzStatus === 'sakit') ? '-' : (sessionLocation.trim() || 'Masjid Herba Emas'),
      ustadzId: activeUser.id,
      ustadzName: ustadzDisplayName || 'Ustadz/ah',
      ustadzAvatar: activeUser.avatar || '',
      ustadzStatus: ustadzStatus,
      ustadzNotes: (ustadzStatus === 'izin' || ustadzStatus === 'sakit') ? '-' : (ustadzNotes.trim() || ''),
      ustadzPenggantiName: ustadzStatus === 'pengganti' ? (penggantiName || '').trim() : '',
      ustadzPenggantiKeterangan: ustadzStatus === 'pengganti' ? (penggantiKeterangan || '').trim() : '',
      ustadzConfirmedAt: new Date().toISOString(),
      members: (ustadzStatus === 'izin' || ustadzStatus === 'sakit') ? [] : membersPayload,
      totalMembers: (ustadzStatus === 'izin' || ustadzStatus === 'sakit') ? 0 : (halaqahMembers.length || 0),
      presentCount: (ustadzStatus === 'izin' || ustadzStatus === 'sakit') ? 0 : (currentStats.hadir || 0),
      attendanceRate: (ustadzStatus === 'izin' || ustadzStatus === 'sakit') ? 0 : (currentStats.rate || 0),
      createdAt: new Date().toISOString(),
      syncedWithHX: true
    };

    onSaveSession(newSession);
    setEditingSessionId(null);
    setActiveSubTab('history');
  };

  // Filtered history sessions for this halaqah
  const halaqahHistory = useMemo(() => {
    return attendanceSessions
      .filter(
        (s) =>
          s.halaqahName === targetHalaqah ||
          activeUser.role === 'hq-admin' ||
          activeUser.role === 'dept-hx'
      )
      .filter(
        (s) =>
          !historySearch ||
          s.sessionTitle.toLowerCase().includes(historySearch.toLowerCase()) ||
          s.date.includes(historySearch) ||
          s.ustadzName.toLowerCase().includes(historySearch.toLowerCase())
      );
  }, [attendanceSessions, targetHalaqah, activeUser.role, historySearch]);

  return (
    <div className="space-y-4">
      {/* Top Halaqah Context Card */}
      <div className="p-3.5 sm:p-4 rounded-3xl bg-gradient-to-br from-[#012d1d] via-[#1b4332] to-[#012d1d] text-white shadow-lg border border-[#c1ecd4]/20 relative overflow-hidden">
        <div className="absolute -right-10 -bottom-10 w-40 h-40 rounded-full bg-[#00452c]/50 blur-2xl pointer-events-none" />
        <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-start sm:items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
            <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-2xl bg-white/10 border border-[#92f7c3]/40 flex items-center justify-center text-[#92f7c3] shrink-0 shadow-inner">
              <span className="material-symbols-outlined text-[22px] sm:text-[26px]">fact_check</span>
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center flex-wrap gap-1.5 sm:gap-2">
                <span className="px-2 py-0.5 rounded-full bg-[#c1ecd4] text-[#002114] text-[9.5px] sm:text-[10px] font-extrabold uppercase tracking-wider whitespace-nowrap">
                  Presensi Resmi {ustadzRoleLabel}
                </span>
                <span className="inline-flex items-center gap-1 text-[10px] sm:text-[11px] text-[#92f7c3] font-bold whitespace-nowrap">
                  <span className="w-2 h-2 rounded-full bg-[#92f7c3] animate-ping shrink-0" />
                  <span>Sinkron Dept HX ✓</span>
                </span>
              </div>
              <h2 className="text-base sm:text-xl font-extrabold tracking-tight text-white mt-1 sm:mt-0.5 leading-snug">
                Presensi {targetHalaqah}
              </h2>
              <p className="text-[11px] sm:text-xs text-[#86af99] mt-0.5 leading-snug break-words">
                {ustadzRoleLabel} Pembimbing: <strong>{ustadzDisplayName}</strong>
              </p>
            </div>
          </div>

          <div className="flex items-center flex-wrap gap-2 w-full md:w-auto shrink-0">
            <button
              type="button"
              onClick={() => setActiveSubTab('create')}
              className={`flex-1 sm:flex-initial px-3 sm:px-3.5 py-2 rounded-xl text-[11px] sm:text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer active:scale-95 shadow-xs whitespace-nowrap ${
                activeSubTab === 'create'
                  ? 'bg-[#92f7c3] text-[#002114] font-extrabold'
                  : 'bg-white/15 text-white hover:bg-white/25'
              }`}
            >
              <span className="material-symbols-outlined text-[15px] sm:text-[16px]">edit_calendar</span>
              <span>Input Presensi</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveSubTab('history')}
              className={`flex-1 sm:flex-initial px-3 sm:px-3.5 py-2 rounded-xl text-[11px] sm:text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer active:scale-95 shadow-xs whitespace-nowrap ${
                activeSubTab === 'history'
                  ? 'bg-[#92f7c3] text-[#002114] font-extrabold'
                  : 'bg-white/15 text-white hover:bg-white/25'
              }`}
            >
              <span className="material-symbols-outlined text-[15px] sm:text-[16px]">history</span>
              <span>Riwayat ({halaqahHistory.length})</span>
            </button>
            {editingSessionId && (
              <button
                type="button"
                onClick={handleCancelEdit}
                className="w-full sm:w-auto px-3 sm:px-3.5 py-2 rounded-xl text-[11px] sm:text-xs font-bold bg-rose-500 text-white hover:bg-rose-600 transition-all flex items-center justify-center gap-1.5 cursor-pointer shadow-xs whitespace-nowrap"
              >
                <span className="material-symbols-outlined text-[15px] sm:text-[16px]">close</span>
                <span>Batal Edit</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* SUB-TAB 1: INPUT PRESENSI BARU */}
      {activeSubTab === 'create' && (
        <form onSubmit={handleSubmitAttendance} className="space-y-4">
          {/* Section: Rincian Pertemuan & Waktu */}
          <div className="p-4 rounded-3xl bg-white shadow-sm border border-[#1b4332]/10 space-y-3.5">
            <div className="flex items-center justify-between pb-2 border-b border-[#f1f3ff]">
              <div className="flex items-center gap-2">
                <span className="material-symbols-outlined text-[18px] text-[#00452c]">event_available</span>
                <h3 className="font-bold text-sm text-[#141b2b]">1. Informasi Sesi Pertemuan Halaqah</h3>
              </div>
              <span className="text-[11px] text-[#717973] font-medium">Langkah 1 dari 2</span>
            </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-bold text-[#141b2b] mb-1">
                  Judul / Nama Sesi Pertemuan *
                </label>
                <input
                  type="text"
                  value={ustadzStatus === 'izin' || ustadzStatus === 'sakit' ? 'Tidak Ada Halaqah' : sessionTitle}
                  onChange={(e) => setSessionTitle(e.target.value)}
                  disabled={ustadzStatus === 'izin' || ustadzStatus === 'sakit'}
                  placeholder="Contoh: Pertemuan Halaqah Pekanan, Kajian Subuh, dll."
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#f9f9ff] border border-[#1b4332]/15 text-xs text-[#141b2b] focus:outline-none focus:ring-2 focus:ring-[#00452c]/30 font-medium disabled:opacity-50 disabled:bg-gray-100"
                  required
                />
              </div>

              <div>
                <label className="block font-bold text-[#141b2b] mb-1">
                  Lokasi Pertemuan
                </label>
                <input
                  type="text"
                  value={ustadzStatus === 'izin' || ustadzStatus === 'sakit' ? '-' : sessionLocation}
                  onChange={(e) => setSessionLocation(e.target.value)}
                  disabled={ustadzStatus === 'izin' || ustadzStatus === 'sakit'}
                  placeholder="Contoh: Masjid Al-Ikhlas, Musholla Asrama, Online Zoom"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#f9f9ff] border border-[#1b4332]/15 text-xs text-[#141b2b] focus:outline-none focus:ring-2 focus:ring-[#00452c]/30 font-medium disabled:opacity-50 disabled:bg-gray-100"
                />
              </div>

              {/* Tanggal Presensi (Premium Calendar Pop-up) */}
              <div className="relative" ref={datePickerRef}>
                <label className="block font-bold text-[#141b2b] mb-1">
                  Tanggal Presensi
                </label>
                <button
                  type="button"
                  disabled={ustadzStatus === 'izin' || ustadzStatus === 'sakit'}
                  onClick={() => {
                    setIsDatePickerOpen((prev) => !prev);
                    setIsTimePickerOpen(false);
                  }}
                  className={`w-full px-3.5 py-2.5 rounded-xl border text-left transition-all flex items-center justify-between gap-2 cursor-pointer disabled:opacity-50 disabled:bg-gray-100 ${
                    isDatePickerOpen
                      ? 'bg-white border-[#00452c] ring-2 ring-[#00452c]/25 shadow-sm'
                      : 'bg-[#f9f9ff] border-[#1b4332]/15 hover:border-[#00452c]/40 hover:bg-white'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-[#012d1d] to-[#00452c] text-[#92f7c3] flex items-center justify-center shrink-0 shadow-2xs">
                      <span className="material-symbols-outlined text-[16px]">calendar_month</span>
                    </div>
                    <div className="min-w-0">
                      <span className="font-bold text-xs text-[#141b2b] block truncate">
                        {formatIndonesianDateFull(sessionDate)}
                      </span>
                    </div>
                  </div>
                  <span
                    className={`material-symbols-outlined text-[18px] text-[#00452c] transition-transform duration-200 ${
                      isDatePickerOpen ? 'rotate-180' : ''
                    }`}
                  >
                    expand_more
                  </span>
                </button>

                {/* Premium Calendar Pop-up */}
                {isDatePickerOpen && (
                  <div className="absolute left-0 top-full mt-2 z-50 w-full sm:w-[330px] rounded-3xl bg-white shadow-2xl border border-[#1b4332]/15 overflow-hidden animate-in fade-in zoom-in-95 duration-150">
                    {/* Emerald Premium Calendar Header */}
                    <div className="p-3.5 bg-gradient-to-br from-[#012d1d] via-[#1b4332] to-[#00452c] text-white relative overflow-hidden">
                      <div className="absolute -right-6 -top-6 w-24 h-24 rounded-full bg-[#92f7c3]/15 blur-xl pointer-events-none" />
                      <div className="relative z-10 flex items-center justify-between gap-2">
                        <div>
                          <span className="text-[10px] uppercase tracking-wider font-extrabold text-[#92f7c3] block">
                            Kalender Presensi Halaqah
                          </span>
                          <h4 className="text-sm font-extrabold text-white mt-0.5">
                            {formatIndonesianDateFull(sessionDate)}
                          </h4>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setSessionDate(todayStr);
                            setIsDatePickerOpen(false);
                          }}
                          className="px-2.5 py-1 rounded-xl bg-[#92f7c3] text-[#002114] text-[10px] font-extrabold hover:brightness-105 active:scale-95 transition-all cursor-pointer shadow-2xs shrink-0"
                        >
                          Hari Ini
                        </button>
                      </div>
                    </div>

                    {/* Month & Year Navigation Bar */}
                    <div className="px-3.5 py-2.5 bg-[#f9f9ff] border-b border-[#1b4332]/10 flex items-center justify-between">
                      <button
                        type="button"
                        onClick={handlePrevMonth}
                        className="w-8 h-8 rounded-xl bg-white border border-gray-200 hover:border-[#00452c] hover:bg-[#e9fbf2] text-[#012d1d] flex items-center justify-center transition-all cursor-pointer active:scale-95 shadow-2xs"
                        title="Bulan Sebelumnya"
                      >
                        <span className="material-symbols-outlined text-[18px]">chevron_left</span>
                      </button>

                      <div className="text-center">
                        <span className="font-extrabold text-xs sm:text-sm text-[#012d1d]">
                          {INDONESIAN_MONTHS[calendarViewMonth]} {calendarViewYear}
                        </span>
                      </div>

                      <button
                        type="button"
                        onClick={handleNextMonth}
                        className="w-8 h-8 rounded-xl bg-white border border-gray-200 hover:border-[#00452c] hover:bg-[#e9fbf2] text-[#012d1d] flex items-center justify-center transition-all cursor-pointer active:scale-95 shadow-2xs"
                        title="Bulan Berikutnya"
                      >
                        <span className="material-symbols-outlined text-[18px]">chevron_right</span>
                      </button>
                    </div>

                    {/* Days of Week Header */}
                    <div className="p-3 space-y-2">
                      <div className="grid grid-cols-7 gap-1 text-center">
                        {INDONESIAN_DAYS_SHORT.map((dayLabel, i) => (
                          <span
                            key={dayLabel}
                            className={`text-[10px] font-extrabold uppercase py-1 ${
                              i === 0
                                ? 'text-rose-600'
                                : i === 5
                                ? 'text-[#00452c]'
                                : 'text-[#717973]'
                            }`}
                          >
                            {dayLabel}
                          </span>
                        ))}
                      </div>

                      {/* Calendar Days Grid */}
                      <div className="grid grid-cols-7 gap-1">
                        {calendarDaysGrid.map((cell) => {
                          const isSelected = cell.dateStr === sessionDate;
                          const isToday = cell.dateStr === todayStr;
                          const hasRecordedSession = halaqahHistory.some(
                            (s) => s.date === cell.dateStr
                          );

                          return (
                            <button
                              key={cell.dateStr}
                              type="button"
                              onClick={() => {
                                setSessionDate(cell.dateStr);
                                setIsDatePickerOpen(false);
                              }}
                              className={`relative h-9 rounded-xl text-xs font-bold transition-all flex flex-col items-center justify-center cursor-pointer active:scale-95 ${
                                isSelected
                                  ? 'bg-gradient-to-br from-[#012d1d] to-[#00452c] text-[#92f7c3] font-extrabold shadow-md ring-2 ring-[#92f7c3]/70'
                                  : isToday
                                  ? 'bg-[#e9fbf2] text-[#00452c] border border-[#00452c]/40 font-extrabold'
                                  : cell.isCurrentMonth
                                  ? 'text-[#141b2b] hover:bg-[#f1f3ff]'
                                  : 'text-gray-300 hover:bg-gray-50'
                              }`}
                            >
                              <span>{cell.dayNum}</span>
                              {hasRecordedSession && (
                                <span
                                  className={`w-1.5 h-1.5 rounded-full mt-0.5 ${
                                    isSelected ? 'bg-[#fed488]' : 'bg-[#00452c]'
                                  }`}
                                  title="Ada riwayat presensi pada tanggal ini"
                                />
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Calendar Footer */}
                    <div className="px-3.5 py-2.5 bg-[#f9f9ff] border-t border-[#1b4332]/10 flex items-center justify-between text-[11px]">
                      <div className="flex items-center gap-1.5 text-[#717973]">
                        <span className="w-2 h-2 rounded-full bg-[#00452c] inline-block" />
                        <span>Sesi tercatat</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setIsDatePickerOpen(false)}
                        className="px-3 py-1 rounded-lg bg-[#012d1d] text-white font-bold text-[11px] hover:bg-[#1b4332] cursor-pointer"
                      >
                        Selesai
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Waktu Pelaksanaan (Premium Time Picker Pop-up / Pop-up Jam) */}
              <div className="relative" ref={timePickerRef}>
                <label className="block font-bold text-[#141b2b] mb-1">
                  Waktu Pelaksanaan
                </label>
                <button
                  type="button"
                  disabled={ustadzStatus === 'izin' || ustadzStatus === 'sakit'}
                  onClick={() => {
                    setIsTimePickerOpen((prev) => !prev);
                    setIsDatePickerOpen(false);
                  }}
                  className={`w-full px-3.5 py-2.5 rounded-xl border text-left transition-all flex items-center justify-between gap-2 cursor-pointer disabled:opacity-50 disabled:bg-gray-100 ${
                    isTimePickerOpen
                      ? 'bg-white border-[#00452c] ring-2 ring-[#00452c]/25 shadow-sm'
                      : 'bg-[#f9f9ff] border-[#1b4332]/15 hover:border-[#00452c]/40 hover:bg-white'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-[#012d1d] to-[#00452c] text-[#fed488] flex items-center justify-center shrink-0 shadow-2xs">
                      <span className="material-symbols-outlined text-[16px]">schedule</span>
                    </div>
                    <div className="min-w-0">
                      <span className="font-bold text-xs text-[#141b2b] block truncate">
                        {ustadzStatus === 'izin' || ustadzStatus === 'sakit' ? '-' : sessionTime}
                      </span>
                    </div>
                  </div>
                  <span
                    className={`material-symbols-outlined text-[18px] text-[#00452c] transition-transform duration-200 ${
                      isTimePickerOpen ? 'rotate-180' : ''
                    }`}
                  >
                    expand_more
                  </span>
                </button>

                {/* Premium Time Picker Pop-up (Pop-up Jam) */}
                {isTimePickerOpen && (
                  <div className="absolute right-0 top-full mt-2 z-50 w-full sm:w-[340px] rounded-3xl bg-white shadow-2xl border border-[#1b4332]/15 overflow-hidden animate-in fade-in zoom-in-95 duration-150">
                    {/* Emerald Clock Display Header */}
                    <div className="p-3.5 bg-gradient-to-br from-[#012d1d] via-[#1b4332] to-[#00452c] text-white relative overflow-hidden">
                      <div className="absolute -right-6 -top-6 w-24 h-24 rounded-full bg-[#fed488]/15 blur-xl pointer-events-none" />
                      <div className="relative z-10 flex items-center justify-between gap-2">
                        <div>
                          <span className="text-[10px] uppercase tracking-wider font-extrabold text-[#92f7c3] block">
                            Pilih Jam Pelaksanaan
                          </span>
                          <div className="flex items-baseline gap-1.5 mt-0.5">
                            <span className="text-xl font-black font-mono tracking-wider text-white">
                              {parsedTimeParts.hour}:{parsedTimeParts.minute}
                            </span>
                            <span className="text-xs font-extrabold text-[#fed488]">WIB</span>
                          </div>
                        </div>
                        <span className="px-2.5 py-1 rounded-xl bg-white/15 text-[#92f7c3] text-[10px] font-bold border border-white/10">
                          {HALAQAH_TIME_PRESETS.find((p) => p.time === sessionTime)?.label ||
                            'Waktu Kustom'}
                        </span>
                      </div>
                    </div>

                    <div className="p-3.5 space-y-3">
                      {/* Dual Selector: Jam (00-23) & Menit (00-55) */}
                      <div className="grid grid-cols-2 gap-2.5">
                        {/* Jam Column */}
                        <div className="p-2 rounded-2xl bg-[#f9f9ff] border border-[#1b4332]/10">
                          <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#717973] block text-center mb-1.5">
                            Jam (00 - 23)
                          </span>
                          <div className="grid grid-cols-4 gap-1 max-h-32 overflow-y-auto pr-0.5">
                            {Array.from({ length: 24 }, (_, h) =>
                              String(h).padStart(2, '0')
                            ).map((hStr) => {
                              const active = parsedTimeParts.hour === hStr;
                              return (
                                <button
                                  key={hStr}
                                  type="button"
                                  onClick={() =>
                                    handleSelectHourMinute(hStr, parsedTimeParts.minute)
                                  }
                                  className={`py-1.5 rounded-lg text-[11px] font-mono font-bold transition-all cursor-pointer ${
                                    active
                                      ? 'bg-[#00452c] text-[#92f7c3] shadow-xs font-extrabold'
                                      : 'bg-white text-[#141b2b] hover:bg-[#e9fbf2] border border-gray-100'
                                  }`}
                                >
                                  {hStr}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        {/* Menit Column */}
                        <div className="p-2 rounded-2xl bg-[#f9f9ff] border border-[#1b4332]/10">
                          <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#717973] block text-center mb-1.5">
                            Menit (00 - 55)
                          </span>
                          <div className="grid grid-cols-3 gap-1 max-h-32 overflow-y-auto pr-0.5">
                            {[
                              '00',
                              '05',
                              '10',
                              '15',
                              '20',
                              '25',
                              '30',
                              '35',
                              '40',
                              '45',
                              '50',
                              '55'
                            ].map((mStr) => {
                              const active = parsedTimeParts.minute === mStr;
                              return (
                                <button
                                  key={mStr}
                                  type="button"
                                  onClick={() =>
                                    handleSelectHourMinute(parsedTimeParts.hour, mStr)
                                  }
                                  className={`py-1.5 rounded-lg text-[11px] font-mono font-bold transition-all cursor-pointer ${
                                    active
                                      ? 'bg-[#00452c] text-[#fed488] shadow-xs font-extrabold'
                                      : 'bg-white text-[#141b2b] hover:bg-[#e9fbf2] border border-gray-100'
                                  }`}
                                >
                                  :{mStr}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      </div>

                      {/* Quick Islamic / Halaqah Time Presets */}
                      <div>
                        <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#717973] block mb-1.5">
                          Pilihan Cepat Waktu Halaqah:
                        </span>
                        <div className="grid grid-cols-2 gap-1.5">
                          {HALAQAH_TIME_PRESETS.map((preset) => {
                            const isSelected = sessionTime === preset.time;
                            return (
                              <button
                                key={preset.time}
                                type="button"
                                onClick={() => {
                                  setSessionTime(preset.time);
                                  setIsTimePickerOpen(false);
                                }}
                                className={`px-2.5 py-1.5 rounded-xl border text-left transition-all flex items-center gap-2 cursor-pointer active:scale-95 ${
                                  isSelected
                                    ? 'bg-[#e9fbf2] border-[#00452c] text-[#00452c] font-extrabold shadow-2xs'
                                    : 'bg-[#f9f9ff] border-gray-200/80 text-[#141b2b] hover:bg-white hover:border-[#00452c]/40'
                                }`}
                              >
                                <span className="material-symbols-outlined text-[15px] text-[#00452c] shrink-0">
                                  {preset.icon}
                                </span>
                                <div className="min-w-0">
                                  <span className="text-[11px] font-extrabold block leading-tight">
                                    {preset.time}
                                  </span>
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>

                    {/* Time Picker Footer */}
                    <div className="px-3.5 py-2.5 bg-[#f9f9ff] border-t border-[#1b4332]/10 flex items-center justify-between">
                      <span className="text-[11px] font-bold text-[#00452c]">
                        Terpilih: {sessionTime}
                      </span>
                      <button
                        type="button"
                        onClick={() => setIsTimePickerOpen(false)}
                        className="px-3.5 py-1.5 rounded-xl bg-gradient-to-r from-[#012d1d] to-[#00452c] text-white font-bold text-[11px] hover:brightness-110 cursor-pointer shadow-2xs"
                      >
                        Terapkan Waktu
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Section: Presensi Mandiri Ustadz Pembimbing */}
          <div className="p-4 rounded-3xl bg-white shadow-sm border border-[#1b4332]/10 space-y-3.5">
            <div className="flex items-center justify-between pb-2 border-b border-[#f1f3ff]">
              <div className="flex items-center gap-2">
                <span className="material-symbols-outlined text-[18px] text-[#785a1a]">shield_person</span>
                <h3 className="font-bold text-sm text-[#141b2b]">2. Presensi {ustadzRoleLabel} Pembimbing ({ustadzDisplayName})</h3>
              </div>
              <span className="px-2 py-0.5 rounded-full bg-[#fed488]/30 text-[#785a1a] text-[10px] font-bold">
                Wajib Terisi
              </span>
            </div>

            <div className="p-3.5 rounded-2xl bg-[#f9f9ff] border border-[#1b4332]/10 space-y-3">
              <div className="flex items-center gap-3">
                <PremiumInitialAvatar
                  name={ustadzDisplayName}
                  role={activeUser.role}
                  className="w-11 h-11 rounded-full ring-2 ring-[#c1ecd4]"
                />
                <div className="min-w-0">
                  <span className="font-bold text-sm text-[#141b2b] block truncate">
                    {ustadzDisplayName}
                  </span>
                  <span className="text-xs text-[#717973] block truncate">
                    {ustadzRoleLabel} Pembimbing Resmi • {targetHalaqah}
                  </span>
                </div>
              </div>

              {/* Status Radio Buttons for Ustadz/ah */}
              <div>
                <label className="block text-xs font-bold text-[#141b2b] mb-1.5">
                  Status Kehadiran {ustadzRoleLabel} Pembimbing:
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {[
                    { val: 'hadir' as const, label: '✓ Hadir Mengampu', color: 'bg-[#e9fbf2] text-[#00452c] border-[#92f7c3]' },
                    { val: 'izin' as const, label: '✉ Izin Dinas', color: 'bg-blue-50 text-blue-900 border-blue-200' },
                    { val: 'sakit' as const, label: '🏥 Sakit', color: 'bg-amber-50 text-amber-900 border-amber-200' },
                    { val: 'pengganti' as const, label: '👤 Ustadz/ah Pengganti', color: 'bg-purple-50 text-purple-900 border-purple-200' }
                  ].map((opt) => (
                    <button
                      key={opt.val}
                      type="button"
                      onClick={() => setUstadzStatus(opt.val)}
                      className={`py-2 px-2.5 rounded-xl text-xs font-bold border transition-all text-center cursor-pointer ${
                        ustadzStatus === opt.val
                          ? `${opt.color} ring-2 ring-[#00452c]/30 shadow-xs font-extrabold`
                          : 'bg-white text-[#414844] border-gray-200 hover:bg-gray-50'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Topic / Materi Halaqah */}
              <div>
                <label className="block text-xs font-bold text-[#141b2b] mb-1">
                  Materi / Topik Pengampuan yang Disampaikan:
                </label>
                <input
                  type="text"
                  value={ustadzStatus === 'izin' || ustadzStatus === 'sakit' ? '-' : ustadzNotes}
                  onChange={(e) => setUstadzNotes(e.target.value)}
                  placeholder="Contoh: Makharijul huruf Surah Al-Mulk ayat 1-10 & Adab Shalat Berjamaah"
                  disabled={ustadzStatus === 'izin' || ustadzStatus === 'sakit'}
                  className="w-full px-3.5 py-2 rounded-xl bg-white border border-[#1b4332]/15 text-xs text-[#141b2b] focus:outline-none focus:ring-2 focus:ring-[#00452c]/30 font-medium disabled:opacity-50 disabled:bg-gray-100"
                />
              </div>

              {/* Tambahan Fields jika Ustadz/ah Pengganti */}
              {ustadzStatus === 'pengganti' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-[#f1f3ff]">
                  <div>
                    <label className="block text-xs font-bold text-[#141b2b] mb-1">Nama Pengganti:</label>
                    <input
                      type="text"
                      value={penggantiName}
                      onChange={(e) => setPenggantiName(e.target.value)}
                      placeholder="Nama ustadz/ah pengganti..."
                      className="w-full px-3.5 py-2 rounded-xl bg-white border border-[#1b4332]/15 text-xs text-[#141b2b] focus:outline-none focus:ring-2 focus:ring-[#00452c]/30 font-medium"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-[#141b2b] mb-1">Keterangan:</label>
                    <input
                      type="text"
                      value={penggantiKeterangan}
                      onChange={(e) => setPenggantiKeterangan(e.target.value)}
                      placeholder="Alasan penggantian..."
                      className="w-full px-3.5 py-2 rounded-xl bg-white border border-[#1b4332]/15 text-xs text-[#141b2b] focus:outline-none focus:ring-2 focus:ring-[#00452c]/30 font-medium"
                    />
                  </div>
                </div>
              )}

              <div className="flex items-center gap-2 pt-1 text-[11px] text-[#00452c]">
                <input
                  type="checkbox"
                  id="confirmUstadz"
                  checked={ustadzConfirmed}
                  onChange={(e) => setUstadzConfirmed(e.target.checked)}
                  className="rounded text-[#00452c] focus:ring-[#00452c] h-4 w-4 cursor-pointer"
                />
                <label htmlFor="confirmUstadz" className="cursor-pointer font-semibold">
                  Saya menyatakan dengan sebenar-benarnya data presensi halaqah ini siap disinkronkan ke Dept HX.
                </label>
              </div>
            </div>
          </div>

          {/* Section: Presensi Anggota Karyawan */}
          {ustadzStatus !== 'izin' && ustadzStatus !== 'sakit' && (
            <div className="p-4 rounded-3xl bg-white shadow-sm border border-[#1b4332]/10 space-y-3.5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-[#f1f3ff]">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="material-symbols-outlined text-[18px] text-[#00452c]">groups</span>
                    <h3 className="font-bold text-sm text-[#141b2b]">
                      3. Presensi Anggota Halaqah ({halaqahMembers.length} Karyawan)
                    </h3>
                  </div>
                </div>

                {/* Quick Actions & Live Stats */}
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="px-2.5 py-1 rounded-full bg-[#c1ecd4] text-[#002114] text-xs font-extrabold">
                    {currentStats.hadir}/{currentStats.total} Hadir ({currentStats.rate}%)
                  </span>
                  <button
                    type="button"
                    onClick={() => handleMarkAll('hadir')}
                    className="px-2.5 py-1 rounded-xl bg-[#e9fbf2] hover:bg-[#d5f7e6] text-[#00452c] text-xs font-bold border border-[#92f7c3] cursor-pointer transition-colors"
                  >
                    ✓ Hadir Semua
                  </button>
                </div>
              </div>

              {/* Member List */}
              {halaqahMembers.length === 0 ? (
                <div className="text-center py-8 text-xs text-[#717973] bg-[#f9f9ff] rounded-2xl border border-dashed border-[#1b4332]/15">
                  <span className="material-symbols-outlined text-3xl text-gray-400 mb-1">person_search</span>
                  <p className="font-semibold">Belum ada karyawan yang terdaftar di {targetHalaqah}</p>
                  <p className="text-[11px] text-gray-500 mt-0.5">Anggota dapat ditambahkan melalui menu Manajemen Halaqah Dept HX.</p>
                </div>
              ) : (
                <div className="space-y-2.5 max-h-[420px] overflow-y-auto pr-1">
                  {halaqahMembers.map((member, idx) => {
                    const record = memberRecords[member.id] || {
                      status: 'hadir',
                      arrivalCategory: 'tepat_waktu',
                      notes: ''
                    };
                    return (
                      <div
                        key={member.id}
                        className={`p-3 rounded-2xl border transition-all flex flex-col gap-2.5 ${
                          record.status === 'hadir'
                            ? 'bg-[#f9fbf9] border-[#92f7c3]/60'
                            : record.status === 'alpa'
                            ? 'bg-rose-50/40 border-rose-200'
                            : 'bg-[#f9f9ff] border-gray-200'
                        }`}
                      >
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                          {/* Member Info */}
                          <div className="flex items-center gap-3 min-w-0">
                            <span className="text-xs font-mono font-bold text-[#717973] w-5 text-center">
                              {idx + 1}.
                            </span>
                            <PremiumInitialAvatar
                              name={member.name}
                              className="w-10 h-10 rounded-full shrink-0 ring-1 ring-gray-200"
                            />
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="font-bold text-xs sm:text-sm text-[#141b2b] truncate block">
                                  {member.name}
                                </span>
                              </div>
                              <span className="text-[11px] text-[#717973] block truncate">
                                Streak: {member.streakDays} hari
                              </span>
                            </div>
                          </div>

                          {/* Status Buttons & Notes */}
                          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 shrink-0 w-full sm:w-auto">
                            <div className="grid grid-cols-4 sm:flex items-center gap-1 bg-white p-1 rounded-xl border border-gray-200 shadow-2xs">
                              {(
                                [
                                  { key: 'hadir' as const, label: 'Hadir', activeCls: 'bg-[#00452c] text-white shadow-xs' },
                                  { key: 'izin' as const, label: 'Izin', activeCls: 'bg-blue-600 text-white shadow-xs' },
                                  { key: 'sakit' as const, label: 'Sakit', activeCls: 'bg-amber-600 text-white shadow-xs' },
                                  { key: 'alpa' as const, label: 'Alpa', activeCls: 'bg-rose-600 text-white shadow-xs' }
                                ] as const
                              ).map((btn) => (
                                <button
                                  key={btn.key}
                                  type="button"
                                  onClick={() => handleMemberStatusChange(member.id, btn.key)}
                                  className={`py-2 px-2.5 sm:py-1 rounded-lg text-xs font-bold transition-all cursor-pointer min-h-[38px] sm:min-h-[32px] flex items-center justify-center active:scale-95 ${
                                    record.status === btn.key
                                      ? btn.activeCls
                                      : 'text-[#414844] hover:bg-gray-100'
                                  }`}
                                  title={btn.label}
                                >
                                  {btn.label}
                                </button>
                              ))}
                            </div>

                            {/* Optional Member Note */}
                            <input
                              type="text"
                              value={record.notes}
                              onChange={(e) => handleMemberNoteChange(member.id, e.target.value)}
                              placeholder="Catatan izin/alpa..."
                              className="px-3 py-2 sm:py-1 text-xs rounded-xl bg-white border border-gray-200 focus:outline-none focus:ring-1 focus:ring-[#00452c] w-full sm:w-36 min-h-[38px] sm:min-h-[32px]"
                            />
                          </div>
                        </div>

                        {/* Kategori Waktu Kedatangan Peserta (Tampil jika status = Hadir) */}
                        {record.status === 'hadir' && (
                          <div className="pt-2 border-t border-[#92f7c3]/40 flex flex-col sm:flex-row sm:items-center justify-between gap-1.5">
                            <span className="text-[11px] font-semibold text-[#414844] flex items-center gap-1">
                              <span className="material-symbols-outlined text-[14px] text-[#00452c]">schedule</span>
                              Kategori Kedatangan:
                            </span>
                            <div className="grid grid-cols-3 gap-1.5 w-full sm:w-auto">
                              {ARRIVAL_CATEGORY_OPTIONS.map((cat) => {
                                const isSelected = (record.arrivalCategory || 'tepat_waktu') === cat.val;
                                return (
                                  <button
                                    key={cat.val}
                                    type="button"
                                    onClick={() => handleMemberArrivalCategoryChange(member.id, cat.val)}
                                    className={`py-1.5 px-2.5 rounded-lg text-[11px] font-bold border transition-all cursor-pointer text-center active:scale-95 ${
                                      isSelected
                                        ? cat.activeCls
                                        : 'bg-white text-[#414844] border-gray-200 hover:bg-gray-50'
                                    }`}
                                  >
                                    {cat.label}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Submit Action Tray */}
          <div className="p-4 rounded-3xl bg-white shadow-sm border border-[#1b4332]/10 flex flex-col sm:flex-row items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs text-[#414844]">
              <span className="material-symbols-outlined text-[20px] text-[#00452c]">sync</span>
              <span>
                Data presensi akan langsung dikirim dan disinkronkan ke <strong>Departemen HX (Human Experience)</strong> secara otomatis.
              </span>
            </div>

            <button
              type="submit"
              disabled={!ustadzConfirmed}
              className="w-full sm:w-auto px-6 py-3 rounded-2xl bg-gradient-to-r from-[#012d1d] to-[#1b4332] text-white font-extrabold text-xs sm:text-sm shadow-md hover:brightness-110 active:scale-95 transition-all cursor-pointer flex items-center justify-center gap-2 disabled:opacity-50"
            >
              <span className="material-symbols-outlined text-[18px] text-[#92f7c3]">{editingSessionId ? 'save' : 'send'}</span>
              <span>{editingSessionId ? 'Simpan Perubahan' : 'Simpan Presensi'}</span>
            </button>
          </div>
        </form>
      )}

      {/* SUB-TAB 2: RIWAYAT SESI PRESENSI */}
      {activeSubTab === 'history' && (
        <div className="space-y-3.5">
          {/* Search bar & quick filter */}
          <div className="flex items-center justify-between gap-2 p-3 rounded-2xl bg-white shadow-sm border border-[#1b4332]/10 flex-wrap">
            <div className="relative flex-1 min-w-[200px]">
              <span className="material-symbols-outlined absolute left-3 top-2.5 text-[18px] text-[#717973]">
                search
              </span>
              <input
                type="text"
                value={historySearch}
                onChange={(e) => setHistorySearch(e.target.value)}
                placeholder="Cari sesi presensi, tanggal, topik materi..."
                className="w-full pl-9 pr-3 py-2 rounded-xl bg-[#f9f9ff] border border-[#1b4332]/15 text-xs text-[#141b2b] placeholder-[#717973]/70 focus:outline-none focus:ring-2 focus:ring-[#00452c]/30"
              />
            </div>
            <span className="text-xs font-bold text-[#00452c] px-3 py-1.5 rounded-xl bg-[#e9fbf2] border border-[#92f7c3]/60">
              {halaqahHistory.length} Sesi Tercatat
            </span>
          </div>

          {/* Session Cards */}
          {halaqahHistory.length === 0 ? (
            <div className="text-center py-12 bg-white rounded-3xl border border-[#1b4332]/10 p-6 space-y-2">
              <span className="material-symbols-outlined text-4xl text-[#717973]">event_busy</span>
              <h4 className="font-bold text-sm text-[#141b2b]">Belum ada riwayat sesi presensi</h4>
              <p className="text-xs text-[#717973] max-w-sm mx-auto">
                Sesi presensi yang diisi oleh Ustadz/ah akan tersimpan di sini dan langsung sinkron ke akun Dept HX.
              </p>
              <button
                type="button"
                onClick={() => setActiveSubTab('create')}
                className="mt-2 px-4 py-2 rounded-xl bg-[#012d1d] text-white text-xs font-bold shadow-xs cursor-pointer"
              >
                + Mulai Input Presensi Sekarang
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              {halaqahHistory.map((session) => (
                <div
                  key={session.id}
                  onClick={() => setSelectedHistorySession(session)}
                  className="p-4 rounded-3xl bg-white shadow-sm border border-[#1b4332]/10 hover:border-[#012d1d]/30 hover:shadow-md transition-all space-y-3 cursor-pointer"
                >
                  {/* Header Row */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2.5 border-b border-[#f1f3ff]">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="px-2 py-0.5 rounded-full bg-[#c1ecd4] text-[#002114] text-[10px] font-extrabold uppercase">
                          {session.halaqahName}
                        </span>
                        <span className="text-xs text-[#717973] font-medium">
                          📅 {formatDateDDMMYYYY(session.date)} • ⏰ {session.timeStr}
                        </span>
                        <span className="inline-flex items-center gap-1 text-[10px] font-bold text-[#00452c] bg-[#e9fbf2] px-2 py-0.5 rounded-full border border-[#92f7c3]/50">
                          <span className="w-1.5 h-1.5 rounded-full bg-[#00452c]" />
                          Tersinkron HX
                        </span>
                      </div>
                      <h4 className="font-bold text-sm sm:text-base text-[#141b2b] mt-1">
                        {session.sessionTitle}
                      </h4>
                      <p className="text-xs text-[#717973]">
                        📍 {session.location}
                      </p>
                    </div>

                    <div className="flex items-center justify-end gap-2 shrink-0 w-full sm:w-auto ml-auto" onClick={(e) => e.stopPropagation()}>
                      <div className="text-left">
                        <span className="text-base font-extrabold text-[#00452c] block text-left">
                          {session.presentCount}/{session.totalMembers} Hadir
                        </span>
                        <span className="text-[11px] font-bold text-[#717973] block text-left">
                          Tingkat: {session.attendanceRate}%
                        </span>
                      </div>
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleEditSession(session)}
                          className="p-2 rounded-xl bg-amber-50 text-amber-700 hover:bg-amber-100 font-bold text-xs cursor-pointer transition-colors"
                          title="Edit Sesi Ini"
                        >
                          <span className="material-symbols-outlined text-[18px]">edit</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setSessionToDelete(session)}
                          className="p-2 rounded-xl bg-rose-50 text-rose-700 hover:bg-rose-100 font-bold text-xs cursor-pointer transition-colors"
                          title="Hapus Sesi Ini"
                        >
                          <span className="material-symbols-outlined text-[18px]">delete</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setSelectedHistorySession(session)}
                          className="p-2 rounded-xl bg-[#f1f3ff] hover:bg-[#e4e7fa] text-[#00452c] font-bold text-xs cursor-pointer transition-colors"
                          title="Lihat Daftar Hadir Lengkap"
                        >
                          <span className="material-symbols-outlined text-[18px]">visibility</span>
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Ustadz Attendance Subcard */}
                  <div className="p-3 rounded-2xl bg-[#f9f9ff] border border-[#1b4332]/5 flex items-start gap-3">
                    <PremiumInitialAvatar
                      name={session.ustadzName}
                      role="admin"
                      className="w-9 h-9 rounded-full shrink-0 ring-1 ring-emerald-300"
                    />
                    <div className="min-w-0 flex-1 text-xs">
                      <div className="flex items-center gap-2 flex-wrap">
                        <strong className="text-[#141b2b]">{formatSupervisorDisplayName(session.ustadzName)}</strong>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase ${
                            session.ustadzStatus === 'hadir'
                              ? 'bg-[#c1ecd4] text-[#002114]'
                              : session.ustadzStatus === 'izin'
                              ? 'bg-blue-100 text-blue-900'
                              : 'bg-amber-100 text-amber-900'
                          }`}
                        >
                          {getUstadzTitle(session.ustadzName)} {session.ustadzStatus}
                        </span>
                      </div>
                      {session.ustadzNotes && (
                        <p className="text-[#414844] text-[11px] mt-1 line-clamp-2">
                          📖 <strong>Materi:</strong> {session.ustadzNotes}
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Modal Detail Lembar Presensi Lengkap */}
      {selectedHistorySession && (
        <div className="fixed inset-0 z-[60] bg-[#0c1322]/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto animate-in fade-in duration-150">
          <div className="bg-white rounded-3xl max-w-xl w-full p-5 shadow-2xl text-[#141b2b] space-y-4 my-auto relative border border-[#c1ecd4]">
            {/* Modal Header */}
            <div className="flex items-center justify-between pb-3 border-b border-[#f1f3ff]">
              <div>
                <span className="px-2.5 py-0.5 rounded-full bg-[#c1ecd4] text-[#002114] text-[10px] font-extrabold uppercase">
                  Lembar Presensi • {selectedHistorySession.halaqahName}
                </span>
                <h3 className="font-extrabold text-base text-[#141b2b] mt-1">
                  {selectedHistorySession.sessionTitle}
                </h3>
                <p className="text-xs text-[#717973]">
                  📅 {selectedHistorySession.date} • ⏰ {selectedHistorySession.timeStr} • 📍 {selectedHistorySession.location}
                </p>
              </div>

              <button
                type="button"
                onClick={() => setSelectedHistorySession(null)}
                className="w-8 h-8 rounded-full bg-[#f1f3ff] hover:bg-[#e4e7fa] flex items-center justify-center text-[#414844] cursor-pointer transition-colors"
              >
                <span className="material-symbols-outlined text-[18px]">close</span>
              </button>
            </div>

            {/* Ustadz Info */}
            <div className="p-3 rounded-2xl bg-[#e9fbf2] border border-[#92f7c3]/60 flex items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2.5">
                <PremiumInitialAvatar
                  name={selectedHistorySession.ustadzName}
                  role="admin"
                  className="w-10 h-10 rounded-full ring-2 ring-white"
                />
                <div>
                  <span className="text-[10px] text-[#717973] uppercase font-bold block">{getUstadzTitle(selectedHistorySession.ustadzName)} Pembimbing:</span>
                  <strong className="text-sm text-[#00452c]">{formatSupervisorDisplayName(selectedHistorySession.ustadzName)}</strong>
                  <span className="text-[11px] text-[#414844] block">
                    {selectedHistorySession.ustadzNotes || 'Mengampu halaqah'}
                  </span>
                </div>
              </div>
              <span
                className={`px-2.5 py-1 rounded-full text-xs font-extrabold uppercase ${
                  selectedHistorySession.ustadzStatus === 'hadir'
                    ? 'bg-[#00452c] text-[#92f7c3]'
                    : 'bg-amber-200 text-amber-900'
                }`}
              >
                {selectedHistorySession.ustadzStatus}
              </span>
            </div>

            {/* Members Roster Table */}
            <div>
              <div className="flex items-center justify-between pb-2">
                <h4 className="font-bold text-xs text-[#141b2b]">
                  Daftar Kehadiran Anggota ({selectedHistorySession.members.length} Karyawan)
                </h4>
                <span className="text-xs font-bold text-[#00452c]">
                  {selectedHistorySession.presentCount}/{selectedHistorySession.totalMembers} Hadir ({selectedHistorySession.attendanceRate}%)
                </span>
              </div>

              <div className="space-y-1.5 max-h-60 overflow-y-auto pr-1">
                {selectedHistorySession.members.map((m, idx) => (
                  <div
                    key={m.userId || idx}
                    className="p-2.5 rounded-xl bg-[#f9f9ff] border border-gray-100 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="font-mono text-[#717973] text-[11px] w-4 text-center">
                        {idx + 1}.
                      </span>
                      <PremiumInitialAvatar
                        name={m.userName}
                        className="w-7 h-7 rounded-full shrink-0"
                      />
                      <div className="min-w-0">
                        <span className="font-bold text-[#141b2b] block truncate">{m.userName}</span>
                        {m.notes && <span className="text-[10px] text-[#717973] block truncate">{m.notes}</span>}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 flex-wrap justify-end shrink-0">
                      {m.status === 'hadir' && (
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                            m.arrivalCategory === 'pertengahan'
                              ? 'bg-amber-50 text-amber-800 border-amber-200'
                              : m.arrivalCategory === 'akhir_waktu'
                              ? 'bg-orange-50 text-orange-800 border-orange-200'
                              : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                          }`}
                        >
                          {formatArrivalCategoryLabel(m.arrivalCategory)}
                        </span>
                      )}
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase ${
                          m.status === 'hadir'
                            ? 'bg-[#c1ecd4] text-[#002114]'
                            : m.status === 'izin'
                            ? 'bg-blue-100 text-blue-900'
                            : m.status === 'sakit'
                            ? 'bg-amber-100 text-amber-900'
                            : 'bg-rose-100 text-rose-900'
                        }`}
                      >
                        {m.status}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Modal Actions */}
            <div className="pt-2 border-t border-[#f1f3ff] flex items-center justify-between">
              <span className="text-[11px] text-[#00452c] font-semibold flex items-center gap-1">
                <span className="material-symbols-outlined text-[16px]">check_circle</span>
                Tersinkronisasi dengan Konsol Dept HX
              </span>
              <button
                type="button"
                onClick={() => setSelectedHistorySession(null)}
                className="py-2 px-4 rounded-xl bg-[#012d1d] hover:bg-[#1b4332] text-white text-xs font-bold transition-all cursor-pointer"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Modal Konfirmasi Hapus Sesi Presensi */}
      {sessionToDelete && (
        <div className="fixed inset-0 z-[70] bg-[#0c1322]/70 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-200">
          <div className="bg-white rounded-3xl max-w-sm w-full p-6 shadow-2xl space-y-4 border border-rose-100 animate-in zoom-in-95 duration-200">
            <div className="flex flex-col items-center text-center space-y-3">
              <div className="w-14 h-14 rounded-2xl bg-rose-100 text-rose-600 flex items-center justify-center">
                <span className="material-symbols-outlined text-3xl">delete_forever</span>
              </div>
              <div>
                <h3 className="text-lg font-extrabold text-[#141b2b]">Hapus Sesi Presensi?</h3>
                <p className="text-xs text-[#717973] mt-1 leading-relaxed">
                  Apakah Anda yakin ingin menghapus riwayat sesi <strong>&ldquo;{sessionToDelete.sessionTitle}&rdquo;</strong>? Data yang dihapus tidak dapat dipulihkan dan poin presensi XP dari setiap anggota pada sesi ini akan ikut dikurangi.
                </p>
              </div>
            </div>

            <div className="p-3.5 rounded-2xl bg-[#f9f9ff] border border-gray-100 text-xs space-y-1">
              <div className="flex justify-between">
                <span className="text-[#717973]">Tanggal:</span>
                <span className="font-bold text-[#141b2b]">{sessionToDelete.date}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#717973]">Halaqah:</span>
                <span className="font-bold text-[#141b2b]">{sessionToDelete.halaqahName}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#717973]">Poin Anggota Dikurangi:</span>
                <span className="font-bold text-rose-600">
                  {sessionToDelete.members?.filter(
                    (m) =>
                      (typeof m.xpAwarded === 'number'
                        ? m.xpAwarded
                        : calculateAttendanceXp(m.status, m.arrivalCategory)) > 0
                  ).length || 0}{' '}
                  Anggota (Total -
                  {sessionToDelete.members?.reduce(
                    (sum, m) =>
                      sum +
                      (typeof m.xpAwarded === 'number'
                        ? m.xpAwarded
                        : calculateAttendanceXp(m.status, m.arrivalCategory)),
                    0
                  ) || 0}{' '}
                  XP)
                </span>
              </div>
            </div>

            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => setSessionToDelete(null)}
                className="flex-1 py-3 rounded-2xl bg-[#f1f3ff] hover:bg-[#e4e7ff] text-[#414844] text-xs font-bold transition-all cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => {
                  if (onDeleteSession) onDeleteSession(sessionToDelete.id);
                  if (selectedHistorySession?.id === sessionToDelete.id) {
                    setSelectedHistorySession(null);
                  }
                  setSessionToDelete(null);
                }}
                className="flex-1 py-3 rounded-2xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold shadow-md transition-all active:scale-95 cursor-pointer"
              >
                Ya, Hapus Sesi
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
