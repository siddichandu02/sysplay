/**
 * A replica set: three servers holding the same data, one of them in charge.
 *
 * - Every write goes to the leader, which adds it to the end of its log.
 * - The leader sends its log to the followers in order. That takes time, so
 *   a follower is always a little behind.
 * - A write counts as saved once enough servers have it. How many that is,
 *   is the learner's choice: waiting for nobody is quick but risky.
 * - Whoever wrote something reads it back, half of them right away. Where
 *   reads may go decides whether they find it.
 * - When the leader goes down, the follower with the longest log takes over.
 *   Whatever only the old leader had is gone.
 *
 * At most one server is down at a time, so there is always one to promote.
 */
import { createSimulation, type SimContext, type SimModel, type Simulation } from '../engine';
import type { EventId } from '../eventQueue';

/** Length of one simulation tick in milliseconds (20 ticks per second). */
export const REPLICA_TICK_MS = 50;
/** The servers' names; a {@link ServerId} is an index into this list. */
export const SERVER_NAMES = ['A', 'B', 'C'] as const;
/** Top of the traffic slider, in writes per second. */
export const MAX_REPLICA_WRITES = 6;
/** Range for how long a write takes to reach a nearby follower. */
export const MIN_DELAY_MS = 500;
export const MAX_DELAY_MS = 2000;
/** Writes that may wait to be saved; after that new ones are turned away. */
export const MAX_WAITING = 8;
/** Finished reads a snapshot remembers. */
export const READ_WINDOW = 12;
/** Log positions a snapshot shows, counted back from the longest log. */
export const LOG_VIEW = 40;

/** Server C sits in another building, so reaching it takes this much longer. */
const FAR_SERVER: ServerId = 2;
const FAR_FACTOR = 2;
/** Gap between two writes arriving at a follower that is catching up... */
const CATCH_UP_GAP_MS = 60;
/** ...which shrinks so that even a very long backlog is sent in about this time. */
const CATCH_UP_MS = 1200;
/** Saves the average save time covers. */
const SAVE_WINDOW = 8;

/** Index of a server in {@link SERVER_NAMES}. */
export type ServerId = 0 | 1 | 2;

const SERVER_IDS: readonly ServerId[] = [0, 1, 2];

/** Followers that must have a write before it counts as saved. */
export type WaitFor = 'none' | 'one' | 'all';

/** Which servers may answer a read. */
export type ReadFrom = 'leader' | 'followers' | 'caught-up';

/** A read either finds the write it looks for, or not, or gets no answer. */
export type ReadOutcome = 'fresh' | 'stale' | 'failed';

/** One write in a server's log. */
export interface EntryView {
  readonly id: number;
  /** Place in the log, from 0. The same place can hold another write on another server. */
  readonly pos: number;
  /** Running servers that have this write. */
  readonly copies: number;
  /** The leader has no such write: it was lost in a failover. */
  readonly orphan: boolean;
}

/** One server and the end of its log. */
export interface ServerView {
  readonly id: ServerId;
  readonly leader: boolean;
  readonly up: boolean;
  /** Writes in its log. */
  readonly length: number;
  /** Writes the leader has and this one doesn't. */
  readonly behind: number;
  readonly entries: readonly EntryView[];
}

/** A write on its way from the leader to a follower. */
export interface CopyView {
  readonly id: number;
  readonly pos: number;
  readonly to: ServerId;
  /** 0 to 1. */
  readonly progress: number;
}

/** A read on its way to a server, or just answered. */
export interface ReadView {
  readonly id: number;
  readonly server: ServerId;
  /** Where in the log the write it wants should be. */
  readonly pos: number;
  readonly stage: 'travel' | 'answer';
  readonly progress: number;
  /** Null until it is answered. */
  readonly outcome: ReadOutcome | null;
}

/** How a finished read went. */
export interface ReadResult {
  readonly id: number;
  readonly server: ServerId;
  readonly byLeader: boolean;
  readonly outcome: ReadOutcome;
}

/** What a change of leader cost. */
export interface FailoverResult {
  readonly from: ServerId;
  readonly to: ServerId;
  /** Writes no follower had yet when the leader went down. */
  readonly onTheirWay: number;
  /** Those of them that had already been reported as saved. */
  readonly savedLost: number;
}

