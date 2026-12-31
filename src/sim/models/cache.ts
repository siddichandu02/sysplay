/**
 * Cache in front of a database. Clients ask for keys; a few keys are far more
 * popular than the rest (a Zipf-like spread, like real traffic). The cache has
 * a handful of slots: a read it can answer is a hit and comes back at once,
 * a miss goes to the slow database, and the answer is kept in a slot,
 * pushing out whichever entry the eviction policy picks.
 *
 * What the learner can change, and what each one teaches:
 *
 * - Eviction policy: LRU drops the entry used longest ago, LFU the one used
 *   least often. A one-off batch scan flushes LRU; a shift in what's popular
 *   strands LFU on yesterday's favourites.
 * - TTL: entries expire after a while, which bounds staleness and lets LFU
 *   forget old favourites, at the cost of more misses.
 * - Write policy: write-through saves every write to the database right away;
 *   write-back only marks the entry dirty and saves it when it leaves the
 *   cache, which is faster but loses writes if the cache restarts.
 * - Request coalescing: when many requests miss on the same key at once
 *   (after a restart or when a hot key expires), only one goes to the
 *   database and the rest wait for it. Without it, that's a stampede.
 *
 * The database has a few workers and a bounded queue; work beyond that is
 * dropped. Like every model it is a pure state machine on the sim engine:
 * the same seed and inputs always replay the same way.
 */
import { createSimulation, type SimContext, type SimModel, type Simulation } from '../engine';
import { clamp, clampWhole } from '../math';
import { createLatencyWindow, type LatencyWindow } from '../stats';

/** Length of one simulation tick in milliseconds (20 ticks per second). */
export const CACHE_TICK_MS = 50;
/** Hit rate and database load are measured over this much recent sim time. */
export const CACHE_WINDOW_MS = 4000;
/** The most slots the cache can be given; the scene has room for this many. */
export const MAX_CACHE_SLOTS = 12;
/** Batch scan keys are numbered from here, well clear of the normal keys. */
export const SCAN_KEY_BASE = 1000;

/** Which entry leaves when the cache is full. */
export type EvictionPolicy = 'lru' | 'lfu';
/** When a write reaches the database. */
export type WriteMode = 'write-through' | 'write-back';

/** What a request is doing; its color in the scene. */
export type CacheRequestKind = 'read' | 'write' | 'scan';

/** Where a packet is on its trip. */
export type CachePacketStage =
  /** Client to cache. */
  | 'ingress'
  /** Answered by the cache; a ring at the slot. */
  | 'hit'
  /** Waiting at the cache for another request's database fetch. */
  | 'waiting'
  /** Cache to database: a read miss or a write-through write. */
  | 'fetch'
  /** Cache to database: a dirty entry being saved on its way out. */
  | 'flush'
  /** Queued or being worked on at the database. */
  | 'db'
  /** Database back to the cache. */
  | 'reply'
  /** The answer landed in a slot; a ring there. */
  | 'filled'
  /** Turned away by a full database queue. */
  | 'dropped';

/** One request, as the renderer sees it. */
export interface CachePacket {
  readonly id: number;
  readonly stage: CachePacketStage;
  readonly kind: CacheRequestKind;
  /** Progress through the current stage, 0 to 1. */
  readonly progress: number;
  /** Slot it hit or filled, else -1. */
  readonly slot: number;
}

/** One cache slot, as the renderer sees it. */
export interface CacheSlot {
  /** Key held here, or null when empty. */
  readonly key: number | null;
  /** The key's popularity rank right now (0 = hottest), or -1 for a scan key or an empty slot. */
  readonly rank: number;
  /** Times this entry was used since it arrived. */
  readonly uses: number;
  /** Fraction of its TTL left, 1 = fresh; always 1 with no TTL. */
  readonly freshness: number;
  /** Changed in the cache but not yet saved to the database (write-back only). */
  readonly dirty: boolean;
  /** Sim time of its last hit, or -Infinity. */
  readonly lastHitMs: number;
  /** Sim time it was last read, written or filled, or -Infinity when empty. */
  readonly lastUsedMs: number;
  /** True for the entry the policy would evict next. */
  readonly nextOut: boolean;
}

