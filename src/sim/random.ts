/**
 * Seeded random numbers. Simulations never call Math.random: they take a
 * seed and draw from this generator, so the same seed always replays the
 * same run. That keeps sims testable and lets a "reset" really reset.
 */

/** A deterministic source of random numbers. */
export interface Rng {
  /** Next number in [0, 1). */
  next(): number;
  /** Time until the next event of a Poisson process with `ratePerSecond`, in ms. */
  exponentialMs(ratePerSecond: number): number;
}

/**
 * Creates a generator from a 32-bit seed. Uses mulberry32: tiny, fast and
 * plenty random for visual simulations (not for anything security related).
 */
export function createRng(seed: number): Rng {
  let state = seed >>> 0;

  function next(): number {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  return {
    next,
    exponentialMs(ratePerSecond) {
      if (ratePerSecond <= 0) return Number.POSITIVE_INFINITY;
      // 1 - next() is in (0, 1], so the log never sees zero.
      return (-Math.log(1 - next()) / ratePerSecond) * 1000;
    },
  };
}
