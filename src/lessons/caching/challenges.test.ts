/**
 * Caching challenges, played on the real sim over many seeds: only the right
 * idea passes (LFU through a scan, a TTL after a shift, coalescing after a
 * restart) and the tempting ones fail. Also each challenge's judging rules.
 */
import { describe, expect, it } from 'vitest';
import { CACHE_TICK_MS, createCache, type Cache, type CacheConfig } from '../../sim/models/cache';
import type { Challenge, ChallengeStatus } from '../types';
import { followTheTrend, stopTheStampede, surviveAScan, type CachingMetrics } from './challenges';
import { createCacheTracker, type CacheTracker } from './tracker';

/** Seeds and warm-up times to play each case with, so a pass is never down to luck. */
const SEEDS = [7, 11, 23, 42, 99];
const WARM_UPS_MS = [10_000, 25_000];

/**
 * Plays a challenge on the real model: warms the cache up, does `act` (the
 * learner's move), then runs until the challenge is done or `ms` runs out.
 */
function play(
  challenge: Challenge<CachingMetrics>,
  config: Partial<CacheConfig>,
  act: (cache: Cache, tracker: CacheTracker) => void,
  warmMs: number,
  ms = 30_000,
): ChallengeStatus {
  const cache = createCache(config);
  const tracker = createCacheTracker();
  cache.sim.runFor(warmMs);
  act(cache, tracker);
  let status: ChallengeStatus = { progress: 0, done: false, note: '' };
  for (let t = 0; t < ms; t += CACHE_TICK_MS) {
    cache.tick();
    const report = tracker.observe(cache.snapshot(), CACHE_TICK_MS);
    if (report) status = challenge.check(report.metrics);
    if (status.done) break;
  }
  return status;
}

/** Plays every seed and warm-up; returns how many cases finished. */
function passes(
  challenge: Challenge<CachingMetrics>,
  config: Partial<CacheConfig>,
  act: (cache: Cache, tracker: CacheTracker) => void,
): number {
  let done = 0;
  for (const seed of SEEDS) {
    for (const warmMs of WARM_UPS_MS) {
      if (play(challenge, { ...config, seed }, act, warmMs).done) done += 1;
    }
  }
  return done;
}

const CASES = SEEDS.length * WARM_UPS_MS.length;
const scan = (cache: Cache) => cache.startScan();
const shift = (cache: Cache, tracker: CacheTracker) => {
  tracker.markShift(cache.snapshot());
  cache.shiftPopularity();
};
const restart = (cache: Cache, tracker: CacheTracker) => {
  tracker.markRestart(cache.snapshot());
  cache.restart();
};

describe('caching challenges on the real sim', () => {
  it('a scan floods LRU every time and LFU never', () => {
    expect(passes(surviveAScan, { policy: 'lru' }, scan)).toBe(0);
    expect(passes(surviveAScan, { policy: 'lfu' }, scan)).toBe(CASES);
  });

  it('LFU without a TTL never lets go of old favourites; LRU or a TTL always does', () => {
    expect(passes(followTheTrend, { policy: 'lfu' }, shift)).toBe(0);
    expect(passes(followTheTrend, { policy: 'lru' }, shift)).toBe(CASES);
    expect(passes(followTheTrend, { policy: 'lfu', ttlMs: 10_000 }, shift)).toBe(CASES);
  });

  it('only coalescing gets a restart at 20 requests/s through', () => {
    expect(passes(stopTheStampede, { traffic: 20 }, restart)).toBe(0);
    expect(passes(stopTheStampede, { traffic: 20, coalesce: true }, restart)).toBe(CASES);
  });
});

const base: CachingMetrics = {
  policy: 'lru',
  ttlMs: 0,
  coalesce: false,
  traffic: 12,
  capacity: 8,
  hitRate: 0.8,
  scanPhase: 'none',
  scanProgress: 0,
  scanSlots: 0,
  scanPeakSlots: 0,
  scanSameSize: true,
  scanCapacity: 8,
  shifted: false,
  favouritesAtShift: 0,
  favouritesLeft: 0,
  restarted: false,
  restartHitRate: 0.8,
  secondsSinceRestart: 0,
  dropsSinceRestart: 0,
  duplicatesSinceRestart: 0,
  restartMinTraffic: 20,
};

describe('survive a scan', () => {
  it('wants the usual cache size, before and during the scan', () => {
    expect(surviveAScan.check({ ...base, capacity: 4 }).note).toMatch(/8 keys/);
    const resized = surviveAScan.check({ ...base, scanPhase: 'over', scanSameSize: false });
    expect(resized.done).toBe(false);
  });

  it('fails as soon as scan keys take too many slots', () => {
    const status = surviveAScan.check({ ...base, scanPhase: 'running', scanPeakSlots: 5 });
    expect(status.done).toBe(false);
    expect(status.note).toMatch(/5 of 8/);
  });

  it('fills as the scan goes and finishes when it is over', () => {
    const running = surviveAScan.check({ ...base, scanPhase: 'running', scanProgress: 0.4 });
    expect(running.progress).toBeCloseTo(0.4);
    expect(surviveAScan.check({ ...base, scanPhase: 'over', scanPeakSlots: 3 }).done).toBe(true);
  });
});

describe('follow the trend', () => {
  const shifted = { ...base, shifted: true, favouritesAtShift: 8 };

  it('needs a shift on a warm cache', () => {
    expect(followTheTrend.check(base).done).toBe(false);
    const cold = followTheTrend.check({ ...shifted, favouritesAtShift: 2 });
    expect(cold.note).toMatch(/cold/);
  });

  it('fills as old favourites leave and finishes at two', () => {
    expect(followTheTrend.check({ ...shifted, favouritesLeft: 5 }).progress).toBeCloseTo(0.5);
    expect(followTheTrend.check({ ...shifted, favouritesLeft: 2 }).done).toBe(true);
  });
});

describe('stop the stampede', () => {
  const restarted = { ...base, traffic: 20, restarted: true };

  it('needs a restart of a warm cache at full traffic', () => {
    expect(stopTheStampede.check({ ...base, secondsSinceRestart: 20 }).done).toBe(false);
    const low = stopTheStampede.check({
      ...restarted,
      restartMinTraffic: 12,
      secondsSinceRestart: 20,
    });
    expect(low.done).toBe(false);
    const cold = stopTheStampede.check({
      ...restarted,
      restartHitRate: 0.2,
      secondsSinceRestart: 20,
    });
    expect(cold.note).toMatch(/cold/);
  });

  it('fails on a duplicate fetch or a drop, and finishes after eight clean seconds', () => {
    expect(stopTheStampede.check({ ...restarted, secondsSinceRestart: 8 }).done).toBe(true);
    const dupes = stopTheStampede.check({
      ...restarted,
      secondsSinceRestart: 8,
      duplicatesSinceRestart: 3,
    });
    expect(dupes.note).toMatch(/3 times/);
    const dropped = stopTheStampede.check({
      ...restarted,
      secondsSinceRestart: 8,
      dropsSinceRestart: 1,
    });
    expect(dropped.note).toMatch(/1 request dropped/);
  });
});
