/**
 * "Raft log replication": how five servers keep the same list of writes. A
 * majority confirms each one, and after a cut the logs find back together.
 */
import type { LessonEntry } from '../types';

/** Registry entry. The content loads in its own chunk when the lesson opens. */
export const raftLog: LessonEntry = {
  id: 'raft-log',
  title: 'Raft log replication',
  summary:
    'Follow a write until three servers have it. Then cut the network in two, let both halves write, and watch one log win.',
  accent: 'consensus',
  minutes: 14,
  keywords: ['consensus', 'log', 'commit index', 'catch up', 'network partition', 'append entries'],
  size: { challenges: 3, questions: 4 },
  load: () => import('./content'),
};
