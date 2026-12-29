/**
 * Database index challenges, played on the real sim over many seeds: when the
 * index loses, how wide pages keep the tree short, and why a covering index
 * wins. Also the notes and the tracker.
 */
import { describe, expect, it } from 'vitest';
import {
  createIndexedTable,
  MAX_MATCHES,
  MAX_PAGE_KEYS,
  MAX_ROWS,
  TABLE_TICK_MS,
  type IndexedTable,
} from '../../sim/models/indexedTable';
import type { Challenge, ChallengeStatus } from '../types';
import {
  FULL_TABLE_ROWS,
  makeTheIndexLose,
  threeReads,
  WIDE_MATCHES,
  winTheWideOne,
  type IndexMetrics,
} from './challenges';
import { createIndexTracker, metricsOf, REPORT_INTERVAL_MS } from './tracker';

/** Seeds and warm-up times to play each case with, so a pass is never down to luck. */
const SEEDS = [7, 11, 23, 42, 99];
const WARM_UPS_MS = [1000, 4650];
const CASES = SEEDS.length * WARM_UPS_MS.length;
/** Long enough for a full table and several of the slowest races after it. */
const PLAY_MS = 90_000;

/** Runs a while, does `act` (the learner's move), then plays on until done or out of time. */
function play(
  challenge: Challenge<IndexMetrics>,
  act: (table: IndexedTable) => void,
  seed: number,
  warmMs: number,
): ChallengeStatus {
  const table = createIndexedTable({ seed });
  const tracker = createIndexTracker();
  table.sim.runFor(warmMs);
  act(table);
  let status: ChallengeStatus = { progress: 0, done: false, note: '' };
  for (let t = 0; t < PLAY_MS && !status.done; t += TABLE_TICK_MS) {
    table.tick();
    const metrics = tracker.observe(table.snapshot(), TABLE_TICK_MS);
    if (metrics) status = challenge.check(metrics);
  }
  return status;
}

/** Plays every seed and warm-up; returns how many cases finished. */
function passes(challenge: Challenge<IndexMetrics>, act: (table: IndexedTable) => void): number {
  return SEEDS.flatMap((seed) =>
    WARM_UPS_MS.map((warmMs) => play(challenge, act, seed, warmMs)),
  ).filter((status) => status.done).length;
}

const fill = (table: IndexedTable) => table.insertRows(MAX_ROWS);

describe('index challenges on the real sim', () => {
  it('only a query that finds many rows makes the index lose', () => {
    expect(passes(makeTheIndexLose, () => {})).toBe(0);
    expect(passes(makeTheIndexLose, fill)).toBe(0);
    expect(passes(makeTheIndexLose, (table) => table.setPageKeys(MAX_PAGE_KEYS))).toBe(0);
    expect(passes(makeTheIndexLose, (table) => table.setMatches(12))).toBe(CASES);
  });

  it('only wide pages find a row in a full table in three reads', () => {
    expect(MAX_ROWS).toBe(FULL_TABLE_ROWS);
    const fillWith = (pageKeys: number) => (table: IndexedTable) => {
      table.setPageKeys(pageKeys);
      fill(table);
    };
    expect(passes(threeReads, fill)).toBe(0);
    expect(passes(threeReads, fillWith(6))).toBe(0);
    expect(passes(threeReads, fillWith(MAX_PAGE_KEYS))).toBe(CASES);
    const covering = (table: IndexedTable) => {
      fill(table);
      table.setCovering(true);
    };
    expect(passes(threeReads, covering)).toBe(0);
  });

  it('only a covering index wins a wide query', () => {
    const wide = (more: (table: IndexedTable) => void) => (table: IndexedTable) => {
      table.setMatches(WIDE_MATCHES);
      more(table);
    };
    expect(passes(winTheWideOne, wide(fill))).toBe(0);
    expect(
      passes(
        winTheWideOne,
        wide((table) => {
          table.setPageKeys(MAX_PAGE_KEYS);
          fill(table);
        }),
      ),
    ).toBe(0);
    const cover = (table: IndexedTable) => table.setCovering(true);
    expect(
      passes(
        winTheWideOne,
        wide((table) => {
          fill(table);
          cover(table);
        }),
      ),
    ).toBe(CASES);
    // Without growing the table, wide pages do it too, even for the widest query.
    expect(
      passes(winTheWideOne, (table) => {
        table.setMatches(MAX_MATCHES);
        table.setPageKeys(MAX_PAGE_KEYS);
        cover(table);
      }),
    ).toBe(CASES);
  });
});

const race = { rows: 60, matches: 1, covering: false, scanReads: 20, indexReads: 4 };
const base: IndexMetrics = { rows: 60, matches: 1, covering: false, race };

describe('index challenge notes', () => {
  it('wait for a race before judging', () => {
    expect(makeTheIndexLose.check({ ...base, race: null }).note).toMatch(/first race/);
    expect(threeReads.check({ ...base, race: null }).note).toMatch(/next lookup/);
    expect(winTheWideOne.check({ ...base, matches: 24 }).note).toMatch(/next race/);
  });

  it('a tie is not a loss and not a win', () => {
    const tie = { ...race, matches: 24, indexReads: 20 };
    expect(makeTheIndexLose.check({ ...base, race: tie }).done).toBe(false);
    expect(winTheWideOne.check({ ...base, matches: 24, race: tie }).done).toBe(false);
  });

  it('point at what is missing', () => {
    expect(threeReads.check({ ...base, rows: 40 }).note).toMatch(/40 of 60/);
    expect(threeReads.check({ ...base, matches: 5 }).note).toMatch(/single row/);
    expect(threeReads.check({ ...base, covering: true }).note).toMatch(/covering index off/);
    expect(threeReads.check(base).note).toMatch(/flatter/);
    expect(winTheWideOne.check(base).note).toMatch(/24 rows or more/);
  });
});

describe('index tracker', () => {
  it('reports every interval, with the latest result', () => {
    const tracker = createIndexTracker();
    const snapshot = createIndexedTable().snapshot();
    expect(tracker.observe(snapshot, REPORT_INTERVAL_MS / 2)).toBeNull();
    expect(tracker.observe(snapshot, REPORT_INTERVAL_MS / 2)).toEqual(metricsOf(snapshot));
  });
});
