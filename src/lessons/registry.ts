/**
 * The one list of lessons. The lessons page, the lesson routes and the
 * "next lesson" links all read from here, in this order.
 *
 * Adding a lesson: make a folder next to this file with an `index.ts` that
 * exports its `LessonEntry` (see `first-system/` for the smallest one), then
 * import it here and add it to the list. CONTRIBUTING.md walks through it.
 */
import { caching } from './caching';
import { capPartitions } from './cap-partitions';
import { cdnDns } from './cdn-dns';
import { databaseIndexes } from './database-indexes';
import { distributedTransactions } from './distributed-transactions';
import { firstSystem } from './first-system';
import { kafkaBasics } from './kafka-basics';
import { kafkaDelivery } from './kafka-delivery';
import { loadBalancing } from './load-balancing';
import { lsmTrees } from './lsm-trees';
import { queues } from './queues';
import { raftElection } from './raft-election';
import { raftLog } from './raft-log';
import { rateLimiting } from './rate-limiting';
import { replication } from './replication';
import { sharding } from './sharding';
import type { LessonEntry } from './types';

/** Every lesson, in the order a learner should take them. */
export const LESSONS: readonly LessonEntry[] = [
  firstSystem,
  loadBalancing,
  caching,
  rateLimiting,
  queues,
  databaseIndexes,
  lsmTrees,
  replication,
  sharding,
  kafkaBasics,
  kafkaDelivery,
  raftElection,
  raftLog,
  capPartitions,
  distributedTransactions,
  cdnDns,
];

/** The lesson with this id, or undefined. */
export function findLesson(id: string, lessons: readonly LessonEntry[] = LESSONS) {
  return lessons.find((lesson) => lesson.id === id);
}

/** The lesson after `id` in the list, or undefined at the end. */
export function nextLesson(id: string, lessons: readonly LessonEntry[] = LESSONS) {
  const index = lessons.findIndex((lesson) => lesson.id === id);
  return index === -1 ? undefined : lessons[index + 1];
}

/** Path of a lesson's page, for links. */
export function lessonPath(id: string): string {
  return `/learn/${id}`;
}
