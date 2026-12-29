/**
 * Database indexes lesson model: page reads of a scan vs an index lookup,
 * covering indexes, insert costs with page splits, and rebuilding without
 * losing a row.
 */
import { describe, expect, it } from 'vitest';
import { replay } from '../engine';
import {
  createIndexedTable,
  createIndexedTableModel,
  MAX_ROWS,
  ROWS_PER_PAGE,
  TABLE_TICK_MS,
  type IndexedTable,
  type RaceResult,
} from './indexedTable';

/** Runs until a race started after now has finished, and returns how it went. */
function nextResult(table: IndexedTable): RaceResult {
  const before = table.snapshot().lastResult?.raceId ?? 0;
  for (let tick = 0; tick < 2000; tick += 1) {
    table.tick();
    const { lastResult } = table.snapshot();
    if (lastResult && lastResult.raceId > before) return lastResult;
  }
  throw new Error('no race finished');
}

/** Runs until every waiting row has been added. */
function finishInserts(table: IndexedTable): void {
  do table.tick();
  while (table.snapshot().insert || table.snapshot().pendingInserts > 0);
}

const leafKeys = (table: IndexedTable) =>
  (table.snapshot().levels.at(-1) ?? []).flatMap((leaf) => leaf.keys);
const tableKeys = (table: IndexedTable) => table.snapshot().pages.flat();
const sorted = (keys: readonly number[]) => [...keys].sort((a, b) => a - b);

describe('indexed table', () => {
  it('scans every page but looks one row up in a few', () => {
    const table = createIndexedTable();
    const result = nextResult(table);
    const { levels, rows } = table.snapshot();
    expect(result.scanReads).toBe(rows / ROWS_PER_PAGE);
    // One page per level, then the row itself.
    expect(result.indexReads).toBe(levels.length + 1);
  });

  it('makes the scan grow with the table while the index barely moves', () => {
    const small = nextResult(createIndexedTable({ rows: 30 }));
    const large = nextResult(createIndexedTable({ rows: 60 }));
    expect(large.scanReads).toBe(small.scanReads * 2);
    expect(large.indexReads - small.indexReads).toBeLessThanOrEqual(1);
  });

  it('loses to the scan when many rows have to be fetched, unless it covers them', () => {
    const table = createIndexedTable({ rows: 60, matches: 24 });
    const fetching = nextResult(table);
    expect(fetching.indexReads).toBeGreaterThan(fetching.scanReads);
    table.setCovering(true);
    const covering = nextResult(table);
    expect(covering.indexReads).toBeLessThan(covering.scanReads);
  });

  it('reads exactly the pages that hold the matches', () => {
    const table = createIndexedTable({ rows: 45, matches: 9 });
    nextResult(table);
    const { race, pages, levels } = table.snapshot();
    if (!race) throw new Error('expected a race');
    expect(race.matches).toHaveLength(9);
    const fetched = race.index.flatMap((step) => (step.kind === 'table' ? [step.page] : []));
    const holding = pages.flatMap((page, index) =>
      page.some((key) => race.matches.includes(key)) ? [index] : [],
    );
    expect(sorted([...new Set(fetched)])).toEqual(holding);
    const read = new Set(race.index.flatMap((step) => (step.kind === 'index' ? [step.node] : [])));
    const leaves = (levels.at(-1) ?? []).filter((leaf) => read.has(leaf.id));
    expect(leaves.every((leaf) => leaf.keys.some((key) => race.matches.includes(key)))).toBe(true);
  });

  it('adds rows to the end of the table and in order to the index', () => {
    const table = createIndexedTable();
    const before = tableKeys(table);
    table.insertRows(10);
    finishInserts(table);
    expect(table.snapshot().rows).toBe(40);
    expect(tableKeys(table).slice(0, 30)).toEqual(before);
    expect(leafKeys(table)).toEqual(sorted(tableKeys(table)));
    expect(
      table
        .snapshot()
        .levels.flat()
        .every((page) => page.keys.length <= 4),
    ).toBe(true);
  });

  it('counts what an insert writes, with more when a page splits', () => {
    const table = createIndexedTable();
    let split = false;
    for (let row = 0; row < 20; row += 1) {
      const pagesBefore = table.snapshot().levels.flat().length;
      table.insertRows(1);
      finishInserts(table);
      const { levels, insertWrites } = table.snapshot();
      const added = levels.flat().length - pagesBefore;
      if (added === 0) expect(insertWrites).toBe(2);
      else {
        split = true;
        expect(insertWrites).toBeGreaterThanOrEqual(2 + added);
      }
    }
    expect(split).toBe(true);
  });

  it('stops adding rows when the table is full', () => {
    const table = createIndexedTable();
    table.insertRows(25);
    table.insertRows(25);
    finishInserts(table);
    expect(table.snapshot().rows).toBe(MAX_ROWS);
  });

  it('rebuilds the index without losing a row that was on its way', () => {
    const table = createIndexedTable();
    table.insertRows(3);
    table.tick();
    expect(table.snapshot().insert).not.toBeNull();
    table.setPageKeys(12);
    finishInserts(table);
    expect(table.snapshot().rows).toBe(33);
    expect(leafKeys(table)).toEqual(sorted(tableKeys(table)));
    expect(table.snapshot().levels).toHaveLength(2);
  });

  it('cuts a race short when something changes', () => {
    const table = createIndexedTable();
    while (!table.snapshot().race) table.tick();
    table.setMatches(8);
    expect(table.snapshot().race).toBeNull();
    expect(nextResult(table).matches).toBe(8);
  });

  it('replays a session exactly', () => {
    const table = createIndexedTable();
    table.sim.runFor(1500);
    table.insertRows(12);
    table.sim.runFor(2000);
    table.setPageKeys(6);
    table.setMatches(5);
    table.sim.runFor(4000);
    table.runQuery();
    table.sim.runFor(3000);
    const again = replay(
      createIndexedTableModel(),
      table.sim.seed,
      table.sim.inputs(),
      table.sim.nowMs / TABLE_TICK_MS,
    );
    expect(again.snapshot()).toEqual(table.snapshot());
  });
});
