/**
 * "Rate limiting": a limiter in front of an API server. Fixed and sliding
 * windows, token and leaky buckets, and the bursts that tell them apart.
 */
import type { LessonEntry } from '../types';

/** Registry entry. The content loads in its own chunk when the lesson opens. */
export const rateLimiting: LessonEntry = {
  id: 'rate-limiting',
  title: 'Rate limiting',
  summary:
    'Put a limit in front of a server, then burst across a window edge, spike the traffic and find the algorithm that keeps its promise.',
  accent: 'messaging',
  minutes: 12,
  keywords: ['token bucket', 'leaky bucket', 'fixed window', 'sliding window', 'burst', 'throttle'],
  size: { challenges: 3, questions: 4 },
  load: () => import('./content'),
};
