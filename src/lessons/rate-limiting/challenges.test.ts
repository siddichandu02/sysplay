/**
 * Rate limiting challenges, played on the real sim over many seeds: only the
 * right algorithm holds the line, welcomes the burst or smooths the spikes.
 * Also each challenge's judging rules.
 */
import { describe, expect, it } from 'vitest';
import {
  createRateLimiter,
  LIMITER_TICK_MS,
  type LimiterConfig,
  type RateLimiter,
} from '../../sim/models/rateLimiter';
import type { Challenge, ChallengeStatus } from '../types';
import { holdTheLine, smoothTheSpikes, welcomeTheBurst, type RateLimitMetrics } from './challenges';
import { createLimiterTracker, type LimiterTracker } from './tracker';

/** Seeds and warm-up times to play each case with, so a pass is never down to luck. */
const SEEDS = [7, 11, 23, 42, 99];
const WARM_UPS_MS = [3000, 8650];
const CASES = SEEDS.length * WARM_UPS_MS.length;

/**
 * Plays a challenge on the real model: runs a while, does `act` (the
 * learner's move), then runs until the challenge is done or `ms` runs out.
 */
function play(
  challenge: Challenge<RateLimitMetrics>,
  config: Partial<LimiterConfig>,
  act: (limiter: RateLimiter, tracker: LimiterTracker) => void,
  warmMs: number,
  ms = 25_000,
): ChallengeStatus {
  const limiter = createRateLimiter(config);
  const tracker = createLimiterTracker();
  for (let t = 0; t < warmMs; t += LIMITER_TICK_MS) {
    limiter.tick();
    tracker.observe(limiter.snapshot(), LIMITER_TICK_MS);
  }
  act(limiter, tracker);
  let status: ChallengeStatus = { progress: 0, done: false, note: '' };
  for (let t = 0; t < ms; t += LIMITER_TICK_MS) {
    limiter.tick();
    const report = tracker.observe(limiter.snapshot(), LIMITER_TICK_MS);
    if (report) status = challenge.check(report.metrics);
    if (status.done) break;
  }
  return status;
}

/** Plays every seed and warm-up; returns how many cases finished. */
function passes(
  challenge: Challenge<RateLimitMetrics>,
  config: Partial<LimiterConfig>,
  act: (limiter: RateLimiter, tracker: LimiterTracker) => void,
): number {
  let done = 0;
  for (const seed of SEEDS) {
    for (const warmMs of WARM_UPS_MS) {
      if (play(challenge, { ...config, seed }, act, warmMs).done) done += 1;
    }
  }
  return done;
}

const edge = (limiter: RateLimiter, tracker: LimiterTracker) => {
  tracker.markEdge(limiter.snapshot());
  limiter.sendEdgeBurst();
};
const burst = (limiter: RateLimiter, tracker: LimiterTracker) => {
  tracker.markBurst(limiter.snapshot());
  limiter.sendBurst();
};
const spiky = (limiter: RateLimiter) => limiter.setSpiky(true);

describe('rate limiting challenges on the real sim', () => {
  it('only a sliding window or a leaky bucket holds the line at a window edge', () => {
    expect(passes(holdTheLine, { algorithm: 'fixed-window' }, edge)).toBe(0);
    expect(passes(holdTheLine, { algorithm: 'token-bucket' }, edge)).toBe(0);
    expect(passes(holdTheLine, { algorithm: 'sliding-window' }, edge)).toBe(CASES);
    expect(passes(holdTheLine, { algorithm: 'leaky-bucket' }, edge)).toBe(CASES);
  });

  it('only a token bucket with room to save lets the whole burst straight through', () => {
    expect(passes(welcomeTheBurst, { algorithm: 'fixed-window' }, burst)).toBe(0);
    expect(passes(welcomeTheBurst, { algorithm: 'sliding-window' }, burst)).toBe(0);
    expect(passes(welcomeTheBurst, { algorithm: 'token-bucket' }, burst)).toBe(0);
    expect(passes(welcomeTheBurst, { algorithm: 'leaky-bucket', burst: 20 }, burst)).toBe(0);
    expect(passes(welcomeTheBurst, { algorithm: 'token-bucket', burst: 20 }, burst)).toBe(CASES);
  });

  it('only a leaky bucket smooths the spikes without turning clients away', () => {
    for (const algorithm of ['fixed-window', 'sliding-window', 'token-bucket'] as const) {
      expect(passes(smoothTheSpikes, { algorithm }, spiky)).toBe(0);
    }
    expect(passes(smoothTheSpikes, { algorithm: 'token-bucket', burst: 1 }, spiky)).toBe(0);
    expect(passes(smoothTheSpikes, { algorithm: 'leaky-bucket' }, spiky)).toBe(CASES);
  });
});

