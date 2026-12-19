/**
 * Metrics and challenges for the Kafka delivery lesson. Each is won by one
 * idea: look a payment up before charging it, hand over only the partitions
 * that move, and pick a timeout longer than a hiccup but not much longer.
 *
 * The tests next to this file play every challenge on the real model, with
 * the right idea and with the tempting wrong ones.
 */
import { FREEZE_MS, SMOOTH_STOPPED, type GroupSnapshot } from '../../sim/models/consumerGroup';
import type { Challenge } from '../types';

/** What the sandbox reports a few times a second. */
export type GroupMetrics = Pick<
  GroupSnapshot,
  | 'saveWhen'
  | 'saveEvery'
  | 'checkFirst'
  | 'handoverStyle'
  | 'timeoutMs'
  | 'calm'
  | 'running'
  | 'chargedTwice'
  | 'missed'
  | 'survived'
  | 'smoothChanges'
  | 'lastStopped'
  | 'freezeKept'
  | 'crashStalledMs'
>;

/** Consumers to lose in a row without harm. */
export const CRASHES = 3;
/** Smooth changes of the team in a row. */
export const CHANGES = 3;
/** Longest time a crash may leave partitions unread in the last challenge. */
export const MAX_STALL_MS = 6000;

const seconds = (ms: number) => `${Number((ms / 1000).toFixed(1))} s`;

/** At least once, plus a list of what was done. */
export const oncePerPayment: Challenge<GroupMetrics> = {
  id: 'once-per-payment',
  title: 'Every payment once',
  goal: `Lose ${CRASHES} consumers in a row without anybody being charged twice or missed.`,
  check({ survived, saveWhen, saveEvery, checkFirst, chargedTwice, missed, calm, running }) {
    if (survived >= CRASHES) {
      return {
        progress: 1,
        done: true,
        note: `${CRASHES} crashes, and every card was charged exactly once.`,
      };
    }
    const progress = (0.95 * survived) / CRASHES;
    const status = (note: string) => ({ progress, done: false, note });
    if (!calm) return status('Wait for it. Every payment has to be read again first.');
    if (survived > 0) {
      const next = running < 2 ? 'Start another consumer, then crash it.' : 'Again.';
      return status(`${survived} of ${CRASHES} without harm. ${next}`);
    }
    if (saveWhen === 'before' && missed > 0) {
      return status('Saved but never charged. Nobody will read those again.');
    }
    if (chargedTwice > 0 && !checkFirst) {
      return status(
        saveEvery === 1
          ? 'Even saving every time leaves a gap between charge and save. What if a repeat did no harm?'
          : 'Charged, but not saved yet, so it was charged again.',
      );
    }
    return status('Crash a consumer and see what it leaves behind.');
  },
};

/** Cooperative handovers. */
export const keepReading: Challenge<GroupMetrics> = {
  id: 'keep-reading',
  title: 'Keep reading',
  goal: `Start or stop consumers ${CHANGES} times in a row, with no more than ${SMOOTH_STOPPED} partitions standing still each time.`,
  check({ smoothChanges, lastStopped, handoverStyle }) {
    if (smoothChanges >= CHANGES) {
      return {
        progress: 1,
        done: true,
        note: 'The team changed and most partitions never noticed.',
      };
    }
    const progress = (0.95 * smoothChanges) / CHANGES;
    if (smoothChanges > 0) {
      return { progress, done: false, note: `${smoothChanges} of ${CHANGES} changes were smooth.` };
    }
    if (lastStopped === null) {
      return { progress, done: false, note: 'Start or stop a consumer and watch the links.' };
    }
    return {
      progress,
      done: false,
      note:
        handoverStyle === 'all'
          ? `All ${lastStopped} stood still, though most of them could have kept their consumer.`
          : `${lastStopped} stood still. With fewer consumers, more has to move at once.`,
    };
  },
};

/** A timeout between a hiccup and an outage. */
export const goneOrSlow: Challenge<GroupMetrics> = {
  id: 'gone-or-slow',
  title: 'Gone, or just slow?',
  goal: `Find one timeout for both: a consumer that freezes for ${seconds(FREEZE_MS)} keeps its place, and after a crash everything is read again within ${seconds(MAX_STALL_MS)}.`,
  check({ freezeKept, crashStalledMs, timeoutMs }) {
    const quick = crashStalledMs !== null && crashStalledMs <= MAX_STALL_MS;
    const set = `A timeout of ${seconds(timeoutMs)}`;
    if (freezeKept && quick) {
      return {
        progress: 1,
        done: true,
        note: `${set} is patient with a hiccup and still quick after a crash.`,
      };
    }
    const progress = (freezeKept ? 0.45 : 0) + (quick ? 0.45 : 0);
    const status = (note: string) => ({ progress, done: false, note });
    if (freezeKept === false) return status(`${set} is too short. It was thrown out while frozen.`);
    if (crashStalledMs !== null && !quick) {
      return status(`${set} is too long. Partitions waited ${seconds(crashStalledMs)}.`);
    }
    if (freezeKept) return status('It kept its place. Now crash one with the same timeout.');
    if (quick) return status('Quick enough after a crash. Now freeze one with the same timeout.');
    return status('Try this timeout on a freeze and on a crash.');
  },
};
