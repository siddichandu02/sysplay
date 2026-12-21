/**
 * "Raft leader election": how five servers agree on one leader without
 * anybody in charge. Timers with a bit of chance decide who stands, and a
 * majority decides who wins.
 */
import type { LessonEntry } from '../types';

/** Registry entry. The content loads in its own chunk when the lesson opens. */
export const raftElection: LessonEntry = {
  id: 'raft-election',
  title: 'Raft leader election',
  summary:
    'Crash the leader and watch five servers vote for a new one. Then split the vote, lose the majority and tune the timers.',
  accent: 'consensus',
  minutes: 13,
  keywords: ['consensus', 'term', 'vote', 'election timeout', 'split vote', 'leader'],
  size: { challenges: 3, questions: 4 },
  load: () => import('./content'),
};
