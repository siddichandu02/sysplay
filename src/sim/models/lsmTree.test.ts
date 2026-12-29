/**
 * LSM tree lesson model: flushes, write stalls, merges that keep each key
 * once, write amplification, and lookups with and without Bloom filters.
 */
import { describe, expect, it } from 'vitest';
import { replay } from '../engine';
import {
  canSkip,
  createLsmTree,
  createLsmTreeModel,
  KEY_COUNT,
  KEY_STEP,
  MAX_TABLES,
  MEMORY_KEYS,
  mergeKeys,
  type LookupResult,
  type LsmSnapshot,
  type LsmTree,
} from './lsmTree';

/** Ticks until `ready` holds and returns that snapshot. */
function until(store: LsmTree, ready: (snapshot: LsmSnapshot) => boolean): LsmSnapshot {
  for (let tick = 0; tick < 4000; tick += 1) {
    store.tick();
    const snapshot = store.snapshot();
    if (ready(snapshot)) return snapshot;
  }
  throw new Error('never happened');
}

/** The next lookup that starts after now, once it has finished. */
function nextLookup(store: LsmTree): LookupResult {
  const { lookup, lastLookup } = store.snapshot();
  const after = lookup?.id ?? lastLookup?.id ?? 0;
  return until(store, (s) => (s.lastLookup?.id ?? 0) > after).lastLookup as LookupResult;
}

const everyKey = ({ memory, tables }: LsmSnapshot) => mergeKeys([{ keys: memory }, ...tables]);

describe('lsm tree writes', () => {
  it('takes in writes at the set rate', () => {
    const store = createLsmTree({ writesPerSecond: 10 });
    const seconds = 60;
    store.sim.runFor(seconds * 1000);
    const { writes } = store.snapshot();
    expect(writes / seconds).toBeGreaterThan(9);
    expect(writes / seconds).toBeLessThan(11);
  });

  it('flushes full memory as the newest table, sorted, and empties the log', () => {
    const store = createLsmTree({ merging: false });
    const start = store.snapshot();
    const after = until(store, (s) => s.tables.length > start.tables.length);
    const newest = after.tables[0];
    expect(newest?.id).toBe(start.memoryId);
    expect(newest?.keys).toHaveLength(MEMORY_KEYS);
    expect(newest?.keys).toEqual([...(newest?.keys ?? [])].sort((a, b) => a - b));
    expect(after.memory.length).toBeLessThan(MEMORY_KEYS);
    expect(after.log).toHaveLength(after.memory.length);
  });

  it('makes writes wait when tables pile up, until a merge makes room', () => {
    const store = createLsmTree({ merging: false, writesPerSecond: 12 });
    const stuck = until(store, (s) => s.stalled);
    expect(stuck.tables).toHaveLength(MAX_TABLES);
    store.sim.runFor(3000);
    expect(store.snapshot().memory).toEqual(stuck.memory);
    store.setMerging(true);
    const free = until(store, (s) => !s.stalled);
    expect(free.tables.length).toBeLessThan(MAX_TABLES);
  });
});

describe('lsm tree merges', () => {
  it('keeps each key once and loses none', () => {
    const store = createLsmTree({ writesPerSecond: 0, merging: false });
    store.burst(40);
    store.sim.runFor(4000);
    const before = store.snapshot();
    expect(before.tables.length).toBeGreaterThan(4);
    store.mergeAll();
    const after = until(store, (s) => s.tables.length === 1);
    expect(everyKey(after)).toEqual(everyKey(before));
    expect(after.tables[0]?.keys).toEqual(mergeKeys(before.tables));
  });

  it('never puts a merged table above a fresh one', () => {
    const store = createLsmTree({ writesPerSecond: 12 });
    for (let tick = 0; tick < 2000; tick += 1) {
      store.tick();
      const tiers = store.snapshot().tables.map((table) => table.tier);
      expect(tiers).toEqual([...tiers].sort());
    }
  });

  it('writes the same values more often the more eagerly it merges', () => {
    const costOf = (mergeAt: number) => {
      const store = createLsmTree({ mergeAt });
      let sum = 0;
      for (let round = 0; round < 10; round += 1) {
        store.sim.runFor(8000);
        sum += store.snapshot().writeCost ?? 0;
      }
      return sum / 10;
    };
    expect(costOf(2)).toBeGreaterThan(costOf(6) + 1);
  });

  it('writes each value to a table about once without merging', () => {
    const store = createLsmTree({ merging: false, writesPerSecond: 8 });
    store.sim.runFor(8000);
    expect(store.snapshot().writeCost).toBeLessThanOrEqual(1.1);
  });
});

