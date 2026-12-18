/**
 * A database table with an index on one column, racing two ways to answer
 * the same query:
 *
 * - Full scan: read every page of the table. Rows lie in the order they
 *   arrived, so any page could hold a match and none can be skipped.
 * - Index: walk the B-tree from the root to a leaf, then fetch each matching
 *   row from its page of the table. With a covering index the leaf already
 *   holds everything the query needs, so there is nothing to fetch.
 *
 * Both sides pay the same time for every page they read, so the race is
 * decided purely by how many pages each needs. The index wins easily for a
 * few rows and loses once fetching scattered rows costs more than reading
 * the lot.
 *
 * Learner moves: add rows (watch pages split), change how many keys fit on
 * an index page, how many rows the query matches, and whether the index is
 * covering. Queries repeat on their own. An insert or a changed setting
 * cuts the running race short, so a race never sees the tree change.
 */
import {
  createBTree,
  findOverfull,
  levelsOf,
  pathTo,
  placeKey,
  splitNode,
  type BTree,
  type TreeNode,
} from '../btree';
import { createSimulation, type SimContext, type SimModel, type Simulation } from '../engine';

/** Length of one simulation tick in milliseconds (20 ticks per second). */
export const TABLE_TICK_MS = 50;
/** Rows on one page of the table. Rows are wider than index keys, so few fit. */
export const ROWS_PER_PAGE = 3;
/** Most rows the table takes; the scene has room for this many. */
export const MAX_ROWS = 60;
/** Values of the indexed column run from 1 to this. */
export const MAX_KEY = 999;
/** Range of keys the learner can fit on an index page. */
export const MIN_PAGE_KEYS = 4;
export const MAX_PAGE_KEYS = 12;
/** Most rows a query can be set to match. */
export const MAX_MATCHES = 30;

/** One page read in a race. */
export type ReadStep =
  | { readonly kind: 'index'; readonly node: number }
  | { readonly kind: 'table'; readonly page: number };

/** A query and the pages each side reads for it, in order. */
export interface Race {
  readonly id: number;
  /** The range asked for; the same number twice for a single row. */
  readonly low: number;
  readonly high: number;
  /** Values of the matching rows, sorted. */
  readonly matches: readonly number[];
  readonly covering: boolean;
  readonly scan: readonly ReadStep[];
  readonly index: readonly ReadStep[];
}

/** How a finished race went. */
export interface RaceResult {
  readonly raceId: number;
  readonly rows: number;
  readonly matches: number;
  readonly covering: boolean;
  readonly scanReads: number;
  readonly indexReads: number;
}

/** What an insert is doing right now. */
export type InsertStage =
  /** Following signposts down to the right leaf. */
  | 'descend'
  /** In its leaf; about to finish or to find the page too full. */
  | 'place'
  /** A page is too full and about to split. */
  | 'split';

/** The row being added, as the renderer sees it. */
export interface InsertView {
  readonly key: number;
  readonly stage: InsertStage;
  /** Progress through the stage, 0 to 1. */
  readonly progress: number;
  /** Ids of the index pages from the root to its leaf, as it set out. */
  readonly path: readonly number[];
  /** The page about to split, or null. */
  readonly splitting: number | null;
}

/** One index page, as the renderer sees it. */
export interface IndexPage {
  readonly id: number;
  readonly keys: readonly number[];
  readonly children: readonly number[];
}

/** Everything the renderer and the lesson need for one frame. */
export interface TableSnapshot {
  readonly timeMs: number;
  readonly rows: number;
  /** Table pages, each with its rows' values in arrival order. Same object until it changes. */
  readonly pages: readonly (readonly number[])[];
  /** Index pages by level, root first. Same object until the tree changes. */
  readonly levels: readonly (readonly IndexPage[])[];
  readonly pageKeys: number;
  /** Rows the next query will match. */
  readonly matches: number;
  readonly covering: boolean;
  readonly race: Race | null;
  /** Page reads each side has had time for, e.g. 2.5 = halfway through the third. */
  readonly readsElapsed: number;
  readonly insert: InsertView | null;
  /** Rows waiting to be added after this one. */
  readonly pendingInserts: number;
  /** Pages written by the last finished insert, table and index together; 0 before any. */
  readonly insertWrites: number;
  readonly lastResult: RaceResult | null;
}

