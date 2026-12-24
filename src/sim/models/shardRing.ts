/**
 * Sharding: a set of keys split over several servers, and the rule that says
 * which server each key belongs to.
 *
 * - Every key has a hash that never changes. The rule turns it into a server:
 *   either the remainder of dividing by the number of servers, or the next
 *   point clockwise on a hash ring.
 * - On the ring every server has one or more points. More points cut the ring
 *   into smaller pieces, so the shares even out.
 * - When the rule or the servers change, some keys belong elsewhere. They are
 *   copied over a few at a time, and their old server answers until then.
 * - A server can answer only so many requests. How many it gets is worked out
 *   from its keys, and whatever is over the limit is turned away.
 * - One key can become far more popular than the rest. It can be kept on
 *   several servers, which then share its requests.
 *
 * Hashes depend only on names, so the ring looks the same in every run. The
 * seed only decides which keys are asked for, and when.
 */
import { createSimulation, type SimContext, type SimModel, type Simulation } from '../engine';
import type { EventId } from '../eventQueue';
import { hash32, HASH_SPACE } from '../hash';

/** Length of one simulation tick in milliseconds (20 ticks per second). */
export const SHARD_TICK_MS = 50;
/** The servers' names; a {@link ShardId} is an index into this list. */
export const SHARD_NAMES = ['A', 'B', 'C', 'D', 'E', 'F'] as const;
/** Fewest servers on the ring. Removing one below this is ignored. */
export const MIN_SHARDS = 2;
/** Most servers on the ring, one per name. */
export const MAX_SHARDS = SHARD_NAMES.length;
/** Keys spread over the servers. */
export const KEY_COUNT = 120;
/** Most points (virtual nodes) one server may have on the ring. */
export const MAX_POINTS = 32;
/** Top of the traffic slider, in requests per second. */
export const MAX_SHARD_TRAFFIC = 20;
/** Servers a popular key can be kept on. */
export const MAX_HOT_COPIES = 4;
/** Requests a server can answer per second. */
export const SHARD_LIMIT = 4;
/** The key that can become popular. */
export const HOT_KEY = 0;

/** Index of a server in {@link SHARD_NAMES}. */
export type ShardId = number;

/** How a hash becomes a server: what is left after dividing, or the next point on the ring. */
export type Placement = 'remainder' | 'ring';

/** One key and the server that holds it now. */
export interface KeyView {
  readonly id: number;
  /** Place on the ring, 0 to 1 clockwise from the top. */
  readonly at: number;
  readonly owner: ShardId;
  /** It belongs to another server and hasn't been copied there yet. */
  readonly moving: boolean;
}

/** One of a server's points on the ring. The stretch before it is that server's. */
export interface RingPoint {
  readonly server: ShardId;
  /** Which of the server's points, from 0. */
  readonly index: number;
  readonly at: number;
}

/** One server and what it has to do. */
export interface ShardView {
  readonly id: ShardId;
  /** False while it hands over its last keys. */
  readonly active: boolean;
  readonly keys: number;
  /** Requests per second its keys bring in. */
  readonly load: number;
  /** It has a copy of the popular key. */
  readonly hot: boolean;
}

/** A key on its way from one server to another. */
export interface KeyCopyView {
  readonly key: number;
  readonly from: ShardId;
  readonly to: ShardId;
  /** 0 to 1. */
  readonly progress: number;
}

/**
 * A request. `walk` follows the ring to the server's point (there is none
 * without a ring), `fly` goes to the server, `done` shows how it went.
 */
export interface ShardRequestView {
  readonly id: number;
  readonly key: number;
  readonly server: ShardId;
  readonly stage: 'walk' | 'fly' | 'done';
  readonly progress: number;
  /** Where on the ring it leaves for the server, or null when it goes straight there. */
  readonly exitAt: number | null;
  readonly refused: boolean;
}

/** What the last change of servers or rule meant for the keys. */
export interface ShardChange {
  readonly kind: 'add' | 'remove' | 'rule';
  /** Keys that belong to another server since. */
  readonly moved: number;
}

