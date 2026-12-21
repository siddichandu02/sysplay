/**
 * "Kafka delivery": what happens to a consumer group when its consumers come
 * and go. The place of the bookmark decides whether a crash repeats or skips
 * messages, and only remembering what was done makes repeats harmless.
 */
import type { LessonEntry } from '../types';

/** Registry entry. The content loads in its own chunk when the lesson opens. */
export const kafkaDelivery: LessonEntry = {
  id: 'kafka-delivery',
  title: 'Kafka delivery',
  summary:
    'Crash and freeze consumers while they charge cards, see who pays twice or not at all, then make it stop.',
  accent: 'messaging',
  minutes: 14,
  keywords: [
    'rebalancing',
    'consumer lag',
    'at least once',
    'exactly once',
    'commit',
    'duplicates',
  ],
  size: { challenges: 3, questions: 4 },
  load: () => import('./content'),
};
