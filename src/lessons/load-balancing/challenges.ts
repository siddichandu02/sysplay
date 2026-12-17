/**
 * Metrics and challenges for the load balancing lesson. Each challenge is
 * built so one idea wins it: a smarter strategy than round robin, enough
 * capacity after a failure, and a strategy that notices a slow server. The
 * numbers were tuned against the sim with its default seed (see the model
 * tests), so round robin really does fail the first two.
 */
import { formatLatency } from '../../render/scenes/balancerScene';
import type { Strategy } from '../../sim/models/loadBalancer';
import type { Challenge, ChallengeStatus } from '../types';

/** The latency budget every challenge in this lesson uses. */
export const P99_TARGET_MS = 2000;

/** What the sandbox reports a few times a second. */
export interface LoadBalancingMetrics {
  readonly strategy: Strategy;
  /** Requests per second the client is sending. */
  readonly traffic: number;
  readonly serversUp: number;
  readonly serverCount: number;
  /** False while the big server is down. */
  readonly bigUp: boolean;
  /** Servers currently slowed down. */
  readonly slowCount: number;
  readonly p99Ms: number;
  /** Seconds since p99 was last over target, something was dropped, or the learner changed something. */
  readonly steadySeconds: number;
  /** Seconds since the last drop or the learner's last change. */
  readonly calmSeconds: number;
}

const BEAT_MIN_TRAFFIC = 12;
const LOSE_MIN_TRAFFIC = 9;
const NOISY_MIN_TRAFFIC = 10;
const HOLD_SECONDS = 10;
const NOISY_HOLD_SECONDS = 15;

const target = formatLatency(P99_TARGET_MS);

const waiting = (note: string): ChallengeStatus => ({ progress: 0, done: false, note });

/** Progress toward holding for `seconds`, with a note that says why the clock restarts. */
function hold(
  held: number,
  seconds: number,
  doneNote: string,
  overTarget: boolean,
): ChallengeStatus {
  const whole = Math.min(Math.floor(held), seconds);
  if (whole >= seconds) return { progress: 1, done: true, note: doneNote };
  if (whole === 0) {
    return {
      progress: 0,
      done: false,
      note: overTarget ? `p99 is over ${target}. Try another strategy.` : 'Settling in...',
    };
  }
  return { progress: whole / seconds, done: false, note: `${whole} s under the target.` };
}

/** Find a strategy that keeps the tail short where round robin can't. */
export const beatRoundRobin: Challenge<LoadBalancingMetrics> = {
  id: 'beat-round-robin',
  title: 'Beat round robin',
  goal: `With every server healthy and at least ${BEAT_MIN_TRAFFIC} requests/s, keep p99 under ${target} for ${HOLD_SECONDS} seconds.`,
  check(m) {
    if (m.serversUp !== m.serverCount || m.slowCount > 0) {
      return waiting('Bring every server back to full health first.');
    }
    if (m.traffic < BEAT_MIN_TRAFFIC) {
      return waiting(`Turn traffic up to at least ${BEAT_MIN_TRAFFIC} requests/s.`);
    }
    return hold(
      m.steadySeconds,
      HOLD_SECONDS,
      `p99 held under ${target} at ${m.traffic} requests/s.`,
      m.p99Ms > P99_TARGET_MS,
    );
  },
};

/** Lose a small server and still meet the target. */
export const loseAServer: Challenge<LoadBalancingMetrics> = {
  id: 'lose-a-server',
  title: 'Lose a server',
  goal: `Take one server down, then keep p99 under ${target} for ${HOLD_SECONDS} seconds at ${LOSE_MIN_TRAFFIC} requests/s or more.`,
  check(m) {
    if (m.serversUp !== m.serverCount - 1 || m.slowCount > 0) {
      return waiting('Take exactly one server down, and none slowed.');
    }
    if (!m.bigUp) {
      return waiting('Without the big server there is not enough capacity. Take a small one down.');
    }
    if (m.traffic < LOSE_MIN_TRAFFIC) {
      return waiting(`Keep at least ${LOSE_MIN_TRAFFIC} requests/s coming.`);
    }
    return hold(
      m.steadySeconds,
      HOLD_SECONDS,
      `Three servers carried ${m.traffic} requests/s.`,
      m.p99Ms > P99_TARGET_MS,
    );
  },
};

/** A server slows down; only a strategy that watches load copes. */
export const noisyNeighbour: Challenge<LoadBalancingMetrics> = {
  id: 'noisy-neighbour',
  title: 'Noisy neighbour',
  goal: `Slow one server down, then carry ${NOISY_MIN_TRAFFIC} requests/s or more for ${NOISY_HOLD_SECONDS} seconds without dropping a single request.`,
  check(m) {
    if (m.serversUp !== m.serverCount) return waiting('Bring every server back up first.');
    if (m.slowCount !== 1) return waiting('Slow exactly one server down.');
    if (m.traffic < NOISY_MIN_TRAFFIC) {
      return waiting(`Turn traffic up to at least ${NOISY_MIN_TRAFFIC} requests/s.`);
    }
    const whole = Math.min(Math.floor(m.calmSeconds), NOISY_HOLD_SECONDS);
    if (whole >= NOISY_HOLD_SECONDS) {
      return {
        progress: 1,
        done: true,
        note: 'Not one drop. The slow server got only what it could take.',
      };
    }
    return {
      progress: whole / NOISY_HOLD_SECONDS,
      done: false,
      note: whole === 0 ? 'Waiting for a drop-free stretch.' : `${whole} s without a drop.`,
    };
  },
};