/** Everything the renderer and the lesson need for one frame. */
export interface CacheSnapshot {
  readonly timeMs: number;
  readonly policy: EvictionPolicy;
  readonly writeMode: WriteMode;
  readonly coalesce: boolean;
  /** 0 means entries never expire. */
  readonly ttlMs: number;
  readonly traffic: number;
  readonly capacity: number;
  readonly slots: readonly CacheSlot[];
  readonly packets: readonly CachePacket[];
  /**
   * Share of regular clients' recent reads answered by the cache, 0 to 1 (0
   * before any). Scan reads are left out: they always miss, and what matters
   * is how the scan affects everyone else.
   */
  readonly hitRate: number;
  /** Database jobs started per second, recently. */
  readonly dbPerSecond: number;
  /** Jobs the database can finish per second at most. */
  readonly dbCapacity: number;
  /** Database queue fill from 0 (idle) to 1 (full). */
  readonly dbLoad: number;
  /** True while a batch scan is still sending keys. */
  readonly scanning: boolean;
  /** How far the current batch scan has got, 0 to 1 (0 when none is running). */
  readonly scanProgress: number;
  readonly served: number;
  readonly dropped: number;
  /** Write-back writes lost because the cache restarted before saving them. */
  readonly lostWrites: number;
  /**
   * Database reads started for a key that was already being fetched, since
   * the start. That is the stampede: the same work done over and over.
   */
  readonly duplicateFetches: number;
  /** 99th percentile latency of recent requests, in ms. */
  readonly p99Ms: number;
}

/** Tunable numbers. Every field has a default chosen to teach well. */
export interface CacheConfig {
  seed: number;
  /** Requests per second from regular clients. */
  traffic: number;
  /** How many different keys regular clients ask for. */
  keyCount: number;
  /** How lopsided popularity is: 0 = all keys equal, higher = a few keys dominate. */
  skew: number;
  capacity: number;
  policy: EvictionPolicy;
  ttlMs: number;
  writeMode: WriteMode;
  coalesce: boolean;
  /** Share of regular requests that are writes. */
  writeShare: number;
  /** Time to answer from the cache. */
  hitMs: number;
  /** Database work per job, in ms. */
  dbWorkMs: number;
  /** Jobs the database works on at once. */
  dbWorkers: number;
  /** Jobs waiting beyond the ones being worked on before the database refuses more. */
  dbQueueLimit: number;
  /** Keys a batch scan reads, once each. */
  scanKeys: number;
  /** Scan keys per second. */
  scanRate: number;
  ingressMs: number;
  /** Travel time each way between cache and database. */
  linkMs: number;
  fadeMs: number;
}

/**
 * Defaults: 24 keys, room for 8 of them, and a database that can only do
 * 8 jobs a second. With a warm cache that is plenty; with a cold one
 * it is not, which is what makes restarts and scans hurt.
 */
export const DEFAULT_CACHE_CONFIG: CacheConfig = {
  seed: 7,
  traffic: 12,
  keyCount: 24,
  skew: 1.5,
  capacity: 8,
  policy: 'lru',
  ttlMs: 0,
  writeMode: 'write-through',
  coalesce: false,
  writeShare: 0.1,
  hitMs: 5,
  dbWorkMs: 250,
  dbWorkers: 2,
  dbQueueLimit: 8,
  scanKeys: 40,
  scanRate: 6,
  ingressMs: 450,
  linkMs: 250,
  fadeMs: 500,
};

interface Entry {
  key: number;
  uses: number;
  lastUsedMs: number;
  insertedMs: number;
  expiresAtMs: number;
  dirty: boolean;
  lastHitMs: number;
}

/** What a database job is for. */
type JobKind = 'read' | 'write' | 'flush';

interface PacketState {
  id: number;
  stage: CachePacketStage;
  kind: CacheRequestKind;
  progress: number;
  slot: number;
  key: number;
  /** Sim time it reached the cache, for its latency. */
  arrivedMs: number;
  /** For a fetch leader: the packets waiting on its answer. */
  waiters: number[];
  job: JobKind;
  /** Database work left, in ms, while at the database. */
  workLeftMs: number;
  /** True once a database worker has picked it up. */
  started: boolean;
}

