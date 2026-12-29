/**
 * Replication challenges, played on the real sim over many seeds: reading your
 * own writes, surviving the leader and saving with a server down. Also the
 * notes and the tracker.
 */
import { describe, expect, it } from 'vitest';
import {
  createReplicaSet,
  MAX_REPLICA_WRITES,
  REPLICA_TICK_MS,
  type ReplicaSet,
} from '../../sim/models/replicaSet';
import type { Challenge, ChallengeStatus } from '../types';
import {
  findYourOwnWrites,
  keepThePromise,
  ON_THEIR_WAY,
  oneServerShort,
  type ReplicaMetrics,
} from './challenges';
import { createReplicaTracker, metricsOf, REPORT_INTERVAL_MS } from './tracker';

/** Seeds and warm-up times to play each case with, so a pass is never down to luck. */
const SEEDS = [7, 11, 23, 42, 99];
const WARM_UPS_MS = [1000, 4650];
const CASES = SEEDS.length * WARM_UPS_MS.length;
const PLAY_MS = 60_000;

type Act = (set: ReplicaSet) => void;

/** Runs a while, does `act` (the learner's move), then plays on until done or out of time. */
function play(
  challenge: Challenge<ReplicaMetrics>,
  act: Act,
  seed: number,
  warmMs: number,
): ChallengeStatus {
  const set = createReplicaSet({ seed });
  const tracker = createReplicaTracker();
  set.sim.runFor(warmMs);
  act(set);
  let status: ChallengeStatus = { progress: 0, done: false, note: '' };
  for (let t = 0; t < PLAY_MS && !status.done; t += REPLICA_TICK_MS) {
    set.tick();
    const metrics = tracker.observe(set.snapshot(), REPLICA_TICK_MS);
    if (metrics) status = challenge.check(metrics);
  }
  return status;
}

/** Plays every seed and warm-up; returns how many cases finished. */
function passes(challenge: Challenge<ReplicaMetrics>, act: Act): number {
  return SEEDS.flatMap((seed) =>
    WARM_UPS_MS.map((warmMs) => play(challenge, act, seed, warmMs)),
  ).filter((status) => status.done).length;
}

/** Busy traffic, then a crash at a moment when enough writes are on their way. */
const crashBusyLeader: Act = (set) => {
  set.setTraffic(MAX_REPLICA_WRITES);
  const onTheirWay = () =>
    Math.min(...set.snapshot().servers.flatMap((s) => (s.leader ? [] : [s.behind])));
  do set.tick();
  while (onTheirWay() < ON_THEIR_WAY);
  set.crash(0);
};

describe('replication challenges on the real sim', () => {
  it('own writes are only found by reading where they have arrived', () => {
    expect(passes(findYourOwnWrites, () => {})).toBe(0);
    expect(passes(findYourOwnWrites, (set) => set.setReadFrom('leader'))).toBe(0);
    // A second copy somewhere doesn't help whoever asks the other follower.
    expect(passes(findYourOwnWrites, (set) => set.setWaitFor('one'))).toBe(0);
    expect(passes(findYourOwnWrites, (set) => set.setReadFrom('caught-up'))).toBe(CASES);
    expect(passes(findYourOwnWrites, (set) => set.setWaitFor('all'))).toBe(CASES);
  });

  it('a promise survives the leader only with a second copy', () => {
    expect(passes(keepThePromise, crashBusyLeader)).toBe(0);
    for (const waitFor of ['one', 'all'] as const) {
      const careful: Act = (set) => {
        set.setWaitFor(waitFor);
        set.sim.runFor(3000);
        crashBusyLeader(set);
      };
      expect(passes(keepThePromise, careful)).toBe(CASES);
    }
  });

  it('only waiting for one follower keeps saving safely with a server down', () => {
    for (const server of [0, 1, 2] as const) {
      const short =
        (waitFor: 'none' | 'one' | 'all'): Act =>
        (set) => {
          set.setWaitFor(waitFor);
          set.crash(server);
        };
      expect(passes(oneServerShort, short('none'))).toBe(0);
      expect(passes(oneServerShort, short('all'))).toBe(0);
      expect(passes(oneServerShort, short('one'))).toBe(CASES);
    }
    expect(passes(oneServerShort, (set) => set.setWaitFor('one'))).toBe(0);
  });
});

const base: ReplicaMetrics = {
  reads: 12,
  staleReads: 5,
  failedReads: 0,
  followerReads: 12,
  readFrom: 'followers',
  waitFor: 'none',
  serverDown: false,
  leaderless: false,
  failover: null,
  safeSavesWhileDown: 0,
};

describe('replication challenge notes', () => {
  it('ask who is safe to read from', () => {
    expect(findYourOwnWrites.check(base).note).toMatch(/Who is safe to ask/);
    expect(findYourOwnWrites.check({ ...base, readFrom: 'leader' }).note).toMatch(/all the work/);
  });

  it('say what a crash cost and what to try next', () => {
    const lost = { ...base, failover: { onTheirWay: 4, savedLost: 4 } };
    expect(keepThePromise.check(lost).note).toMatch(/4 saved writes lost/);
    const quiet = { ...base, waitFor: 'one', failover: { onTheirWay: 1, savedLost: 0 } } as const;
    expect(keepThePromise.check(quiet).note).toMatch(/more writes or a longer delay/);
    expect(keepThePromise.check(quiet).done).toBe(false);
  });

  it('point out the server everyone waits for', () => {
    expect(oneServerShort.check(base).note).toMatch(/down first/);
    const stuck = { ...base, serverDown: true, waitFor: 'all' } as const;
    expect(oneServerShort.check(stuck).note).toMatch(/will not answer/);
  });
});

describe('replication tracker', () => {
  it('reports every interval', () => {
    const tracker = createReplicaTracker();
    const snapshot = createReplicaSet().snapshot();
    expect(tracker.observe(snapshot, REPORT_INTERVAL_MS / 2)).toBeNull();
    expect(tracker.observe(snapshot, REPORT_INTERVAL_MS / 2)).toEqual(metricsOf(snapshot));
  });
});