/** Tunable numbers. Every field has a default chosen to teach well. */
export interface TableConfig {
  seed: number;
  /** Rows to start with. */
  rows: number;
  pageKeys: number;
  matches: number;
  covering: boolean;
  /** Time to read one page, from the table or the index. */
  readMs: number;
  /** Pause after a race, to take in the result. */
  restMs: number;
  /** Pause before the next query when the learner changed something. */
  settleMs: number;
  /** Time an insert spends per level on the way down, in its leaf, and before each split. */
  descendMs: number;
  placeMs: number;
  splitMs: number;
}

/** Defaults: a lookup in thirty rows, where the index already wins clearly. */
export const DEFAULT_TABLE_CONFIG: TableConfig = {
  seed: 7,
  rows: 30,
  pageKeys: 4,
  matches: 1,
  covering: false,
  readMs: 200,
  restMs: 1800,
  settleMs: 500,
  descendMs: 100,
  placeMs: 150,
  splitMs: 400,
};

interface InsertState {
  key: number;
  stage: InsertStage;
  stageStartMs: number;
  stageMs: number;
  path: TreeNode[];
  /** Ids from `path` as the insert set out; a split can put a new root above them. */
  startPath: number[];
  splitting: TreeNode | null;
  /** Index pages changed so far. */
  written: Set<number>;
}

interface TableState {
  config: TableConfig;
  tree: BTree;
  pages: number[][];
  rows: number;
  race: Race | null;
  raceStartMs: number;
  raceId: number;
  /** When the next query may start. */
  nextRaceMs: number;
  insert: InsertState | null;
  pendingInserts: number;
  insertWrites: number;
  lastResult: RaceResult | null;
  /** Frozen copies for snapshots, rebuilt when the table or the tree changes. */
  view: Pick<TableSnapshot, 'pages' | 'levels'>;
}

/** What the learner can do. */
export type TableInput =
  | { type: 'insert'; count: number }
  | { type: 'query' }
  | { type: 'matches'; count: number }
  | { type: 'page-keys'; count: number }
  | { type: 'covering'; on: boolean };

type Ctx = SimContext<never>;

const clampWhole = (value: number, min: number, max: number) =>
  Math.round(Math.min(Math.max(value, min), max));

function viewOf(pages: number[][], tree: BTree): TableState['view'] {
  return {
    pages: pages.map((page) => page.slice()),
    levels: levelsOf(tree).map((level) =>
      level.map(({ id, keys, children }) => ({
        id,
        keys: keys.slice(),
        children: children.map((child) => child.id),
      })),
    ),
  };
}

const refreshView = (state: TableState) => {
  state.view = viewOf(state.pages, state.tree);
};

/** A value no row has yet. */
function freshKey(pages: readonly number[][], ctx: Ctx): number {
  for (;;) {
    const key = 1 + Math.floor(ctx.rng.next() * MAX_KEY);
    if (!pages.some((page) => page.includes(key))) return key;
  }
}

/** New rows always go at the end: on the last page if it has room, else on a new one. */
function appendRow(pages: number[][], key: number): void {
  const last = pages.at(-1);
  if (last && last.length < ROWS_PER_PAGE) last.push(key);
  else pages.push([key]);
}

/** The page reads an index needs for everything from `low` to `high`. */
export function planIndexReads(
  tree: BTree,
  pages: readonly (readonly number[])[],
  low: number,
  high: number,
  covering: boolean,
): ReadStep[] {
  const path = pathTo(tree, low);
  const steps: ReadStep[] = path.slice(0, -1).map(({ id }) => ({ kind: 'index', node: id }));
  const leaves = levelsOf(tree).at(-1) ?? [];
  let lastPage = -1;
  for (let at = leaves.indexOf(path.at(-1) as TreeNode); at < leaves.length; at += 1) {
    const leaf = leaves[at] as TreeNode;
    // A leaf knows where its neighbour starts, so it never reads one too many.
    if (leaf !== path.at(-1) && (leaf.keys[0] as number) > high) break;
    steps.push({ kind: 'index', node: leaf.id });
    if (covering) continue;
    for (const key of leaf.keys) {
      if (key < low || key > high) continue;
      const page = pages.findIndex((rows) => rows.includes(key));
      // Two matches in a row on one page cost a single read.
      if (page !== lastPage) steps.push({ kind: 'table', page });
      lastPage = page;
    }
  }
  return steps;
}

