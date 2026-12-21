/**
 * "Sharding and consistent hashing": one set of keys split over several
 * servers. Splitting is easy; changing the number of servers afterwards is
 * the hard part, and the hash ring is what makes it cheap.
 */
import type { LessonEntry } from '../types';

/** Registry entry. The content loads in its own chunk when the lesson opens. */
export const sharding: LessonEntry = {
  id: 'sharding',
  title: 'Sharding and consistent hashing',
  summary:
    'Split keys over several servers, add one more and see who has to move, then keep one viral key from sinking its server.',
  accent: 'storage',
  minutes: 12,
  keywords: ['hash ring', 'virtual nodes', 'partitioning', 'hot key', 'rebalance'],
  size: { challenges: 3, questions: 4 },
  load: () => import('./content'),
};
