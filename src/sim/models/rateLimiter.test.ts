/**
 * Rate limiting lesson model: fixed window edge bursts, sliding window and
 * leaky bucket limits, token bucket savings, and the busiest-second count.
 */
import { describe, expect, it } from 'vitest';
import { replay } from '../engine';
import {
  busiestSecond,
  createRateLimiter,
  DEFAULT_LIMITER_CONFIG,
  limiterModel,
  type LimiterConfig,
  type RateLimiter,
} from './rateLimiter';

/** Warms a limiter up, does `act`, runs on for `ms` and returns it with the counters from before. */
function after(overrides: Partial<LimiterConfig>, act: (limiter: RateLimiter) => void, ms = 4000) {
  const limiter = createRateLimiter(overrides);
  limiter.sim.runFor(3000);
  const before = limiter.snapshot();
  act(limiter);
  limiter.sim.runFor(ms);
  return { limiter, before, now: limiter.snapshot() };
}

const edge = (limiter: RateLimiter) => limiter.sendEdgeBurst();
const burst = (limiter: RateLimiter) => limiter.sendBurst();

describe('rate limiter', () => {
  it('replays exactly from its seed and inputs', () => {
    const limiter = createRateLimiter();
    limiter.sim.runFor(2000);
    limiter.setAlgorithm('leaky-bucket');
    limiter.sendBurst();
    limiter.sim.runFor(700);
    limiter.setBurst(4);
    limiter.setSpiky(true);
    limiter.setAlgorithm('token-bucket');
    limiter.sendEdgeBurst();
    limiter.setLimit(6);
    limiter.setTraffic(9);
    limiter.sim.runFor(3000);
    const copy = replay(
      limiterModel(DEFAULT_LIMITER_CONFIG),
      limiter.sim.seed,
      limiter.sim.inputs(),
      limiter.sim.tick,
    );
    expect(copy.snapshot()).toEqual(limiter.snapshot());
  });

  it('lets steady traffic under the limit straight through', () => {
    for (const algorithm of ['fixed-window', 'sliding-window', 'token-bucket'] as const) {
      const limiter = createRateLimiter({ algorithm, traffic: 3 });
      limiter.sim.runFor(20_000);
      const snapshot = limiter.snapshot();
      expect(snapshot.offered).toBeGreaterThan(40);
      expect(snapshot.rejected).toBe(0);
      expect(snapshot.serverDrops).toBe(0);
    }
  });

  it('turns away what is over the limit', () => {
    const limiter = createRateLimiter({ algorithm: 'sliding-window', traffic: 20 });
    limiter.sim.runFor(20_000);
    const { allowed, rejected } = limiter.snapshot();
    expect(rejected).toBeGreaterThan(allowed * 0.6);
    expect(allowed / 20).toBeLessThanOrEqual(10.5);
  });

  it('lets an edge burst through a fixed window at nearly twice the limit', () => {
    const { before, now } = after({ algorithm: 'fixed-window' }, edge);
    expect(busiestSecond(now.decisions, before.timeMs)).toBeGreaterThan(15);
  });

  it('never lets more than the limit through in any second with a sliding window or leaky bucket', () => {
    for (const algorithm of ['sliding-window', 'leaky-bucket'] as const) {
      const { now } = after({ algorithm, traffic: 8 }, edge);
      expect(busiestSecond(now.decisions)).toBe(10);
    }
  });

  it('spends saved tokens on a burst, with no waiting', () => {
    const { now } = after({ algorithm: 'token-bucket', burst: 20 }, burst);
    expect(now.lastBurst).toMatchObject({ sent: 15, allowed: 15, rejected: 0, maxWaitMs: 0 });
  });

  it('lines a burst up in the leaky bucket and lets it out at a steady pace', () => {
    const limiter = createRateLimiter({ algorithm: 'leaky-bucket', burst: 20 });
    limiter.sim.runFor(3000);
    limiter.sendBurst();
    limiter.sim.runFor(800);
    expect(limiter.snapshot().held).toBeGreaterThan(5);
    limiter.sim.runFor(3000);
    const { lastBurst } = limiter.snapshot();
    expect(lastBurst.allowed).toBe(15);
    expect(lastBurst.maxWaitMs).toBeGreaterThan(1000);
  });

  it('refuses a burst bigger than the window has room for', () => {
    const { now } = after({ algorithm: 'sliding-window' }, burst);
    expect(now.lastBurst.rejected).toBeGreaterThan(4);
    expect(now.lastBurst.pending).toBe(0);
  });

  it('overflows the server with spikes unless the leaky bucket smooths them', () => {
    const spiky = { spiky: true, traffic: 4 };
    const sliding = after({ ...spiky, algorithm: 'sliding-window' }, () => {}, 10_000);
    expect(sliding.now.serverDrops).toBeGreaterThan(3);
    const leaky = after({ ...spiky, algorithm: 'leaky-bucket' }, () => {}, 10_000);
    expect(leaky.now.serverDrops).toBe(0);
  });

  it('turns away whoever no longer fits when the line gets shorter', () => {
    const limiter = createRateLimiter({ algorithm: 'leaky-bucket', burst: 20 });
    limiter.sendBurst();
    limiter.sim.runFor(900);
    const held = limiter.snapshot().held;
    limiter.setBurst(3);
    expect(limiter.snapshot().held).toBe(3);
    expect(limiter.snapshot().rejected).toBeGreaterThanOrEqual(held - 3);
  });

  it('counts the fixed window from zero each second', () => {
    const limiter = createRateLimiter({ traffic: 20 });
    limiter.sim.runFor(1950);
    expect(limiter.snapshot().windowCount).toBe(10);
    limiter.sim.runFor(50);
    expect(limiter.snapshot().windowCount).toBeLessThan(10);
  });
});

describe('busiest second', () => {
  const allowedAt = (...times: number[]) => times.map((atMs) => ({ atMs, allowed: true }));

  it('counts the most allowed requests less than a second apart', () => {
    expect(busiestSecond(allowedAt(0, 100, 900, 1000, 1050))).toBe(4);
    expect(busiestSecond([...allowedAt(0, 10), { atMs: 20, allowed: false }])).toBe(2);
    expect(busiestSecond(allowedAt(0, 100, 900), 50)).toBe(2);
  });
});
