/**
 * Turns the shard ring's snapshots into what the lesson page and the
 * readouts need, a few times a second. Kept apart from the sandbox component
 * so it can be tested and used to play the challenges without any drawing.
 */
import { KEY_COUNT, type ShardSnapshot } from '../../sim/models/shardRing';
import type { ShardMetrics } from './challenges';

/** How often metrics go out, in real milliseconds. */
export const REPORT_INTERVAL_MS = 250;

/** Picks the challenge metrics out of a snapshot. */
export function metricsOf(snapshot: ShardSnapshot): ShardMetrics {
  const { placement, moving, lastChange, hot, hotCopies, requestsPerSecond } = snapshot;
  const { servers, activeCount } = snapshot;
  return {
    placement,
    moving,
    lastChange,
    hot,
    hotCopies,
    requestsPerSecond,
    servers: activeCount,
    fullest: Math.max(...servers.map(({ keys }) => keys)) / (KEY_COUNT / activeCount),
    busiest: Math.max(...servers.map(({ load }) => load)),
  };
}

/** Decides when a report is due. Mutated only through its methods. */
export interface ShardTracker {
  /** Returns metrics when a report is due, else null. */
  observe(snapshot: ShardSnapshot, frameMs: number): ShardMetrics | null;
  reset(): void;
}

/** Creates a tracker whose first report comes after one interval. */
export function createShardTracker(): ShardTracker {
  let sinceReportMs = 0;
  return {
    observe(snapshot, frameMs) {
      sinceReportMs += frameMs;
      if (sinceReportMs < REPORT_INTERVAL_MS) return null;
      sinceReportMs = 0;
      return metricsOf(snapshot);
    },
    reset() {
      sinceReportMs = 0;
    },
  };
}
