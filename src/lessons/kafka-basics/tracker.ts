/**
 * Turns the topic's snapshots into what the lesson page and the readouts
 * need, a few times a second, and remembers for how long the shipping team
 * has kept up with a rush. Kept apart from the sandbox component so it can
 * be tested and used to play the challenges without any drawing.
 */
import type { TopicSnapshot } from '../../sim/models/kafkaTopic';
import { RUSH_TRAFFIC, RUSH_WAITING, type TopicMetrics } from './challenges';

/** How often metrics go out, in real milliseconds. */
export const REPORT_INTERVAL_MS = 250;

/** Picks the challenge metrics out of a snapshot. */
export function metricsOf(snapshot: TopicSnapshot, keptUpMs: number): TopicMetrics {
  const { routing, messagesPerSecond, waiting, streak, reports, total } = snapshot;
  return {
    routing,
    messagesPerSecond,
    waiting,
    streak,
    reports,
    total,
    keptUpMs,
    partitions: snapshot.partitions.length,
    consumers: snapshot.consumers.length,
    idle: snapshot.idle,
  };
}

/** Watches a run and decides when a report is due. Mutated only through its methods. */
export interface TopicTracker {
  /** Returns metrics when a report is due, else null. */
  observe(snapshot: TopicSnapshot, frameMs: number): TopicMetrics | null;
  reset(): void;
}

/** Creates a tracker whose first report comes after one interval. */
export function createTopicTracker(): TopicTracker {
  let sinceReportMs = 0;
  /** Sim time at which the team last was too far behind, or the rush wasn't on. */
  let lastBehindMs = 0;
  return {
    observe(snapshot, frameMs) {
      const { timeMs, messagesPerSecond, waiting } = snapshot;
      if (messagesPerSecond < RUSH_TRAFFIC || waiting > RUSH_WAITING) lastBehindMs = timeMs;
      sinceReportMs += frameMs;
      if (sinceReportMs < REPORT_INTERVAL_MS) return null;
      sinceReportMs = 0;
      return metricsOf(snapshot, timeMs - lastBehindMs);
    },
    reset() {
      sinceReportMs = 0;
      lastBehindMs = 0;
    },
  };
}
