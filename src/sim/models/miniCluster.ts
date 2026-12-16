/**
 * Mini cluster: the tiny system on the home page. A client sends requests to
 * a load balancer, which hands them round robin to a few servers. Each server
 * works through its own queue at a fixed rate; a full queue or a dead server
 * drops the request.
 *
 * It is a model for the sim engine: arrivals are scheduled events (a Poisson
 * process at the current traffic rate), packets move and servers work once
 * per tick, and the learner's actions arrive as inputs. So a given seed and
 * set of inputs always plays out the same way. The renderer reads snapshots
 * and smooths between them; nothing here knows about the screen.
 */
import { createSimulation, type SimContext, type SimModel, type Simulation } from '../engine';

/** Length of one simulation tick in milliseconds (20 ticks per second). */
export const MINI_TICK_MS = 50;

/** Where a request is on its trip. */
export type PacketStage =
  /** Client to load balancer. */
  | 'ingress'
  /** Load balancer to a server. */
  | 'egress'
  /** Waiting in a server's queue (drawn as part of the queue, not as a dot). */
  | 'queued'
  /** Just finished at a server; fades out as a small burst. */
  | 'served'
  /** Rejected (no server up, queue full, or server died); fades out. */
  | 'dropped';

/** One request, as the renderer sees it. */
export interface MiniPacket {
  readonly id: number;
  readonly stage: PacketStage;
  /** Target server, or -1 before the balancer has chosen one. */
  readonly server: number;
  /** Progress through the current stage, 0 to 1. */
  readonly progress: number;
}

/** One server, as the renderer sees it. */
export interface MiniServer {
  readonly up: boolean;
  /** Requests waiting, including the one being worked on. */
  readonly queued: number;
  /** Queue fill from 0 (idle) to 1 (full). */
  readonly load: number;
}

/** Everything the renderer needs for one frame. */
export interface MiniSnapshot {
  readonly timeMs: number;
  readonly packets: readonly MiniPacket[];
  readonly servers: readonly MiniServer[];
  readonly served: number;
  readonly dropped: number;
  /** Requests per second the client is sending. */
  readonly traffic: number;
}

/** Tunable numbers. Every field has a default chosen to teach well. */
export interface MiniClusterConfig {
  seed: number;
  serverCount: number;
  /** Requests per second the client starts sending. */
  traffic: number;
  /** Requests per second one server can finish. */
  capacityPerSecond: number;
  /** Most requests a server holds before it starts dropping. */
  queueLimit: number;
  ingressMs: number;
  egressMs: number;
  /** How long the served and dropped fades last. */
  fadeMs: number;
}

/**
 * Defaults: three servers comfortably handle the starting traffic, two still
 * cope, and one alone falls behind and starts dropping. That is the lesson.
 */
export const DEFAULT_MINI_CONFIG: MiniClusterConfig = {
  seed: 7,
  serverCount: 3,
  traffic: 6,
  capacityPerSecond: 3.2,
  queueLimit: 6,
  ingressMs: 650,
  egressMs: 750,
  fadeMs: 550,
};

interface PacketState {
  id: number;
  stage: PacketStage;
  server: number;
  progress: number;
}

interface ServerState {
  up: boolean;
  queue: number[];
  /** Work done on the request at the head of the queue, in ms. */
  workMs: number;
}

interface ClusterState {
  servers: ServerState[];
  packets: PacketState[];
  traffic: number;
  /** The pending arrival, so a traffic change can replace it. */
  nextArrival: number | null;
  nextId: number;
  /** Round-robin pointer: the server to try first next time. */
  nextServer: number;
  served: number;
  dropped: number;
}

/** A new request reaches the client at `atMs`. */
interface ArrivalEvent {
  type: 'arrive';
  atMs: number;
}

/** What the visitor can do to the cluster. */
export type MiniInput =
  { type: 'traffic'; requestsPerSecond: number } | { type: 'server'; index: number; up: boolean };

type Ctx = SimContext<ArrivalEvent>;

/** Schedules the next arrival after `afterMs`; nothing at zero traffic. */
function scheduleArrival(state: ClusterState, afterMs: number, ctx: Ctx): void {
  const gapMs = ctx.rng.exponentialMs(state.traffic);
  state.nextArrival = Number.isFinite(gapMs)
    ? ctx.scheduleAt(afterMs + gapMs, { type: 'arrive', atMs: afterMs + gapMs })
    : null;
}

function drop(state: ClusterState, packet: PacketState): void {
  packet.stage = 'dropped';
  packet.progress = 0;
  state.dropped += 1;
}

