/**
 * "Distributed transactions": one trip, three services that each book for
 * themselves. Lock them all until everybody agrees, or go step by step and
 * undo what went wrong.
 */
import type { LessonEntry } from '../types';

/** Registry entry. The content loads in its own chunk when the lesson opens. */
export const distributedTransactions: LessonEntry = {
  id: 'distributed-transactions',
  title: 'Distributed transactions',
  summary:
    'Book a flight, a hotel and a car as one trip. Crash the travel desk at the worst moment, and see who has to wait and what has to be undone.',
  accent: 'consensus',
  minutes: 12,
  keywords: ['2PC', 'two-phase commit', 'saga', 'compensation', 'coordinator', 'locks'],
  size: { challenges: 3, questions: 4 },
  load: () => import('./content'),
};
