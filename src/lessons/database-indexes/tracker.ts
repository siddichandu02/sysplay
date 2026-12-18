/**
 * Turns the indexed table's snapshots into what the lesson page and the
 * readouts need, a few times a second. Kept apart from the sandbox component
 * so it can be tested and used to play the challenges without any drawing.
 */
import type { TableSnapshot } from '../../sim/models/indexedTable';
import type { IndexMetrics } from './challenges';

/** How often metrics go out, in real milliseconds. */
export const REPORT_INTERVAL_MS = 250;

/** Picks the challenge metrics out of a snapshot. */
export function metricsOf({ rows, matches, covering, lastResult }: TableSnapshot): IndexMetrics {
  return { rows, matches, covering, race: lastResult };
}

/** Decides when a report is due. Mutated only through its methods. */
export interface IndexTracker {
  /** Returns metrics when a report is due, else null. */
  observe(snapshot: TableSnapshot, frameMs: number): IndexMetrics | null;
  reset(): void;
}

/** Creates a tracker whose first report comes after one interval. */
export function createIndexTracker(): IndexTracker {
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