interface CacheState {
  config: CacheConfig;
  slots: (Entry | null)[];
  packets: PacketState[];
  traffic: number;
  /** Rotates which keys are popular: key = (rank + shift) mod keyCount. */
  shift: number;
  nextArrival: number | null;
  nextId: number;
  /** Ids of packets at the database, in arrival order. */
  dbQueue: number[];
  /** Key to the packet fetching it, for coalescing. */
  inFlight: Map<number, number>;
  scanLeft: number;
  nextScanKey: number;
  served: number;
  dropped: number;
  lostWrites: number;
  duplicateFetches: number;
  latencies: LatencyWindow;
  /** [sim time, hit] for regular clients' recent reads. */
  reads: [number, boolean][];
  /** Start times of recent database jobs. */
  dbStarts: number[];
}

type CacheEvent = { type: 'arrive'; atMs: number } | { type: 'scan' };

/** What the learner can do. */
export type CacheInput =
  | { type: 'traffic'; requestsPerSecond: number }
  | { type: 'policy'; policy: EvictionPolicy }
  | { type: 'ttl'; ttlMs: number }
  | { type: 'capacity'; slots: number }
  | { type: 'write-mode'; mode: WriteMode }
  | { type: 'coalesce'; on: boolean }
  | { type: 'scan' }
  | { type: 'shift' }
  | { type: 'restart' };

type Ctx = SimContext<CacheEvent>;

/** Stages that end in a short fade; the packet is gone once it finishes. */
const FADING_STAGES: ReadonlySet<CachePacketStage> = new Set(['hit', 'filled', 'dropped']);

/** Cumulative popularity weights by rank, for drawing keys. */
function popularity(keyCount: number, skew: number): number[] {
  let total = 0;
  const cumulative = Array.from({ length: keyCount }, (_, rank) => {
    total += 1 / (rank + 1) ** skew;
    return total;
  });
  return cumulative.map((value) => value / total);
}

/** The current popularity rank of a regular key, or -1 for scan keys. */
function rankOf(state: CacheState, key: number): number {
  if (key >= SCAN_KEY_BASE) return -1;
  const { keyCount } = state.config;
  return (key - state.shift + keyCount) % keyCount;
}

function scheduleArrival(state: CacheState, afterMs: number, ctx: Ctx): void {
  const gapMs = ctx.rng.exponentialMs(state.traffic);
  state.nextArrival = Number.isFinite(gapMs)
    ? ctx.scheduleAt(afterMs + gapMs, { type: 'arrive', atMs: afterMs + gapMs })
    : null;
}

function findSlot(state: CacheState, key: number): number {
  return state.slots.findIndex((entry) => entry?.key === key);
}

/**
 * The slot the policy gives up next, among the first `capacity` slots: an
 * empty one if any, else the least recently (LRU) or least often (LFU) used
 * entry. LFU breaks ties by recency, so among equally rare entries the
 * stalest goes first.
 */
function victimSlot(state: CacheState): number {
  let victim = -1;
  for (let index = 0; index < state.slots.length; index += 1) {
    const entry = state.slots[index];
    if (!entry) return index;
    const best = victim >= 0 ? state.slots[victim] : null;
    if (!best || worse(state.config.policy, entry, best)) victim = index;
  }
  return victim;
}

function worse(policy: EvictionPolicy, a: Entry, b: Entry): boolean {
  if (policy === 'lfu' && a.uses !== b.uses) return a.uses < b.uses;
  return a.lastUsedMs < b.lastUsedMs;
}

function newPacket(
  state: CacheState,
  fields: Pick<PacketState, 'stage' | 'kind' | 'key'> & Partial<PacketState>,
): PacketState {
  const packet: PacketState = {
    id: state.nextId,
    progress: 0,
    slot: -1,
    arrivedMs: 0,
    waiters: [],
    job: 'read',
    workLeftMs: 0,
    started: false,
    ...fields,
  };
  state.nextId += 1;
  state.packets.push(packet);
  return packet;
}

