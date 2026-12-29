/**
 * Sharding challenges, played on the real sim over many seeds: a ring that
 * moves few keys, many points for fair shares, and spreading a viral key. Also
 * the notes and the tracker.
 */
import { describe, expect, it } from 'vitest';
import {
  createShardRing,
  MAX_POINTS,
  SHARD_TICK_MS,
  type ShardRing,
} from '../../sim/models/shardRing';
import type { Challenge, ChallengeStatus } from '../types';
import { fairShares, goneViral, makeRoom, type ShardMetrics } from './challenges';
import { createShardTracker, metricsOf, REPORT_INTERVAL_MS } from './tracker';

/** Seeds and warm-up times to play each case with, so a pass is never down to luck. */
const SEEDS = [7, 11, 23, 42, 99];
const WARM_UPS_MS = [0, 2350];
const CASES = SEEDS.length * WARM_UPS_MS.length;
const PLAY_MS = 15_000;

type Act = (ring: ShardRing) => void;

/** Runs a while, does `act` (the learner's move), then plays on until done or out of time. */
function play(challenge: Challenge<ShardMetrics>, act: Act, seed: number, warmMs: number): boolean {
  const ring = createShardRing({ seed });
  const tracker = createShardTracker();
  ring.sim.runFor(warmMs);
  act(ring);
  let status: ChallengeStatus = { progress: 0, done: false, note: '' };
  for (let t = 0; t < PLAY_MS && !status.done; t += SHARD_TICK_MS) {
    ring.tick();
    const metrics = tracker.observe(ring.snapshot(), SHARD_TICK_MS);
    if (metrics) status = challenge.check(metrics);
  }
  return status.done;
}

/** Plays every seed and warm-up; returns how many cases finished. */
function passes(challenge: Challenge<ShardMetrics>, act: Act): number {
  return SEEDS.flatMap((seed) =>
    WARM_UPS_MS.map((warmMs) => play(challenge, act, seed, warmMs)),
  ).filter(Boolean).length;
}

/** Switches to the ring and grows from four servers to `servers`. */
const growRing =
  (points: number, servers: number): Act =>
  (ring) => {
    ring.setPlacement('ring');
    ring.setPoints(points);
    for (let count = 4; count < servers; count += 1) ring.addServer();
  };

describe('sharding challenges on the real sim', () => {
  it('only a ring makes room without moving most keys', () => {
    expect(passes(makeRoom, () => {})).toBe(0);
    expect(passes(makeRoom, (ring) => ring.addServer())).toBe(0);
    expect(passes(makeRoom, (ring) => ring.setPlacement('ring'))).toBe(0);
    for (const points of [1, 4, 16, MAX_POINTS]) {
      expect(passes(makeRoom, growRing(points, 5))).toBe(CASES);
    }
  });

  it('shares only even out with many points', () => {
    expect(passes(fairShares, (ring) => ring.addServer())).toBe(0);
    expect(passes(fairShares, growRing(MAX_POINTS, 4))).toBe(0);
    for (const points of [1, 2, 4, 8]) expect(passes(fairShares, growRing(points, 5))).toBe(0);
    for (const points of [16, 24, 28, MAX_POINTS]) {
      expect(passes(fairShares, growRing(points, 5))).toBe(CASES);
      expect(passes(fairShares, growRing(points, 6))).toBe(CASES);
    }
  });

  it('a viral key needs several servers, not a better place', () => {
    const viral =
      (act: Act): Act =>
      (ring) => {
        ring.setHot(true);
        act(ring);
      };
    const moreServers: Act = (ring) => {
      ring.addServer();
      ring.addServer();
    };
    const lessTraffic: Act = (ring) => ring.setTraffic(6);
    for (const act of [moreServers, growRing(MAX_POINTS, 6), lessTraffic]) {
      expect(passes(goneViral, viral(act))).toBe(0);
    }
    for (const copies of [3, 4]) {
      const share: Act = (ring) => ring.setHotCopies(copies);
      const shareOnRing: Act = (ring) => {
        growRing(MAX_POINTS, 4)(ring);
        share(ring);
      };
      expect(passes(goneViral, viral(share))).toBe(CASES);
      expect(passes(goneViral, viral(shareOnRing))).toBe(CASES);
    }
  });
});

describe('sharding challenge notes', () => {
  const base = metricsOf(createShardRing().snapshot());

  it('count what the remainder rule moved', () => {
    const moved = { ...base, lastChange: { kind: 'add', moved: 97 } } as const;
    expect(makeRoom.check(moved).note).toMatch(/97 keys had to move/);
    expect(makeRoom.check({ ...base, placement: 'ring', servers: 6 }).note).toMatch(/Remove/);
  });

  it('say how far from fair the shares are', () => {
    const lumpy = { ...base, placement: 'ring', servers: 5, fullest: 1.54 } as const;
    expect(fairShares.check(lumpy).note).toMatch(/54% more/);
  });

  it('do not accept less traffic as a fix', () => {
    expect(goneViral.check({ ...base, hot: true, requestsPerSecond: 4 }).note).toMatch(/not a fix/);
  });
});

describe('sharding tracker', () => {
  it('reports every interval', () => {
    const tracker = createShardTracker();
    const snapshot = createShardRing().snapshot();
    expect(tracker.observe(snapshot, REPORT_INTERVAL_MS / 2)).toBeNull();
    expect(tracker.observe(snapshot, REPORT_INTERVAL_MS / 2)).toEqual(metricsOf(snapshot));
  });
});
