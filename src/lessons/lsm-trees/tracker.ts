/**
 * Turns the store's snapshots into what the lesson page and the readouts
 * need, a few times a second. Kept apart from the sandbox component so it
 * can be tested and used to play the challenges without any drawing.
 */
import type { LsmSnapshot } from '../../sim/models/lsmTree';
import type { LsmMetrics } from './challenges';

/** How often metrics go out, in real milliseconds. */
export const REPORT_INTERVAL_MS = 250;

/** Picks the challenge metrics out of a snapshot. */
export function metricsOf(snapshot: LsmSnapshot): LsmMetrics {
  const { memory, tables, logging, bloomFilters, target, lastLookup, lastCrash } = snapshot;
  return {
    inMemory: memory.length,
    tables: tables.length,
    logging,
    bloomFilters,
    target,
    lookup: lastLookup,
    crash: lastCrash,
  };
}

/** Decides when a report is due. Mutated only through its methods. */
export interface LsmTracker {
  /** Returns metrics when a report is due, else null. */
  observe(snapshot: LsmSnapshot, frameMs: number): LsmMetrics | null;
  reset(): void;
}

/** Creates a tracker whose first report comes after one interval. */
export function createLsmTracker(): LsmTracker {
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
