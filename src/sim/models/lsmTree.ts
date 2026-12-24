/**
 * A log-structured merge tree: a store that never changes a file it has
 * written.
 *
 * - Writes collect in memory, sorted. A log on disk keeps them safe until then.
 * - Full memory is written out as one sorted table (a flush) and starts over.
 * - Lookups check memory, then the tables from newest to oldest, and stop at
 *   the first copy of the key. Every table on the way costs a read, unless
 *   its Bloom filter knows the key isn't in there.
 * - Merging (compaction) turns several tables into one, keeping only the
 *   newest copy of each key. Fewer tables to read, paid for by writing the
 *   same values again.
 *
 * Merging is size-tiered with two tiers: fresh tables pile up in tier 0, and
 * once there are `mergeAt` of them they become one tier 1 table. Tier 1 does
 * the same and stays tier 1. Keys come from a small fixed set, so updates
 * are common and everything fits on screen however long it runs.
 *
 * Learner moves: write traffic and bursts, merging on or off and how eagerly,
 * Bloom filters, what lookups ask for, the log, and a crash.
 */
import { createSimulation, type SimContext, type SimModel, type Simulation } from '../engine';
import type { EventId } from '../eventQueue';
import { createRng } from '../random';

/** Length of one simulation tick in milliseconds (20 ticks per second). */
export const LSM_TICK_MS = 50;
/** Different keys in memory that make it full. */
export const MEMORY_KEYS = 8;
/** With this many tables on disk, writes wait for a merge instead of adding more. */
export const MAX_TABLES = 12;
/** How many keys exist. They are the multiples of {@link KEY_STEP}. */
export const KEY_COUNT = 48;
export const KEY_STEP = 20;
/** Range for how many tables pile up before they are merged. */
export const MIN_MERGE_AT = 2;
export const MAX_MERGE_AT = 6;
/** Top of the traffic slider. */
export const MAX_WRITES_PER_SECOND = 12;
/** Lookups the average read count covers. */
export const LOOKUP_WINDOW = 8;
/** Writes the cost per write covers; merges come in lumps, so it has to be wide. */
export const WRITE_WINDOW = 64;
/** Writes needed before the cost per write means anything. */
const MIN_COST_WRITES = 16;
/** Keys a "just written" lookup picks from. */
const RECENT_WRITES = 6;
/** How often a Bloom filter says "maybe" about a key its table doesn't have. */
const FALSE_POSITIVE_RATE = 0.04;

/** What lookups ask for. */
export type LookupTarget = 'recent' | 'any' | 'missing';

/** One sorted file on disk. It never changes after it was written. */
export interface SortedTable {
  readonly id: number;
  /** 0 for tables flushed from memory, 1 for merged ones. */
  readonly tier: 0 | 1;
  readonly keys: readonly number[];
}

/** One place a lookup checks. Memory and skipped tables cost no disk read. */
export interface LookupStep {
  readonly kind: 'memory' | 'skip' | 'read';
  /** The table checked; for memory, the id it will have once flushed. */
  readonly table: number;
  readonly found: boolean;
}

/** A lookup on its way down through the tables. */
export interface LookupView {
  readonly id: number;
  readonly key: number;
  readonly steps: readonly LookupStep[];
  /** Steps done so far, e.g. 2.5 = halfway through the third. */
  readonly stepsElapsed: number;
}

/** How a finished lookup went. */
export interface LookupResult {
  readonly id: number;
  readonly key: number;
  readonly target: LookupTarget;
  readonly found: boolean;
  /** Tables read from disk. */
  readonly reads: number;
  /** Tables there were when it started. */
  readonly tables: number;
}

/** Tables being merged into one. They stay readable until it is done. */
export interface MergeView {
  readonly inputs: readonly number[];
  readonly output: SortedTable;
  /** 0 to 1. The merge works through the keys in order, smallest first. */
  readonly progress: number;
}

/** What a crash did to the values that were only in memory. */
export interface CrashResult {
  readonly lost: number;
  readonly recovered: number;
}

/** A crash being dealt with: first the store is down, then it reads its log back. */
export interface OutageView {
  readonly stage: 'down' | 'replay';
}

