/**
 * Metrics and challenges for the Raft election lesson. Each is won by one
 * idea: chance breaks ties, a majority of all servers is enough and nothing
 * less is, and timers should be short but longer than a heartbeat.
 *
 * The tests next to this file play every challenge on the real model, with
 * the right idea and with the tempting wrong ones.
 */
import { MAJORITY, QUICK_MS, type RaftSnapshot } from '../../sim/models/raft';
import type { Challenge } from '../types';

/** What the sandbox reports a few times a second. */
export type RaftMetrics = Pick<
  RaftSnapshot,
  | 'waitMs'
  | 'spreadMs'
  | 'heartbeatMs'
  | 'leader'
  | 'running'
  | 'splitsNow'
  | 'failed'
  | 'lastOutage'
  | 'needless'
  | 'quickInRow'
  | 'settling'
>;

/** Split votes in a row to cause before breaking the tie. */
export const SPLITS = 3;
/** Lost leaders to replace quickly in a row. */
export const REPLACEMENTS = 3;

const seconds = (ms: number) => `${Number((ms / 1000).toFixed(1))} s`;

/** Random timeouts. */
export const breakTheTie: Challenge<RaftMetrics> = {
  id: 'break-the-tie',
  title: 'Break the tie',
  goal: `Split the vote ${SPLITS} times in a row. Then help the servers agree on a leader after all.`,
  check({ lastOutage, splitsNow, leader, spreadMs }) {
    if (leader !== null && lastOutage && lastOutage.splits >= SPLITS) {
      return {
        progress: 1,
        done: true,
        note: `${lastOutage.splits} split votes, then one server was first. Chance did that.`,
      };
    }
    const progress = (0.75 * Math.min(splitsNow, SPLITS)) / SPLITS;
    const status = (note: string) => ({ progress, done: false, note });
    if (splitsNow >= SPLITS) {
      return status(
        spreadMs === 0
          ? 'They all ask at the same moment, forever. What would make one of them faster?'
          : 'The timers differ now. Wait for one to run out early.',
      );
    }
    if (splitsNow > 0) return status(`${splitsNow} of ${SPLITS} split votes in a row.`);
    if (spreadMs > 0) {
      return status('Chance keeps the timers apart. Can you make them run out together?');
    }
    return status(
      leader === null
        ? 'Every timer is equally long now. Watch the ballots.'
        : 'Every timer is equally long now. Crash the leader.',
    );
  },
};

/** Quorum. */
export const justEnough: Challenge<RaftMetrics> = {
  id: 'just-enough',
  title: 'Just enough',
  goal: 'Crash servers until nobody can win an election. Then get a leader again with as few servers as possible.',
  check({ leader, running, failed, lastOutage }) {
    if (leader !== null && lastOutage?.stuck && lastOutage.running === MAJORITY) {
      return {
        progress: 1,
        done: true,
        note: `${MAJORITY} of 5 are enough, and ${MAJORITY - 1} never are. That is a majority.`,
      };
    }
    const status = (progress: number, note: string) => ({ progress, done: false, note });
    if (leader === null) {
      if (running >= MAJORITY) {
        return status(0.6, `${running} are running. Wait for the vote.`);
      }
      return failed === 'too-few'
        ? status(0.5, `${running} running and nobody wins. Bring back just enough.`)
        : status(0.4, `${running} running. Let them try an election.`);
    }
    if (lastOutage?.stuck && running > MAJORITY) {
      return status(0.1, 'A leader, but fewer servers would have done. Try again.');
    }
    if (running < MAJORITY) {
      return status(0.3, 'The old leader is still there, so nobody votes. Crash it too.');
    }
    return status(
      (0.3 * (5 - running)) / MAJORITY,
      `${running} running, and they have a leader. Crash another one.`,
    );
  },
};

/** Timeouts against heartbeats. */
export const quickNotJumpy: Challenge<RaftMetrics> = {
  id: 'quick-not-jumpy',
  title: 'Quick, but not jumpy',
  goal: `Replace a lost leader within ${seconds(QUICK_MS)}, ${REPLACEMENTS} times in a row, without ever challenging one that is fine.`,
  check({ quickInRow, settling, needless, lastOutage, leader, waitMs, heartbeatMs }) {
    if (quickInRow >= REPLACEMENTS) {
      return {
        progress: 1,
        done: true,
        note: 'Short timers, but longer than the time between two heartbeats.',
      };
    }
    const progress = (0.95 * quickInRow) / REPLACEMENTS;
    const status = (note: string) => ({ progress, done: false, note });
    if (needless > 0 && waitMs < heartbeatMs) {
      return status('Too jumpy. Timers run out before the next heartbeat can arrive.');
    }
    if (leader === null) return status('The clock is running.');
    if (settling) return status('That was quick. Now see if the new one stays in charge.');
    if (quickInRow > 0) {
      return status(`${quickInRow} of ${REPLACEMENTS}. Bring the old one back, then again.`);
    }
    if (lastOutage && lastOutage.ms > QUICK_MS) {
      const took = `The last one took ${seconds(lastOutage.ms)}.`;
      return status(
        lastOutage.splits > 0
          ? `${took} The vote was split, so more chance could help.`
          : `${took} Most of that was waiting for a timer.`,
      );
    }
    return status('Crash the leader and see how long the others take.');
  },
};
