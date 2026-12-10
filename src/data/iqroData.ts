import type { IqroLesson } from './iqroTypes';
import { IQRO_JILID_1 } from './iqroJilid1';
import { IQRO_JILID_2 } from './iqroJilid2';
import { IQRO_JILID_3 } from './iqroJilid3';
import { IQRO_JILID_4 } from './iqroJilid4';
import { IQRO_JILID_5 } from './iqroJilid5';
import { IQRO_JILID_6 } from './iqroJilid6';

export type { IqroItem, IqroLesson, IqroVolumeMeta } from './iqroTypes';
export {
  IQRO_VOLUMES,
  getIqroLessonMaxLine,
  iqroLessonToRecitationAyah,
} from './iqroTypes';

export const IQRO_LESSONS: IqroLesson[] = [
  ...IQRO_JILID_1,
  ...IQRO_JILID_2,
  ...IQRO_JILID_3,
  ...IQRO_JILID_4,
  ...IQRO_JILID_5,
  ...IQRO_JILID_6,
];
