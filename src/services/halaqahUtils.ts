import { ActiveUser } from '../types';

export const USER_HALAQAH_OVERRIDES_KEY = 'noorworship_user_halaqah_overrides_prod_v1';
export const DELETED_STUDENT_IDS_KEY = 'noorworship_deleted_student_ids_prod_v1';
export const UNIFIED_HALAQAHS_KEY = 'noorworship_unified_halaqahs_prod_v1';

const PLACEHOLDER_HALAQAH_NAMES = new Set([
  '',
  'tanpa halaqah',
  'belum ada halaqah',
  'dept hx pusat',
  'halaqah peserta',
  '-'
]);

const PLACEHOLDER_HALAQAH_CODES = new Set([
  '',
  '-',
  'HX-001',
  'HL-1001',
  'HX-HQ-01'
]);

export function normalizeHalaqahName(name?: string | null): string {
  return (name || '').trim().replace(/\s+/g, ' ').toLowerCase();
}

export function normalizeHalaqahLoose(name?: string | null): string {
  return (name || '')
    .trim()
    .toLowerCase()
    .replace(/[-_.,/\\]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeSupervisorKey(name?: string | null): string {
  const clean = (name || '').trim().replace(/\s+/g, ' ').toLowerCase();
  if (!clean) return '';
  return clean.replace(/^(ustadz\/ah|ustadzah|ustadz|ustz\.?|ust\.?)\s+/i, '').trim();
}

export function isPlaceholderHalaqahName(name?: string | null): boolean {
  return PLACEHOLDER_HALAQAH_NAMES.has(normalizeHalaqahName(name));
}

export function isPlaceholderHalaqahCode(code?: string | null): boolean {
  return PLACEHOLDER_HALAQAH_CODES.has((code || '').trim().toUpperCase());
}

export function readUserHalaqahOverrides(): Record<string, string> {
  try {
    const saved = localStorage.getItem(USER_HALAQAH_OVERRIDES_KEY);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (parsed && typeof parsed === 'object') return parsed;
    }
  } catch {}
  return {};
}

export function readDeletedStudentIds(): Set<string> {
  try {
    const saved = localStorage.getItem(DELETED_STUDENT_IDS_KEY);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) return new Set(parsed.map((x) => String(x)));
    }
  } catch {}
  return new Set();
}

export interface UnifiedHalaqahPreset {
  id?: string;
  name: string;
  code?: string;
  supervisor?: string;
}

