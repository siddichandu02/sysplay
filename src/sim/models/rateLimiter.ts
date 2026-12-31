/**
 * A rate limiter in front of an API server. Clients send requests; the
 * limiter lets each one through to the server, turns it away (a 429), or,
 * for the leaky bucket, holds it in line until its turn. The server has a
 * couple of workers and a short queue, so a burst it is handed all at once
 * overflows it even when the average is fine.
 *
 * Four algorithms, each enforcing "about `limit` requests a second":
 *
 * - Fixed window: count requests in each whole second and refuse past the
 *   limit. Cheap, but a client that bursts at the end of one window and the
 *   start of the next gets twice the limit through in a moment.
 * - Sliding window: count requests in the last second, whenever "now" is.
 *   Never more than the limit in any second (a sliding log, done exactly).
 * - Token bucket: tokens drip in at `limit` a second up to `burst` saved; each
 *   request spends one. Quiet clients save up and may burst.
 * - Leaky bucket: requests wait in a line of `burst` places and leave at a
 *   steady `limit` a second. Nothing bursts out, but requests wait.
 *
 * Learner moves: change the traffic, send a burst, burst right across a
 * window edge, or turn on spiky traffic (a spike every couple of seconds).
 *
 * Like every model it is a pure state machine on the sim engine: requests
 * reach the limiter on tick boundaries, so the same seed and inputs always
 * replay the same way.
 */
import { createSimulation, type SimContext, type SimModel, type Simulation } from '../engine';
import { clampWhole } from '../math';
import { createLatencyWindow, type LatencyWindow } from '../stats';

/** Length of one simulation tick in milliseconds (20 ticks per second). */
export const LIMITER_TICK_MS = 50;
/** Every algorithm's limit is per this much time. */
export const LIMIT_WINDOW_MS = 1000;
/** Decisions are kept this long, for the timeline strip and the trackers. */
export const DECISION_HISTORY_MS = 5000;
/** The most a limit or bucket can be set to; the scene has room for this many. */
export const MAX_LIMIT = 20;

/** How the limiter decides. */
export type LimiterAlgorithm = 'fixed-window' | 'sliding-window' | 'token-bucket' | 'leaky-bucket';

/** Where a request came from; bursts are tracked separately. */
export type RequestSource = 'steady' | 'burst' | 'edge' | 'spike';

/** Where a packet is on its trip. */
export type LimiterPacketStage =
  /** Client to limiter. */
  | 'ingress'
  /** Waiting in the leaky bucket's line. */
  | 'held'
  /** Limiter to server. */
  | 'forward'
  /** Queued or being worked on at the server. */
  | 'server'
  /** Finished at the server; a ring there. */
  | 'done'
  /** Turned away by the limiter (429). */
  | 'rejected'
  /** Refused by a full server queue. */
  | 'dropped';

/** One request, as the renderer sees it. */
export interface LimiterPacket {
  readonly id: number;
  readonly stage: LimiterPacketStage;
  readonly source: RequestSource;
  /** Progress through the current stage, 0 to 1 (0 while held or at the server). */
  readonly progress: number;
  /** Place in the leaky bucket's line (0 = next out), else -1. */
  readonly place: number;
}

/** One limiter decision, for the timeline. */
export interface Decision {
  readonly atMs: number;
  readonly allowed: boolean;
}

/** How the latest "send a burst" went. */
export interface BurstStats {
  /** Sim time the first burst request reached the limiter, or null before. */
  readonly startedMs: number | null;
  readonly sent: number;
  readonly allowed: number;
  readonly rejected: number;
  /** Longest any of them waited in the limiter, in ms. */
  readonly maxWaitMs: number;
  /** Not yet decided: still travelling or held. */
  readonly pending: number;
}

