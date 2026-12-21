/**
 * "CDN and DNS": one origin far away, copies close to the visitors, and DNS
 * deciding who goes where. Break an edge, ship an update and launch a file.
 */
import type { LessonEntry } from '../types';

/** Registry entry. The content loads in its own chunk when the lesson opens. */
export const cdnDns: LessonEntry = {
  id: 'cdn-dns',
  title: 'CDN and DNS',
  summary:
    'Put copies of a site close to its visitors. Break an edge, ship an update and launch a file, and watch distance turn into waiting.',
  accent: 'networking',
  minutes: 12,
  keywords: ['edge', 'TTL', 'purge', 'geo routing', 'origin', 'DNS lookup', 'latency'],
  size: { challenges: 3, questions: 4 },
  load: () => import('./content'),
};