function startRace(state: TableState, ctx: Ctx): void {
  const { config, tree, pages } = state;
  const sorted = pages.flat().sort((a, b) => a - b);
  const count = Math.min(config.matches, sorted.length);
  const from = Math.floor(ctx.rng.next() * (sorted.length - count + 1));
  const matches = sorted.slice(from, from + count);
  const low = matches[0] as number;
  const high = matches.at(-1) as number;
  state.raceId += 1;
  state.raceStartMs = ctx.nowMs;
  state.race = {
    id: state.raceId,
    low,
    high,
    matches,
    covering: config.covering,
    scan: pages.map((_, page) => ({ kind: 'table', page })),
    index: planIndexReads(tree, pages, low, high, config.covering),
  };
}

/** Drops the running race and gives the learner a moment before the next. */
function interruptRace(state: TableState, ctx: Ctx): void {
  state.race = null;
  state.nextRaceMs = ctx.nowMs + state.config.settleMs;
}

function advanceRace(state: TableState, ctx: Ctx): void {
  const { race, config } = state;
  if (race && state.lastResult?.raceId !== race.id) {
    const longest = Math.max(race.scan.length, race.index.length);
    if (ctx.nowMs - state.raceStartMs < longest * config.readMs) return;
    state.lastResult = {
      raceId: race.id,
      rows: state.rows,
      matches: race.matches.length,
      covering: race.covering,
      scanReads: race.scan.length,
      indexReads: race.index.length,
    };
    state.nextRaceMs = ctx.nowMs + config.restMs;
  }
  if (ctx.nowMs >= state.nextRaceMs) startRace(state, ctx);
}

function enter(insert: InsertState, stage: InsertStage, stageMs: number, nowMs: number): void {
  insert.stage = stage;
  insert.stageStartMs = nowMs;
  insert.stageMs = stageMs;
}

/** The row goes into the table at once; its key then sets out for its leaf. */
function startInsert(state: TableState, ctx: Ctx): void {
  const key = freshKey(state.pages, ctx);
  state.pendingInserts -= 1;
  state.rows += 1;
  appendRow(state.pages, key);
  const path = pathTo(state.tree, key);
  state.insert = {
    key,
    stage: 'descend',
    stageStartMs: ctx.nowMs,
    stageMs: path.length * state.config.descendMs,
    path,
    startPath: path.map((node) => node.id),
    splitting: null,
    written: new Set(),
  };
  refreshView(state);
}

function advanceInsert(state: TableState, insert: InsertState, ctx: Ctx): void {
  if (ctx.nowMs - insert.stageStartMs < insert.stageMs) return;
  const { config, tree } = state;
  if (insert.stage === 'descend') {
    const leaf = insert.path.at(-1) as TreeNode;
    placeKey(leaf, insert.key);
    insert.written.add(leaf.id);
    enter(insert, 'place', config.placeMs, ctx.nowMs);
    refreshView(state);
    return;
  }
  if (insert.splitting) {
    const parent = insert.path[insert.path.indexOf(insert.splitting) - 1];
    const added = splitNode(tree, insert.splitting, parent);
    for (const { id } of [...added, ...(parent ? [parent] : [])]) insert.written.add(id);
    insert.splitting = null;
    refreshView(state);
  }
  const full = findOverfull(tree, insert.path);
  if (full) {
    insert.splitting = full;
    enter(insert, 'split', config.splitMs, ctx.nowMs);
    return;
  }
  // One more for the table page the row itself went to.
  state.insertWrites = insert.written.size + 1;
  state.insert = null;
  if (state.pendingInserts === 0) state.nextRaceMs = ctx.nowMs + config.settleMs;
}