/** Everything the renderer and the lesson need for one frame. */
export interface LimiterSnapshot {
  readonly timeMs: number;
  readonly algorithm: LimiterAlgorithm;
  /** Requests allowed per second. */
  readonly limit: number;
  /** Token bucket size, or places in the leaky bucket's line. */
  readonly burst: number;
  /** Steady requests per second from clients. */
  readonly traffic: number;
  readonly spiky: boolean;
  /** Saved tokens (token bucket), fractional. */
  readonly tokens: number;
  /** Requests waiting in the leaky bucket. */
  readonly held: number;
  /** Requests counted in the current fixed window. */
  readonly windowCount: number;
  /** 0 to 1 through the current fixed window. */
  readonly windowProgress: number;
  /**
   * Sim times of the requests counted in the sliding window (the last
   * second), oldest first. Also drives the fixed window's pips.
   */
  readonly slidingTimes: readonly number[];
  readonly packets: readonly LimiterPacket[];
  /** Decisions in the last {@link DECISION_HISTORY_MS}, oldest first. */
  readonly decisions: readonly Decision[];
  readonly lastBurst: BurstStats;
  /** Requests that reached the limiter since the start. */
  readonly offered: number;
  readonly allowed: number;
  readonly rejected: number;
  /** Refused by the server's full queue. */
  readonly serverDrops: number;
  readonly served: number;
  /** Server queue fill from 0 (idle) to 1 (full). */
  readonly serverLoad: number;
  /** Requests the server can finish per second at most. */
  readonly serverCapacity: number;
  /** 99th percentile of recent requests' time from limiter to done, in ms. */
  readonly p99Ms: number;
}

/** Tunable numbers. Every field has a default chosen to teach well. */
export interface LimiterConfig {
  seed: number;
  algorithm: LimiterAlgorithm;
  limit: number;
  burst: number;
  traffic: number;
  spiky: boolean;
  /** Requests in one "send a burst". */
  burstSize: number;
  /** How long a burst takes to arrive. */
  burstSpanMs: number;
  /** Requests on each side of a window edge in an edge burst. */
  edgeHalf: number;
  /** How close to the edge each half arrives. */
  edgeSpanMs: number;
  /** Requests in each spike, how long it takes, and the gap between spikes. */
  spikeSize: number;
  spikeSpanMs: number;
  spikeEveryMs: number;
  serverWorkers: number;
  serverWorkMs: number;
  /** Requests waiting beyond the ones being worked on before the server refuses more. */
  serverQueueLimit: number;
  ingressMs: number;
  forwardMs: number;
  fadeMs: number;
}

/**
 * Defaults: 10 requests a second allowed, steady traffic well under that,
 * and a server that copes with a steady 10 a second but only holds four
 * requests at once, so a burst handed straight to it spills over.
 */
export const DEFAULT_LIMITER_CONFIG: LimiterConfig = {
  seed: 7,
  algorithm: 'fixed-window',
  limit: 10,
  burst: 10,
  traffic: 4,
  spiky: false,
  burstSize: 15,
  burstSpanMs: 300,
  edgeHalf: 10,
  edgeSpanMs: 250,
  spikeSize: 10,
  spikeSpanMs: 150,
  spikeEveryMs: 2000,
  serverWorkers: 2,
  serverWorkMs: 150,
  serverQueueLimit: 2,
  ingressMs: 400,
  forwardMs: 250,
  fadeMs: 500,
};

interface PacketState {
  id: number;
  stage: LimiterPacketStage;
  source: RequestSource;
  /** Sim time the current stage started, and how long it lasts (0 = until moved on). */
  stageStartMs: number;
  stageMs: number;
  /** Sim time it reached the limiter. */
  arrivedMs: number;
  /** Which "send a burst" it belongs to, or 0. */
  burstId: number;
  workLeftMs: number;
}

interface LimiterState {
  config: LimiterConfig;
  packets: PacketState[];
  nextId: number;
  nextArrival: number | null;
  nextSpike: number | null;
  tokens: number;
  tokensAtMs: number;
  /** Leaky bucket: share of the next departure earned so far, at most 1. */
  leakCredit: number;
  /** Ids held in the leaky bucket, next out first. */
  line: number[];
  windowStartMs: number;
  windowCount: number;
  /** Times of allowed requests in the last second. */
  sliding: number[];
  decisions: Decision[];
  /** Ids at the server, in arrival order. */
  serverQueue: number[];
  burstId: number;
  burst: {
    startedMs: number | null;
    sent: number;
    allowed: number;
    rejected: number;
    maxWaitMs: number;
  };
  offered: number;
  allowed: number;
  rejected: number;
  serverDrops: number;
  served: number;
  latencies: LatencyWindow;
}

type LimiterEvent =
  | { type: 'arrive'; atMs: number }
  | { type: 'send'; source: RequestSource; burstId: number }
  | { type: 'spike' };

