/**
 * Turns the cluster's snapshots into what the lesson page and the readouts
 * need, a few times a second. Kept apart from the sandbox component so it
 * can be used to play the challenges without any drawing.
 */
import type { RaftSnapshot } from '../../sim/models/raft';
import type { RaftMetrics } from './challenges';

/** How often metrics go out, in real milliseconds. */
export const REPORT_INTERVAL_MS = 250;

/** Watches a run and decides when a report is due. Mutated only through its methods. */
export interface RaftTracker {
  /** Returns metrics when a report is due, else null. */
  observe(snapshot: RaftSnapshot, frameMs: number): RaftMetrics | null;
  reset(): void;
}

/** Creates a tracker whose first report comes after one interval. */
export function createRaftTracker(): RaftTracker {
  let sinceReportMs = 0;
  return {
    observe(snapshot, frameMs) {
      sinceReportMs += frameMs;
      if (sinceReportMs < REPORT_INTERVAL_MS) return null;
      sinceReportMs = 0;
      // The model remembers the last outage itself, so a snapshot has it all.
      return snapshot;
    },
    reset() {
      sinceReportMs = 0;
    },
  };
}
