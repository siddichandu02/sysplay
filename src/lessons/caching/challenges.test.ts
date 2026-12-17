import { describe, expect, it } from 'vitest';
import { CACHE_TICK_MS, createCache, type Cache, type CacheConfig } from '../../sim/models/cache';
import type { Challenge } from '../types';
import { followTheTrend, stopTheStampede, surviveAScan, type CachingMetrics } from './challenges';
import { createCacheTracker, type CacheTracker } from './tracker';

/**
 * Plays a challenge on the real model: warms the cache up, does `act` (the
 * learner's move), then runs until the challenge is done or `ms` runs out.
 */
function play(
  challenge: Challenge<CachingMetrics>,
  overrides: Partial<CacheConfig>,
  act: (cache: Cache, tracker: CacheTracker) => void,
  ms = 30_000,
) {
  const cache = createCache(overrides);
  const tracker = createCacheTracker();
  const advance = (forMs: number, stopWhenDone: boolean) => {
    let status = challenge.check(
      tracker.observe(cache.snapshot(), 1000)?.metrics as CachingMetrics,
    );
    for (let t = 0; t < forMs; t += CACHE_TICK_MS) {
      cache.tick();
      const report = tracker.observe(cache.snapshot(), CACHE_TICK_MS);
      if (report) status = challenge.check(report.metrics);
      if (stopWhenDone && status.done) break;
    }
    return status;
  };
  advance(20_000, false);
  act(cache, tracker);
  return advance(ms, true);
}

const shift = (cache: Cache, tracker: CacheTracker) => {
  tracker.markShift(cache.snapshot().timeMs);
  cache.shiftPopularity();
};
const restart = (cache: Cache, tracker: CacheTracker) => {
  const snapshot = cache.snapshot();
  tracker.markRestart(snapshot.timeMs, snapshot.dropped, snapshot.traffic);
  cache.restart();
};

describe('caching challenges on the real sim', () => {
  it('a scan beats LRU and not LFU', () => {
    const lru = play(surviveAScan, { policy: 'lru' }, (cache) => cache.startScan());
    expect(lru.done).toBe(false);
    expect(lru.note).toMatch(/dropped/);
    expect(play(surviveAScan, { policy: 'lfu' }, (cache) => cache.startScan()).done).toBe(true);
  });

  it('LFU without a TTL cannot follow the trend; LRU or a TTL can', () => {
    expect(play(followTheTrend, { policy: 'lfu' }, shift).done).toBe(false);
    expect(play(followTheTrend, { policy: 'lru' }, shift).done).toBe(true);
    expect(play(followTheTrend, { policy: 'lfu', ttlMs: 8000 }, shift).done).toBe(true);
  });

  it('only coalescing survives a restart at 20 requests/s', () => {
    const plain = play(stopTheStampede, { traffic: 20 }, restart);
    expect(plain.done).toBe(false);
    expect(plain.note).toMatch(/dropped/);
    expect(play(stopTheStampede, { traffic: 20, coalesce: true }, restart).done).toBe(true);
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
  scanDrops: 0,
  scanMinTraffic: 12,
  shifted: false,
  trendHoldSeconds: 0,
  restarted: false,
  secondsSinceRestart: 0,
  dropsSinceRestart: 0,
  restartMinTraffic: 20,
};

describe('survive a scan', () => {
  it('asks for enough traffic before a scan', () => {
    expect(surviveAScan.check({ ...base, traffic: 6 }).note).toMatch(/at least 12/);
  });

  it('does not count a scan run on low traffic', () => {
    const status = surviveAScan.check({ ...base, scanPhase: 'over', scanMinTraffic: 8 });
    expect(status.done).toBe(false);
  });

  it('fills as the scan goes and finishes when it is over', () => {
    const running = surviveAScan.check({ ...base, scanPhase: 'running', scanProgress: 0.4 });
    expect(running.progress).toBeCloseTo(0.4);
    expect(surviveAScan.check({ ...base, scanPhase: 'over', scanProgress: 1 }).done).toBe(true);
  });
});

describe('follow the trend', () => {
  it('needs a shift, on eight slots or fewer', () => {
    expect(followTheTrend.check({ ...base, trendHoldSeconds: 20 }).done).toBe(false);
    const big = followTheTrend.check({
      ...base,
      shifted: true,
      capacity: 12,
      trendHoldSeconds: 20,
    });
    expect(big.done).toBe(false);
  });

  it('fills over eight seconds of holding', () => {
    const half = followTheTrend.check({ ...base, shifted: true, trendHoldSeconds: 4.5 });
    expect(half.progress).toBeCloseTo(0.5);
    expect(followTheTrend.check({ ...base, shifted: true, trendHoldSeconds: 8 }).done).toBe(true);
  });
});

describe('stop the stampede', () => {
  const restarted = { ...base, traffic: 20, restarted: true };

  it('needs a restart at full traffic', () => {
    expect(stopTheStampede.check({ ...base, secondsSinceRestart: 20 }).done).toBe(false);
    const low = stopTheStampede.check({
      ...restarted,
      restartMinTraffic: 12,
      secondsSinceRestart: 20,
    });
    expect(low.done).toBe(false);
  });

  it('finishes after eight drop-free seconds', () => {
    expect(stopTheStampede.check({ ...restarted, secondsSinceRestart: 8 }).done).toBe(true);
    const dropped = stopTheStampede.check({
      ...restarted,
      secondsSinceRestart: 8,
      dropsSinceRestart: 2,
    });
    expect(dropped.done).toBe(false);
  });
});