/** What the learner can do. */
export type LimiterInput =
  | { type: 'algorithm'; algorithm: LimiterAlgorithm }
  | { type: 'limit'; perSecond: number }
  | { type: 'burst'; size: number }
  | { type: 'traffic'; requestsPerSecond: number }
  | { type: 'spiky'; on: boolean }
  | { type: 'send-burst' }
  | { type: 'edge-burst' };

type Ctx = SimContext<LimiterEvent>;

/** Stages that end in a short fade; the packet is gone once it finishes. */
const FADING_STAGES: ReadonlySet<LimiterPacketStage> = new Set(['done', 'rejected', 'dropped']);

const clampSetting = (value: number) => clampWhole(value, 1, MAX_LIMIT);

function scheduleArrival(state: LimiterState, afterMs: number, ctx: Ctx): void {
  const gapMs = ctx.rng.exponentialMs(state.config.traffic);
  state.nextArrival = Number.isFinite(gapMs)
    ? ctx.scheduleAt(afterMs + gapMs, { type: 'arrive', atMs: afterMs + gapMs })
    : null;
}

/**
 * Schedules `count` requests to reach the limiter evenly from `firstAtMs`
 * over `spanMs`. They leave the clients one trip earlier.
 */
function sendGroup(
  state: LimiterState,
  ctx: Ctx,
  source: RequestSource,
  count: number,
  firstAtMs: number,
  spanMs: number,
  burstId = 0,
): void {
  const gap = count > 1 ? spanMs / (count - 1) : 0;
  for (let index = 0; index < count; index += 1) {
    const leaveMs = firstAtMs + index * gap - state.config.ingressMs;
    ctx.scheduleAt(Math.max(leaveMs, ctx.nowMs), { type: 'send', source, burstId });
  }
}

function newPacket(state: LimiterState, source: RequestSource, nowMs: number, burstId = 0) {
  state.packets.push({
    id: state.nextId,
    stage: 'ingress',
    source,
    stageStartMs: nowMs,
    stageMs: state.config.ingressMs,
    arrivedMs: 0,
    burstId,
    workLeftMs: 0,
  });
  state.nextId += 1;
}

function enter(packet: PacketState, stage: LimiterPacketStage, nowMs: number, stageMs = 0) {
  packet.stage = stage;
  packet.stageStartMs = nowMs;
  packet.stageMs = stageMs;
}

/** Tops the token bucket up for the time since it was last touched. */
function refill(state: LimiterState, nowMs: number): void {
  const { limit, burst } = state.config;
  const earned = ((nowMs - state.tokensAtMs) / 1000) * limit;
  state.tokens = Math.min(burst, state.tokens + earned);
  state.tokensAtMs = nowMs;
}

function pruneSliding(state: LimiterState, nowMs: number): void {
  const cutoff = nowMs - LIMIT_WINDOW_MS;
  while ((state.sliding[0] ?? Infinity) <= cutoff) state.sliding.shift();
}

/** Whether the limiter lets a request through right now (not used by the leaky bucket). */
function admits(state: LimiterState, nowMs: number): boolean {
  const { algorithm, limit } = state.config;
  switch (algorithm) {
    case 'fixed-window':
      return state.windowCount < limit;
    case 'sliding-window':
      return state.sliding.length < limit;
    case 'token-bucket':
      refill(state, nowMs);
      return state.tokens >= 1;
    case 'leaky-bucket':
      return true;
  }
}

function decide(state: LimiterState, packet: PacketState, allowed: boolean, nowMs: number) {
  state.decisions.push({ atMs: nowMs, allowed });
  const inBurst = packet.burstId === state.burstId && packet.burstId > 0;
  if (allowed) {
    state.allowed += 1;
    state.windowCount += 1;
    state.sliding.push(nowMs);
    if (state.config.algorithm === 'token-bucket') state.tokens -= 1;
    enter(packet, 'forward', nowMs, state.config.forwardMs);
    if (inBurst) {
      state.burst.allowed += 1;
      state.burst.maxWaitMs = Math.max(state.burst.maxWaitMs, nowMs - packet.arrivedMs);
    }
  } else {
    state.rejected += 1;
    enter(packet, 'rejected', nowMs, state.config.fadeMs);
    if (inBurst) state.burst.rejected += 1;
  }
}

