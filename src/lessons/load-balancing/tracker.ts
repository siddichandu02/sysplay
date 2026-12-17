/**
 * Turns the load balancer's snapshots into what the lesson page and the
 * readouts need: the challenge metrics (with their "for N seconds" clocks)
 * and each server's recent share of the traffic. Kept apart from the
 * sandbox component so the timing rules are plain code with tests.
 */
import { BIG_SERVER } from '../../render/scenes/balancerScene';
import type { LbSnapshot } from '../../sim/models/loadBalancer';
import { P99_TARGET_MS, type LoadBalancingMetrics } from './challenges';

/** How often metrics go out, in real milliseconds. */
export const REPORT_INTERVAL_MS = 250;
/** Traffic shares are worked out over requests sent this recently (sim time). */
const SHARE_WINDOW_MS = 4000;
/** A drop this recent (sim time) counts as "dropping now". */
const RECENT_DROP_MS = 2000;

/** One report: the metrics plus what the readouts show. */
export interface BalancerReport {
  metrics: LoadBalancingMetrics;
  /** Each server's share of recent requests, 0 to 1; all 0 before anything is sent. */
  shares: number[];
  dropped: number;
  /** True if anything was dropped in the last couple of seconds. */
  dropping: boolean;
  p50Ms: number;
}

/** Keeps the clocks behind the metrics. Mutated only through its methods. */
export interface BalancerTracker {
  /** Notes a snapshot; returns a report when one is due, else null. */
  observe(snapshot: LbSnapshot, frameMs: number): BalancerReport | null;
  /** Restarts the clocks after the learner changes something. */
  markChange(nowMs: number): void;
  reset(): void;
}

/** Creates a tracker with every clock at zero. */
export function createBalancerTracker(): BalancerTracker {
  let sinceReportMs = 0;
  let lastDropped = 0;
  let lastDropAtMs = 0;
  /** Like lastDropAtMs, but stays unset until the first real drop. */
  let anyDropAtMs = -Infinity;
  let lastOverAtMs = 0;
  let lastChangeAtMs = 0;
  /** [sim time, sent per server] samples, oldest first. */
  let history: [number, readonly number[]][] = [];

  return {
    observe(snapshot, frameMs) {
      const { timeMs } = snapshot;
      if (snapshot.dropped > lastDropped) {
        lastDropAtMs = timeMs;
        anyDropAtMs = timeMs;
      }
      lastDropped = snapshot.dropped;
      if (snapshot.p99Ms > P99_TARGET_MS) lastOverAtMs = timeMs;
      sinceReportMs += frameMs;
      if (sinceReportMs < REPORT_INTERVAL_MS) return null;
      sinceReportMs = 0;

      const sent = snapshot.servers.map((server) => server.sent);
      history.push([timeMs, sent]);
      while ((history[0]?.[0] ?? Infinity) < timeMs - SHARE_WINDOW_MS) history.shift();
      const oldest = history[0]?.[1] ?? sent;
      const recent = sent.map((count, index) => count - (oldest[index] ?? 0));
      const total = recent.reduce((sum, count) => sum + count, 0);

      const up = snapshot.servers.filter((server) => server.up).length;
      return {
        metrics: {
          strategy: snapshot.strategy,
          traffic: snapshot.traffic,
          serversUp: up,
          serverCount: snapshot.servers.length,
          bigUp: snapshot.servers[BIG_SERVER]?.up ?? false,
          slowCount: snapshot.servers.filter((server) => server.slow).length,
          p99Ms: snapshot.p99Ms,
          steadySeconds: (timeMs - Math.max(lastDropAtMs, lastOverAtMs, lastChangeAtMs)) / 1000,
          calmSeconds: (timeMs - Math.max(lastDropAtMs, lastChangeAtMs)) / 1000,
        },
        shares: recent.map((count) => (total > 0 ? count / total : 0)),
        dropped: snapshot.dropped,
        dropping: timeMs - anyDropAtMs < RECENT_DROP_MS,
        p50Ms: snapshot.p50Ms,
      };
    },
    markChange(nowMs) {
      lastChangeAtMs = nowMs;
    },
    reset() {
      sinceReportMs = 0;
      lastDropped = 0;
      lastDropAtMs = 0;
      anyDropAtMs = -Infinity;
      lastOverAtMs = 0;
      lastChangeAtMs = 0;
      history = [];
    },
  };
}
