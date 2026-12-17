/**
 * Load balancer: a client sends requests to a balancer, which picks a server
 * for each one using a strategy the learner chooses. The servers are not all
 * alike (the last one is a bigger machine) and requests are not all alike
 * (some are heavy), which is exactly where strategies start to differ:
 *
 * - Round robin takes turns and ignores how busy anyone is.
 * - Least connections sends each request to the server with the fewest
 *   unfinished requests, so slow or busy servers get fewer.
 * - Weighted round robin takes turns in proportion to each server's weight,
 *   so a server twice as big gets twice the requests.
 *
 * Each finished request records its latency (time waiting in the queue plus
 * time being worked on), and the snapshot carries p50 and p99 over the last
 * few seconds. Like every model it is a pure state machine on the sim engine:
 * the same seed and inputs always replay the same way.
 */
import { createSimulation, type SimContext, type SimModel, type Simulation } from '../engine';
import { createLatencyWindow, type LatencyWindow } from '../stats';

/** Length of one simulation tick in milliseconds (20 ticks per second). */
export const LB_TICK_MS = 50;
/** Percentiles are taken over requests that finished this recently. */
export const LATENCY_WINDOW_MS = 4000;
/** A slowed server (a noisy neighbour, a bad disk) works at this share of its speed. */
export const SLOW_FACTOR = 0.3;

/** How the balancer picks a server. */
export type Strategy = 'round-robin' | 'least-connections' | 'weighted';

/** Every strategy, in the order the sandbox offers them. */
export const STRATEGIES: readonly Strategy[] = ['round-robin', 'least-connections', 'weighted'];

/** Where a request is on its trip. */
export type LbPacketStage = 'ingress' | 'egress' | 'queued' | 'served' | 'dropped';

/** One request, as the renderer sees it. */
export interface LbPacket {
  readonly id: number;
  readonly stage: LbPacketStage;
  /** Target server, or -1 before the balancer has chosen one. */
  readonly server: number;
  /** Progress through the current stage, 0 to 1. */
  readonly progress: number;
  /** A slow, expensive request; drawn larger. */
  readonly heavy: boolean;
}

/** One server, as the renderer sees it. */
export interface LbServer {
  readonly up: boolean;
  /** Working at a fraction of its usual speed; its weight doesn't change. */
  readonly slow: boolean;
  /** How fast it works right now, relative to a standard server. */
  readonly speed: number;
  /** Share of turns it gets under the weighted strategy. */
  readonly weight: number;
  /** Requests waiting, including the one being worked on. */
  readonly queued: number;
  /** Queue fill from 0 (idle) to 1 (full). */
  readonly load: number;
  /** Requests sent to it and not yet finished (on the wire or queued). */
  readonly connections: number;
  /** Requests the balancer has sent it since the start. */
  readonly sent: number;
}

/** Everything the renderer and the lesson need for one frame. */
export interface LbSnapshot {
  readonly timeMs: number;
  readonly strategy: Strategy;
  /** Requests per second the client is sending. */
  readonly traffic: number;
  readonly packets: readonly LbPacket[];
  readonly servers: readonly LbServer[];
  readonly served: number;
  readonly dropped: number;
  /** Median latency over the last few seconds, in ms (0 before anything finishes). */
  readonly p50Ms: number;
  /** 99th percentile latency over the last few seconds, in ms. */
  readonly p99Ms: number;
}

/** Tunable numbers. Every field has a default chosen to teach well. */
export interface LoadBalancerConfig {
  seed: number;
  strategy: Strategy;
  traffic: number;
  /** One entry per server: its speed. Weights start equal to speeds. */
  speeds: readonly number[];
  /** Work in a typical light request, in ms on a standard server. */
  lightWorkMs: number;
  /** Share of requests that are heavy. */
  heavyShare: number;
  /** How many times longer a heavy request takes than a typical light one. */
  heavyFactor: number;
  /** Most requests a server holds before it starts dropping. */
  queueLimit: number;
  ingressMs: number;
  egressMs: number;
  fadeMs: number;
}