/** A request reaches the limiter. */
function arrive(state: LimiterState, packet: PacketState, nowMs: number): void {
  packet.arrivedMs = nowMs;
  state.offered += 1;
  if (packet.burstId === state.burstId && packet.burstId > 0 && state.burst.startedMs === null) {
    state.burst.startedMs = nowMs;
  }
  if (state.config.algorithm !== 'leaky-bucket') {
    decide(state, packet, admits(state, nowMs), nowMs);
    return;
  }
  if (state.line.length >= state.config.burst) {
    decide(state, packet, false, nowMs);
    return;
  }
  enter(packet, 'held', nowMs);
  state.line.push(packet.id);
}

/** The leaky bucket lets out one request each time it has earned a departure. */
function leak(state: LimiterState, byId: Map<number, PacketState>, nowMs: number): void {
  // Credit stops at one departure, so an idle bucket can't save up a burst.
  state.leakCredit = Math.min(
    1,
    state.leakCredit + (state.config.limit * LIMITER_TICK_MS) / LIMIT_WINDOW_MS,
  );
  // A tiny tolerance keeps rates like 10/s exactly periodic despite float sums.
  if (state.leakCredit < 1 - 1e-9) return;
  const id = state.line.shift();
  if (id === undefined) return;
  state.leakCredit = 0;
  const packet = byId.get(id);
  if (packet) decide(state, packet, true, nowMs);
}

function reachServer(state: LimiterState, packet: PacketState, nowMs: number): void {
  const { serverWorkers, serverQueueLimit, serverWorkMs, fadeMs } = state.config;
  if (state.serverQueue.length >= serverWorkers + serverQueueLimit) {
    state.serverDrops += 1;
    enter(packet, 'dropped', nowMs, fadeMs);
    return;
  }
  enter(packet, 'server', nowMs);
  packet.workLeftMs = serverWorkMs;
  state.serverQueue.push(packet.id);
}

/** The server's workers each spend one tick on the requests at the head of its queue. */
function work(state: LimiterState, byId: Map<number, PacketState>, nowMs: number): void {
  const active = state.serverQueue.slice(0, state.config.serverWorkers);
  for (const id of active) {
    const packet = byId.get(id);
    if (!packet) continue;
    packet.workLeftMs -= LIMITER_TICK_MS;
    if (packet.workLeftMs > 0) continue;
    state.serverQueue = state.serverQueue.filter((queued) => queued !== id);
    state.served += 1;
    state.latencies.add(nowMs, nowMs - packet.arrivedMs);
    enter(packet, 'done', nowMs, state.config.fadeMs);
  }
}

/** Moves every packet whose stage has run its course on to the next. */
function move(state: LimiterState, byId: Map<number, PacketState>, nowMs: number): void {
  for (const packet of [...state.packets]) {
    if (packet.stageMs === 0 || nowMs - packet.stageStartMs < packet.stageMs) continue;
    if (packet.stage === 'ingress') arrive(state, packet, nowMs);
    else if (packet.stage === 'forward') reachServer(state, packet, nowMs);
  }
  // Departures after arrivals, so a request can join an empty line and leave the same tick.
  if (state.config.algorithm === 'leaky-bucket') leak(state, byId, nowMs);
}

function stageProgress(packet: PacketState, nowMs: number): number {
  if (packet.stageMs === 0) return 0;
  return Math.min((nowMs - packet.stageStartMs) / packet.stageMs, 1);
}

/** Releases everything held when the leaky bucket is switched off, in line order. */
function releaseLine(state: LimiterState, byId: Map<number, PacketState>, nowMs: number): void {
  for (const id of state.line) {
    const packet = byId.get(id);
    if (packet) decide(state, packet, admits(state, nowMs), nowMs);
  }
  state.line = [];
}

/** Starts a fresh window at a boundary, so the fixed window resets on whole seconds. */
function rollWindow(state: LimiterState, nowMs: number): void {
  const start = Math.floor(nowMs / LIMIT_WINDOW_MS) * LIMIT_WINDOW_MS;
  if (start !== state.windowStartMs) {
    state.windowStartMs = start;
    state.windowCount = 0;
  }
}