/** Everything the renderer and the lesson need for one frame. */
export interface ReplicaSnapshot {
  readonly timeMs: number;
  readonly servers: readonly ServerView[];
  readonly leader: ServerId;
  /** The server that is down, if any. */
  readonly down: ServerId | null;
  /** The leader is down and nobody has taken over yet. */
  readonly leaderless: boolean;
  /** Log positions before this one are saved. */
  readonly savedLength: number;
  /** Writes not saved yet. */
  readonly waiting: number;
  /** Too many writes are waiting, so new ones are turned away. */
  readonly blocked: boolean;
  readonly copying: readonly CopyView[];
  readonly reads: readonly ReadView[];
  /** The last finished reads, oldest first. */
  readonly results: readonly ReadResult[];
  readonly staleReads: number;
  /** Average time the last few writes took to be saved, or null before any. */
  readonly saveMs: number | null;
  /** Saved writes lost since the start. */
  readonly savedLost: number;
  readonly lastFailover: FailoverResult | null;
  /** Saves in a row made with a server down and each on two servers or more. */
  readonly safeSavesWhileDown: number;
  readonly writesPerSecond: number;
  readonly delayMs: number;
  readonly waitFor: WaitFor;
  readonly readFrom: ReadFrom;
}

/** Tunable numbers. Every field has a default chosen to teach well. */
export interface ReplicaConfig {
  seed: number;
  writesPerSecond: number;
  /** Time for a write to reach a nearby follower. */
  delayMs: number;
  waitFor: WaitFor;
  readFrom: ReadFrom;
  /** How long after saving people read it back: every other one is quick. */
  quickReadMs: number;
  laterReadMs: number;
  readTravelMs: number;
  /** How long an answered read stays in the snapshot. */
  answerMs: number;
  /** How long the followers wait for a silent leader before one takes over. */
  detectMs: number;
}

/** Defaults: nobody waits for followers and they answer the reads, so both go wrong. */
export const DEFAULT_REPLICA_CONFIG: ReplicaConfig = {
  seed: 7,
  writesPerSecond: 3,
  delayMs: 600,
  waitFor: 'none',
  readFrom: 'followers',
  quickReadMs: 50,
  laterReadMs: 2600,
  readTravelMs: 350,
  answerMs: 700,
  detectMs: 1800,
};

/** Writes every server has when a run starts. */
const STARTING_WRITES = 6;

interface Entry {
  readonly id: number;
  readonly atMs: number;
}

interface Copy {
  entry: Entry;
  pos: number;
  departMs: number;
  arriveMs: number;
}

interface Server {
  id: ServerId;
  up: boolean;
  log: Entry[];
  /** Copies on their way here, in log order. */
  incoming: Copy[];
}

interface Read {
  id: number;
  entry: Entry;
  pos: number;
  startMs: number;
  /** Picked when the read sets off. */
  server: ServerId | null;
  outcome: ReadOutcome | null;
}

interface ReplicaState {
  config: ReplicaConfig;
  servers: Server[];
  leader: ServerId;
  promoteAtMs: number | null;
  nextEntryId: number;
  savedLength: number;
  saves: number;
  saveTimes: number[];
  reads: Read[];
  results: ReadResult[];
  arrival: EventId | null;
  savedLost: number;
  lastFailover: FailoverResult | null;
  safeSavesWhileDown: number;
}

/** Somebody writes something. */
type ReplicaEvent = { type: 'write'; atMs: number };

/** What the learner can do. */
export type ReplicaInput =
  | { type: 'traffic'; perSecond: number }
  | { type: 'delay'; ms: number }
  | { type: 'wait-for'; followers: WaitFor }
  | { type: 'read-from'; servers: ReadFrom }
  | { type: 'crash'; server: ServerId }
  | { type: 'restart' };

type Ctx = SimContext<ReplicaEvent>;

const clampTo = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);
const serverOf = (state: ReplicaState, id: ServerId) => state.servers[id] as Server;
const leaderOf = (state: ReplicaState) => serverOf(state, state.leader);
const followersOf = (state: ReplicaState) =>
  state.servers.filter((server) => server.id !== state.leader);
const downServer = (state: ReplicaState) => state.servers.find((server) => !server.up);
const has = (server: Server, pos: number, id: number) => server.log[pos]?.id === id;

/** How long the leader's writes take to reach `to`. Server C is far from both others. */
function linkDelay(state: ReplicaState, to: ServerId): number {
  const far = to === FAR_SERVER || state.leader === FAR_SERVER;
  return state.config.delayMs * (far ? FAR_FACTOR : 1);
}

/** Running servers that have the write at `pos` of the leader's log. */
function copiesOf(state: ReplicaState, pos: number, id: number): number {
  return state.servers.filter((server) => server.up && has(server, pos, id)).length;
}

