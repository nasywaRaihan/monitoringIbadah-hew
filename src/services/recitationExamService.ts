import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  setDoc
} from 'firebase/firestore';
import { auth, db, safeFirestoreWrite } from './firebase';

export const RECITATION_EXAM_STORAGE_KEY = 'noorworship_recitation_exam_records_prod_v1';
const RECITATION_EXAMS_COLLECTION = 'recitationExams';

export interface RecitationExamRecord {
  id: string;
  studentId: string;
  studentName: string;
  halaqah: string;
  examinerName: string;
  examinerRole: string;
  surah: string;
  ayah: string;
  /** Persentase akhir evaluasi (0 - 100) */
  totalScore: number;
  predicate: string;
  /** Catatan evaluasi yang disimpan ke database */
  ustadzNotes: string;
  evaluatedAt: string;
  createdAt?: string;
  /** Opsional untuk kompatibilitas data lama di localStorage; tidak ditulis ke Firestore */
  makhrajScore?: number;
  tajweedScore?: number;
  fluencyScore?: number;
  audioDurationSec?: number;
}

export enum RecitationFirestoreOp {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

function logFirestoreContextualError(error: unknown, operationType: RecitationFirestoreOp, path: string) {
  const errInfo = {
    error: error instanceof Error ? error.message : String(error),
    operationType,
    path,
    authInfo: {
      userId: auth.currentUser?.uid || null,
      email: auth.currentUser?.email || null,
    },
  };
  console.warn('[RecitationExams Firestore]', JSON.stringify(errInfo));
}

export function sanitizeRecitationExamForFirestore(record: RecitationExamRecord): RecitationExamRecord {
  const clampedScore = Math.max(0, Math.min(100, Math.round(Number(record.totalScore) || 0)));
  const cleanNotes = String(record.ustadzNotes || '').trim().slice(0, 2000);
  const nowIso = new Date().toISOString();

  return {
    id: String(record.id || `exam-${Date.now()}`).trim(),
    studentId: String(record.studentId || 'user-dept-hx').trim(),
    studentName: String(record.studentName || 'Uji Coba Mandiri Dept HX').trim().slice(0, 140),
    halaqah: String(record.halaqah || 'Dept HX Pusat').trim().slice(0, 120),
    examinerName: String(record.examinerName || 'Dept HX').trim().slice(0, 140),
    examinerRole: String(record.examinerRole || 'Dept HX Pusat').trim().slice(0, 120),
    surah: String(record.surah || '').trim().slice(0, 160),
    ayah: String(record.ayah || '').trim().slice(0, 120),
    totalScore: clampedScore,
    predicate: String(record.predicate || (clampedScore >= 85 ? 'Lulus' : 'Perlu Perbaikan')).trim().slice(0, 80),
    ustadzNotes: cleanNotes || '-',
    evaluatedAt: String(record.evaluatedAt || nowIso.slice(0, 10)).trim(),
    createdAt: String(record.createdAt || nowIso).trim(),
  };
}

export function loadLocalRecitationExams(): RecitationExamRecord[] {
  try {
    const raw = localStorage.getItem(RECITATION_EXAM_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveLocalRecitationExams(records: RecitationExamRecord[]) {
  try {
    localStorage.setItem(RECITATION_EXAM_STORAGE_KEY, JSON.stringify(records));
  } catch (e) {
    console.warn('Failed saving local recitation exams:', e);
  }
}

export function sortRecitationExamsNewestFirst(records: RecitationExamRecord[]): RecitationExamRecord[] {
  return [...records].sort((a, b) => {
    const timeA = a.createdAt || a.evaluatedAt || '';
    const timeB = b.createdAt || b.evaluatedAt || '';
    return timeB.localeCompare(timeA);
  });
}

export function subscribeRecitationExams(
  onUpdate: (records: RecitationExamRecord[]) => void,
  onError?: (err: unknown) => void
): () => void {
  const colRef = collection(db, RECITATION_EXAMS_COLLECTION);
  return onSnapshot(
    colRef,
    (snapshot) => {
      const cloudRecords: RecitationExamRecord[] = [];
      snapshot.forEach((docSnap) => {
        const data = docSnap.data() as Partial<RecitationExamRecord>;
        if (!data || typeof data.totalScore !== 'number') return;
        cloudRecords.push(
          sanitizeRecitationExamForFirestore({
            id: docSnap.id,
            studentId: data.studentId || '',
            studentName: data.studentName || 'Karyawan',
            halaqah: data.halaqah || 'Dept HX Pusat',
            examinerName: data.examinerName || 'Dept HX',
            examinerRole: data.examinerRole || 'Dept HX Pusat',
            surah: data.surah || '-',
            ayah: data.ayah || '-',
            totalScore: data.totalScore,
            predicate: data.predicate || '-',
            ustadzNotes: data.ustadzNotes || '',
            evaluatedAt: data.evaluatedAt || '',
            createdAt: data.createdAt || data.evaluatedAt || '',
          })
        );
      });
      onUpdate(sortRecitationExamsNewestFirst(cloudRecords));
    },
    (error) => {
      logFirestoreContextualError(error, RecitationFirestoreOp.LIST, RECITATION_EXAMS_COLLECTION);
      if (onError) onError(error);
    }
  );
}

export async function saveRecitationExamToFirestore(
  record: RecitationExamRecord
): Promise<{ savedToCloud: boolean; sanitized: RecitationExamRecord }> {
  const sanitized = sanitizeRecitationExamForFirestore(record);
  const path = `${RECITATION_EXAMS_COLLECTION}/${sanitized.id}`;

  const res = await safeFirestoreWrite(
    async () => {
      await setDoc(doc(db, RECITATION_EXAMS_COLLECTION, sanitized.id), sanitized, { merge: true });
      return true;
    },
    { force: true }
  );

  if (!res) {
    logFirestoreContextualError(
      new Error('Firestore write returned null (offline or quota cooldown)'),
      RecitationFirestoreOp.WRITE,
      path
    );
  }

  return {
    savedToCloud: Boolean(res),
    sanitized,
  };
}

export async function deleteRecitationExamFromFirestore(examId: string): Promise<boolean> {
  const cleanId = String(examId || '').trim();
  if (!cleanId) return false;
  const path = `${RECITATION_EXAMS_COLLECTION}/${cleanId}`;

  const res = await safeFirestoreWrite(
    async () => {
      await deleteDoc(doc(db, RECITATION_EXAMS_COLLECTION, cleanId));
      return true;
    },
    { force: true }
  );

  if (!res) {
    logFirestoreContextualError(
      new Error('Firestore delete returned null'),
      RecitationFirestoreOp.DELETE,
      path
    );
  }

  return Boolean(res);
}
