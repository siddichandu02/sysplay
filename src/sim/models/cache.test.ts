/**
 * Caching lesson model: warm-up and hit rate, LRU vs LFU under scans and
 * shifts, TTL expiry, request coalescing after a restart, and write-back vs
 * write-through losses.
 */
import { describe, expect, it } from 'vitest';
import { replay } from '../engine';
import {
  cacheModel,
  createCache,
  DEFAULT_CACHE_CONFIG,
  MAX_CACHE_SLOTS,
  SCAN_KEY_BASE,
  type Cache,
  type CacheConfig,
} from './cache';

/** A cache run for `warmMs` before `act`, then for `ms`; returns the drops and lowest hit rate seen after. */
function after(
  overrides: Partial<CacheConfig>,
  act: (cache: Cache) => void,
  ms = 16_000,
  warmMs = 20_000,
) {
  const cache = createCache(overrides);
  cache.sim.runFor(warmMs);
  const before = cache.snapshot();
  act(cache);
  let lowest = 1;
  const rates: number[] = [];
  for (let t = 0; t < ms; t += 1000) {
    cache.sim.runFor(1000);
    lowest = Math.min(lowest, cache.snapshot().hitRate);
    rates.push(cache.snapshot().hitRate);
  }
  return { cache, drops: cache.snapshot().dropped - before.dropped, lowest, rates };
}

const keys = (cache: Cache) => cache.snapshot().slots.map((slot) => slot.key);

describe('cache', () => {
  it('replays exactly from its seed and inputs', () => {
    const cache = createCache();
    cache.sim.runFor(3000);
    cache.setPolicy('lfu');
    cache.setTtl(5000);
    cache.startScan();
    cache.sim.runFor(2000);
    cache.setWriteMode('write-back');
    cache.setCoalesce(true);
    cache.restart();
    cache.shiftPopularity();
    cache.setCapacity(5);
    cache.sim.runFor(4000);
    const copy = replay(
      cacheModel(DEFAULT_CACHE_CONFIG),
      cache.sim.seed,
      cache.sim.inputs(),
      cache.sim.tick,
    );
    expect(copy.snapshot()).toEqual(cache.snapshot());
  });

  it('warms up and answers most reads once warm', () => {
    const cache = createCache();
    expect(cache.snapshot().slots.every((slot) => slot.key === null)).toBe(true);
    cache.sim.runFor(30_000);
    const snapshot = cache.snapshot();
    expect(snapshot.slots.every((slot) => slot.key !== null)).toBe(true);
    expect(snapshot.hitRate).toBeGreaterThan(0.7);
    expect(snapshot.dbPerSecond).toBeLessThan(snapshot.dbCapacity);
    expect(snapshot.dropped).toBe(0);
  });

  it('keeps the hottest key once warm', () => {
    const cache = createCache();
    cache.sim.runFor(20_000);
    expect(cache.snapshot().slots.some((slot) => slot.rank === 0)).toBe(true);
  });

  it('marks exactly one entry as next out when full', () => {
    const cache = createCache({ policy: 'lfu' });
    cache.sim.runFor(20_000);
    const { slots } = cache.snapshot();
    expect(slots.filter((slot) => slot.nextOut)).toHaveLength(1);
    const next = slots.find((slot) => slot.nextOut);
    expect(next?.uses).toBe(Math.min(...slots.map((slot) => slot.uses)));
  });

  it('a batch scan floods LRU but not LFU', () => {
    const peak = (policy: 'lru' | 'lfu') => {
      const cache = createCache({ policy });
      cache.sim.runFor(20_000);
      cache.startScan();
      let most = 0;
      for (let t = 0; t < 12_000; t += 250) {
        cache.sim.runFor(250);
        most = Math.max(most, keys(cache).filter((key) => (key ?? 0) >= SCAN_KEY_BASE).length);
      }
      return most;
    };
    expect(peak('lru')).toBeGreaterThan(4);
    expect(peak('lfu')).toBeLessThanOrEqual(3);
  });

  it('scan keys pass through without counting against the hit rate', () => {
    const cache = createCache({ traffic: 0 });
    cache.startScan();
    cache.sim.runFor(3000);
    const snapshot = cache.snapshot();
    expect(snapshot.scanning).toBe(true);
    expect(snapshot.hitRate).toBe(0);
    expect(snapshot.slots.some((slot) => (slot.key ?? 0) >= SCAN_KEY_BASE)).toBe(true);
  });

  it('LFU clings to old favourites after a shift, unless entries expire', () => {
    const left = (overrides: Partial<CacheConfig>) => {
      const cache = createCache(overrides);
      cache.sim.runFor(20_000);
      const favourites = keys(cache);
      cache.shiftPopularity();
      cache.sim.runFor(15_000);
      return keys(cache).filter((key) => key !== null && favourites.includes(key)).length;
    };
    expect(left({ policy: 'lfu' })).toBeGreaterThan(4);
    expect(left({ policy: 'lru' })).toBeLessThanOrEqual(2);
    expect(left({ policy: 'lfu', ttlMs: 8000 })).toBeLessThanOrEqual(2);
  });

  it('a restart under heavy traffic fetches hot keys over and over unless misses are coalesced', () => {
    const plain = after({ traffic: 20 }, (cache) => cache.restart(), 6000);
    const coalesced = after({ traffic: 20, coalesce: true }, (cache) => cache.restart(), 6000);
    expect(plain.cache.snapshot().duplicateFetches).toBeGreaterThan(5);
    expect(coalesced.cache.snapshot().duplicateFetches).toBe(0);
    expect(coalesced.drops).toBe(0);
  });

  it('expires entries after their TTL', () => {
    const cache = createCache({ ttlMs: 2000 });
    cache.sim.runFor(10_000);
    cache.setTraffic(0);
    // Long enough for fetches already on their way to land and expire too.
    cache.sim.runFor(5000);
    expect(keys(cache).every((key) => key === null)).toBe(true);
  });

  it('write-back saves writes on the way out, and loses them on a restart', () => {
    const cache = createCache({ writeMode: 'write-back', writeShare: 0.5 });
    cache.sim.runFor(10_000);
    const dirty = cache.snapshot().slots.filter((slot) => slot.dirty).length;
    expect(dirty).toBeGreaterThan(0);
    cache.restart();
    expect(cache.snapshot().lostWrites).toBe(dirty);
  });

  it('write-through never leaves anything unsaved', () => {
    const cache = createCache({ writeShare: 0.5 });
    cache.sim.runFor(10_000);
    expect(cache.snapshot().slots.some((slot) => slot.dirty)).toBe(false);
    cache.restart();
    expect(cache.snapshot().lostWrites).toBe(0);
  });

  it('switching to write-through saves what was dirty', () => {
    const cache = createCache({ writeMode: 'write-back', writeShare: 0.5 });
    cache.sim.runFor(10_000);
    cache.setWriteMode('write-through');
    expect(cache.snapshot().slots.some((slot) => slot.dirty)).toBe(false);
    expect(cache.snapshot().packets.some((packet) => packet.stage === 'flush')).toBe(true);
  });

  it('resizes within bounds and evicts what no longer fits', () => {
    const cache = createCache();
    cache.sim.runFor(10_000);
    cache.setCapacity(3);
    expect(cache.snapshot().capacity).toBe(3);
    cache.setCapacity(99);
    expect(cache.snapshot().capacity).toBe(MAX_CACHE_SLOTS);
    expect(
      keys(cache)
        .slice(3)
        .every((key) => key === null),
    ).toBe(true);
  });
});
