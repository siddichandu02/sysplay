/**
 * "LSM trees": a store that writes by appending and cleans up later. Values
 * collect in memory, go to disk as sorted tables, and get merged before the
 * pile makes lookups slow. The write-friendly counterpart to a B-tree.
 */
import type { LessonEntry } from '../types';

/** Registry entry. The content loads in its own chunk when the lesson opens. */
export const lsmTrees: LessonEntry = {
  id: 'lsm-trees',
  title: 'LSM trees',
  summary:
    'Pour writes into memory, watch them settle on disk in layers, and dig for a key before the pile gets too deep.',
  accent: 'storage',
  minutes: 12,
  keywords: ['memtable', 'SSTable', 'compaction', 'flush', 'read amplification', 'write path'],
  size: { challenges: 3, questions: 4 },
  load: () => import('./content'),
};