/** The rate limiter as a sim engine model. */
export function limiterModel(
  config: LimiterConfig,
): SimModel<LimiterState, LimiterEvent, LimiterInput, LimiterSnapshot> {
  return {
    tickMs: LIMITER_TICK_MS,

    init(ctx) {
      const state: LimiterState = {
        config: { ...config },
        packets: [],
        nextId: 1,
        nextArrival: null,
        nextSpike: null,
        tokens: config.burst,
        tokensAtMs: 0,
        leakCredit: 1,
        line: [],
        windowStartMs: 0,
        windowCount: 0,
        sliding: [],
        decisions: [],
        serverQueue: [],
        burstId: 0,
        burst: { startedMs: null, sent: 0, allowed: 0, rejected: 0, maxWaitMs: 0 },
        offered: 0,
        allowed: 0,
        rejected: 0,
        serverDrops: 0,
        served: 0,
        latencies: createLatencyWindow(DECISION_HISTORY_MS),
      };
      scheduleArrival(state, ctx.nowMs, ctx);
      if (config.spiky) state.nextSpike = ctx.schedule(0, { type: 'spike' });
      return state;
    },

    onEvent(state, event, ctx) {
      switch (event.type) {
        case 'arrive':
          newPacket(state, 'steady', ctx.nowMs);
          scheduleArrival(state, event.atMs, ctx);
          return;
        case 'send':
          newPacket(state, event.source, ctx.nowMs, event.burstId);
          return;
        case 'spike': {
          const { spikeSize, spikeSpanMs, spikeEveryMs, ingressMs } = state.config;
          sendGroup(state, ctx, 'spike', spikeSize, ctx.nowMs + ingressMs, spikeSpanMs);
          state.nextSpike = ctx.schedule(spikeEveryMs, { type: 'spike' });
          return;
        }
      }
    },

    onTick(state, ctx) {
      const now = ctx.nowMs;
      rollWindow(state, now);
      pruneSliding(state, now);
      const byId = new Map(state.packets.map((packet) => [packet.id, packet]));
      move(state, byId, now);
      work(state, byId, now);
      state.packets = state.packets.filter(
        (packet) => !FADING_STAGES.has(packet.stage) || now - packet.stageStartMs < packet.stageMs,
      );
      const cutoff = now - DECISION_HISTORY_MS;
      while ((state.decisions[0]?.atMs ?? Infinity) <= cutoff) state.decisions.shift();
    },

    onInput(state, input, ctx) {
      const now = ctx.nowMs;
      switch (input.type) {
        case 'algorithm': {
          if (input.algorithm === state.config.algorithm) return;
          const byId = new Map(state.packets.map((packet) => [packet.id, packet]));
          state.config.algorithm = input.algorithm;
          releaseLine(state, byId, now);
          // A new algorithm starts with a full bucket and its turn ready, as if just deployed.
          state.tokens = state.config.burst;
          state.tokensAtMs = now;
          state.leakCredit = 1;
          return;
        }
        case 'limit':
          refill(state, now);
          state.config.limit = clampSetting(input.perSecond);
          return;
        case 'burst': {
          refill(state, now);
          state.config.burst = clampSetting(input.size);
          state.tokens = Math.min(state.tokens, state.config.burst);
          // A shorter line turns away whoever no longer fits, from the back.
          const byId = new Map(state.packets.map((packet) => [packet.id, packet]));
          while (state.line.length > state.config.burst) {
            const packet = byId.get(state.line.pop() as number);
            if (packet) decide(state, packet, false, now);
          }
          return;
        }
        case 'traffic':
          state.config.traffic = Math.max(0, input.requestsPerSecond);
          if (state.nextArrival !== null) ctx.cancel(state.nextArrival);
          scheduleArrival(state, now, ctx);
          return;
        case 'spiky':
          if (input.on === state.config.spiky) return;
          state.config.spiky = input.on;
          if (state.nextSpike !== null) ctx.cancel(state.nextSpike);
          state.nextSpike = input.on ? ctx.schedule(0, { type: 'spike' }) : null;
          return;
        case 'send-burst': {
          const { burstSize, burstSpanMs, ingressMs } = state.config;
          state.burstId += 1;
          state.burst = { startedMs: null, sent: burstSize, allowed: 0, rejected: 0, maxWaitMs: 0 };
          sendGroup(state, ctx, 'burst', burstSize, now + ingressMs, burstSpanMs, state.burstId);
          return;
        }
        case 'edge-burst': {
          const { edgeHalf, edgeSpanMs, ingressMs } = state.config;
          // The first window edge the burst can still reach in time.
          const earliest = now + ingressMs + edgeSpanMs;
          const edge = Math.ceil(earliest / LIMIT_WINDOW_MS) * LIMIT_WINDOW_MS;
          sendGroup(state, ctx, 'edge', edgeHalf, edge - edgeSpanMs, edgeSpanMs - LIMITER_TICK_MS);
          sendGroup(state, ctx, 'edge', edgeHalf, edge, edgeSpanMs - LIMITER_TICK_MS);
          return;
        }
      }
    },

    snapshot(state, ctx) {
      const now = ctx.nowMs;
      const { config: live } = state;
      const place = new Map(state.line.map((id, index) => [id, index]));
      const tokens = Math.min(
        live.burst,
        state.tokens + ((now - state.tokensAtMs) / 1000) * live.limit,
      );
      const pending = state.packets.filter(
        (packet) =>
          packet.burstId === state.burstId &&
          packet.burstId > 0 &&
          (packet.stage === 'ingress' || packet.stage === 'held'),
      ).length;
      const scheduled = state.burst.sent - state.burst.allowed - state.burst.rejected - pending;
      return {
        timeMs: now,
        algorithm: live.algorithm,
        limit: live.limit,
        burst: live.burst,
        traffic: live.traffic,
        spiky: live.spiky,
        tokens,
        held: state.line.length,
        windowCount: state.windowCount,
        windowProgress: (now - state.windowStartMs) / LIMIT_WINDOW_MS,
        slidingTimes: [...state.sliding],
        packets: state.packets.map((packet) => ({
          id: packet.id,
          stage: packet.stage,
          source: packet.source,
          progress: stageProgress(packet, now),
          place: place.get(packet.id) ?? -1,
        })),
        decisions: [...state.decisions],
        lastBurst: { ...state.burst, pending: pending + scheduled },
        offered: state.offered,
        allowed: state.allowed,
        rejected: state.rejected,
        serverDrops: state.serverDrops,
        served: state.served,
        serverLoad: Math.min(
          state.serverQueue.length / (live.serverWorkers + live.serverQueueLimit),
          1,
        ),
        serverCapacity: (live.serverWorkers * 1000) / live.serverWorkMs,
        p99Ms: state.latencies.percentile(now, 99),
      };
    },
  };
}