describe('lsm tree lookups', () => {
  it('read every table to learn that a key is missing', () => {
    const result = nextLookup(createLsmTree({ merging: false, target: 'missing' }));
    expect(result.found).toBe(false);
    expect(result.reads).toBe(result.tables);
  });

  it('stop at the newest copy', () => {
    const store = createLsmTree({ writesPerSecond: 6 });
    for (let round = 0; round < 20; round += 1) {
      const { lookup, memory, tables } = until(store, (s) => s.lookup?.stepsElapsed === 0);
      const copies = [memory, ...tables.map((table) => table.keys)];
      const first = copies.findIndex((keys) => keys.includes(lookup?.key ?? 0));
      expect(lookup?.steps).toHaveLength(first + 1);
      expect(lookup?.steps.at(-1)?.found).toBe(true);
    }
  });

  it('find keys that were just written with fewer reads', () => {
    const averageFor = (target: 'recent' | 'missing') => {
      const store = createLsmTree({ target, merging: false, writesPerSecond: 6 });
      store.sim.runFor(12_000);
      return store.snapshot().averageReads;
    };
    expect(averageFor('recent')).toBeLessThan(averageFor('missing') / 2);
  });

  it('skip nearly every table with Bloom filters, and never the right one', () => {
    const table = { id: 9, tier: 0, keys: [40, 200, 620] } as const;
    for (const key of table.keys) expect(canSkip(table, key)).toBe(false);
    const answers = Array.from({ length: 400 }, (_, id) => canSkip({ ...table, id }, 50));
    const skipped = answers.filter(Boolean).length / answers.length;
    expect(skipped).toBeGreaterThan(0.9);
    expect(skipped).toBeLessThan(1);
  });
});

describe('lsm tree crashes', () => {
  const HELD = MEMORY_KEYS - 1;
  const crashNearlyFull = (logging: boolean) => {
    const store = createLsmTree({ logging, merging: false });
    const before = until(store, (s) => s.memory.length === HELD);
    store.crash();
    expect(store.snapshot().memory).toHaveLength(0);
    const after = until(store, (s) => s.outage === null);
    return { before, after };
  };

  it('bring everything back from the log', () => {
    const { before, after } = crashNearlyFull(true);
    expect(after.memory).toEqual(before.memory);
    expect(after.lastCrash).toEqual({ lost: 0, recovered: HELD });
  });

  it('lose what was only in memory without one, but nothing on disk', () => {
    const { before, after } = crashNearlyFull(false);
    expect(after.memory).toHaveLength(0);
    expect(after.lastCrash).toEqual({ lost: HELD, recovered: 0 });
    expect(after.tables).toEqual(before.tables);
  });
});

describe('lsm tree merges and crashes together', () => {
  it('start a merge over when a crash cut it short', () => {
    const store = createLsmTree({ merging: false, writesPerSecond: 0 });
    const before = everyKey(store.snapshot());
    store.mergeAll();
    until(store, (s) => (s.merge?.progress ?? 0) > 0.5);
    store.crash();
    expect(store.snapshot().merge).toBeNull();
    const after = until(store, (s) => s.tables.length === 1);
    expect(everyKey(after)).toEqual(before);
  });
});

describe('lsm tree runs', () => {
  it('stay within the key set however long they go', () => {
    const store = createLsmTree({ writesPerSecond: 12 });
    store.sim.runFor(120_000);
    const keys = everyKey(store.snapshot());
    expect(keys.length).toBeLessThanOrEqual(KEY_COUNT);
    expect(keys.every((key) => key % KEY_STEP === 0)).toBe(true);
  });

  it('replay exactly', () => {
    const store = createLsmTree();
    store.sim.runFor(3000);
    store.burst(16);
    store.sim.runFor(2000);
    store.crash();
    store.setBloomFilters(true);
    store.sim.runFor(6000);
    const again = replay(createLsmTreeModel(), store.sim.seed, store.sim.inputs(), store.sim.tick);
    expect(again.snapshot()).toEqual(store.snapshot());
  });
});