function scheduleWrite(state: ReplicaState, fromMs: number, ctx: Ctx): void {
  const atMs = fromMs + ctx.rng.exponentialMs(state.config.writesPerSecond);
  // Chained from the exact time of the last write, or every gap rounds up to a tick.
  state.arrival = Number.isFinite(atMs) ? ctx.scheduleAt(atMs, { type: 'write', atMs }) : null;
}

const waitingWrites = (state: ReplicaState) => leaderOf(state).log.length - state.savedLength;

function write(state: ReplicaState, ctx: Ctx): void {
  const leader = leaderOf(state);
  if (!leader.up || waitingWrites(state) >= MAX_WAITING) return;
  leader.log.push({ id: state.nextEntryId++, atMs: ctx.nowMs });
}

/** Sends each running follower whatever it is missing, in order. */
function sendCopies(state: ReplicaState, ctx: Ctx): void {
  const { log } = leaderOf(state);
  for (const follower of followersOf(state)) {
    if (!follower.up) continue;
    const { incoming } = follower;
    const from = follower.log.length + incoming.length;
    const gapMs = Math.min(CATCH_UP_GAP_MS, CATCH_UP_MS / Math.max(log.length - from, 1));
    for (let pos = from; pos < log.length; pos += 1) {
      const lastMs = incoming.at(-1)?.arriveMs ?? 0;
      incoming.push({
        entry: log[pos] as Entry,
        pos,
        departMs: ctx.nowMs,
        arriveMs: Math.max(ctx.nowMs + linkDelay(state, follower.id), lastMs + gapMs),
      });
    }
  }
}

function receiveCopies(state: ReplicaState, ctx: Ctx): void {
  for (const { log, incoming } of state.servers) {
    while (incoming[0] && incoming[0].arriveMs <= ctx.nowMs) {
      log.push((incoming.shift() as Copy).entry);
    }
  }
}

/** Whether the write at `pos` is on as many servers as the learner asked for. */
function isSafeEnough(state: ReplicaState, pos: number, id: number): boolean {
  const { waitFor } = state.config;
  // A server that is down can't confirm anything, so "all" then means nobody can save.
  const needed = { none: 1, one: 2, all: state.servers.length }[waitFor];
  return copiesOf(state, pos, id) >= needed;
}

/** Reports writes as saved, in log order, and has their writers read them back. */
function saveWrites(state: ReplicaState, ctx: Ctx): void {
  const { log } = leaderOf(state);
  const { config } = state;
  for (let pos = state.savedLength; pos < log.length; pos += 1) {
    const entry = log[pos] as Entry;
    if (!isSafeEnough(state, pos, entry.id)) return;
    state.savedLength = pos + 1;
    state.saveTimes.push(ctx.nowMs - entry.atMs);
    if (state.saveTimes.length > SAVE_WINDOW) state.saveTimes.shift();
    const safe = downServer(state) !== undefined && copiesOf(state, pos, entry.id) >= 2;
    state.safeSavesWhileDown = safe ? state.safeSavesWhileDown + 1 : 0;

    const id = state.saves++;
    const restMs = id % 2 === 0 ? config.quickReadMs : config.laterReadMs;
    state.reads.push({
      id,
      entry,
      pos,
      startMs: ctx.nowMs + restMs,
      server: null,
      outcome: null,
    });
  }
}

/**
 * Picks the server for a read. Followers take turns, two reads at a time, so
 * each of them gets quick and later reads alike.
 */
function routeRead(state: ReplicaState, { id, pos, entry }: Read): ServerId {
  const { readFrom } = state.config;
  if (readFrom === 'leader') return state.leader;
  const able = followersOf(state).filter(
    (server) => server.up && (readFrom === 'followers' || has(server, pos, entry.id)),
  );
  return able[Math.floor(id / 2) % Math.max(able.length, 1)]?.id ?? state.leader;
}

function advanceReads(state: ReplicaState, ctx: Ctx): void {
  const { readTravelMs, answerMs } = state.config;
  for (const read of state.reads) {
    if (read.server === null && ctx.nowMs >= read.startMs) {
      read.server = routeRead(state, read);
      read.startMs = ctx.nowMs;
    }
    if (read.server === null || read.outcome || ctx.nowMs < read.startMs + readTravelMs) continue;
    const server = serverOf(state, read.server);
    const found = has(server, read.pos, read.entry.id);
    read.outcome = !server.up ? 'failed' : found ? 'fresh' : 'stale';
    state.results.push({
      id: read.id,
      server: server.id,
      byLeader: server.id === state.leader,
      outcome: read.outcome,
    });
    if (state.results.length > READ_WINDOW) state.results.shift();
  }
  state.reads = state.reads.filter(
    (read) => !read.outcome || ctx.nowMs < read.startMs + readTravelMs + answerMs,
  );
}