const base: RateLimitMetrics = {
  algorithm: 'fixed-window',
  limit: 10,
  burst: 10,
  traffic: 4,
  spiky: false,
  edgePhase: 'none',
  edgeProgress: 0,
  edgePeak: 0,
  edgeLimit: null,
  burstSent: 0,
  burstAllowed: 0,
  burstRejected: 0,
  burstPending: 0,
  burstMaxWaitMs: 0,
  burstLimit: null,
  spikySeconds: 0,
  spikyServerDrops: 0,
  spikyOffered: 0,
  spikyRejected: 0,
};

describe('hold the line', () => {
  const sent = { ...base, edgePhase: 'running' as const, edgeLimit: 10 };

  it('wants the limit at ten before and during the burst', () => {
    expect(holdTheLine.check({ ...base, limit: 6 }).note).toMatch(/limit to 10/);
    expect(holdTheLine.check({ ...sent, edgePhase: 'over', edgeLimit: null }).done).toBe(false);
  });

  it('fails as soon as a second goes over and finishes when the burst is over', () => {
    expect(holdTheLine.check({ ...sent, edgePeak: 17 }).note).toMatch(/17 got through/);
    expect(holdTheLine.check({ ...sent, edgeProgress: 0.5, edgePeak: 9 }).progress).toBe(0.5);
    expect(holdTheLine.check({ ...sent, edgePhase: 'over', edgePeak: 10 }).done).toBe(true);
  });
});

describe('welcome the burst', () => {
  const sent = { ...base, burstSent: 15, burstLimit: 10 };

  it('fails on a turned-away or held request', () => {
    expect(welcomeTheBurst.check({ ...sent, burstRejected: 3 }).note).toMatch(/3 requests/);
    const held = welcomeTheBurst.check({ ...sent, burstAllowed: 15, burstMaxWaitMs: 1400 });
    expect(held.note).toMatch(/1\.4 s/);
  });

  it('fills as the burst goes through and finishes with all of it', () => {
    const half = welcomeTheBurst.check({ ...sent, burstAllowed: 6, burstPending: 9 });
    expect(half.progress).toBeCloseTo(0.4);
    expect(welcomeTheBurst.check({ ...sent, burstAllowed: 15 }).done).toBe(true);
  });
});

describe('smooth the spikes', () => {
  const on = { ...base, spiky: true, spikyOffered: 40 };

  it('needs spiky traffic at the challenge limit', () => {
    expect(smoothTheSpikes.check(base).done).toBe(false);
    expect(smoothTheSpikes.check({ ...on, limit: 12, spikySeconds: 20 }).done).toBe(false);
  });

  it('fails on a server drop or too many turned away, and finishes after fifteen clean seconds', () => {
    expect(smoothTheSpikes.check({ ...on, spikySeconds: 20, spikyServerDrops: 2 }).done).toBe(
      false,
    );
    const strict = smoothTheSpikes.check({ ...on, spikySeconds: 20, spikyRejected: 12 });
    expect(strict.note).toMatch(/30%/);
    expect(smoothTheSpikes.check({ ...on, spikySeconds: 15, spikyRejected: 2 }).done).toBe(true);
  });
});
