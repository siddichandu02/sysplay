/**
 * "Replication": the same data on three servers. One takes the writes, the
 * others copy them a little later, and that little later is what everything
 * here is about: stale reads, slower saves and writes lost in a failover.
 */
import type { LessonEntry } from '../types';

/** Registry entry. The content loads in its own chunk when the lesson opens. */
export const replication: LessonEntry = {
  id: 'replication',
  title: 'Replication',
  summary:
    'Keep three copies of the same data, catch a follower lagging behind, and crash the leader to see what survives.',
  accent: 'storage',
  minutes: 12,
  keywords: ['leader', 'follower', 'replication lag', 'read your writes', 'failover'],
  size: { challenges: 3, questions: 4 },
  load: () => import('./content'),
};