/** Everything the renderer and the lesson need for one frame. */
export interface ShardSnapshot {
  readonly timeMs: number;
  readonly placement: Placement;
  readonly keys: readonly KeyView[];
  /** The ring's points in clockwise order; empty without a ring. */
  readonly points: readonly RingPoint[];
  readonly servers: readonly ShardView[];
  /** Servers in use, without any that are leaving. */
  readonly activeCount: number;
  readonly copying: readonly KeyCopyView[];
  /** Keys that still have to reach their new server. */
  readonly moving: number;
  readonly lastChange: ShardChange | null;
  readonly requests: readonly ShardRequestView[];
  /** Requests turned away per second. */
  readonly refusedPerSecond: number;
  readonly requestsPerSecond: number;
  readonly pointsPerServer: number;
  readonly hot: boolean;
  readonly hotCopies: number;
}

/** Tunable numbers. Every field has a default chosen to teach well. */
export interface ShardConfig {
  seed: number;
  servers: number;
  placement: Placement;
  pointsPerServer: number;
  requestsPerSecond: number;
  hot: boolean;
  hotCopies: number;
  /** Share of all requests that ask for the popular key. */
  hotShare: number;
  walkMs: number;
  flyMs: number;
  /** How long a finished request stays in the snapshot. */
  doneMs: number;
  /** Time one key takes to be copied, and the gap between two of them setting off. */
  copyMs: number;
  copyGapMs: number;
}

/**
 * Defaults. The popular key alone brings in more than one server can answer,
 * so no way of placing a single copy can help.
 */
export const DEFAULT_SHARD_CONFIG: ShardConfig = {
  seed: 7,
  servers: 4,
  placement: 'remainder',
  pointsPerServer: 1,
  requestsPerSecond: 12,
  hot: false,
  hotCopies: 1,
  hotShare: 0.45,
  walkMs: 650,
  flyMs: 450,
  doneMs: 400,
  copyMs: 800,
  copyGapMs: 25,
};

interface Key {
  id: number;
  hash: number;
  at: number;
  /** Who holds it now, and who should. */
  owner: ShardId;
  target: ShardId;
}

interface Copy {
  key: number;
  to: ShardId;
  startMs: number;
}

interface Request {
  id: number;
  key: number;
  server: ShardId;
  startMs: number;
  exitAt: number | null;
  refused: boolean;
}

interface ShardState {
  config: ShardConfig;
  active: boolean[];
  points: RingPoint[];
  keys: Key[];
  copies: Copy[];
  nextCopyMs: number;
  requests: Request[];
  nextRequestId: number;
  arrival: EventId | null;
  lastChange: ShardChange | null;
}

/** Somebody asks for a key. */
type ShardEvent = { type: 'request'; atMs: number };

/** What the learner can do. */
export type ShardInput =
  | { type: 'add' }
  | { type: 'remove' }
  | { type: 'placement'; placement: Placement }
  | { type: 'points'; perServer: number }
  | { type: 'traffic'; perSecond: number }
  | { type: 'hot'; on: boolean }
  | { type: 'hot-copies'; copies: number };

type Ctx = SimContext<ShardEvent>;

const clampTo = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

const activeIds = ({ active }: ShardState): ShardId[] =>
  active.flatMap((on, id) => (on ? [id] : []));

/**
 * The names that get hashed. Some names are luckier than others; these give
 * about the shares that are usual for each number of points.
 */
const keyName = (id: number) => `key.${id}`;
const pointName = (server: ShardId, index: number) => `node/${SHARD_NAMES[server]}/${index}`;

/** Every point of the servers in use, clockwise. A server's points never move. */
function placePoints(state: ShardState): RingPoint[] {
  if (state.config.placement !== 'ring') return [];
  return activeIds(state)
    .flatMap((server) =>
      Array.from({ length: state.config.pointsPerServer }, (_, index) => ({
        server,
        index,
        at: hash32(pointName(server, index)) / HASH_SPACE,
      })),
    )
    .sort((a, b) => a.at - b.at);
}

