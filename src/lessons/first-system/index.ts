/**
 * "Your first system": the shortest lesson, and the example to copy when
 * adding one. It teaches the words every other lesson uses (request, server,
 * queue, dropped) on the same mini cluster as the home page.
 */
import type { LessonEntry } from '../types';

/** Registry entry. The content loads in its own chunk when the lesson opens. */
export const firstSystem: LessonEntry = {
  id: 'first-system',
  title: 'Your first system',
  summary:
    'Send requests to a few servers, overload them, and see why queues fill and work gets dropped.',
  accent: 'networking',
  minutes: 6,
  keywords: ['client', 'server', 'request', 'latency', 'basics'],
  size: { challenges: 2, questions: 3 },
  load: () => import('./content'),
};
