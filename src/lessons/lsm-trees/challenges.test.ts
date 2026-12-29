/**
 * LSM tree challenges, played on the real sim over many seeds: the log after a
 * crash, a pile nobody merges and Bloom filters. Also the notes and the
 * tracker.
 */
import { describe, expect, it } from 'vitest';
import {
  createLsmTree,
  LSM_TICK_MS,
  MAX_MERGE_AT,
  MAX_WRITES_PER_SECOND,
  type LsmTree,
} from '../../sim/models/lsmTree';
import type { Challenge, ChallengeStatus } from '../types';
import {
  buryAKey,
  DEEP_READS,
  LOST_VALUES,
  makeACrashHurt,
  nothingThere,
  type LsmMetrics,
} from './challenges';
import { createLsmTracker, metricsOf, REPORT_INTERVAL_MS } from './tracker';

/** Seeds and warm-up times to play each case with, so a pass is never down to luck. */
const SEEDS = [5, 11, 23, 42, 99];
const WARM_UPS_MS = [1000, 4650];
const CASES = SEEDS.length * WARM_UPS_MS.length;
const PLAY_MS = 60_000;

/** Runs a while, does `act` (the learner's move), then plays on until done or out of time. */
function play(
  challenge: Challenge<LsmMetrics>,
  act: (store: LsmTree) => void,
  seed: number,
  warmMs: number,
): ChallengeStatus {
  const store = createLsmTree({ seed });
  const tracker = createLsmTracker();
  store.sim.runFor(warmMs);
  act(store);
  let status: ChallengeStatus = { progress: 0, done: false, note: '' };
  for (let t = 0; t < PLAY_MS && !status.done; t += LSM_TICK_MS) {
    store.tick();
    const metrics = tracker.observe(store.snapshot(), LSM_TICK_MS);
    if (metrics) status = challenge.check(metrics);
  }
  return status;
}

/** Plays every seed and warm-up; returns how many cases finished. */
function passes(challenge: Challenge<LsmMetrics>, act: (store: LsmTree) => void): number {
  return SEEDS.flatMap((seed) =>
    WARM_UPS_MS.map((warmMs) => play(challenge, act, seed, warmMs)),
  ).filter((status) => status.done).length;
}

/** Waits for enough values in memory, as the challenge note asks, then crashes. */
function crashWhenFull(store: LsmTree): void {
  while (store.snapshot().memory.length < LOST_VALUES) store.tick();
  store.crash();
}

describe('lsm challenges on the real sim', () => {
  it('a crash only hurts without the log', () => {
    expect(passes(makeACrashHurt, crashWhenFull)).toBe(0);
    expect(passes(makeACrashHurt, (store) => store.setLogging(false))).toBe(0);
    const unlogged = (store: LsmTree) => {
      store.setLogging(false);
      crashWhenFull(store);
    };
    expect(passes(makeACrashHurt, unlogged)).toBe(CASES);
  });

  it('only a pile nobody merges buries a key', () => {
    expect(passes(buryAKey, () => {})).toBe(0);
    expect(passes(buryAKey, (store) => store.setTarget('missing'))).toBe(0);
    const unmerged = (more: (store: LsmTree) => void) => (store: LsmTree) => {
      store.setMerging(false);
      store.setTarget('missing');
      more(store);
    };
    expect(
      passes(
        buryAKey,
        unmerged(() => {}),
      ),
    ).toBe(CASES);
    expect(
      passes(
        buryAKey,
        unmerged((store) => store.setBloomFilters(true)),
      ),
    ).toBe(0);
  });

  it('only Bloom filters rule out a pile without reading it', () => {
    const pileUp = (more: (store: LsmTree) => void) => (store: LsmTree) => {
      store.setTarget('missing');
      store.setMerging(false);
      more(store);
    };
    expect(
      passes(
        nothingThere,
        pileUp(() => {}),
      ),
    ).toBe(0);
    expect(passes(nothingThere, (store) => store.setBloomFilters(true))).toBe(0);
    const lazily = (store: LsmTree) => {
      store.setTarget('missing');
      store.setBloomFilters(true);
      store.setMergeAt(MAX_MERGE_AT);
      store.setTraffic(MAX_WRITES_PER_SECOND);
    };
    expect(
      passes(
        nothingThere,
        pileUp((store) => store.setBloomFilters(true)),
      ),
    ).toBe(CASES);
    expect(passes(nothingThere, lazily)).toBe(CASES);
  });
});

const base: LsmMetrics = {
  inMemory: 3,
  tables: 3,
  logging: true,
  bloomFilters: false,
  target: 'any',
  lookup: { target: 'any', reads: 2, tables: 3 },
  crash: null,
};

describe('lsm challenge notes', () => {
  it('say where the values came back from, and when to crash', () => {
    const recovered = { ...base, crash: { lost: 0, recovered: 6 } };
    expect(makeACrashHurt.check(recovered).note).toMatch(/All 6 came back/);
    expect(makeACrashHurt.check({ ...base, logging: false }).note).toMatch(/holds 5 values/);
    const ready = { ...base, logging: false, inMemory: LOST_VALUES };
    expect(makeACrashHurt.check(ready).note).toMatch(/Crash it now/);
  });

  it('point at the pile first, then at the key', () => {
    expect(buryAKey.check(base).note).toMatch(/pile up/);
    expect(buryAKey.check({ ...base, tables: DEEP_READS }).note).toMatch(/Which key/);
  });

  it('lead to Bloom filters one step at a time', () => {
    expect(nothingThere.check(base).note).toMatch(/key that is not there/);
    const missing = { ...base, target: 'missing' } as const;
    expect(nothingThere.check(missing).note).toMatch(/3 of 6 tables/);
    expect(nothingThere.check({ ...missing, tables: 8 }).note).toMatch(/say no/);
    // A quick lookup for a key that exists is no proof.
    expect(nothingThere.check({ ...missing, tables: 8 }).done).toBe(false);
  });
});

describe('lsm tracker', () => {
  it('reports every interval, with the latest lookup', () => {
    const tracker = createLsmTracker();
    const snapshot = createLsmTree().snapshot();
    expect(tracker.observe(snapshot, REPORT_INTERVAL_MS / 2)).toBeNull();
    expect(tracker.observe(snapshot, REPORT_INTERVAL_MS / 2)).toEqual(metricsOf(snapshot));
  });
});