/** Sends a dirty entry's data to the database on its way out of the cache. */
function flush(state: CacheState, entry: Entry): void {
  if (!entry.dirty) return;
  newPacket(state, { stage: 'flush', kind: 'write', key: entry.key, job: 'flush' });
}

/** Removes the entry in `slot`, saving it first if it is dirty. */
function evict(state: CacheState, slot: number): void {
  const entry = state.slots[slot];
  if (!entry) return;
  flush(state, entry);
  state.slots[slot] = null;
}

/** Puts `key` in the cache (or refreshes it), evicting if needed. Returns its slot. */
function store(state: CacheState, key: number, nowMs: number, dirty: boolean): number {
  const { ttlMs } = state.config;
  let slot = findSlot(state, key);
  if (slot < 0) {
    slot = victimSlot(state);
    if (slot < 0) return -1;
    evict(state, slot);
    state.slots[slot] = {
      key,
      uses: 1,
      lastUsedMs: nowMs,
      insertedMs: nowMs,
      expiresAtMs: ttlMs > 0 ? nowMs + ttlMs : Infinity,
      dirty,
      lastHitMs: -Infinity,
    };
    return slot;
  }
  const entry = state.slots[slot] as Entry;
  entry.uses += 1;
  entry.lastUsedMs = nowMs;
  entry.dirty = entry.dirty || dirty;
  // Writing a value makes it fresh again; a read that refills does too.
  entry.expiresAtMs = ttlMs > 0 ? nowMs + ttlMs : Infinity;
  return slot;
}

function finish(state: CacheState, packet: PacketState, stage: 'hit' | 'filled', nowMs: number) {
  packet.stage = stage;
  packet.progress = 0;
  state.served += 1;
  state.latencies.add(nowMs, nowMs - packet.arrivedMs);
}

function drop(state: CacheState, packet: PacketState): void {
  packet.stage = 'dropped';
  packet.progress = 0;
  if (packet.job !== 'flush') state.dropped += 1;
}

/** A request reaches the cache. */
function arrive(state: CacheState, packet: PacketState, nowMs: number): void {
  packet.arrivedMs = nowMs;
  const { config } = state;
  if (packet.kind === 'write') {
    const writeBack = config.writeMode === 'write-back';
    packet.slot = store(state, packet.key, nowMs, writeBack);
    if (writeBack) {
      finish(state, packet, 'hit', nowMs + config.hitMs);
      return;
    }
    packet.stage = 'fetch';
    packet.job = 'write';
    packet.progress = 0;
    return;
  }

  const slot = findSlot(state, packet.key);
  const entry = state.slots[slot];
  if (entry) {
    entry.uses += 1;
    entry.lastUsedMs = nowMs;
    entry.lastHitMs = nowMs;
    packet.slot = slot;
    if (packet.kind === 'read') state.reads.push([nowMs, true]);
    finish(state, packet, 'hit', nowMs + config.hitMs);
    return;
  }

  if (packet.kind === 'read') state.reads.push([nowMs, false]);
  const leaderId = state.inFlight.get(packet.key);
  const leader = leaderId === undefined ? undefined : state.packets.find((p) => p.id === leaderId);
  if (config.coalesce && leader) {
    leader.waiters.push(packet.id);
    packet.stage = 'waiting';
    packet.progress = 0;
    return;
  }
  if (leader) state.duplicateFetches += 1;
  else state.inFlight.set(packet.key, packet.id);
  packet.stage = 'fetch';
  packet.job = 'read';
  packet.progress = 0;
}

/** A job reaches the database: queue it, or drop it if the queue is full. */
function enqueueDb(state: CacheState, packet: PacketState, byId: Map<number, PacketState>): void {
  const { dbWorkers, dbQueueLimit, dbWorkMs } = state.config;
  // Saving a dirty entry is never refused (that would lose data), and a
  // batch job waits its turn rather than give up, like a real one retrying.
  const patient = packet.job === 'flush' || packet.kind === 'scan';
  if (!patient && state.dbQueue.length >= dbWorkers + dbQueueLimit) {
    dropWithWaiters(state, packet, byId);
    return;
  }
  packet.stage = 'db';
  packet.progress = 0;
  packet.workLeftMs = dbWorkMs;
  state.dbQueue.push(packet.id);
}

