/**
 * "Kafka basics": a topic is a few logs that keep everything. The key decides
 * which log a message goes to and with that what stays in order, and every
 * team of readers only moves its own bookmarks.
 */
import type { LessonEntry } from '../types';

/** Registry entry. The content loads in its own chunk when the lesson opens. */
export const kafkaBasics: LessonEntry = {
  id: 'kafka-basics',
  title: 'Kafka basics',
  summary:
    'Send orders through a topic, watch them get mixed up, fix it with a key, then add readers until some have nothing to do.',
  accent: 'messaging',
  minutes: 12,
  keywords: ['topic', 'partition', 'ordering', 'offset', 'producer', 'consumer group', 'log'],
  size: { challenges: 3, questions: 4 },
  load: () => import('./content'),
};