/**
 * The most requests allowed within any one second among `decisions` (oldest
 * first), counting only those at or after `fromMs`. This is what the server
 * actually felt, whatever the algorithm promised.
 */
export function busiestSecond(decisions: readonly Decision[], fromMs = -Infinity): number {
  const times = decisions
    .filter((decision) => decision.allowed && decision.atMs >= fromMs)
    .map((decision) => decision.atMs);
  let best = 0;
  let first = 0;
  for (let last = 0; last < times.length; last += 1) {
    while ((times[last] as number) - (times[first] as number) >= LIMIT_WINDOW_MS) first += 1;
    best = Math.max(best, last - first + 1);
  }
  return best;
}

/** A running rate limiter: the simulation plus friendly names for its inputs. */
export interface RateLimiter {
  readonly sim: Simulation<LimiterInput, LimiterSnapshot>;
  tick(): void;
  snapshot(): LimiterSnapshot;
  setAlgorithm(algorithm: LimiterAlgorithm): void;
  /** Requests allowed per second, 1 to {@link MAX_LIMIT}. */
  setLimit(perSecond: number): void;
  /** Token bucket size or leaky bucket line length, 1 to {@link MAX_LIMIT}. */
  setBurst(size: number): void;
  setTraffic(requestsPerSecond: number): void;
  setSpiky(on: boolean): void;
  /** One client sends a quick burst of requests. */
  sendBurst(): void;
  /** A client bursts just before and just after the next window edge. */
  sendEdgeBurst(): void;
}

/** Creates a rate limiter. Pass only the settings you want to change. */
export function createRateLimiter(overrides: Partial<LimiterConfig> = {}): RateLimiter {
  const config: LimiterConfig = { ...DEFAULT_LIMITER_CONFIG, ...overrides };
  const sim = createSimulation(limiterModel(config), config.seed);
  return {
    sim,
    tick: () => sim.step(),
    snapshot: () => sim.snapshot(),
    setAlgorithm: (algorithm) => sim.send({ type: 'algorithm', algorithm }),
    setLimit: (perSecond) => sim.send({ type: 'limit', perSecond }),
    setBurst: (size) => sim.send({ type: 'burst', size }),
    setTraffic: (requestsPerSecond) => sim.send({ type: 'traffic', requestsPerSecond }),
    setSpiky: (on) => sim.send({ type: 'spiky', on }),
    sendBurst: () => sim.send({ type: 'send-burst' }),
    sendEdgeBurst: () => sim.send({ type: 'edge-burst' }),
  };
}