function dropWithWaiters(
  state: CacheState,
  packet: PacketState,
  byId: Map<number, PacketState>,
): void {
  if (state.inFlight.get(packet.key) === packet.id) state.inFlight.delete(packet.key);
  drop(state, packet);
  for (const id of packet.waiters) {
    const waiter = byId.get(id);
    if (waiter) drop(state, waiter);
  }
  packet.waiters = [];
}

/** The answer gets back to the cache. */
function land(
  state: CacheState,
  packet: PacketState,
  byId: Map<number, PacketState>,
  nowMs: number,
): void {
  if (packet.job === 'write') {
    finish(state, packet, 'filled', nowMs);
    packet.slot = findSlot(state, packet.key);
    return;
  }
  if (state.inFlight.get(packet.key) === packet.id) state.inFlight.delete(packet.key);
  packet.slot = store(state, packet.key, nowMs, false);
  finish(state, packet, 'filled', nowMs);
  for (const id of packet.waiters) {
    const waiter = byId.get(id);
    if (!waiter) continue;
    waiter.slot = packet.slot;
    finish(state, waiter, 'filled', nowMs);
  }
  packet.waiters = [];
}

function move(state: CacheState, packet: PacketState, byId: Map<number, PacketState>, now: number) {
  const { config } = state;
  switch (packet.stage) {
    case 'ingress':
      packet.progress += CACHE_TICK_MS / config.ingressMs;
      if (packet.progress >= 1) arrive(state, packet, now);
      return;
    case 'fetch':
    case 'flush':
      packet.progress += CACHE_TICK_MS / config.linkMs;
      if (packet.progress >= 1) enqueueDb(state, packet, byId);
      return;
    case 'reply':
      packet.progress += CACHE_TICK_MS / config.linkMs;
      if (packet.progress >= 1) land(state, packet, byId, now);
      return;
    case 'hit':
    case 'filled':
    case 'dropped':
      packet.progress += CACHE_TICK_MS / config.fadeMs;
      return;
    case 'waiting':
    case 'db':
      return;
  }
}

/** The database's workers each spend one tick on the jobs at the head of its queue. */
function work(state: CacheState, byId: Map<number, PacketState>, nowMs: number): void {
  const { dbWorkers } = state.config;
  const active = state.dbQueue.slice(0, dbWorkers);
  for (const id of active) {
    const packet = byId.get(id);
    if (!packet) continue;
    if (!packet.started) {
      packet.started = true;
      state.dbStarts.push(nowMs);
    }
    packet.workLeftMs -= CACHE_TICK_MS;
    if (packet.workLeftMs > 0) continue;
    state.dbQueue = state.dbQueue.filter((queued) => queued !== id);
    if (packet.job === 'flush') {
      // Saved. The packet fades out at the database.
      packet.stage = 'filled';
      packet.slot = -1;
      packet.progress = 0;
    } else {
      packet.stage = 'reply';
      packet.progress = 0;
    }
  }
}

/** Removes entries whose TTL has run out (saving dirty ones first). */
function expire(state: CacheState, nowMs: number): void {
  state.slots.forEach((entry, slot) => {
    if (entry && entry.expiresAtMs <= nowMs) evict(state, slot);
  });
}

function prune(state: CacheState, nowMs: number): void {
  const cutoff = nowMs - CACHE_WINDOW_MS;
  while ((state.reads[0]?.[0] ?? Infinity) <= cutoff) state.reads.shift();
  while ((state.dbStarts[0] ?? Infinity) <= cutoff) state.dbStarts.shift();
}

/** Draws the next regular request: which key, and read or write. */
function drawRequest(state: CacheState, weights: readonly number[], ctx: Ctx) {
  const { keyCount, writeShare } = state.config;
  const roll = ctx.rng.next();
  const rank = Math.max(
    weights.findIndex((weight) => roll < weight),
    0,
  );
  const key = (rank + state.shift) % keyCount;
  const kind: CacheRequestKind = ctx.rng.next() < writeShare ? 'write' : 'read';
  return { key, kind };
}

