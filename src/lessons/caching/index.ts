/**
 * "Caching": a small cache in front of a slow database. Hits and misses,
 * LRU against LFU, expiry, write-through against write-back, and the
 * stampede a cold cache lets loose.
 */
import type { LessonEntry } from '../types';

/** Registry entry. The content loads in its own chunk when the lesson opens. */
export const caching: LessonEntry = {
  id: 'caching',
  title: 'Caching',
  summary:
    'Keep hot keys close to the clients, then flood the cache with a scan, change what is popular and restart it, and tune it to survive.',
  accent: 'caching',
  minutes: 14,
  keywords: [
    'cache hit',
    'LRU',
    'LFU',
    'TTL',
    'write-through',
    'write-back',
    'stampede',
    'eviction',
  ],
  size: { challenges: 3, questions: 4 },
  load: () => import('./content'),
};