const model = (config: TableConfig): SimModel<TableState, never, TableInput, TableSnapshot> => ({
  tickMs: TABLE_TICK_MS,

  init(ctx) {
    const pages: number[][] = [];
    for (let row = 0; row < config.rows; row += 1) appendRow(pages, freshKey(pages, ctx));
    const tree = createBTree(config.pageKeys, pages.flat());
    return {
      config: { ...config },
      tree,
      pages,
      rows: config.rows,
      race: null,
      raceStartMs: 0,
      raceId: 0,
      nextRaceMs: config.settleMs,
      insert: null,
      pendingInserts: 0,
      insertWrites: 0,
      lastResult: null,
      view: viewOf(pages, tree),
    };
  },

  onTick(state, ctx) {
    if (state.insert) advanceInsert(state, state.insert, ctx);
    // The next row sets out in the same tick, so a batch keeps moving.
    if (!state.insert && state.pendingInserts > 0) startInsert(state, ctx);
    if (!state.insert) advanceRace(state, ctx);
  },

  onInput(state, input, ctx) {
    switch (input.type) {
      case 'insert': {
        const room = MAX_ROWS - state.rows - state.pendingInserts;
        const count = Math.min(Math.max(Math.round(input.count), 0), room);
        if (count === 0) return;
        state.pendingInserts += count;
        interruptRace(state, ctx);
        return;
      }
      case 'query':
        state.race = null;
        state.nextRaceMs = ctx.nowMs;
        return;
      case 'matches':
        state.config.matches = clampWhole(input.count, 1, MAX_MATCHES);
        interruptRace(state, ctx);
        return;
      case 'covering':
        state.config.covering = input.on;
        interruptRace(state, ctx);
        return;
      case 'page-keys': {
        state.config.pageKeys = clampWhole(input.count, MIN_PAGE_KEYS, MAX_PAGE_KEYS);
        // Rebuilt from the table, like a real REINDEX. That covers a row
        // whose key was still on its way, so its insert is over.
        state.tree = createBTree(state.config.pageKeys, state.pages.flat());
        state.insert = null;
        refreshView(state);
        interruptRace(state, ctx);
        return;
      }
    }
  },

  snapshot(state, ctx) {
    const { config, insert, race } = state;
    return {
      timeMs: ctx.nowMs,
      rows: state.rows,
      ...state.view,
      pageKeys: config.pageKeys,
      matches: config.matches,
      covering: config.covering,
      race,
      readsElapsed: race ? (ctx.nowMs - state.raceStartMs) / config.readMs : 0,
      insert: insert && {
        key: insert.key,
        stage: insert.stage,
        progress: Math.min((ctx.nowMs - insert.stageStartMs) / insert.stageMs, 1),
        path: insert.startPath,
        splitting: insert.splitting?.id ?? null,
      },
      pendingInserts: state.pendingInserts,
      insertWrites: state.insertWrites,
      lastResult: state.lastResult,
    };
  },
});

/** A running table with friendly names for what the learner can do. */
export interface IndexedTable {
  readonly sim: Simulation<TableInput, TableSnapshot>;
  tick(): void;
  snapshot(): TableSnapshot;
  /** Adds rows one after another, up to {@link MAX_ROWS}. */
  insertRows(count: number): void;
  /** Starts a fresh query right away. */
  runQuery(): void;
  setMatches(count: number): void;
  /** Rebuilds the index with this many keys to a page. */
  setPageKeys(count: number): void;
  setCovering(on: boolean): void;
}

/** The engine model, for replays and tests. */
export const createIndexedTableModel = (config: Partial<TableConfig> = {}) =>
  model({ ...DEFAULT_TABLE_CONFIG, ...config });

/** Creates a running table with its index. */
export function createIndexedTable(config: Partial<TableConfig> = {}): IndexedTable {
  const sim = createSimulation(
    createIndexedTableModel(config),
    config.seed ?? DEFAULT_TABLE_CONFIG.seed,
  );
  return {
    sim,
    tick: () => sim.step(),
    snapshot: () => sim.snapshot(),
    insertRows: (count) => sim.send({ type: 'insert', count }),
    runQuery: () => sim.send({ type: 'query' }),
    setMatches: (count) => sim.send({ type: 'matches', count }),
    setPageKeys: (count) => sim.send({ type: 'page-keys', count }),
    setCovering: (on) => sim.send({ type: 'covering', on }),
  };
}
