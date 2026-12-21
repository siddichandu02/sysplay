/**
 * "Load balancing": round robin, least connections and weighted round
 * robin on a cluster with one big server and some heavy requests, judged by
 * p99 latency.
 */
import type { LessonEntry } from '../types';

/** Registry entry. The content loads in its own chunk when the lesson opens. */
export const loadBalancing: LessonEntry = {
  id: 'load-balancing',
  title: 'Load balancing',
  summary:
    'Pick how a balancer spreads requests, then slow and kill servers and watch p99 latency tell you which choice was right.',
  accent: 'networking',
  minutes: 12,
  keywords: ['round robin', 'least connections', 'weighted', 'health check', 'p99', 'servers'],
  size: { challenges: 3, questions: 4 },
  load: () => import('./content'),
};