export function readUnifiedHalaqahs(): UnifiedHalaqahPreset[] {
  try {
    const saved = localStorage.getItem(UNIFIED_HALAQAHS_KEY);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {}
  return [];
}

export function resolveEffectiveActiveUser(
  activeUser: ActiveUser | undefined,
  registeredUsers: ActiveUser[] | undefined
): ActiveUser | undefined {
  if (!activeUser) return undefined;
  if (!registeredUsers || registeredUsers.length === 0) return activeUser;
  const latest = registeredUsers.find((u) => u.id === activeUser.id);
  if (!latest) return activeUser;
  return {
    ...activeUser,
    ...latest,
    halaqah: latest.halaqah || activeUser.halaqah,
    halaqahCode: latest.halaqahCode || activeUser.halaqahCode
  };
}

export function resolveEffectiveUserHalaqah(
  user: Pick<ActiveUser, 'id' | 'halaqah'>,
  overrides: Record<string, string>
): string {
  if (user.id && overrides[user.id] !== undefined) {
    return overrides[user.id];
  }
  return user.halaqah || '';
}

export interface ResolvedSupervisorHalaqahContext {
  effectiveActiveUser?: ActiveUser;
  canonicalHalaqahName: string;
  canonicalHalaqahCode: string;
  targetNorms: Set<string>;
  targetLooses: Set<string>;
  targetCodes: Set<string>;
}

export function resolveSupervisorHalaqahContext(
  activeUser: ActiveUser | undefined,
  registeredUsers: ActiveUser[] | undefined,
  overrides: Record<string, string>,
  unifiedHalaqahs: UnifiedHalaqahPreset[]
): ResolvedSupervisorHalaqahContext {
  const effectiveActiveUser = resolveEffectiveActiveUser(activeUser, registeredUsers);
  const rawActiveHalaqah = effectiveActiveUser
    ? resolveEffectiveUserHalaqah(effectiveActiveUser, overrides)
    : '';
  const activeCode = (effectiveActiveUser?.halaqahCode || '').trim().toUpperCase();
  const activeSupKey = normalizeSupervisorKey(effectiveActiveUser?.name);

  const targetNorms = new Set<string>();
  const targetLooses = new Set<string>();
  const targetCodes = new Set<string>();

  if (!isPlaceholderHalaqahName(rawActiveHalaqah)) {
    targetNorms.add(normalizeHalaqahName(rawActiveHalaqah));
    targetLooses.add(normalizeHalaqahLoose(rawActiveHalaqah));
  }
  if (!isPlaceholderHalaqahCode(activeCode)) {
    targetCodes.add(activeCode);
  }

  let matchedPreset: UnifiedHalaqahPreset | undefined;
  unifiedHalaqahs.forEach((h) => {
    if (!h?.name) return;
    const hNorm = normalizeHalaqahName(h.name);
    const hLoose = normalizeHalaqahLoose(h.name);
    const hCode = (h.code || '').trim().toUpperCase();
    const hSupKey = normalizeSupervisorKey(h.supervisor);

    const matchesByName = targetNorms.has(hNorm) || targetLooses.has(hLoose);
    const matchesByCode = !isPlaceholderHalaqahCode(hCode) && targetCodes.has(hCode);
    const matchesBySupFallback =
      isPlaceholderHalaqahName(rawActiveHalaqah) &&
      Boolean(activeSupKey) &&
      activeSupKey !== 'pembimbing' &&
      hSupKey === activeSupKey;

    if (matchesByName || matchesByCode || matchesBySupFallback) {
      if (!matchedPreset) matchedPreset = h;
      targetNorms.add(hNorm);
      targetLooses.add(hLoose);
      if (!isPlaceholderHalaqahCode(hCode)) {
        targetCodes.add(hCode);
      }
    }
  });

  const canonicalHalaqahName =
    (!isPlaceholderHalaqahName(rawActiveHalaqah) ? rawActiveHalaqah.trim() : '') ||
    matchedPreset?.name ||
    rawActiveHalaqah ||
    'Halaqah Peserta';

  const canonicalHalaqahCode =
    (!isPlaceholderHalaqahCode(activeCode) ? activeCode : '') ||
    (matchedPreset?.code && !isPlaceholderHalaqahCode(matchedPreset.code)
      ? matchedPreset.code
      : '') ||
    effectiveActiveUser?.halaqahCode ||
    'HL-1001';

  return {
    effectiveActiveUser,
    canonicalHalaqahName,
    canonicalHalaqahCode,
    targetNorms,
    targetLooses,
    targetCodes
  };
}

export function isNonMemberUserRecord(
  user: Partial<ActiveUser> | undefined,
  activeUserId?: string,
  nonMemberIds?: Set<string>
): boolean {
  if (!user) return true;
  const roleNorm = (user.role || 'member').trim().toLowerCase();
  if (roleNorm !== 'member') return true;
  if (user.id) {
    if (activeUserId && user.id === activeUserId) return true;
    if (nonMemberIds && nonMemberIds.has(user.id)) return true;
    if (user.id.startsWith('ustadz-') || user.id.startsWith('user-ustadz-')) return true;
  }
  const cleanName = (user.name || '').trim();
  if (!cleanName) return true;
  if (/^(ustadz\/ah|ustadzah|ustadz|ust\.?)\s+/i.test(cleanName)) return true;
  return false;
}

export function getHalaqahMembersForSupervisor(
  activeUser: ActiveUser | undefined,
  registeredUsers: ActiveUser[] | undefined,
  options?: {
    overrides?: Record<string, string>;
    deletedIds?: Set<string>;
    unifiedHalaqahs?: UnifiedHalaqahPreset[];
  }
): {
  members: ActiveUser[];
  context: ResolvedSupervisorHalaqahContext;
} {
  const overrides = options?.overrides ?? readUserHalaqahOverrides();
  const deletedIds = options?.deletedIds ?? readDeletedStudentIds();
  const unifiedHalaqahs = options?.unifiedHalaqahs ?? readUnifiedHalaqahs();

  const context = resolveSupervisorHalaqahContext(
    activeUser,
    registeredUsers,
    overrides,
    unifiedHalaqahs
  );

  const nonMemberIds = new Set<string>();
  if (context.effectiveActiveUser?.id) nonMemberIds.add(context.effectiveActiveUser.id);
  (registeredUsers || []).forEach((u) => {
    const roleNorm = (u.role || 'member').trim().toLowerCase();
    if (roleNorm !== 'member' && u.id) {
      nonMemberIds.add(u.id);
    }
  });

  const isGlobalViewer =
    context.effectiveActiveUser?.role === 'dept-hx' ||
    context.effectiveActiveUser?.role === 'hq-admin' ||
    normalizeHalaqahName(context.canonicalHalaqahName) === 'dept hx pusat';

  const presetNormNames = new Set<string>(
    unifiedHalaqahs
      .filter((h) => h?.name && !isPlaceholderHalaqahName(h.name))
      .map((h) => normalizeHalaqahName(h.name))
  );

  const members: ActiveUser[] = [];
  (registeredUsers || []).forEach((u) => {
    if (!u || !u.id) return;
    if (deletedIds.has(u.id)) return;
    if (isNonMemberUserRecord(u, context.effectiveActiveUser?.id, nonMemberIds)) return;

    const hasOverride = overrides[u.id] !== undefined;
    const rawUserHalaqah = resolveEffectiveUserHalaqah(u, overrides);
    const uNorm = normalizeHalaqahName(rawUserHalaqah);
    const uLoose = normalizeHalaqahLoose(rawUserHalaqah);
    const uCode = (u.halaqahCode || '').trim().toUpperCase();

    if (hasOverride && isPlaceholderHalaqahName(rawUserHalaqah)) {
      // Explicitly unassigned / removed from halaqah by Dept HX
      return;
    }

    let isMatch = false;
    if (isGlobalViewer) {
      isMatch = true;
    } else if (context.targetNorms.size > 0 || context.targetCodes.size > 0) {
      const matchesName =
        !isPlaceholderHalaqahName(rawUserHalaqah) &&
        (context.targetNorms.has(uNorm) || context.targetLooses.has(uLoose));

      const matchesCode =
        !hasOverride &&
        !isPlaceholderHalaqahCode(uCode) &&
        context.targetCodes.has(uCode) &&
        (isPlaceholderHalaqahName(rawUserHalaqah) ||
          context.targetNorms.has(uNorm) ||
          !presetNormNames.has(uNorm));

      isMatch = matchesName || matchesCode;
    }

    if (isMatch) {
      members.push({
        ...u,
        halaqah: !isPlaceholderHalaqahName(rawUserHalaqah)
          ? rawUserHalaqah.trim()
          : context.canonicalHalaqahName
      });
    }
  });

  return { members, context };
}