/** Index of the first point at or after a place on the ring, going round past the top. */
export function nextPoint(points: readonly RingPoint[], at: number): number {
  const index = points.findIndex((point) => point.at >= at);
  return index === -1 ? 0 : index;
}

/** The ring's points starting with the one a place belongs to. */
function pointsFrom({ points }: ShardState, at: number): RingPoint[] {
  const first = nextPoint(points, at);
  return [...points.slice(first), ...points.slice(0, first)];
}

/** The server the current rule gives a hash to. */
function ruleFor(state: ShardState, { hash, at }: Pick<Key, 'hash' | 'at'>): ShardId {
  if (state.config.placement === 'ring') {
    return (state.points[nextPoint(state.points, at)] as RingPoint).server;
  }
  const ids = activeIds(state);
  return ids[hash % ids.length] as ShardId;
}

/** Works out where every key belongs after a change, and what that costs. */
function reassign(state: ShardState, kind: ShardChange['kind']): void {
  state.points = placePoints(state);
  let moved = 0;
  for (const key of state.keys) {
    const target = ruleFor(state, key);
    if (target !== key.target) moved += 1;
    key.target = target;
  }
  state.lastChange = { kind, moved };
  // A copy that is heading for the wrong place now starts over.
  state.copies = state.copies.filter(({ key, to }) => state.keys[key]?.target === to);
}

/** Lands the copies that are through and sends the next ones off, a few at a time. */
function moveKeys(state: ShardState, ctx: Ctx): void {
  const { copyMs, copyGapMs } = state.config;
  state.copies = state.copies.filter(({ key, to, startMs }) => {
    if (ctx.nowMs < startMs + copyMs) return true;
    (state.keys[key] as Key).owner = to;
    return false;
  });
  const busy = new Set(state.copies.map(({ key }) => key));
  const waiting = state.keys.filter(({ id, owner, target }) => owner !== target && !busy.has(id));
  state.nextCopyMs = Math.max(state.nextCopyMs, ctx.nowMs - SHARD_TICK_MS);
  for (const { id, target } of waiting) {
    if (state.nextCopyMs > ctx.nowMs) return;
    state.copies.push({ key: id, to: target, startMs: ctx.nowMs });
    state.nextCopyMs += copyGapMs;
  }
}

/** The servers that answer for a key: one, or several for the popular one. */
function hostsOf(state: ShardState, key: Key): ShardId[] {
  const { hot, hotCopies, placement } = state.config;
  if (!hot || key.id !== HOT_KEY || hotCopies === 1) return [key.owner];
  const ids = activeIds(state);
  // Copies go to the servers that come next, so anyone can work out where they are.
  const next =
    placement === 'ring'
      ? pointsFrom(state, key.at).map(({ server }) => server)
      : [...ids, ...ids].slice(ids.indexOf(key.target));
  return [...new Set([key.owner, ...next])].slice(0, hotCopies);
}

/** Requests per second each server gets, from the keys it holds. */
function loadsOf(state: ShardState): number[] {
  const { requestsPerSecond, hot, hotShare } = state.config;
  const loads = state.active.map(() => 0);
  for (const key of state.keys) {
    const share = !hot
      ? 1 / KEY_COUNT
      : key.id === HOT_KEY
        ? hotShare
        : (1 - hotShare) / (KEY_COUNT - 1);
    const hosts = hostsOf(state, key);
    for (const id of hosts) {
      loads[id] = (loads[id] ?? 0) + (requestsPerSecond * share) / hosts.length;
    }
  }
  return loads;
}

function scheduleRequest(state: ShardState, fromMs: number, ctx: Ctx): void {
  const atMs = fromMs + ctx.rng.exponentialMs(state.config.requestsPerSecond);
  // Chained from the exact time of the last one, or every gap rounds up to a tick.
  state.arrival = Number.isFinite(atMs) ? ctx.scheduleAt(atMs, { type: 'request', atMs }) : null;
}