/**
 * Drops everything from the first write the leader doesn't have. A server
 * that comes back may hold writes the new leader never saw; keeping them
 * would leave two different histories.
 */
function matchLeader(state: ReplicaState, server: Server): void {
  const { log } = leaderOf(state);
  const at = server.log.findIndex((entry, pos) => !has(leaderOf(state), pos, entry.id));
  server.log.length = at === -1 ? Math.min(server.log.length, log.length) : at;
  server.incoming = [];
}

/** The follower with the longest log takes over: it has lost the least. */
function promote(state: ReplicaState): void {
  const old = leaderOf(state);
  const best = followersOf(state)
    .filter((server) => server.up)
    .reduce((a, b) => (b.log.length > a.log.length ? b : a));
  const savedLost = Math.max(state.savedLength - best.log.length, 0);
  state.lastFailover = {
    from: old.id,
    to: best.id,
    onTheirWay: old.log.length - best.log.length,
    savedLost,
  };
  state.savedLost += savedLost;
  state.savedLength = Math.min(state.savedLength, best.log.length);
  state.leader = best.id;
  state.promoteAtMs = null;
  followersOf(state)
    .filter((server) => server.up)
    .forEach((server) => matchLeader(state, server));
}

function crash(state: ReplicaState, id: ServerId, ctx: Ctx): void {
  if (downServer(state)) return;
  const server = serverOf(state, id);
  server.up = false;
  server.incoming = [];
  state.safeSavesWhileDown = 0;
  if (id !== state.leader) return;
  // What the leader had not finished sending goes down with it.
  for (const follower of followersOf(state)) follower.incoming = [];
  state.promoteAtMs = ctx.nowMs + state.config.detectMs;
}

function restart(state: ReplicaState): void {
  const server = downServer(state);
  if (!server || state.promoteAtMs !== null) return;
  server.up = true;
  matchLeader(state, server);
  state.safeSavesWhileDown = 0;
}

/** The end of every log, with positions lined up across servers. */
function viewServers(state: ReplicaState): ServerView[] {
  const leader = leaderOf(state);
  const firstPos = Math.max(...state.servers.map(({ log }) => log.length)) - LOG_VIEW;
  return state.servers.map(({ id, up, log }) => {
    const from = Math.max(firstPos, 0);
    return {
      id,
      up,
      leader: id === state.leader,
      length: log.length,
      behind: Math.max(leader.log.length - log.length, 0),
      entries: log.slice(from).map((entry, index) => ({
        id: entry.id,
        pos: from + index,
        copies: copiesOf(state, from + index, entry.id),
        orphan: !has(leader, from + index, entry.id),
      })),
    };
  });
}

function viewReads({ reads, config }: ReplicaState, nowMs: number): ReadView[] {
  return reads.flatMap(({ id, server, pos, startMs, outcome }) => {
    if (server === null) return [];
    const sinceMs = nowMs - startMs;
    const progress = outcome
      ? (sinceMs - config.readTravelMs) / config.answerMs
      : sinceMs / config.readTravelMs;
    const stage = outcome ? ('answer' as const) : ('travel' as const);
    return [{ id, server, pos, outcome, stage, progress: clampTo(progress, 0, 1) }];
  });
}

