/**
 * "Database indexes": a table, a B-tree index on one column, and a race
 * between reading everything and looking it up. How the tree splits as it
 * grows, why it stays shallow, and when the index loses.
 */
import type { LessonEntry } from '../types';

/** Registry entry. The content loads in its own chunk when the lesson opens. */
export const databaseIndexes: LessonEntry = {
  id: 'database-indexes',
  title: 'Database indexes',
  summary:
    'Race a full table scan against a B-tree lookup, watch pages split as rows arrive, and find the query where the index loses.',
  accent: 'storage',
  minutes: 12,
  keywords: ['B-tree', 'index', 'full scan', 'lookup', 'page split', 'SQL'],
  size: { challenges: 3, questions: 4 },
  load: () => import('./content'),
};
