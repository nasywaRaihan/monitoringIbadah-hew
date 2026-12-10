import type { AyahWord, RecitationAyah, SurahAyahItem } from './recitationVerses';

export interface IqroItem {
  arabic: string;
  latin: string;
  ruleName: string;
  tip: string;
  lineNumber: number;
}

export interface IqroLesson {
  id: string;
  volume: 1 | 2 | 3 | 4 | 5 | 6;
  volumeTitle: string;
  pageLabel: string;
  title: string;
  focusRule: string;
  guideSummary: string;
  allowEndWaqaf?: boolean;
  items: IqroItem[];
}

export interface IqroVolumeMeta {
  volume: 1 | 2 | 3 | 4 | 5 | 6;
  shortLabel: string;
  title: string;
  subtitle: string;
  arabicSample: string;
}

export type CompactIqroTuple =
  | readonly [string, string]
  | readonly [string, string, string, string];

export interface CompactIqroPageSpec {
  pageNumber: number;
  title: string;
  focusRule: string;
  guideSummary: string;
  allowEndWaqaf?: boolean;
  lines: readonly (readonly CompactIqroTuple[])[];
}

export const IQRO_VOLUMES: IqroVolumeMeta[] = [
  {
    volume: 1,
    shortLabel: 'Iqro 1',
    title: 'Iqro Jilid 1',
    subtitle: 'Huruf Hijaiyah Tunggal & Fathah',
    arabicSample: 'أَ بَ تَ',
  },
  {
    volume: 2,
    shortLabel: 'Iqro 2',
    title: 'Iqro Jilid 2',
    subtitle: 'Huruf Sambung & Mad Alif',
    arabicSample: 'كَتَبَ · قَالَ',
  },
  {
    volume: 3,
    shortLabel: 'Iqro 3',
    title: 'Iqro Jilid 3',
    subtitle: 'Kasrah, Dhammah & Mad Ya/Wawu',
    arabicSample: 'بِ بُ · قِيلَ',
  },
  {
    volume: 4,
    shortLabel: 'Iqro 4',
    title: 'Iqro Jilid 4',
    subtitle: 'Tanwin, Sukun, Qalqalah & Layyin',
    arabicSample: 'بً · حَمْدٌ',
  },
  {
    volume: 5,
    shortLabel: 'Iqro 5',
    title: 'Iqro Jilid 5',
    subtitle: 'Tasydid, Alif Lam, Ghunnah & Waqaf',
    arabicSample: 'رَبَّنَا · إِنَّ',
  },
  {
    volume: 6,
    shortLabel: 'Iqro 6',
    title: 'Iqro Jilid 6',
    subtitle: 'Nun/Mim Sukun & Ayat Pendek',
    arabicSample: 'مِن بَعْدِ',
  },
];

export function buildIqroVolumeLessons(
  volume: 1 | 2 | 3 | 4 | 5 | 6,
  pageSpecs: readonly CompactIqroPageSpec[]
): IqroLesson[] {
  const volumeTitle =
    IQRO_VOLUMES.find((v) => v.volume === volume)?.title || `Iqro Jilid ${volume}`;

  return pageSpecs.map((spec) => {
    const items: IqroItem[] = [];
    spec.lines.forEach((lineTuples, idx) => {
      const lineNumber = idx + 1;
      lineTuples.forEach((tuple) => {
        const arabic = tuple[0].trim();
        const latin = tuple[1].trim();
        const ruleName = tuple.length === 4 ? tuple[2] : spec.focusRule;
        const tip =
          tuple.length === 4
            ? tuple[3]
            : `Lafalkan "${latin}" sesuai kaidah ${spec.focusRule}.`;
        items.push({
          arabic,
          latin,
          ruleName,
          tip,
          lineNumber,
        });
      });
    });

    return {
      id: `iqro-${volume}-${spec.pageNumber}`,
      volume,
      volumeTitle,
      pageLabel: `Hal. ${spec.pageNumber}`,
      title: spec.title,
      focusRule: spec.focusRule,
      guideSummary: spec.guideSummary,
      ...(spec.allowEndWaqaf ? { allowEndWaqaf: true } : {}),
      items,
    };
  });
}

export function getIqroLessonMaxLine(lesson: IqroLesson): number {
  return lesson.items.reduce((max, item) => Math.max(max, item.lineNumber), 1);
}

export function iqroLessonToRecitationAyah(
  lesson: IqroLesson,
  startLine?: number,
  endLine?: number
): RecitationAyah {
  const maxLine = getIqroLessonMaxLine(lesson);
  const effStart = startLine !== undefined ? Math.max(1, Math.min(startLine, maxLine)) : 1;
  const effEnd = endLine !== undefined ? Math.max(effStart, Math.min(endLine, maxLine)) : maxLine;

  const activeItems = lesson.items.filter(
    (item) => item.lineNumber >= effStart && item.lineNumber <= effEnd
  );

  const words: AyahWord[] = activeItems.map((item, idx) => ({
    id: `${lesson.id}-l${effStart}-${effEnd}-w-${idx + 1}`,
    arabic: item.arabic,
    ayahNumber: item.lineNumber,
    transliteration: item.latin,
    status: 'perfect',
    tag: `Baris ${item.lineNumber}`,
    title: item.ruleName,
    icon: 'check_circle',
    body: item.tip,
    correctionGuide: item.tip,
    audioHint: `Cara baca: "${item.latin}"`,
    targetMetric: item.ruleName,
    tajweedRuleName: item.ruleName,
  }));

  const lineMap = new Map<number, { items: IqroItem[]; startIdx: number }>();
  activeItems.forEach((item, idx) => {
    const existing = lineMap.get(item.lineNumber);
    if (existing) {
      existing.items.push(item);
    } else {
      lineMap.set(item.lineNumber, { items: [item], startIdx: idx });
    }
  });

  const ayahs: SurahAyahItem[] = Array.from(lineMap.entries()).map(([lineNum, group]) => ({
    numberInSurah: lineNum,
    arabic: group.items.map((i) => i.arabic).join(' '),
    translation: `Baris ${lineNum}: ${group.items.map((i) => i.latin).join(' · ')}`,
    wordStartIndex: group.startIdx,
    wordCount: group.items.length,
  }));

  const fullLatinGuide = Array.from(lineMap.entries())
    .map(([lineNum, group]) => `Baris ${lineNum}: ${group.items.map((i) => i.latin).join(' - ')}`)
    .join(' | ');

  const lineRangeTag =
    effStart === 1 && effEnd === maxLine
      ? ''
      : effStart === effEnd
      ? ` · Baris ${effStart}`
      : ` · Baris ${effStart}–${effEnd}`;

  return {
    id: lesson.id,
    surahNumber: lesson.volume,
    ayahNumber: lineMap.size,
    surahName: `${lesson.volumeTitle} (${lesson.pageLabel}${lineRangeTag} · ${lesson.title})`,
    surahArabic: activeItems.map((i) => i.arabic).join(' '),
    sheikhAudioUrl: '',
    translation: `${lesson.guideSummary} Panduan baca: ${fullLatinGuide}`,
    tajweedRule: lesson.focusRule,
    idealDurationMinSec: Math.max(3, Math.round(activeItems.length * 0.8)),
    idealDurationMaxSec: Math.max(12, Math.round(activeItems.length * 2.5)),
    ayahs,
    words,
    ustadzNote: lesson.guideSummary,
  };
}