/** Everything the renderer and the lesson need for one frame. */
export interface LsmSnapshot {
  readonly timeMs: number;
  /** Id the table in memory will have on disk, so a renderer can follow it there. */
  readonly memoryId: number;
  /** Keys in memory, sorted. */
  readonly memory: readonly number[];
  /** Keys in the log, in the order they were written. Empty when the log is off. */
  readonly log: readonly number[];
  /** Tables on disk, newest first. */
  readonly tables: readonly SortedTable[];
  readonly merge: MergeView | null;
  readonly lookup: LookupView | null;
  readonly lastLookup: LookupResult | null;
  /** Average reads of the last few lookups; 0 before any. */
  readonly averageReads: number;
  /** Lookups the average covers. */
  readonly lookupsCounted: number;
  /** Writes taken in since the start. */
  readonly writes: number;
  /** Values written to tables for each value taken in, or null until there are enough. */
  readonly writeCost: number | null;
  /** Writes the cost covers. */
  readonly writesCounted: number;
  /** Memory is full and there are too many tables to add another. */
  readonly stalled: boolean;
  readonly outage: OutageView | null;
  readonly lastCrash: CrashResult | null;
  readonly writesPerSecond: number;
  readonly merging: boolean;
  readonly mergeAt: number;
  readonly bloomFilters: boolean;
  readonly logging: boolean;
  readonly target: LookupTarget;
}

/** Tunable numbers. Every field has a default chosen to teach well. */
export interface LsmConfig {
  seed: number;
  writesPerSecond: number;
  merging: boolean;
  /** Tables in a tier that set off a merge. */
  mergeAt: number;
  bloomFilters: boolean;
  logging: boolean;
  target: LookupTarget;
  /** Time a lookup spends in memory, on a table it can skip and on one it reads. */
  memoryMs: number;
  skipMs: number;
  readMs: number;
  /** Pause between lookups. */
  restMs: number;
  /** Merge time for each value read. */
  mergeValueMs: number;
  /** How long a crash keeps the store down before it starts again. */
  downMs: number;
}

/** Defaults: steady writes, an eager merge, and lookups that still need a few reads. */
export const DEFAULT_LSM_CONFIG: LsmConfig = {
  seed: 5,
  writesPerSecond: 4,
  merging: true,
  mergeAt: 3,
  bloomFilters: false,
  logging: true,
  target: 'any',
  memoryMs: 250,
  skipMs: 100,
  readMs: 300,
  restMs: 900,
  mergeValueMs: 28,
  downMs: 900,
};

/** The tables a run starts with, oldest first. */
const STARTING_TABLES = [
  { tier: 1, keys: 26 },
  { tier: 0, keys: MEMORY_KEYS },
] as const;
const STARTING_MEMORY = 3;

interface LookupState {
  id: number;
  key: number;
  target: LookupTarget;
  tables: number;
  steps: LookupStep[];
  /** When each step ends. */
  endsMs: number[];
  startMs: number;
}

interface MergeState {
  inputs: number[];
  output: SortedTable;
  startMs: number;
  durationMs: number;
}

interface LsmState {
  config: LsmConfig;
  nextId: number;
  memoryId: number;
  memory: Set<number>;
  log: number[];
  tables: SortedTable[];
  merge: MergeState | null;
  mergeAllAsked: boolean;
  lookup: LookupState | null;
  lookupCount: number;
  nextLookupMs: number;
  results: LookupResult[];
  arrival: EventId | null;
  burst: number;
  recent: number[];
  writes: number;
  /** Values written to tables so far, and what that was at each of the latest writes. */
  tableWrites: number;
  tableWritesAt: number[];
  outage: { stage: 'down'; untilMs: number } | { stage: 'replay'; rest: number[] } | null;
  lastCrash: CrashResult | null;
}

/** The next write arrives. */
type LsmEvent = { type: 'write'; atMs: number };

/** What the learner can do. */
export type LsmInput =
  | { type: 'traffic'; perSecond: number }
  | { type: 'burst'; count: number }
  | { type: 'merging'; on: boolean }
  | { type: 'merge-at'; count: number }
  | { type: 'merge-all' }
  | { type: 'bloom'; on: boolean }
  | { type: 'logging'; on: boolean }
  | { type: 'target'; target: LookupTarget }
  | { type: 'crash' };

type Ctx = SimContext<LsmEvent>;

const ascending = (a: number, b: number) => a - b;
const clampTo = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);
const pickFrom = <T>(items: readonly T[], ctx: Ctx) =>
  items[Math.floor(ctx.rng.next() * items.length)] as T;
const randomKey = (ctx: Ctx) => (1 + Math.floor(ctx.rng.next() * KEY_COUNT)) * KEY_STEP;

function randomKeys(count: number, ctx: Ctx): number[] {
  const keys = new Set<number>();
  while (keys.size < count) keys.add(randomKey(ctx));
  return [...keys];
}

/** One sorted run with every key of `tables` in it once. */
export function mergeKeys(tables: readonly Pick<SortedTable, 'keys'>[]): number[] {
  return [...new Set(tables.flatMap((table) => table.keys))].sort(ascending);
}

