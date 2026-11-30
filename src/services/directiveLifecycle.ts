import { IbadahDirective, ActiveUser } from '../types';

const DAY_MS = 24 * 60 * 60 * 1000;

function stripSupervisorHonorific(name?: string | null): string {
  return String(name || '')
    .replace(/^(ustadzah|ustadz|ustzh\.?|ust\.?)\s+/i, '')
    .trim()
    .toLowerCase();
}

/**
 * Resolves the specific halaqah that an Ustadz/ah directive belongs to.
 * Additional tasks from an Ustadz/ah never apply globally to all halaqahs;
 * if an older directive had 'Semua Halaqah' or empty targetHalaqah, we infer
 * its owner halaqah from createdBy or submissions.
 */
export function resolveDirectiveHalaqah(
  directive?: Partial<IbadahDirective> | null,
  registeredUsers?: ActiveUser[]
): string {
  if (!directive) return '';

  const rawTarget = String((directive as any).targetHalaqah || '').trim();
  if (
    rawTarget &&
    rawTarget.toLowerCase() !== 'semua halaqah' &&
    rawTarget.toLowerCase() !== 'semua'
  ) {
    return rawTarget;
  }

  // Fallback 1: infer from createdBy Ustadz/ah name
  const creatorClean = stripSupervisorHonorific((directive as any).createdBy);
  if (creatorClean && registeredUsers && registeredUsers.length > 0) {
    const matchedAdmin = registeredUsers.find(
      (u) =>
        u.role === 'admin' &&
        u.halaqah &&
        (stripSupervisorHonorific(u.name) === creatorClean ||
          stripSupervisorHonorific(u.supervisor) === creatorClean)
    );
    if (matchedAdmin?.halaqah) {
      return matchedAdmin.halaqah.trim();
    }

    const matchedMemberBySupervisor = registeredUsers.find(
      (u) =>
        u.halaqah &&
        u.supervisor &&
        stripSupervisorHonorific(u.supervisor) === creatorClean
    );
    if (matchedMemberBySupervisor?.halaqah) {
      return matchedMemberBySupervisor.halaqah.trim();
    }
  }

  // Fallback 2: infer from submissions halaqah
  const subs = (directive as any).submissions;
  if (Array.isArray(subs) && subs.length > 0) {
    const subWithHalaqah = subs.find(
      (s: any) =>
        s?.halaqah &&
        String(s.halaqah).trim().toLowerCase() !== 'semua halaqah' &&
        String(s.halaqah).trim().toLowerCase() !== 'semua'
    );
    if (subWithHalaqah?.halaqah) {
      return String(subWithHalaqah.halaqah).trim();
    }
  }

  return '';
}

/**
 * Strictly checks whether an Ustadz/ah additional task (IbadahDirective)
 * belongs to the specified halaqah.
 */
export function doesDirectiveBelongToHalaqah(
  directive?: Partial<IbadahDirective> | null,
  halaqahName?: string | null,
  registeredUsers?: ActiveUser[]
): boolean {
  const cleanUserHalaqah = String(halaqahName || '').trim().toLowerCase();
  if (!cleanUserHalaqah) return false;
  const resolved = resolveDirectiveHalaqah(directive, registeredUsers)
    .trim()
    .toLowerCase();
  if (!resolved) return false;
  return resolved === cleanUserHalaqah;
}

export function getDirectiveValidityDays(directive: Pick<IbadahDirective, 'type' | 'validityDays'>): number {
  if (typeof directive.validityDays === 'number' && directive.validityDays > 0) {
    return directive.validityDays;
  }
  return directive.type === 'yaumiyah' ? 1 : 7;
}

export function getDirectiveDurationMs(directive: Pick<IbadahDirective, 'type' | 'validityDays'>): number {
  return getDirectiveValidityDays(directive) * DAY_MS;
}

export function getDirectiveExpiresAtMs(
  directive: Pick<IbadahDirective, 'type' | 'validityDays' | 'expiresAt' | 'createdAt'>
): number | null {
  if (directive.expiresAt) {
    const parsed = Date.parse(directive.expiresAt);
    if (!Number.isNaN(parsed)) return parsed;
  }
  if (directive.createdAt) {
    const createdMs = Date.parse(directive.createdAt);
    if (!Number.isNaN(createdMs)) {
      return createdMs + getDirectiveDurationMs(directive);
    }
  }
  return null;
}

export function isDirectiveExpired(
  directive: Pick<IbadahDirective, 'type' | 'validityDays' | 'expiresAt' | 'createdAt'>,
  nowMs: number = Date.now()
): boolean {
  const expMs = getDirectiveExpiresAtMs(directive);
  if (expMs === null) return false;
  return nowMs >= expMs;
}

export function isDirectiveCurrentlyActive(
  directive: Pick<IbadahDirective, 'status' | 'isRecurring' | 'type' | 'validityDays' | 'expiresAt' | 'createdAt'>,
  nowMs: number = Date.now()
): boolean {
  if (directive.status !== 'Aktif') return false;
  // Non-recurring directives automatically become inactive once 1 day (yaumiyah) or 7 days (usbu'iyah) elapses
  if (directive.isRecurring !== true && isDirectiveExpired(directive, nowMs)) {
    return false;
  }
  return true;
}

export function formatDirectiveRemainingTime(
  directive: Pick<IbadahDirective, 'status' | 'isRecurring' | 'type' | 'validityDays' | 'expiresAt' | 'createdAt'>,
  nowMs: number = Date.now()
): string {
  if (directive.status !== 'Aktif') {
    return 'Nonaktif';
  }
  const expMs = getDirectiveExpiresAtMs(directive);
  if (expMs === null) {
    return directive.type === 'yaumiyah' ? 'Berlaku 1 Hari' : 'Berlaku 1 Pekan';
  }
  const diffMs = expMs - nowMs;
  if (diffMs <= 0) {
    return directive.isRecurring === true ? 'Memperbarui Periode...' : 'Nonaktif Otomatis';
  }
  const totalMinutes = Math.ceil(diffMs / (60 * 1000));
  if (totalMinutes < 60) {
    return `Sisa ${totalMinutes} mnt`;
  }
  const totalHours = Math.ceil(diffMs / (60 * 60 * 1000));
  if (totalHours < 24) {
    return `Sisa ${totalHours} jam`;
  }
  const totalDays = Math.ceil(diffMs / DAY_MS);
  return `Sisa ${totalDays} hari`;
}
