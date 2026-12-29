/**
 * hash32 is stable for a name and spreads similar names evenly, which the
 * shard ring relies on.
 */
import { describe, expect, it } from 'vitest';
import { hash32, HASH_SPACE } from './hash';

describe('hash32', () => {
  it('always gives a name the same number, inside the range', () => {
    expect(hash32('user 1')).toBe(hash32('user 1'));
    for (const name of ['', 'a', 'user 1', 'a much longer name']) {
      const hash = hash32(name);
      expect(Number.isInteger(hash)).toBe(true);
      expect(hash).toBeGreaterThanOrEqual(0);
      expect(hash).toBeLessThan(HASH_SPACE);
    }
  });

  it('spreads similar names evenly', () => {
    const buckets = new Array<number>(10).fill(0);
    for (let i = 0; i < 10_000; i += 1) {
      const bucket = Math.floor((hash32(`user ${i}`) / HASH_SPACE) * buckets.length);
      buckets[bucket] = (buckets[bucket] ?? 0) + 1;
    }
    expect(Math.min(...buckets)).toBeGreaterThan(850);
    expect(Math.max(...buckets)).toBeLessThan(1150);
  });
});