/** Changes how many slots the cache has; entries beyond the new size are evicted. */
function resize(state: CacheState, slots: number): void {
  const size = clampWhole(slots, 1, MAX_CACHE_SLOTS);
  for (let slot = size; slot < state.slots.length; slot += 1) evict(state, slot);
  state.slots = Array.from({ length: size }, (_, slot) => state.slots[slot] ?? null);
}

/** The cache as a sim engine model. */
export function cacheModel(
  config: CacheConfig,
): SimModel<CacheState, CacheEvent, CacheInput, CacheSnapshot> {
  const weights = popularity(config.keyCount, config.skew);

  return {
    tickMs: CACHE_TICK_MS,

    init(ctx) {
      const state: CacheState = {
        config: { ...config },
        slots: Array.from({ length: config.capacity }, () => null),
        packets: [],
        traffic: config.traffic,
        shift: 0,
        nextArrival: null,
        nextId: 1,
        dbQueue: [],
        inFlight: new Map(),
        scanLeft: 0,
        nextScanKey: SCAN_KEY_BASE,
        served: 0,
        dropped: 0,
        lostWrites: 0,
        duplicateFetches: 0,
        latencies: createLatencyWindow(CACHE_WINDOW_MS),
        reads: [],
        dbStarts: [],
      };
      scheduleArrival(state, ctx.nowMs, ctx);
      return state;
    },

    onEvent(state, event, ctx) {
      if (event.type === 'scan') {
        if (state.scanLeft <= 0) return;
        state.scanLeft -= 1;
        newPacket(state, { stage: 'ingress', kind: 'scan', key: state.nextScanKey });
        state.nextScanKey += 1;
        if (state.scanLeft > 0) ctx.schedule(1000 / state.config.scanRate, { type: 'scan' });
        return;
      }
      const { key, kind } = drawRequest(state, weights, ctx);
      newPacket(state, { stage: 'ingress', kind, key });
      scheduleArrival(state, event.atMs, ctx);
    },

    onTick(state, ctx) {
      const now = ctx.nowMs;
      expire(state, now);
      // Packets created this tick (flushes) are moved from the next tick on.
      const byId = new Map(state.packets.map((packet) => [packet.id, packet]));
      for (const packet of [...state.packets]) move(state, packet, byId, now);
      work(state, new Map(state.packets.map((packet) => [packet.id, packet])), now);
      state.packets = state.packets.filter(
        (packet) => !FADING_STAGES.has(packet.stage) || packet.progress < 1,
      );
      prune(state, now);
    },

    onInput(state, input, ctx) {
      switch (input.type) {
        case 'traffic':
          state.traffic = Math.max(0, input.requestsPerSecond);
          if (state.nextArrival !== null) ctx.cancel(state.nextArrival);
          scheduleArrival(state, ctx.nowMs, ctx);
          return;
        case 'policy':
          state.config.policy = input.policy;
          return;
        case 'ttl':
          state.config.ttlMs = Math.max(0, input.ttlMs);
          // Existing entries take the new TTL from now, so turning it on is visible at once.
          for (const entry of state.slots) {
            if (entry) {
              entry.expiresAtMs = input.ttlMs > 0 ? ctx.nowMs + input.ttlMs : Infinity;
            }
          }
          return;
        case 'capacity':
          resize(state, input.slots);
          return;
        case 'write-mode':
          state.config.writeMode = input.mode;
          // Switching to write-through saves anything still unsaved.
          if (input.mode === 'write-through') {
            for (const entry of state.slots) {
              if (entry?.dirty) {
                flush(state, entry);
                entry.dirty = false;
              }
            }
          }
          return;
        case 'coalesce':
          state.config.coalesce = input.on;
          return;
        case 'scan': {
          const idle = state.scanLeft <= 0;
          state.scanLeft = state.config.scanKeys;
          if (idle) ctx.schedule(0, { type: 'scan' });
          return;
        }
        case 'shift':
          state.shift =
            (state.shift + Math.floor(state.config.keyCount / 2)) % state.config.keyCount;
          return;
        case 'restart':
          // A restart wipes memory: unsaved writes are gone for good.
          state.lostWrites += state.slots.filter((entry) => entry?.dirty).length;
          state.slots = state.slots.map(() => null);
          return;
      }
    },

    snapshot(state, ctx) {
      const now = ctx.nowMs;
      const { config: live } = state;
      const hits = state.reads.filter(([, hit]) => hit).length;
      const full = state.slots.every((entry) => entry !== null);
      const victim = full ? victimSlot(state) : -1;
      return {
        timeMs: now,
        policy: live.policy,
        writeMode: live.writeMode,
        coalesce: live.coalesce,
        ttlMs: live.ttlMs,
        traffic: state.traffic,
        capacity: state.slots.length,
        slots: state.slots.map((entry, index) => ({
          key: entry?.key ?? null,
          rank: entry ? rankOf(state, entry.key) : -1,
          uses: entry?.uses ?? 0,
          freshness:
            entry && Number.isFinite(entry.expiresAtMs) && live.ttlMs > 0
              ? clamp((entry.expiresAtMs - now) / live.ttlMs, 0, 1)
              : 1,
          dirty: entry?.dirty ?? false,
          lastHitMs: entry?.lastHitMs ?? -Infinity,
          lastUsedMs: entry?.lastUsedMs ?? -Infinity,
          nextOut: index === victim,
        })),
        packets: state.packets.map(({ id, stage, kind, progress, slot }) => ({
          id,
          stage,
          kind,
          progress,
          slot,
        })),
        hitRate: state.reads.length > 0 ? hits / state.reads.length : 0,
        dbPerSecond: state.dbStarts.length / (Math.min(now, CACHE_WINDOW_MS) / 1000 || 1),
        dbCapacity: (live.dbWorkers * 1000) / live.dbWorkMs,
        dbLoad: Math.min(state.dbQueue.length / (live.dbWorkers + live.dbQueueLimit), 1),
        scanning: state.scanLeft > 0,
        scanProgress: state.scanLeft > 0 ? 1 - state.scanLeft / live.scanKeys : 0,
        served: state.served,
        dropped: state.dropped,
        lostWrites: state.lostWrites,
        duplicateFetches: state.duplicateFetches,
        p99Ms: state.latencies.percentile(now, 99),
      };
    },
  };
}

