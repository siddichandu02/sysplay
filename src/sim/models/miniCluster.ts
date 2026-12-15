/**
 * Mini cluster: the tiny system on the home page. A client sends requests to
 * a load balancer, which hands them round robin to a few servers. Each server
 * works through its own queue at a fixed rate; a full queue or a dead server
 * drops the request.
 *
 * It is a plain state machine that advances in fixed ticks and draws all of
 * its randomness from a seeded generator, so a given seed and set of inputs
 * always plays out the same way. The renderer reads snapshots and smooths
 * between them; nothing here knows about the screen.
 */
import { createRng, type Rng } from '../random';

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

/** The running mini cluster. */
export interface MiniCluster {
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
  const rng: Rng = createRng(config.seed);
  const serviceMs = 1000 / config.capacityPerSecond;

  const servers: ServerState[] = Array.from({ length: config.serverCount }, () => ({
    up: true,
    queue: [],
    workMs: 0,
  }));
  let packets: PacketState[] = [];
  let timeMs = 0;
  let traffic = config.traffic;
  let nextArrivalMs = rng.exponentialMs(traffic);
  let nextId = 1;
  let nextServer = 0;
  let served = 0;
  let dropped = 0;

  function drop(packet: PacketState): void {
    packet.stage = 'dropped';
    packet.progress = 0;
    dropped += 1;
  }

  /** Next server that is up, round robin; -1 if all are down. */
  function pickServer(): number {
    for (let offset = 0; offset < servers.length; offset += 1) {
      const index = (nextServer + offset) % servers.length;
      if (servers[index]?.up) {
        nextServer = (index + 1) % servers.length;
        return index;
      }
    }
    return -1;
  }

  function arrive(): void {
    while (nextArrivalMs <= timeMs) {
      packets.push({ id: nextId, stage: 'ingress', server: -1, progress: 0 });
      nextId += 1;
      nextArrivalMs += rng.exponentialMs(traffic);
    }
  }

  function move(packet: PacketState, byId: Map<number, PacketState>): void {
    byId.set(packet.id, packet);
    switch (packet.stage) {
      case 'ingress': {
        packet.progress += MINI_TICK_MS / config.ingressMs;
        if (packet.progress < 1) return;
        packet.server = pickServer();
        if (packet.server < 0) {
          drop(packet);
          return;
        }
        packet.stage = 'egress';
        packet.progress = 0;
        return;
      }
      case 'egress': {
        packet.progress += MINI_TICK_MS / config.egressMs;
        if (packet.progress < 1) return;
        const server = servers[packet.server];
        if (!server?.up || server.queue.length >= config.queueLimit) {
          drop(packet);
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

  function work(byId: Map<number, PacketState>): void {
    for (const server of servers) {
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
          served += 1;
        }
      }
    }
  }

  return {
    tick() {
      timeMs += MINI_TICK_MS;
      arrive();
      const byId = new Map<number, PacketState>();
      for (const packet of packets) move(packet, byId);
      work(byId);
      packets = packets.filter((packet) => packet.progress < 1 || packet.stage === 'queued');
    },

    snapshot() {
      return {
        timeMs,
        traffic,
        served,
        dropped,
        packets: packets.map((packet) => ({ ...packet })),
        servers: servers.map((server) => ({
          up: server.up,
          queued: server.queue.length,
          load: server.queue.length / config.queueLimit,
        })),
      };
    },

    setTraffic(requestsPerSecond) {
      traffic = Math.max(0, requestsPerSecond);
      nextArrivalMs = timeMs + rng.exponentialMs(traffic);
    },

    setServerUp(index, up) {
      const server = servers[index];
      if (!server || server.up === up) return;
      server.up = up;
      if (up) return;
      // A crash loses whatever was waiting on the server.
      const lost = new Set(server.queue);
      server.queue = [];
      server.workMs = 0;
      for (const packet of packets) {
        if (lost.has(packet.id)) drop(packet);
      }
    },
  };
}
