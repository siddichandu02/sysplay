/**
 * Kafka delivery challenges, played on the real sim over many seeds: one
 * charge per payment, sticky rebalancing and a well-fitted session timeout.
 * Also the notes, the tracker and the narration.
 */
import { describe, expect, it } from 'vitest';
import { createConsumerGroup, type ConsumerGroup } from '../../sim/models/consumerGroup';
import type { Challenge, ChallengeStatus } from '../types';
import { goneOrSlow, keepReading, oncePerPayment, type GroupMetrics } from './challenges';
import { describeGroup } from './narration';
import { createGroupTracker, REPORT_INTERVAL_MS } from './tracker';

/** Seeds and warm-up times to play each case with, so a pass is never down to luck. */
const SEEDS = [7, 11, 23, 42, 99];
const WARM_UPS_MS = [0, 2350];
const CASES = SEEDS.length * WARM_UPS_MS.length;
const PLAY_MS = 40_000;

type Act = (group: ConsumerGroup) => void;

/** Sets things up, then does the next move whenever the group is calm, round and round. */
function play(
  challenge: Challenge<GroupMetrics>,
  setUp: Act,
  moves: readonly Act[],
  seed: number,
  warmMs: number,
): boolean {
  const group = createConsumerGroup({ seed });
  const tracker = createGroupTracker();
  group.sim.runFor(warmMs);
  setUp(group);
  let status: ChallengeStatus = { progress: 0, done: false, note: '' };
  let move = 0;
  // One look per report is all a learner gets, and it keeps the many plays fast.
  for (let t = 0; t < PLAY_MS && !status.done; t += REPORT_INTERVAL_MS) {
    if (group.snapshot().calm) moves[move++ % moves.length]?.(group);
    group.sim.runFor(REPORT_INTERVAL_MS);
    const metrics = tracker.observe(group.snapshot(), REPORT_INTERVAL_MS);
    if (metrics) status = challenge.check(metrics);
  }
  return status.done;
}

/** Plays every seed and warm-up; returns how many cases finished. */
function passes(challenge: Challenge<GroupMetrics>, setUp: Act, moves: readonly Act[]): number {
  return SEEDS.flatMap((seed) =>
    WARM_UPS_MS.map((warmMs) => play(challenge, setUp, moves, seed, warmMs)),
  ).filter(Boolean).length;
}

const crash: Act = (group) => group.crash();
const start: Act = (group) => group.start();
const stop: Act = (group) => group.stop();
const freeze: Act = (group) => group.freeze();
const nothing: Act = () => {};

describe('kafka delivery challenges on the real sim', () => {
  it('only a look at the list keeps every payment at one charge', () => {
    const crashes = [crash, start];
    expect(passes(oncePerPayment, nothing, [nothing])).toBe(0);
    expect(passes(oncePerPayment, nothing, crashes)).toBe(0);
    expect(passes(oncePerPayment, (group) => group.setSaveEvery(1), crashes)).toBe(0);
    for (const on of [false, true]) {
      const ahead: Act = (group) => {
        group.setSaveWhen('before');
        group.setCheckFirst(on);
      };
      expect(passes(oncePerPayment, ahead, crashes)).toBe(0);
    }
    for (const every of [1, 4, 8]) {
      const careful: Act = (group) => {
        group.setSaveEvery(every);
        group.setCheckFirst(true);
      };
      expect(passes(oncePerPayment, careful, crashes)).toBe(CASES);
    }
  });

  it('only moving what has to move keeps the rest going', () => {
    const changes = [start, stop];
    expect(passes(keepReading, nothing, changes)).toBe(0);
    const moved: Act = (group) => group.setHandoverStyle('moved');
    expect(passes(keepReading, moved, changes)).toBe(CASES);
    expect(passes(keepReading, moved, [crash, nothing])).toBe(0);
  });

  it('the timeout has to fit between a hiccup and a long wait', () => {
    const tries = [freeze, crash, start];
    const within = (ms: number) => passes(goneOrSlow, (group) => group.setTimeoutMs(ms), tries);
    for (const ms of [1000, 2000, 2500, 5000, 10_000]) expect(within(ms)).toBe(0);
    for (const ms of [3000, 3500, 4000, 4500]) expect(within(ms)).toBe(CASES);
    expect(passes(goneOrSlow, (group) => group.setTimeoutMs(4000), [crash, start])).toBe(0);
  });
});

describe('kafka delivery challenge notes', () => {
  const base: GroupMetrics = createConsumerGroup().snapshot();

  it('say what the bookmark did', () => {
    const { check } = oncePerPayment;
    expect(check({ ...base, chargedTwice: 2 }).note).toMatch(/not saved yet/);
    expect(check({ ...base, chargedTwice: 2, saveEvery: 1 }).note).toMatch(/leaves a gap/);
    expect(check({ ...base, saveWhen: 'before', missed: 1 }).note).toMatch(/never charged/);
    expect(check({ ...base, survived: 2, running: 1 }).note).toMatch(/Start another/);
  });

  it('say which way the timeout is off', () => {
    const { check } = goneOrSlow;
    expect(check({ ...base, freezeKept: false }).note).toMatch(/too short/);
    expect(check({ ...base, crashStalledMs: 9500 }).note).toMatch(/waited 9.5 s/);
    expect(check({ ...base, freezeKept: true }).note).toMatch(/Now crash one/);
  });

  it('count what stood still', () => {
    expect(keepReading.check({ ...base, lastStopped: 6 }).note).toMatch(/All 6 stood still/);
    expect(keepReading.check({ ...base, lastStopped: 3, handoverStyle: 'moved' }).note).toMatch(
      /3 stood still/,
    );
  });
});

describe('kafka delivery tracker and narration', () => {
  it('reports every interval', () => {
    const tracker = createGroupTracker();
    const snapshot = createConsumerGroup().snapshot();
    expect(tracker.observe(snapshot, REPORT_INTERVAL_MS / 2)).toBeNull();
    expect(tracker.observe(snapshot, REPORT_INTERVAL_MS / 2)).not.toBeNull();
    expect(tracker.observe(snapshot, REPORT_INTERVAL_MS / 2)).toBeNull();
  });

  it('tells a crash from a freeze, and counts the harm', () => {
    const group = createConsumerGroup();
    expect(describeGroup(group.snapshot())).toMatch(/3 consumers.*charged exactly once/);
    group.freeze();
    while (group.snapshot().phase !== 'silent') group.tick();
    group.tick();
    expect(describeGroup(group.snapshot())).toMatch(/is frozen. The group waits 2 seconds/);
    while (!group.snapshot().calm) group.tick();
    expect(describeGroup(group.snapshot())).toMatch(/charged twice, 0 missed/);
  });
});