/** A running cache: the simulation plus friendly names for its inputs. */
export interface Cache {
  readonly sim: Simulation<CacheInput, CacheSnapshot>;
  tick(): void;
  snapshot(): CacheSnapshot;
  setTraffic(requestsPerSecond: number): void;
  setPolicy(policy: EvictionPolicy): void;
  /** 0 turns expiry off. */
  setTtl(ttlMs: number): void;
  setCapacity(slots: number): void;
  setWriteMode(mode: WriteMode): void;
  setCoalesce(on: boolean): void;
  /** Starts a batch job that reads a run of one-off keys. */
  startScan(): void;
  /** Makes a different half of the keys popular. */
  shiftPopularity(): void;
  /** Empties the cache, as a crash or deploy would. */
  restart(): void;
}

/** Creates a cache. Pass only the settings you want to change. */
export function createCache(overrides: Partial<CacheConfig> = {}): Cache {
  const config: CacheConfig = { ...DEFAULT_CACHE_CONFIG, ...overrides };
  const sim = createSimulation(cacheModel(config), config.seed);
  return {
    sim,
    tick: () => sim.step(),
    snapshot: () => sim.snapshot(),
    setTraffic: (requestsPerSecond) => sim.send({ type: 'traffic', requestsPerSecond }),
    setPolicy: (policy) => sim.send({ type: 'policy', policy }),
    setTtl: (ttlMs) => sim.send({ type: 'ttl', ttlMs }),
    setCapacity: (slots) => sim.send({ type: 'capacity', slots }),
    setWriteMode: (mode) => sim.send({ type: 'write-mode', mode }),
    setCoalesce: (on) => sim.send({ type: 'coalesce', on }),
    startScan: () => sim.send({ type: 'scan' }),
    shiftPopularity: () => sim.send({ type: 'shift' }),
    restart: () => sim.send({ type: 'restart' }),
  };
}
