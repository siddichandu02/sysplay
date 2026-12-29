/**
 * Queue challenges, played on the real sim over many seeds: only more
 * consumers, a short queue or back-pressure passes its challenge. Also each
 * challenge's judging rules.
 */
import { describe, expect, it } from 'vitest';
import {
  createWorkQueue,
  DEFAULT_QUEUE_CONFIG,
  QUEUE_TICK_MS,
  type QueueConfig,
  type WorkQueue,
} from '../../sim/models/workQueue';
import type { Challenge, ChallengeStatus } from '../types';
import {
  clearTheRush,
  keepThePromise,
  loseNothing,
  RUSH_MESSAGES,
  type QueueMetrics,
} from './challenges';
import { createQueueTracker } from './tracker';

/** Seeds and warm-up times to play each case with, so a pass is never down to luck. */
const SEEDS = [7, 11, 23, 42, 99];
const WARM_UPS_MS = [3000, 8650];
const CASES = SEEDS.length * WARM_UPS_MS.length;

/**
 * Plays a challenge on the real model: runs a while, does `act` (the
 * learner's move), then runs until the challenge is done or time runs out.
 */
function play(
  challenge: Challenge<QueueMetrics>,
  config: Partial<QueueConfig>,
  act: (queue: WorkQueue) => void,
  warmMs: number,
  ms = 25_000,
): ChallengeStatus {
  const queue = createWorkQueue(config);
  const tracker = createQueueTracker();
  for (let t = 0; t < warmMs; t += QUEUE_TICK_MS) {
    queue.tick();
    tracker.observe(queue.snapshot(), QUEUE_TICK_MS);
  }
  act(queue);
  let status: ChallengeStatus = { progress: 0, done: false, note: '' };
  for (let t = 0; t < ms; t += QUEUE_TICK_MS) {
    queue.tick();
    const report = tracker.observe(queue.snapshot(), QUEUE_TICK_MS);
    if (report) status = challenge.check(report.metrics);
    if (status.done) break;
  }
  return status;
}

/** Plays every seed and warm-up; returns how many cases finished. */
function passes(
  challenge: Challenge<QueueMetrics>,
  config: Partial<QueueConfig>,
  act: (queue: WorkQueue) => void,
): number {
  let done = 0;
  for (const seed of SEEDS) {
    for (const warmMs of WARM_UPS_MS) {
      if (play(challenge, { ...config, seed }, act, warmMs).done) done += 1;
    }
  }
  return done;
}

const rush = (queue: WorkQueue) => queue.sendRush();
const overload = (queue: WorkQueue) => queue.setTraffic(10);

describe('queue challenges on the real sim', () => {
  it('sends the rush the challenge talks about', () => {
    expect(DEFAULT_QUEUE_CONFIG.rushSize).toBe(RUSH_MESSAGES);
  });

  it('only more consumers clear the rush in time', () => {
    expect(passes(clearTheRush, { consumers: 3 }, rush)).toBe(0);
    expect(passes(clearTheRush, { consumers: 3, policy: 'block' }, rush)).toBe(0);
    expect(passes(clearTheRush, { consumers: 6, policy: 'drop', capacity: 6 }, rush)).toBe(0);
    expect(passes(clearTheRush, { consumers: 6, slow: true }, rush)).toBe(0);
    expect(passes(clearTheRush, { consumers: 6 }, rush)).toBe(CASES);
  });

  it('only a queue of twelve or fewer keeps the two-second promise', () => {
    expect(passes(keepThePromise, { policy: 'keep' }, overload)).toBe(0);
    for (const policy of ['drop', 'block'] as const) {
      expect(passes(keepThePromise, { policy, capacity: 20 }, overload)).toBe(0);
      expect(passes(keepThePromise, { policy, capacity: 12 }, overload)).toBe(CASES);
    }
  });

  it('only back-pressure loses nothing without piling up', () => {
    expect(passes(loseNothing, { policy: 'keep' }, overload)).toBe(0);
    expect(passes(loseNothing, { policy: 'drop', capacity: 20 }, overload)).toBe(0);
    expect(passes(loseNothing, { policy: 'block', capacity: 20 }, overload)).toBe(CASES);
  });

  it('lets a learner recover from a backlog instead of starting from scratch', () => {
    const rescue = (queue: WorkQueue) => {
      queue.setPolicy('block');
      queue.setCapacity(12);
    };
    const config = { traffic: 10, policy: 'keep' as const };
    expect(play(loseNothing, config, rescue, 9000, 40_000).done).toBe(true);
    expect(play(keepThePromise, config, rescue, 9000, 40_000).done).toBe(true);
  });
});

const base: QueueMetrics = {
  policy: 'keep',
  capacity: 20,
  traffic: 10,
  consumers: 3,
  waiting: 0,
  rushSent: 0,
  rushDone: 0,
  rushLost: 0,
  rushSeconds: 0,
  runSeconds: 0,
  runLongestWait: 0,
  runLongestLine: 0,
  runLost: 0,
};

describe('clear the rush', () => {
  const sent = { ...base, rushSent: 30, rushSeconds: 2 };

  it('fills as the rush is worked off and finishes with all of it', () => {
    expect(clearTheRush.check(base).note).toMatch(/Send a rush/);
    expect(clearTheRush.check({ ...sent, rushDone: 15 }).progress).toBeCloseTo(0.5);
    expect(clearTheRush.check({ ...sent, rushDone: 30 }).done).toBe(true);
  });

  it('fails on a lost message or a late finish', () => {
    expect(clearTheRush.check({ ...sent, rushDone: 29, rushLost: 1 }).note).toMatch(/1 message of/);
    const late = clearTheRush.check({ ...sent, rushDone: 30, rushSeconds: 5.3 });
    expect(late.done).toBe(false);
    expect(late.note).toMatch(/5\.3 s/);
  });
});

describe('overload challenges', () => {
  it.each([keepThePromise, loseNothing])('$id wants the overload set up first', (challenge) => {
    const run = { ...base, runSeconds: 30 };
    expect(challenge.check({ ...run, traffic: 6 }).note).toMatch(/traffic up to 10/);
    expect(challenge.check({ ...run, consumers: 5 }).note).toMatch(/No more than 3/);
    expect(challenge.check({ ...base, waiting: 35 }).note).toMatch(/35 in line/);
    expect(challenge.check(run).done).toBe(true);
  });

  it('fails the promise on one long wait', () => {
    const late = keepThePromise.check({ ...base, runSeconds: 20, runLongestWait: 2.4 });
    expect(late.done).toBe(false);
    expect(late.note).toMatch(/2\.4 s/);
  });

  it('fails on a loss or a line that grew too long', () => {
    expect(loseNothing.check({ ...base, runSeconds: 20, runLost: 2 }).note).toMatch(/2 messages/);
    expect(loseNothing.check({ ...base, runSeconds: 20, runLongestLine: 21 }).done).toBe(false);
  });
});
