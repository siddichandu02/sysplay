/**
 * The first lesson's metrics and challenges. The sandbox reports a few
 * numbers; each challenge turns them into progress and a short note. Pure
 * functions, so they are tested without drawing anything.
 */
import type { Challenge } from '../types';

/** What the sandbox reports a few times a second. */
export interface FirstSystemMetrics {
  /** Requests per second the client is sending. */
  readonly traffic: number;
  readonly serversUp: number;
  readonly serverCount: number;
  /** Requests dropped in the last couple of seconds. */
  readonly recentDrops: number;
  /** Seconds since the last drop or the last change the learner made, whichever is later. */
  readonly calmSeconds: number;
}

/** Traffic where three servers usually start dropping; used to show progress toward it. */
const BREAKING_TRAFFIC = 10;
/** How long two servers have to hold up, in seconds. */
const HOLD_SECONDS = 10;
/** Below this, "survive on two" would be too easy to be worth anything. */
const HOLD_MIN_TRAFFIC = 4;

/** Push the healthy cluster until it drops work. */
export const breakingPoint: Challenge<FirstSystemMetrics> = {
  id: 'breaking-point',
  title: 'Find the breaking point',
  goal: 'With every server up, raise the traffic until requests start getting dropped.',
  check({ traffic, serversUp, serverCount, recentDrops }) {
    const allUp = serversUp === serverCount;
    if (allUp && recentDrops > 0) {
      return {
        progress: 1,
        done: true,
        note: `Found it: ${traffic} requests/s is too much for ${serverCount}.`,
      };
    }
    if (!allUp) return { progress: 0, done: false, note: 'Bring every server back first.' };
    return {
      progress: Math.min(traffic / BREAKING_TRAFFIC, 0.95),
      done: false,
      note: `${traffic} requests/s and holding. Push harder.`,
    };
  },
};

/** Find a load two servers can carry. */
export const surviveOnTwo: Challenge<FirstSystemMetrics> = {
  id: 'survive-on-two',
  title: 'Survive on two',
  goal: `Take one server down, then find a traffic level of at least ${HOLD_MIN_TRAFFIC} requests/s that the other two carry for ${HOLD_SECONDS} seconds without a drop.`,
  check({ traffic, serversUp, serverCount, calmSeconds }) {
    if (serversUp !== serverCount - 1) {
      return { progress: 0, done: false, note: 'Take exactly one server down to start.' };
    }
    if (traffic < HOLD_MIN_TRAFFIC) {
      return {
        progress: 0,
        done: false,
        note: `Too easy. Send at least ${HOLD_MIN_TRAFFIC} requests/s.`,
      };
    }
    const held = Math.min(Math.floor(calmSeconds), HOLD_SECONDS);
    if (held >= HOLD_SECONDS) {
      return { progress: 1, done: true, note: `Two servers held ${traffic} requests/s.` };
    }
    return {
      progress: held / HOLD_SECONDS,
      done: false,
      note: held === 0 ? 'Waiting for a calm stretch.' : `${held} s without a drop.`,
    };
  },
};