function ask(state: ShardState, ctx: Ctx): void {
  const { hot, hotShare } = state.config;
  const others = KEY_COUNT - 1;
  const id = !hot
    ? Math.floor(ctx.rng.next() * KEY_COUNT)
    : ctx.rng.next() < hotShare
      ? HOT_KEY
      : 1 + Math.floor(ctx.rng.next() * others);
  const key = state.keys[id] as Key;
  const hosts = hostsOf(state, key);
  const server = hosts[state.nextRequestId % hosts.length] as ShardId;
  // A key that is still on its old server isn't where the ring says, so it is asked directly.
  const exit =
    key.owner === key.target
      ? pointsFrom(state, key.at).find((point) => point.server === server)
      : undefined;
  const load = loadsOf(state)[server] ?? 0;
  state.requests.push({
    id: state.nextRequestId++,
    key: id,
    server,
    startMs: ctx.nowMs,
    exitAt: exit?.at ?? null,
    // Exactly the part above the limit is turned away, so the bars and the requests agree.
    refused: load > SHARD_LIMIT && ctx.rng.next() > SHARD_LIMIT / load,
  });
}

function viewRequest(config: ShardConfig, request: Request, nowMs: number): ShardRequestView {
  const { id, key, server, exitAt, refused, startMs } = request;
  const walkMs = exitAt === null ? 0 : config.walkMs;
  const sinceMs = nowMs - startMs;
  const base = { id, key, server, exitAt, refused };
  if (sinceMs < walkMs) return { ...base, stage: 'walk', progress: sinceMs / walkMs };
  const flownMs = sinceMs - walkMs;
  if (flownMs < config.flyMs) return { ...base, stage: 'fly', progress: flownMs / config.flyMs };
  const progress = clampTo((flownMs - config.flyMs) / config.doneMs, 0, 1);
  return { ...base, stage: 'done', progress };
}

function addServer(state: ShardState): void {
  const free = state.active.indexOf(false);
  if (free === -1) return;
  state.active[free] = true;
  reassign(state, 'add');
}

function removeServer(state: ShardState): void {
  const ids = activeIds(state);
  if (ids.length <= MIN_SHARDS) return;
  state.active[ids.at(-1) as ShardId] = false;
  reassign(state, 'remove');
}