/**
 * Whether a table's Bloom filter lets a lookup skip it. It never hides a key
 * that is there; now and then it says "maybe" about one that isn't. The same
 * table and key always get the same answer, as with a real filter.
 */
export function canSkip(table: SortedTable, key: number): boolean {
  if (table.keys.includes(key)) return false;
  return createRng(table.id * 7919 + key).next() >= FALSE_POSITIVE_RATE;
}

const isFull = (state: LsmState) => state.memory.size >= MEMORY_KEYS;

/** Writes full memory out as the newest table, if there is room for one. */
function flushIfFull(state: LsmState): void {
  if (!isFull(state) || state.tables.length >= MAX_TABLES) return;
  const keys = [...state.memory].sort(ascending);
  state.tables.unshift({ id: state.memoryId, tier: 0, keys });
  state.tableWrites += keys.length;
  state.memory.clear();
  state.memoryId = state.nextId++;
  // Everything in the log is in a table now, so the log can start over.
  state.log = [];
}

/** Whether a write has to wait. Waiting writers simply don't write. */
const isBlocked = (state: LsmState) => state.outage !== null || isFull(state);

function write(state: LsmState, ctx: Ctx): void {
  const key = randomKey(ctx);
  if (state.config.logging) state.log.push(key);
  state.memory.add(key);
  state.writes += 1;
  state.recent = [key, ...state.recent.filter((other) => other !== key)].slice(0, RECENT_WRITES);
  state.tableWritesAt.push(state.tableWrites);
  if (state.tableWritesAt.length > WRITE_WINDOW) state.tableWritesAt.shift();
  flushIfFull(state);
}

function scheduleWrite(state: LsmState, fromMs: number, ctx: Ctx): void {
  const atMs = fromMs + ctx.rng.exponentialMs(state.config.writesPerSecond);
  // Chained from the exact time of the last write, or every gap rounds up to a tick.
  state.arrival = Number.isFinite(atMs) ? ctx.scheduleAt(atMs, { type: 'write', atMs }) : null;
}

/** The tables to merge next, or an empty list when nothing is due. */
function dueForMerge({ config, tables, mergeAllAsked }: LsmState): SortedTable[] {
  if (mergeAllAsked) return tables.length > 1 ? tables : [];
  if (!config.merging) return [];
  for (const tier of [0, 1]) {
    const pile = tables.filter((table) => table.tier === tier);
    if (pile.length >= config.mergeAt) return pile;
  }
  // Neither tier is due but there's no room left, so it all has to go.
  return tables.length >= MAX_TABLES ? tables : [];
}

function startMerge(state: LsmState, ctx: Ctx): void {
  const due = dueForMerge(state);
  state.mergeAllAsked = false;
  if (due.length === 0) return;
  const values = due.reduce((sum, table) => sum + table.keys.length, 0);
  state.merge = {
    inputs: due.map((table) => table.id),
    output: { id: state.nextId++, tier: 1, keys: mergeKeys(due) },
    startMs: ctx.nowMs,
    durationMs: values * state.config.mergeValueMs,
  };
}

function advanceMerge(state: LsmState, ctx: Ctx): void {
  const { merge } = state;
  if (!merge) {
    startMerge(state, ctx);
    return;
  }
  if (ctx.nowMs - merge.startMs < merge.durationMs) return;
  // Like a real store, old tables stay until the lookup reading them is done.
  if (state.lookup) return;
  // Inputs are always neighbours by age, so the result takes the place of the first.
  const at = state.tables.findIndex((table) => merge.inputs.includes(table.id));
  state.tables = state.tables.filter((table) => !merge.inputs.includes(table.id));
  state.tables.splice(at, 0, merge.output);
  state.tableWrites += merge.output.keys.length;
  state.merge = null;
}

function lookupKey(state: LsmState, ctx: Ctx): number {
  const { target } = state.config;
  // Keys are multiples of the step, so halfway between two there never is one.
  if (target === 'missing') return (1.5 + Math.floor(ctx.rng.next() * (KEY_COUNT - 1))) * KEY_STEP;
  const known = mergeKeys([{ keys: [...state.memory] }, ...state.tables]);
  // A crash without a log can lose a key that was only just written.
  const recent = state.recent.filter((key) => known.includes(key));
  return pickFrom(target === 'recent' && recent.length > 0 ? recent : known, ctx);
}

