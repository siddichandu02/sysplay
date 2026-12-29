/**
 * The seeded random source: same seed, same sequence; values in [0, 1);
 * exponential gaps that average to the asked rate.
 */
import { describe, expect, it } from 'vitest';
import { createRng } from './random';

describe('createRng', () => {
  it('replays the same sequence for the same seed', () => {
    const a = createRng(42);
    const b = createRng(42);
    const draws = Array.from({ length: 5 }, () => [a.next(), b.next()]);
    for (const [x, y] of draws) expect(x).toBe(y);
  });

  it('gives different sequences for different seeds', () => {
    expect(createRng(1).next()).not.toBe(createRng(2).next());
  });

  it('stays in [0, 1)', () => {
    const rng = createRng(9);
    for (let i = 0; i < 1000; i += 1) {
      const value = rng.next();
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
  });

  it('averages exponential gaps near 1000 / rate', () => {
    const rng = createRng(3);
    const samples = 4000;
    let total = 0;
    for (let i = 0; i < samples; i += 1) total += rng.exponentialMs(4);
    expect(total / samples).toBeGreaterThan(230);
    expect(total / samples).toBeLessThan(270);
  });

  it('never fires for a zero rate', () => {
    expect(createRng(1).exponentialMs(0)).toBe(Number.POSITIVE_INFINITY);
  });
});