/** Next server that is up, round robin; -1 if all are down. */
function pickServer(state: ClusterState): number {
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

/** Moves one packet along its current stage by one tick. */
function move(state: ClusterState, config: MiniClusterConfig, packet: PacketState): void {
  switch (packet.stage) {
    case 'ingress': {
      packet.progress += MINI_TICK_MS / config.ingressMs;
      if (packet.progress < 1) return;
      packet.server = pickServer(state);
      if (packet.server < 0) {
        drop(state, packet);
        return;
      }
      packet.stage = 'egress';
      packet.progress = 0;
      return;
    }
    case 'egress': {
      packet.progress += MINI_TICK_MS / config.egressMs;
      if (packet.progress < 1) return;
      const server = state.servers[packet.server];
      if (!server?.up || server.queue.length >= config.queueLimit) {
        drop(state, packet);
        return;
      }
      server.queue.push(packet.id);
      packet.stage = 'queued';
      packet.progress = 0;
      return;
    }
    case 'served':
    case 'dropped':
      packet.progress += MINI_TICK_MS / config.fadeMs;
      return;
    case 'queued':
      return;
  }
}

/** Each server works through the head of its queue for one tick. */
function work(state: ClusterState, serviceMs: number): void {
  const byId = new Map(state.packets.map((packet) => [packet.id, packet]));
  for (const server of state.servers) {
    if (!server.up || server.queue.length === 0) {
      server.workMs = 0;
      continue;
    }
    server.workMs += MINI_TICK_MS;
    while (server.workMs >= serviceMs && server.queue.length > 0) {
      server.workMs -= serviceMs;
      const id = server.queue.shift();
      const packet = id === undefined ? undefined : byId.get(id);
      if (packet) {
        packet.stage = 'served';
        packet.progress = 0;
        state.served += 1;
      }
    }
  }
}

/** Takes a server down (its queue is lost) or brings it back. */
function setServerUp(state: ClusterState, index: number, up: boolean): void {
  const server = state.servers[index];
  if (!server || server.up === up) return;
  server.up = up;
  if (up) return;
  // A crash loses whatever was waiting on the server.
  const lost = new Set(server.queue);
  server.queue = [];
  server.workMs = 0;
  for (const packet of state.packets) {
    if (lost.has(packet.id)) drop(state, packet);
  }
}

/** The mini cluster as a sim engine model. */
export function miniClusterModel(
  config: MiniClusterConfig,
): SimModel<ClusterState, ArrivalEvent, MiniInput, MiniSnapshot> {
  const serviceMs = 1000 / config.capacityPerSecond;
  return {
    tickMs: MINI_TICK_MS,

    init(ctx) {
      const state: ClusterState = {
        servers: Array.from({ length: config.serverCount }, () => ({
          up: true,
          queue: [],
          workMs: 0,
        })),
        packets: [],
        traffic: config.traffic,
        nextArrival: null,
        nextId: 1,
        nextServer: 0,
        served: 0,
        dropped: 0,
      };
      scheduleArrival(state, ctx.nowMs, ctx);
      return state;
    },

    onEvent(state, event, ctx) {
      state.packets.push({ id: state.nextId, stage: 'ingress', server: -1, progress: 0 });
      state.nextId += 1;
      scheduleArrival(state, event.atMs, ctx);
    },

    onTick(state) {
      for (const packet of state.packets) move(state, config, packet);
      work(state, serviceMs);
      state.packets = state.packets.filter(
        (packet) => packet.progress < 1 || packet.stage === 'queued',
      );
    },

    onInput(state, input, ctx) {
      if (input.type === 'server') {
        setServerUp(state, input.index, input.up);
        return;
      }
      state.traffic = Math.max(0, input.requestsPerSecond);
      if (state.nextArrival !== null) ctx.cancel(state.nextArrival);
      scheduleArrival(state, ctx.nowMs, ctx);
    },

    snapshot(state, ctx) {
      return {
        timeMs: ctx.nowMs,
        traffic: state.traffic,
        served: state.served,
        dropped: state.dropped,
        packets: state.packets.map((packet) => ({ ...packet })),
        servers: state.servers.map((server) => ({
          up: server.up,
          queued: server.queue.length,
          load: server.queue.length / config.queueLimit,
        })),
      };
    },
  };
}

/** The running mini cluster: a simulation plus friendly names for its inputs. */
export interface MiniCluster {
  /** The underlying simulation, for time controls and replay. */
  readonly sim: Simulation<MiniInput, MiniSnapshot>;
  /** Advances the simulation by one tick. */
  tick(): void;
  /** Current state, safe to keep (it is not mutated later). */
  snapshot(): MiniSnapshot;
  /** Changes the request rate; takes effect from the next arrival. */
  setTraffic(requestsPerSecond: number): void;
  /** Takes a server down (its queue is lost) or brings it back. */
  setServerUp(index: number, up: boolean): void;
}

/** Creates a mini cluster. Pass only the settings you want to change. */
export function createMiniCluster(overrides: Partial<MiniClusterConfig> = {}): MiniCluster {
  const config: MiniClusterConfig = { ...DEFAULT_MINI_CONFIG, ...overrides };
  const sim = createSimulation(miniClusterModel(config), config.seed);
  return {
    sim,
    tick: () => sim.step(),
    snapshot: () => sim.snapshot(),
    setTraffic: (requestsPerSecond) => sim.send({ type: 'traffic', requestsPerSecond }),
    setServerUp: (index, up) => sim.send({ type: 'server', index, up }),
  };
}