const model = (
  config: ShardConfig,
): SimModel<ShardState, ShardEvent, ShardInput, ShardSnapshot> => ({
  tickMs: SHARD_TICK_MS,

  init(ctx) {
    const state: ShardState = {
      config: { ...config },
      active: SHARD_NAMES.map((_, id) => id < config.servers),
      points: [],
      keys: Array.from({ length: KEY_COUNT }, (_, id) => {
        const hash = hash32(keyName(id));
        return { id, hash, at: hash / HASH_SPACE, owner: 0, target: 0 };
      }),
      copies: [],
      nextCopyMs: 0,
      requests: [],
      nextRequestId: 0,
      arrival: null,
      lastChange: null,
    };
    reassign(state, 'rule');
    // The keys start out where they belong, so nothing has moved yet.
    for (const key of state.keys) key.owner = key.target;
    state.lastChange = null;
    scheduleRequest(state, 0, ctx);
    return state;
  },

  onEvent(state, { atMs }, ctx) {
    ask(state, ctx);
    scheduleRequest(state, atMs, ctx);
  },

  onTick(state, ctx) {
    moveKeys(state, ctx);
    const { walkMs, flyMs, doneMs } = state.config;
    state.requests = state.requests.filter(
      ({ startMs, exitAt }) =>
        ctx.nowMs < startMs + (exitAt === null ? 0 : walkMs) + flyMs + doneMs,
    );
  },

  onInput(state, input, ctx) {
    const { config } = state;
    switch (input.type) {
      case 'add':
        addServer(state);
        return;
      case 'remove':
        removeServer(state);
        return;
      case 'placement':
        if (config.placement === input.placement) return;
        config.placement = input.placement;
        reassign(state, 'rule');
        return;
      case 'points':
        config.pointsPerServer = Math.round(clampTo(input.perServer, 1, MAX_POINTS));
        // Without a ring the points are only a setting for later.
        if (config.placement === 'ring') reassign(state, 'rule');
        return;
      case 'traffic':
        config.requestsPerSecond = clampTo(input.perSecond, 0, MAX_SHARD_TRAFFIC);
        if (state.arrival !== null) ctx.cancel(state.arrival);
        scheduleRequest(state, ctx.nowMs, ctx);
        return;
      case 'hot':
        config.hot = input.on;
        return;
      case 'hot-copies':
        config.hotCopies = Math.round(clampTo(input.copies, 1, MAX_HOT_COPIES));
        return;
    }
  },

  snapshot(state, ctx) {
    const { config, keys, active, copies } = state;
    const loads = loadsOf(state);
    const counts = active.map((_, id) => keys.filter(({ owner }) => owner === id).length);
    const hotHosts = config.hot ? hostsOf(state, keys[HOT_KEY] as Key) : [];
    return {
      timeMs: ctx.nowMs,
      placement: config.placement,
      keys: keys.map(({ id, at, owner, target }) => ({ id, at, owner, moving: owner !== target })),
      points: state.points,
      // A server that is leaving stays in the picture until its last key is gone.
      servers: active.flatMap((on, id) =>
        on || counts[id]
          ? [
              {
                id,
                active: on,
                keys: counts[id] ?? 0,
                load: loads[id] ?? 0,
                hot: hotHosts.includes(id),
              },
            ]
          : [],
      ),
      activeCount: activeIds(state).length,
      copying: copies.map(({ key, to, startMs }) => ({
        key,
        from: (keys[key] as Key).owner,
        to,
        progress: clampTo((ctx.nowMs - startMs) / config.copyMs, 0, 1),
      })),
      moving: keys.filter(({ owner, target }) => owner !== target).length,
      lastChange: state.lastChange,
      requests: state.requests.map((request) => viewRequest(config, request, ctx.nowMs)),
      refusedPerSecond: loads.reduce((sum, load) => sum + Math.max(load - SHARD_LIMIT, 0), 0),
      requestsPerSecond: config.requestsPerSecond,
      pointsPerServer: config.pointsPerServer,
      hot: config.hot,
      hotCopies: config.hotCopies,
    };
  },
});

/** A running set of shards with friendly names for what the learner can do. */
export interface ShardRing {
  readonly sim: Simulation<ShardInput, ShardSnapshot>;
  tick(): void;
  snapshot(): ShardSnapshot;
  /** Adds the next free server. Does nothing when all are in use. */
  addServer(): void;
  /** Retires the last server once its keys have moved out. Two always stay. */
  removeServer(): void;
  setPlacement(placement: Placement): void;
  setPoints(perServer: number): void;
  setTraffic(perSecond: number): void;
  /** Makes one key far more popular than the rest. */
  setHot(on: boolean): void;
  setHotCopies(copies: number): void;
}

/** The engine model, for replays and tests. */
export const createShardRingModel = (config: Partial<ShardConfig> = {}) =>
  model({ ...DEFAULT_SHARD_CONFIG, ...config });

/** Creates a running set of shards. */
export function createShardRing(config: Partial<ShardConfig> = {}): ShardRing {
  const sim = createSimulation(
    createShardRingModel(config),
    config.seed ?? DEFAULT_SHARD_CONFIG.seed,
  );
  return {
    sim,
    tick: () => sim.step(),
    snapshot: () => sim.snapshot(),
    addServer: () => sim.send({ type: 'add' }),
    removeServer: () => sim.send({ type: 'remove' }),
    setPlacement: (placement) => sim.send({ type: 'placement', placement }),
    setPoints: (perServer) => sim.send({ type: 'points', perServer }),
    setTraffic: (perSecond) => sim.send({ type: 'traffic', perSecond }),
    setHot: (on) => sim.send({ type: 'hot', on }),
    setHotCopies: (copies) => sim.send({ type: 'hot-copies', copies }),
  };
}
