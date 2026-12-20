/**
 * Turns the offices' snapshots into what the lesson page and the readouts
 * need, a few times a second. Kept apart from the sandbox component so it
 * can be used to play the challenges without any drawing.
 */
import type { TicketSnapshot } from '../../sim/models/ticketOffices';
import type { TicketMetrics } from './challenges';

/** How often metrics go out, in real milliseconds. */
export const REPORT_INTERVAL_MS = 250;

/** Watches a run and decides when a report is due. Mutated only through its methods. */
export interface TicketTracker {
  /** Returns metrics when a report is due, else null. */
  observe(snapshot: TicketSnapshot, frameMs: number): TicketMetrics | null;
  reset(): void;
}

/** Creates a tracker whose first report comes after one interval. */
export function createTicketTracker(): TicketTracker {
  let sinceReportMs = 0;
  return {
    observe(snapshot, frameMs) {
      sinceReportMs += frameMs;
      if (sinceReportMs < REPORT_INTERVAL_MS) return null;
      sinceReportMs = 0;
      // The model keeps the records itself, so a snapshot has it all.
      return snapshot;
    },
    reset() {
      sinceReportMs = 0;
    },
  };
}