/**
 * Defaults: three standard servers and one twice as fast, about 25 requests
 * a second of capacity in all. At the starting traffic every strategy copes;
 * push it up and round robin's tail latency blows up first, because it keeps
 * feeding the small servers as much as the big one.
 */
export const DEFAULT_LB_CONFIG: LoadBalancerConfig = {
  seed: 11,
  strategy: 'round-robin',
  traffic: 10,
  speeds: [1, 1, 1, 3],
  lightWorkMs: 300,
  heavyShare: 0.1,
  heavyFactor: 3,
  queueLimit: 10,
  ingressMs: 600,
  egressMs: 700,
  fadeMs: 550,
};

interface PacketState {
  id: number;
  stage: LbPacketStage;
  server: number;
  progress: number;
  heavy: boolean;
  /** Work this request needs, in ms on a standard server. */
  workMs: number;
  /** When it joined a server's queue, for its latency. */
  queuedAtMs: number;
}

interface ServerState {
  up: boolean;
  slow: boolean;
  /** Its usual speed; the weight is set from this and never follows a slowdown. */
  baseSpeed: number;
  speed: number;
  weight: number;
  /** Packet ids, head first. */
  queue: number[];
  /** Work left on the head of the queue, in standard-server ms. */
  remainingMs: number;
  /** Requests on their way here, not yet queued. */
  incoming: number;
  /** Smooth weighted round robin's running score. */
  credit: number;
  sent: number;
}

interface BalancerState {
  strategy: Strategy;
  servers: ServerState[];
  packets: PacketState[];
  traffic: number;
  nextArrival: number | null;
  nextId: number;
  /** Round robin's pointer, also the tie-breaker's starting point. */
  nextServer: number;
  served: number;
  dropped: number;
  latencies: LatencyWindow;
}

interface ArrivalEvent {
  type: 'arrive';
  atMs: number;
}

/** What the learner can do. */
export type LbInput =
  | { type: 'traffic'; requestsPerSecond: number }
  | { type: 'strategy'; strategy: Strategy }
  | { type: 'server'; index: number; up: boolean }
  | { type: 'slow'; index: number; slow: boolean };

type Ctx = SimContext<ArrivalEvent>;

function scheduleArrival(state: BalancerState, afterMs: number, ctx: Ctx): void {
  const gapMs = ctx.rng.exponentialMs(state.traffic);
  state.nextArrival = Number.isFinite(gapMs)
    ? ctx.scheduleAt(afterMs + gapMs, { type: 'arrive', atMs: afterMs + gapMs })
    : null;
}

/** Draws a request's size: mostly light with some spread, now and then heavy. */
function drawWork(config: LoadBalancerConfig, ctx: Ctx): { workMs: number; heavy: boolean } {
  if (ctx.rng.next() < config.heavyShare) {
    return { workMs: config.lightWorkMs * config.heavyFactor, heavy: true };
  }
  // Light requests vary from 60% to 140% of typical.
  return { workMs: config.lightWorkMs * (0.6 + 0.8 * ctx.rng.next()), heavy: false };
}

function connections(server: ServerState): number {
  return server.queue.length + server.incoming;
}

/** Round robin: the next server that is up, in turn. */
function pickRoundRobin(state: BalancerState): number {
  const { servers } = state;
  for (let offset = 0; offset < servers.length; offset += 1) {
    const index = (state.nextServer + offset) % servers.length;
    if (servers[index]?.up) {
      state.nextServer = (index + 1) % servers.length;
      return index;
    }
  }
  return -1;
}

/**
 * Least connections. Ties go to the first match after the round robin
 * pointer, so an idle cluster still spreads requests instead of always
 * picking server 1.
 */
function pickLeastConnections(state: BalancerState): number {
  const { servers } = state;
  let best = -1;
  for (let offset = 0; offset < servers.length; offset += 1) {
    const index = (state.nextServer + offset) % servers.length;
    const server = servers[index];
    if (!server?.up) continue;
    const current = servers[best];
    if (!current || connections(server) < connections(current)) best = index;
  }
  if (best >= 0) state.nextServer = (best + 1) % servers.length;
  return best;
}