function startLookup(state: LsmState, ctx: Ctx): void {
  const { config, tables, memory, memoryId } = state;
  const key = lookupKey(state, ctx);
  const steps: LookupStep[] = [{ kind: 'memory', table: memoryId, found: memory.has(key) }];
  for (const table of tables) {
    if (steps.at(-1)?.found) break;
    const skip = config.bloomFilters && canSkip(table, key);
    steps.push({ kind: skip ? 'skip' : 'read', table: table.id, found: table.keys.includes(key) });
  }
  const time = { memory: config.memoryMs, skip: config.skipMs, read: config.readMs };
  let endMs = ctx.nowMs;
  state.lookupCount += 1;
  state.lookup = {
    id: state.lookupCount,
    key,
    target: config.target,
    tables: tables.length,
    steps,
    endsMs: steps.map(({ kind }) => (endMs += time[kind])),
    startMs: ctx.nowMs,
  };
}

function advanceLookup(state: LsmState, ctx: Ctx): void {
  const { lookup } = state;
  if (!lookup) {
    if (ctx.nowMs >= state.nextLookupMs) startLookup(state, ctx);
    return;
  }
  if (ctx.nowMs < (lookup.endsMs.at(-1) ?? 0)) return;
  const { id, key, target, tables, steps } = lookup;
  state.results.push({
    id,
    key,
    target,
    tables,
    found: steps.at(-1)?.found ?? false,
    reads: steps.filter((step) => step.kind === 'read').length,
  });
  if (state.results.length > LOOKUP_WINDOW) state.results.shift();
  state.lookup = null;
  state.nextLookupMs = ctx.nowMs + state.config.restMs;
}

/** Steps done at `nowMs`, with the running one as a fraction. */
function stepsElapsed({ endsMs, startMs }: LookupState, nowMs: number): number {
  const at = endsMs.findIndex((endMs) => nowMs < endMs);
  if (at === -1) return endsMs.length;
  const from = endsMs[at - 1] ?? startMs;
  return at + (nowMs - from) / ((endsMs[at] as number) - from);
}

function crash(state: LsmState, ctx: Ctx): void {
  if (state.outage) return;
  const held = state.memory.size;
  state.memory.clear();
  state.lookup = null;
  // A half-written merge is thrown away. Its inputs are still there, so it
  // starts over, also when it was asked for by hand.
  if (state.merge && !state.config.merging) state.mergeAllAsked = true;
  state.merge = null;
  state.burst = 0;
  state.lastCrash = state.config.logging
    ? { lost: 0, recovered: held }
    : { lost: held, recovered: 0 };
  state.outage = { stage: 'down', untilMs: ctx.nowMs + state.config.downMs };
}

function advanceOutage(state: LsmState, ctx: Ctx): void {
  const { outage } = state;
  if (outage?.stage === 'down') {
    if (ctx.nowMs >= outage.untilMs) state.outage = { stage: 'replay', rest: state.log.slice() };
    return;
  }
  // One logged write goes back into memory each tick.
  const key = outage?.rest.shift();
  if (key !== undefined) state.memory.add(key);
  if (outage?.rest.length) return;
  state.outage = null;
  state.nextLookupMs = ctx.nowMs + state.config.restMs;
}

