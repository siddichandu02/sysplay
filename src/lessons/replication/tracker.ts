/**
 * Turns the replica set's snapshots into what the lesson page and the
 * readouts need, a few times a second. Kept apart from the sandbox component
 * so it can be tested and used to play the challenges without any drawing.
 */
import type { ReplicaSnapshot } from '../../sim/models/replicaSet';
import type { ReplicaMetrics } from './challenges';

/** How often metrics go out, in real milliseconds. */
export const REPORT_INTERVAL_MS = 250;

/** Picks the challenge metrics out of a snapshot. */
export function metricsOf(snapshot: ReplicaSnapshot): ReplicaMetrics {
  const { results, staleReads, readFrom, waitFor, down, leaderless } = snapshot;
  return {
    reads: results.length,
    staleReads,
    failedReads: results.filter(({ outcome }) => outcome === 'failed').length,
    followerReads: results.filter(({ byLeader }) => !byLeader).length,
    readFrom,
    waitFor,
    serverDown: down !== null,
    leaderless,
    failover: snapshot.lastFailover,
    safeSavesWhileDown: snapshot.safeSavesWhileDown,
  };
}

/** Decides when a report is due. Mutated only through its methods. */
export interface ReplicaTracker {
  /** Returns metrics when a report is due, else null. */
  observe(snapshot: ReplicaSnapshot, frameMs: number): ReplicaMetrics | null;
  reset(): void;
}

/** Creates a tracker whose first report comes after one interval. */
export function createReplicaTracker(): ReplicaTracker {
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