/**
 * Smooth weighted round robin (the one nginx uses): every server gains its
 * weight in credit each turn, the richest wins and pays back the total. A
 * 1-1-1-2 cluster comes out as an even interleave, not two in a row.
 */
function pickWeighted(state: BalancerState): number {
  const live = state.servers.filter((server) => server.up && server.weight > 0);
  if (live.length === 0) return -1;
  let total = 0;
  let best: ServerState | undefined;
  for (const server of live) {
    server.credit += server.weight;
    total += server.weight;
    if (!best || server.credit > best.credit) best = server;
  }
  if (!best) return -1;
  best.credit -= total;
  return state.servers.indexOf(best);
}

function pickServer(state: BalancerState): number {
  switch (state.strategy) {
    case 'round-robin':
      return pickRoundRobin(state);
    case 'least-connections':
      return pickLeastConnections(state);
    case 'weighted':
      return pickWeighted(state);
  }
}

function drop(state: BalancerState, packet: PacketState): void {
  packet.stage = 'dropped';
  packet.progress = 0;
  state.dropped += 1;
}

function move(
  state: BalancerState,
  config: LoadBalancerConfig,
  packet: PacketState,
  nowMs: number,
) {
  switch (packet.stage) {
    case 'ingress': {
      packet.progress += LB_TICK_MS / config.ingressMs;
      if (packet.progress < 1) return;
      packet.server = pickServer(state);
      const target = state.servers[packet.server];
      if (!target) {
        drop(state, packet);
        return;
      }
      target.incoming += 1;
      target.sent += 1;
      packet.stage = 'egress';
      packet.progress = 0;
      return;
    }
    case 'egress': {
      packet.progress += LB_TICK_MS / config.egressMs;
      if (packet.progress < 1) return;
      const server = state.servers[packet.server];
      if (server) server.incoming = Math.max(0, server.incoming - 1);
      if (!server?.up || server.queue.length >= config.queueLimit) {
        drop(state, packet);
        return;
      }
      if (server.queue.length === 0) server.remainingMs = packet.workMs;
      server.queue.push(packet.id);
      packet.stage = 'queued';
      packet.progress = 0;
      packet.queuedAtMs = nowMs;
      return;
    }
    case 'served':
    case 'dropped':
      packet.progress += LB_TICK_MS / config.fadeMs;
      return;
    case 'queued':
      return;
  }
}

/** Each live server spends one tick of work (scaled by its speed) on its queue. */
function work(state: BalancerState, nowMs: number): void {
  const byId = new Map(state.packets.map((packet) => [packet.id, packet]));
  for (const server of state.servers) {
    if (!server.up || server.queue.length === 0) continue;
    let budget = LB_TICK_MS * server.speed;
    while (budget > 0 && server.queue.length > 0) {
      const spent = Math.min(budget, server.remainingMs);
      budget -= spent;
      server.remainingMs -= spent;
      if (server.remainingMs > 0) break;
      const packet = byId.get(server.queue.shift() as number);
      if (packet) {
        // Finish time within the tick, so latencies aren't rounded to 50 ms steps.
        const doneAtMs = nowMs - budget / server.speed;
        packet.stage = 'served';
        packet.progress = 0;
        state.served += 1;
        state.latencies.add(nowMs, doneAtMs - packet.queuedAtMs);
      }
      const next = byId.get(server.queue[0] as number);
      server.remainingMs = next?.workMs ?? 0;
    }
  }
}

function setServerUp(state: BalancerState, index: number, up: boolean): void {
  const server = state.servers[index];
  if (!server || server.up === up) return;
  server.up = up;
  server.credit = 0;
  if (up) return;
  // A crash loses whatever was waiting on the server.
  const lost = new Set(server.queue);
  server.queue = [];
  server.remainingMs = 0;
  for (const packet of state.packets) {
    if (lost.has(packet.id)) drop(state, packet);
  }
}

