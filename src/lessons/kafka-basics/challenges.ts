/**
 * Metrics and challenges for the Kafka lesson. Each is won by one idea: a
 * key keeps an order in one partition and so in order, a team only grows as
 * far as there are partitions, and a second team gets its own copy of
 * everything if it starts at the first message.
 *
 * The tests next to this file play every challenge on the real model, with
 * the right idea and with the tempting wrong ones.
 */
import type { TopicSnapshot } from '../../sim/models/kafkaTopic';
import type { Challenge } from '../types';

/** What the sandbox reports a few times a second. */
export interface TopicMetrics extends Pick<
  TopicSnapshot,
  'routing' | 'messagesPerSecond' | 'waiting' | 'streak' | 'reports' | 'total' | 'idle'
> {
  readonly partitions: number;
  readonly consumers: number;
  /** How long the rush has been on with few messages waiting, in ms of sim time. */
  readonly keptUpMs: number;
}

/** Messages to handle in a row for the first challenge, and the least traffic to do it at. */
export const IN_ORDER_STREAK = 60;
export const IN_ORDER_TRAFFIC = 4;
/** The rush of the second one: its traffic, how many may wait, and for how long. */
export const RUSH_TRAFFIC = 12;
export const RUSH_WAITING = 30;
export const RUSH_HOLD_MS = 20_000;
/** The third one is won once the second team is this close to the end of a topic this long. */
export const REPORTS_WAITING = 5;
export const REPORTS_TOTAL = 40;

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;

/** Keep what belongs together in one partition. */
export const inOrder: Challenge<TopicMetrics> = {
  id: 'in-order',
  title: 'First things first',
  goal: `Handle ${IN_ORDER_STREAK} messages in a row without a mix-up, at ${IN_ORDER_TRAFFIC} messages per second or more.`,
  check({ routing, streak, messagesPerSecond }) {
    if (messagesPerSecond < IN_ORDER_TRAFFIC) {
      return {
        progress: 0,
        done: false,
        note: `Less traffic only hides it. Go back to ${IN_ORDER_TRAFFIC} per second.`,
      };
    }
    if (streak >= IN_ORDER_STREAK) {
      return { progress: 1, done: true, note: 'Every order was placed, paid, packed and sent.' };
    }
    const progress = (0.95 * streak) / IN_ORDER_STREAK;
    if (routing === 'key') {
      return { progress, done: false, note: `${streak} in a row, all in the right order.` };
    }
    return {
      progress,
      done: false,
      note: `${streak} in a row. Partitions don’t wait for each other. What has to stay together?`,
    };
  },
};

/** Grow the team, and the partitions with it. */
export const rushHour: Challenge<TopicMetrics> = {
  id: 'rush-hour',
  title: 'Rush hour',
  goal: `At ${RUSH_TRAFFIC} messages per second or more, let no more than ${RUSH_WAITING} wait for ${RUSH_HOLD_MS / 1000} seconds.`,
  check({ messagesPerSecond, keptUpMs, waiting, idle, consumers, partitions }) {
    if (messagesPerSecond < RUSH_TRAFFIC) {
      return {
        progress: 0,
        done: false,
        note: `Turn the traffic up to ${RUSH_TRAFFIC} per second first.`,
      };
    }
    if (keptUpMs >= RUSH_HOLD_MS) {
      return {
        progress: 1,
        done: true,
        note: `${consumers - idle} consumers busy on ${partitions} partitions. That is what a rush takes.`,
      };
    }
    const progress = 0.1 + (0.85 * keptUpMs) / RUSH_HOLD_MS;
    if (idle > 0) {
      return {
        progress,
        done: false,
        note: `${plural(idle, 'consumer')} with nothing to do. Every partition already has its one reader.`,
      };
    }
    if (waiting > RUSH_WAITING) {
      return {
        progress,
        done: false,
        note: `${waiting} are waiting. The team needs more hands, and work to give them.`,
      };
    }
    const left = Math.ceil((RUSH_HOLD_MS - keptUpMs) / 1000);
    return { progress, done: false, note: `Keeping up so far. ${left} s to go.` };
  },
};

/** A second team with its own bookmarks, from the very first message. */
export const nothingMissed: Challenge<TopicMetrics> = {
  id: 'nothing-missed',
  title: 'Nothing missed',
  goal: 'The reports team wants every message too, from the very first one. Get it up to date.',
  check({ reports, consumers, total }) {
    if (!reports) {
      return {
        progress: 0,
        done: false,
        note:
          consumers > 2
            ? 'More hands in the shipping team still handle each message once. Reports needs its own bookmarks.'
            : 'Start the reports team.',
      };
    }
    if (reports.skipped > 0) {
      return {
        progress: 0.3,
        done: false,
        note: `It started at the end and skipped ${plural(reports.skipped, 'message')}. They are still in the topic.`,
      };
    }
    if (reports.waiting <= REPORTS_WAITING && total >= REPORTS_TOTAL) {
      return {
        progress: 1,
        done: true,
        note: `Reports has read all ${total} messages, and shipping never noticed.`,
      };
    }
    const read = total - reports.waiting;
    return {
      progress: 0.5 + (0.45 * read) / Math.max(total, REPORTS_TOTAL),
      done: false,
      note: `Reports has read ${read} of ${total} messages.`,
    };
  },
};
