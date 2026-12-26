/**
 * Metrics and challenges for the replication lesson. Each is won by one
 * idea: ask only followers that have your write, wait for a second copy
 * before calling a write saved, and don't wait for a server that is gone.
 *
 * Every check judges what the setup guarantees, not lucky timing. The tests
 * next to this file play each one across many seeds to prove it.
 */
import {
  READ_WINDOW,
  type FailoverResult,
  type ReadFrom,
  type WaitFor,
} from '../../sim/models/replicaSet';
import type { Challenge } from '../types';

/** What the sandbox reports a few times a second. */
export interface ReplicaMetrics {
  /** Finished reads in the window, and how many of them went wrong. */
  readonly reads: number;
  readonly staleReads: number;
  readonly failedReads: number;
  /** Reads in the window a follower answered. */
  readonly followerReads: number;
  readonly readFrom: ReadFrom;
  readonly waitFor: WaitFor;
  readonly serverDown: boolean;
  /** The leader is down and nobody has taken over yet. */
  readonly leaderless: boolean;
  /** The latest change of leader, or null before one. */
  readonly failover: Pick<FailoverResult, 'onTheirWay' | 'savedLost'> | null;
  readonly safeSavesWhileDown: number;
}

/** Reads of the window followers have to answer in the first challenge. */
export const FOLLOWER_READS = 4;
/** Writes that have to be on their way when the leader goes down in the second. */
export const ON_THEIR_WAY = 3;
/** Saves in a row the third one asks for. */
export const SAFE_SAVES = 10;

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;

/** Share out the reads without showing anyone old data. */
export const findYourOwnWrites: Challenge<ReplicaMetrics> = {
  id: 'find-your-own-writes',
  title: 'Find your own writes',
  goal: `Get ${READ_WINDOW} reads in a row that all find their write, with followers answering at least ${FOLLOWER_READS} of them.`,
  check({ reads, staleReads, failedReads, followerReads, readFrom, waitFor }) {
    const right = reads - staleReads - failedReads;
    const shared = followerReads >= FOLLOWER_READS;
    if (right >= READ_WINDOW && shared) {
      return {
        progress: 1,
        done: true,
        note: `${READ_WINDOW} reads, all fresh, and the leader didn’t have to answer them alone.`,
      };
    }
    const progress = Math.min((right / READ_WINDOW) * (shared ? 0.95 : 0.6), 0.95);
    // Notes go by the settings: the counts change with every read.
    if (readFrom === 'leader') {
      return {
        progress,
        done: false,
        note: 'Always fresh, but the leader does all the work. Let followers help.',
      };
    }
    if (readFrom === 'followers' && waitFor !== 'all') {
      return {
        progress,
        done: false,
        note: 'Some followers are asked before the write gets there. Who is safe to ask?',
      };
    }
    return { progress, done: false, note: 'That should do it. Wait for the old reads to leave.' };
  },
};

/** Survive a crash without breaking a promise. */
export const keepThePromise: Challenge<ReplicaMetrics> = {
  id: 'keep-the-promise',
  title: 'Keep the promise',
  goal: `Crash the leader while ${ON_THEIR_WAY} or more writes are still on their way, without losing one that was already saved.`,
  check({ failover, waitFor, leaderless, serverDown }) {
    if (failover && failover.onTheirWay >= ON_THEIR_WAY && failover.savedLost === 0) {
      return {
        progress: 1,
        done: true,
        note: `${failover.onTheirWay} writes are gone, but nobody had been told they were saved.`,
      };
    }
    if (leaderless) {
      return { progress: 0.8, done: false, note: 'The followers are picking a new leader.' };
    }
    if (waitFor === 'none') {
      return {
        progress: failover ? 0.3 : 0,
        done: false,
        note: failover?.savedLost
          ? `${plural(failover.savedLost, 'saved write')} lost. Only the old leader had them. When should a write count as saved?`
          : 'A write counts as saved as soon as the leader has it. Is that enough?',
      };
    }
    if (failover && failover.onTheirWay < ON_THEIR_WAY) {
      return {
        progress: 0.6,
        done: false,
        note: `Too few were on their way in the last crash. ${serverDown ? 'Bring the server back, then try' : 'Try'} more writes or a longer delay.`,
      };
    }
    return {
      progress: 0.6,
      done: false,
      note: 'Saved now means a second copy exists. Crash the leader when a few writes are hollow.',
    };
  },
};

/** Keep saving, safely, with one server missing. */
export const oneServerShort: Challenge<ReplicaMetrics> = {
  id: 'one-server-short',
  title: 'One server short',
  goal: `With a server down, save ${SAFE_SAVES} writes in a row, each on two servers before it counts.`,
  check({ serverDown, safeSavesWhileDown, waitFor, leaderless }) {
    if (safeSavesWhileDown >= SAFE_SAVES) {
      return {
        progress: 1,
        done: true,
        note: `${SAFE_SAVES} safe writes with a server missing. Two out of three is enough.`,
      };
    }
    if (!serverDown) {
      return { progress: 0, done: false, note: 'Take one of the servers down first.' };
    }
    const progress = 0.2 + (safeSavesWhileDown / SAFE_SAVES) * 0.75;
    if (leaderless) return { progress, done: false, note: 'Wait for a new leader.' };
    if (waitFor === 'all') {
      return {
        progress,
        done: false,
        note: 'Everything waits for a server that will not answer. Does it have to?',
      };
    }
    if (waitFor === 'none') {
      return {
        progress,
        done: false,
        note: 'Writes go through, but each counts with a single copy. Ask for one more.',
      };
    }
    return { progress, done: false, note: 'Two copies each, and nobody is stuck. Keep going.' };
  },
};
