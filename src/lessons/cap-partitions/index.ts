/**
 * "CAP and partitions": two ticket offices share one seat plan. When the line
 * between them is cut, they have to choose between saying no and being wrong.
 */
import type { LessonEntry } from '../types';

/** Registry entry. The content loads in its own chunk when the lesson opens. */
export const capPartitions: LessonEntry = {
  id: 'cap-partitions',
  title: 'CAP and partitions',
  summary:
    'Run two ticket offices that share one seat plan. Cut the line between them, and choose: send customers home, or risk selling a seat twice.',
  accent: 'consensus',
  minutes: 12,
  keywords: ['CAP theorem', 'consistency', 'availability', 'network partition', 'split brain'],
  size: { challenges: 3, questions: 4 },
  load: () => import('./content'),
};
