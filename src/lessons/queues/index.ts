/**
 * "Queues and back-pressure": a producer, a queue and a pool of consumers.
 * Rushes that drain, lines that don't, and the three ways to handle a queue
 * that is full.
 */
import type { LessonEntry } from '../types';

/** Registry entry. The content loads in its own chunk when the lesson opens. */
export const queues: LessonEntry = {
  id: 'queues',
  title: 'Queues and back-pressure',
  summary:
    'Let a queue soak up a rush, watch it run out of memory when consumers fall behind, then choose: wait, drop or slow down.',
  accent: 'messaging',
  minutes: 12,
  keywords: ['back-pressure', 'producer', 'consumer', "Little's law", 'buffer', 'drop'],
  size: { challenges: 3, questions: 4 },
  load: () => import('./content'),
};