/** The load balancer as a sim engine model. */
export function loadBalancerModel(
  config: LoadBalancerConfig,
): SimModel<BalancerState, ArrivalEvent, LbInput, LbSnapshot> {
  return {
    tickMs: LB_TICK_MS,

    init(ctx) {
      const state: BalancerState = {
        strategy: config.strategy,
        servers: config.speeds.map((speed) => ({
          up: true,
          slow: false,
          baseSpeed: speed,
          speed,
          weight: speed,
          queue: [],
          remainingMs: 0,
          incoming: 0,
          credit: 0,
          sent: 0,
        })),
        packets: [],
        traffic: config.traffic,
        nextArrival: null,
        nextId: 1,
        nextServer: 0,
        served: 0,
        dropped: 0,
        latencies: createLatencyWindow(LATENCY_WINDOW_MS),
      };
      scheduleArrival(state, ctx.nowMs, ctx);
      return state;
    },

    onEvent(state, event, ctx) {
      const { workMs, heavy } = drawWork(config, ctx);
      state.packets.push({
        id: state.nextId,
        stage: 'ingress',
        server: -1,
        progress: 0,
        heavy,
        workMs,
        queuedAtMs: 0,
      });
      state.nextId += 1;
      scheduleArrival(state, event.atMs, ctx);
    },

    onTick(state, ctx) {
      for (const packet of state.packets) move(state, config, packet, ctx.nowMs);
      work(state, ctx.nowMs);
      state.packets = state.packets.filter(
        (packet) => packet.progress < 1 || packet.stage === 'queued',
      );
    },

    onInput(state, input, ctx) {
      switch (input.type) {
        case 'server':
          setServerUp(state, input.index, input.up);
          return;
        case 'slow': {
          const server = state.servers[input.index];
          if (!server) return;
          server.slow = input.slow;
          server.speed = server.baseSpeed * (input.slow ? SLOW_FACTOR : 1);
          return;
        }
        case 'strategy':
          state.strategy = input.strategy;
          for (const server of state.servers) server.credit = 0;
          return;
        case 'traffic':
          state.traffic = Math.max(0, input.requestsPerSecond);
          if (state.nextArrival !== null) ctx.cancel(state.nextArrival);
          scheduleArrival(state, ctx.nowMs, ctx);
          return;
      }
    },

    snapshot(state, ctx) {
      return {
        timeMs: ctx.nowMs,
        strategy: state.strategy,
        traffic: state.traffic,
        served: state.served,
        dropped: state.dropped,
        p50Ms: state.latencies.percentile(ctx.nowMs, 50),
        p99Ms: state.latencies.percentile(ctx.nowMs, 99),
        packets: state.packets.map(({ id, stage, server, progress, heavy }) => ({
          id,
          stage,
          server,
          progress,
          heavy,
        })),
        servers: state.servers.map((server) => ({
          up: server.up,
          slow: server.slow,
          speed: server.speed,
          weight: server.weight,
          queued: server.queue.length,
          load: server.queue.length / config.queueLimit,
          connections: connections(server),
          sent: server.sent,
        })),
      };
    },
  };
}

/** A running load balancer: the simulation plus friendly names for its inputs. */
export interface LoadBalancer {
  readonly sim: Simulation<LbInput, LbSnapshot>;
  tick(): void;
  snapshot(): LbSnapshot;
  setTraffic(requestsPerSecond: number): void;
  setStrategy(strategy: Strategy): void;
  setServerUp(index: number, up: boolean): void;
  /** Slows a server down to {@link SLOW_FACTOR} of its speed, or back to normal. */
  setServerSlow(index: number, slow: boolean): void;
}

/** Creates a load balancer. Pass only the settings you want to change. */
export function createLoadBalancer(overrides: Partial<LoadBalancerConfig> = {}): LoadBalancer {
  const config: LoadBalancerConfig = { ...DEFAULT_LB_CONFIG, ...overrides };
  const sim = createSimulation(loadBalancerModel(config), config.seed);
  return {
    sim,
    tick: () => sim.step(),
    snapshot: () => sim.snapshot(),
    setTraffic: (requestsPerSecond) => sim.send({ type: 'traffic', requestsPerSecond }),
    setStrategy: (strategy) => sim.send({ type: 'strategy', strategy }),
    setServerUp: (index, up) => sim.send({ type: 'server', index, up }),
    setServerSlow: (index, slow) => sim.send({ type: 'slow', index, slow }),
  };
}