const model = (config: LsmConfig): SimModel<LsmState, LsmEvent, LsmInput, LsmSnapshot> => ({
  tickMs: LSM_TICK_MS,

  init(ctx) {
    let nextId = 1;
    const tables = STARTING_TABLES.map(({ tier, keys }) => ({
      id: nextId++,
      tier,
      keys: randomKeys(keys, ctx).sort(ascending),
    })).reverse();
    const memory = randomKeys(STARTING_MEMORY, ctx);
    const memoryId = nextId++;
    const state: LsmState = {
      config: { ...config },
      nextId,
      memoryId,
      memory: new Set(memory),
      log: config.logging ? memory.slice() : [],
      tables,
      merge: null,
      mergeAllAsked: false,
      lookup: null,
      lookupCount: 0,
      nextLookupMs: config.restMs,
      results: [],
      arrival: null,
      burst: 0,
      recent: memory.slice(),
      writes: 0,
      tableWrites: 0,
      tableWritesAt: [],
      outage: null,
      lastCrash: null,
    };
    scheduleWrite(state, 0, ctx);
    return state;
  },

  onEvent(state, { atMs }, ctx) {
    if (!isBlocked(state)) write(state, ctx);
    scheduleWrite(state, atMs, ctx);
  },

  onTick(state, ctx) {
    if (state.outage) {
      advanceOutage(state, ctx);
      return;
    }
    if (state.burst > 0 && !isBlocked(state)) {
      state.burst -= 1;
      write(state, ctx);
    }
    advanceLookup(state, ctx);
    advanceMerge(state, ctx);
    // A merge may have made the room that full memory was waiting for.
    flushIfFull(state);
  },

  onInput(state, input, ctx) {
    const { config } = state;
    switch (input.type) {
      case 'traffic':
        config.writesPerSecond = clampTo(input.perSecond, 0, MAX_WRITES_PER_SECOND);
        if (state.arrival !== null) ctx.cancel(state.arrival);
        scheduleWrite(state, ctx.nowMs, ctx);
        return;
      case 'burst':
        if (!state.outage) state.burst += Math.max(Math.round(input.count), 0);
        return;
      case 'merging':
        config.merging = input.on;
        return;
      case 'merge-at':
        config.mergeAt = clampTo(Math.round(input.count), MIN_MERGE_AT, MAX_MERGE_AT);
        return;
      case 'merge-all':
        state.mergeAllAsked = true;
        return;
      case 'bloom':
        config.bloomFilters = input.on;
        return;
      case 'logging':
        config.logging = input.on;
        // A crash being repaired still needs the log it started with.
        if (state.outage) return;
        // Switched on late, the log first takes in what memory already holds.
        state.log = input.on ? [...state.memory] : [];
        return;
      case 'target':
        config.target = input.target;
        return;
      case 'crash':
        crash(state, ctx);
        return;
    }
  },

  snapshot(state, ctx) {
    const { config, merge, lookup, results, tableWritesAt } = state;
    const writesCounted = tableWritesAt.length;
    return {
      timeMs: ctx.nowMs,
      memoryId: state.memoryId,
      memory: [...state.memory].sort(ascending),
      log: state.log.slice(),
      tables: state.tables.slice(),
      merge: merge && {
        inputs: merge.inputs,
        output: merge.output,
        progress: Math.min((ctx.nowMs - merge.startMs) / merge.durationMs, 1),
      },
      lookup: lookup && {
        id: lookup.id,
        key: lookup.key,
        steps: lookup.steps,
        stepsElapsed: stepsElapsed(lookup, ctx.nowMs),
      },
      lastLookup: results.at(-1) ?? null,
      averageReads: results.reduce((sum, { reads }) => sum + reads, 0) / (results.length || 1),
      lookupsCounted: results.length,
      writes: state.writes,
      writeCost:
        writesCounted < MIN_COST_WRITES
          ? null
          : (state.tableWrites - (tableWritesAt[0] as number)) / writesCounted,
      writesCounted,
      stalled: !state.outage && isFull(state),
      outage: state.outage && { stage: state.outage.stage },
      lastCrash: state.lastCrash,
      writesPerSecond: config.writesPerSecond,
      merging: config.merging,
      mergeAt: config.mergeAt,
      bloomFilters: config.bloomFilters,
      logging: config.logging,
      target: config.target,
    };
  },
});

/** A running store with friendly names for what the learner can do. */
export interface LsmTree {
  readonly sim: Simulation<LsmInput, LsmSnapshot>;
  tick(): void;
  snapshot(): LsmSnapshot;
  setTraffic(perSecond: number): void;
  /** Writes `count` values as fast as memory takes them. */
  burst(count: number): void;
  setMerging(on: boolean): void;
  setMergeAt(tables: number): void;
  /** Merges every table into one, even with merging off. */
  mergeAll(): void;
  setBloomFilters(on: boolean): void;
  setLogging(on: boolean): void;
  setTarget(target: LookupTarget): void;
  /** Loses everything in memory, then starts again from disk. */
  crash(): void;
}

/** The engine model, for replays and tests. */
export const createLsmTreeModel = (config: Partial<LsmConfig> = {}) =>
  model({ ...DEFAULT_LSM_CONFIG, ...config });

/** Creates a running log-structured merge tree. */
export function createLsmTree(config: Partial<LsmConfig> = {}): LsmTree {
  const sim = createSimulation(createLsmTreeModel(config), config.seed ?? DEFAULT_LSM_CONFIG.seed);
  return {
    sim,
    tick: () => sim.step(),
    snapshot: () => sim.snapshot(),
    setTraffic: (perSecond) => sim.send({ type: 'traffic', perSecond }),
    burst: (count) => sim.send({ type: 'burst', count }),
    setMerging: (on) => sim.send({ type: 'merging', on }),
    setMergeAt: (count) => sim.send({ type: 'merge-at', count }),
    mergeAll: () => sim.send({ type: 'merge-all' }),
    setBloomFilters: (on) => sim.send({ type: 'bloom', on }),
    setLogging: (on) => sim.send({ type: 'logging', on }),
    setTarget: (target) => sim.send({ type: 'target', target }),
    crash: () => sim.send({ type: 'crash' }),
  };
}
