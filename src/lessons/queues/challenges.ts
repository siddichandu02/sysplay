/**
 * Metrics and challenges for the queues lesson. Each is won by one idea:
 * enough consumers to clear a rush in time, a queue sized with Little's law
 * so nobody waits too long, and back-pressure, the only policy that neither
 * piles up nor loses anything.
 *
 * Every check judges something the setup guarantees (thirty messages can't
 * be finished in four seconds at six a second; twelve places at six a second
 * can't make anyone wait more than two), so it passes or fails for the right
 * reason whatever the timing. The tests next to this file play each one
 * across many seeds to prove it.
 */
import type { QueuePolicy } from '../../sim/models/workQueue';
import type { Challenge, ChallengeStatus } from '../types';

/** What the sandbox reports a few times a second. */
export interface QueueMetrics {
  readonly policy: QueuePolicy;
  readonly capacity: number;
  readonly traffic: number;
  readonly consumers: number;
  readonly waiting: number;

  /** Messages in the latest rush, 0 before any. */
  readonly rushSent: number;
  readonly rushDone: number;
  readonly rushLost: number;
  /** Seconds since its first message reached the queue, stopping when it is over. */
  readonly rushSeconds: number;

  /**
   * Seconds on the current settings, counted once the line is down to
   * {@link MAX_LINE} or fewer. Changing any setting starts over.
   */
  readonly runSeconds: number;
  /** Longest wait of any message that joined in that time, in seconds. */
  readonly runLongestWait: number;
  /** Longest the line got in that time. */
  readonly runLongestLine: number;
  /** Messages lost in that time. */
  readonly runLost: number;
}

/** Messages in one rush, and the time to finish it in. */
export const RUSH_MESSAGES = 30;
export const RUSH_SECONDS = 4;
/** "Too much work": at least this much traffic for at most this many consumers. */
export const OVERLOAD_TRAFFIC = 10;
export const OVERLOAD_CONSUMERS = 3;
/** The promise in the second challenge, and how long to keep it. */
export const MAX_WAIT_SECONDS = 2;
export const WAIT_HOLD_SECONDS = 12;
/** The longest line allowed in the third, and how long to hold out. */
export const MAX_LINE = 20;
export const LOSSLESS_HOLD_SECONDS = 15;

/** No progress yet, or progress lost: the note says what to do about it. */
const notYet = (note: string): ChallengeStatus => ({ progress: 0, done: false, note });
const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;

/** What to do before an overload run can count, or null when it is under way. */
function overloadSetup(m: QueueMetrics): string | null {
  if (m.traffic < OVERLOAD_TRAFFIC) return `Turn traffic up to ${OVERLOAD_TRAFFIC} a second.`;
  if (m.consumers > OVERLOAD_CONSUMERS) {
    return `No more than ${OVERLOAD_CONSUMERS} consumers for this one.`;
  }
  return null;
}

/** A batch lands all at once; add consumers until it clears in time. */
export const clearTheRush: Challenge<QueueMetrics> = {
  id: 'clear-the-rush',
  title: 'Clear the rush',
  goal: `Send a rush of ${RUSH_MESSAGES} messages and finish all of them within ${RUSH_SECONDS} seconds, losing none.`,
  check(m) {
    if (m.rushSent === 0) return notYet('Send a rush when you are ready.');
    if (m.rushLost > 0) {
      return notYet(
        `${plural(m.rushLost, 'message')} of the rush lost. Make room and send another.`,
      );
    }
    const over = m.rushDone === m.rushSent;
    if (m.rushSeconds > RUSH_SECONDS) {
      return notYet(
        over
          ? `All done, but it took ${m.rushSeconds.toFixed(1)} s. Speed things up and send another.`
          : `Over ${RUSH_SECONDS} s with ${m.rushSent - m.rushDone} to go. Speed things up and send another.`,
      );
    }
    if (over) {
      return {
        progress: 1,
        done: true,
        note: `All ${m.rushSent} finished in ${m.rushSeconds.toFixed(1)} s.`,
      };
    }
    return {
      progress: m.rushDone / m.rushSent,
      done: false,
      note: `${m.rushDone} of ${m.rushSent} finished.`,
    };
  },
};

/** Too much work for the consumers, so only the queue's size can keep waits short. */
export const keepThePromise: Challenge<QueueMetrics> = {
  id: 'keep-the-promise',
  title: 'The two-second promise',
  goal: `With ${OVERLOAD_TRAFFIC} or more messages a second and no more than ${OVERLOAD_CONSUMERS} consumers, go ${WAIT_HOLD_SECONDS} seconds with nobody in line for longer than ${MAX_WAIT_SECONDS}.`,
  check(m) {
    const setup = overloadSetup(m);
    if (setup) return notYet(setup);
    if (m.runLongestWait > MAX_WAIT_SECONDS) {
      return notYet(
        `Someone waited ${m.runLongestWait.toFixed(1)} s. How many can be in line if each second clears only so many? Change something and the clock starts over.`,
      );
    }
    const whole = Math.min(Math.floor(m.runSeconds), WAIT_HOLD_SECONDS);
    if (whole >= WAIT_HOLD_SECONDS) {
      return {
        progress: 1,
        done: true,
        note: 'A short line is a short wait, however much is coming in.',
      };
    }
    if (whole === 0 && m.waiting > MAX_LINE) {
      return notYet(`${m.waiting} in line is too many. Let them drain first.`);
    }
    return {
      progress: whole / WAIT_HOLD_SECONDS,
      done: false,
      note: `${whole} s. Longest wait so far: ${m.runLongestWait.toFixed(1)} s.`,
    };
  },
};

/** The same overload, but this time every message matters. */
export const loseNothing: Challenge<QueueMetrics> = {
  id: 'lose-nothing',
  title: 'Lose nothing',
  goal: `With ${OVERLOAD_TRAFFIC} or more messages a second and no more than ${OVERLOAD_CONSUMERS} consumers, go ${LOSSLESS_HOLD_SECONDS} seconds without losing a message or letting the line pass ${MAX_LINE}.`,
  check(m) {
    const setup = overloadSetup(m);
    if (setup) return notYet(setup);
    if (m.runLost > 0) {
      return notYet(
        `${plural(m.runLost, 'message')} lost. Change something and the clock starts over.`,
      );
    }
    if (m.runLongestLine > MAX_LINE) {
      return notYet(`The line passed ${MAX_LINE}. Change something and the clock starts over.`);
    }
    const whole = Math.min(Math.floor(m.runSeconds), LOSSLESS_HOLD_SECONDS);
    if (whole >= LOSSLESS_HOLD_SECONDS) {
      return {
        progress: 1,
        done: true,
        note: 'Nothing lost, nothing piled up. The producer slowed down instead.',
      };
    }
    if (whole === 0 && m.waiting > MAX_LINE) {
      return notYet(`${m.waiting} in line is too many. Let them drain first.`);
    }
    return {
      progress: whole / LOSSLESS_HOLD_SECONDS,
      done: false,
      note: whole === 0 ? 'Here it comes. Watch the line.' : `${whole} s with nothing lost.`,
    };
  },
};