const model = (
  config: ReplicaConfig,
): SimModel<ReplicaState, ReplicaEvent, ReplicaInput, ReplicaSnapshot> => ({
  tickMs: REPLICA_TICK_MS,

  init(ctx) {
    const start = Array.from({ length: STARTING_WRITES }, (_, id) => ({ id, atMs: 0 }));
    const state: ReplicaState = {
      config: { ...config },
      servers: SERVER_IDS.map((id) => ({ id, up: true, log: start.slice(), incoming: [] })),
      leader: 0,
      promoteAtMs: null,
      nextEntryId: STARTING_WRITES,
      savedLength: STARTING_WRITES,
      saves: 0,
      saveTimes: [],
      reads: [],
      results: [],
      arrival: null,
      savedLost: 0,
      lastFailover: null,
      safeSavesWhileDown: 0,
    };
    scheduleWrite(state, 0, ctx);
    return state;
  },

  onEvent(state, { atMs }, ctx) {
    write(state, ctx);
    scheduleWrite(state, atMs, ctx);
  },

  onTick(state, ctx) {
    if (state.promoteAtMs !== null && ctx.nowMs >= state.promoteAtMs) promote(state);
    if (leaderOf(state).up) {
      receiveCopies(state, ctx);
      sendCopies(state, ctx);
      saveWrites(state, ctx);
    }
    advanceReads(state, ctx);
  },

  onInput(state, input, ctx) {
    const { config } = state;
    switch (input.type) {
      case 'traffic':
        config.writesPerSecond = clampTo(input.perSecond, 0, MAX_REPLICA_WRITES);
        if (state.arrival !== null) ctx.cancel(state.arrival);
        scheduleWrite(state, ctx.nowMs, ctx);
        return;
      case 'delay':
        config.delayMs = clampTo(input.ms, MIN_DELAY_MS, MAX_DELAY_MS);
        return;
      case 'wait-for':
        config.waitFor = input.followers;
        return;
      case 'read-from':
        config.readFrom = input.servers;
        return;
      case 'crash':
        crash(state, input.server, ctx);
        return;
      case 'restart':
        restart(state);
        return;
    }
  },

  snapshot(state, ctx) {
    const { config, servers, saveTimes, results } = state;
    const longest = Math.max(...servers.map(({ log }) => log.length));
    const waiting = waitingWrites(state);
    return {
      timeMs: ctx.nowMs,
      servers: viewServers(state),
      leader: state.leader,
      down: downServer(state)?.id ?? null,
      leaderless: state.promoteAtMs !== null,
      savedLength: state.savedLength,
      waiting,
      blocked: waiting >= MAX_WAITING,
      copying: servers.flatMap(({ id: to, incoming }) =>
        incoming
          .filter(({ pos }) => pos >= longest - LOG_VIEW)
          .map(({ entry, pos, departMs, arriveMs }) => ({
            id: entry.id,
            pos,
            to,
            progress: clampTo((ctx.nowMs - departMs) / (arriveMs - departMs), 0, 1),
          })),
      ),
      reads: viewReads(state, ctx.nowMs),
      results: results.slice(),
      staleReads: results.filter(({ outcome }) => outcome === 'stale').length,
      saveMs:
        saveTimes.length === 0
          ? null
          : saveTimes.reduce((sum, ms) => sum + ms, 0) / saveTimes.length,
      savedLost: state.savedLost,
      lastFailover: state.lastFailover,
      safeSavesWhileDown: state.safeSavesWhileDown,
      writesPerSecond: config.writesPerSecond,
      delayMs: config.delayMs,
      waitFor: config.waitFor,
      readFrom: config.readFrom,
    };
  },
});

/** A running replica set with friendly names for what the learner can do. */
export interface ReplicaSet {
  readonly sim: Simulation<ReplicaInput, ReplicaSnapshot>;
  tick(): void;
  snapshot(): ReplicaSnapshot;
  setTraffic(perSecond: number): void;
  /** Time to reach a nearby follower; server C takes twice as long. */
  setDelay(ms: number): void;
  setWaitFor(followers: WaitFor): void;
  setReadFrom(servers: ReadFrom): void;
  /** Takes a server down. Does nothing while another one is down. */
  crash(server: ServerId): void;
  /** Starts the server that is down again, once there is a leader to follow. */
  restart(): void;
}

/** The engine model, for replays and tests. */
export const createReplicaSetModel = (config: Partial<ReplicaConfig> = {}) =>
  model({ ...DEFAULT_REPLICA_CONFIG, ...config });

/** Creates a running replica set. */
export function createReplicaSet(config: Partial<ReplicaConfig> = {}): ReplicaSet {
  const sim = createSimulation(
    createReplicaSetModel(config),
    config.seed ?? DEFAULT_REPLICA_CONFIG.seed,
  );
  return {
    sim,
    tick: () => sim.step(),
    snapshot: () => sim.snapshot(),
    setTraffic: (perSecond) => sim.send({ type: 'traffic', perSecond }),
    setDelay: (ms) => sim.send({ type: 'delay', ms }),
    setWaitFor: (followers) => sim.send({ type: 'wait-for', followers }),
    setReadFrom: (servers) => sim.send({ type: 'read-from', servers }),
    crash: (server) => sim.send({ type: 'crash', server }),
    restart: () => sim.send({ type: 'restart' }),
  };
}
