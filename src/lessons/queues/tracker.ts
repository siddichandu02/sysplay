/**
 * Turns the work queue's snapshots into what the lesson page and the
 * readouts need: the challenge metrics (how the latest rush went, how the
 * current settings have held up) and the three prices the panel shows: wait,
 * loss and pause. Kept apart from the sandbox component so the rules are
 * plain code with tests.
 */
import { longestWaitMs, type QueueSnapshot } from '../../sim/models/workQueue';
import { MAX_LINE, type QueueMetrics } from './challenges';

/** How often metrics go out, in real milliseconds. */
export const REPORT_INTERVAL_MS = 250;
/** A loss this recent (sim time) counts as "losing now". */
const RECENT_LOSS_MS = 2000;

/** One report: the metrics plus what the readouts show. */
export interface QueueReport {
  metrics: QueueMetrics;
  /** Longest wait that ended in the last few seconds, in ms. */
  longestWaitMs: number;
  lost: number;
  /** True if anything was lost in the last couple of seconds. */
  losing: boolean;
  /** Share of the last few seconds the producer was paused, 0 to 1. */
  pausedShare: number;
}

/** Keeps the clocks and records behind the metrics. Mutated only through its methods. */
export interface QueueTracker {
  /** Notes a snapshot; returns a report when one is due, else null. */
  observe(snapshot: QueueSnapshot, frameMs: number): QueueReport | null;
  reset(): void;
}

/** How the queue has done since its settings last changed. */
interface RunRecord {
  settings: string;
  /** When the clock started, or null while an old backlog is still draining. */
  startMs: number | null;
  lostBefore: number;
  longestWaitMs: number;
  longestLine: number;
}

/** The settings a run is judged on; changing any of them starts it over. */
const settingsKey = (s: QueueSnapshot) =>
  [s.policy, s.capacity, s.traffic, s.consumers, s.slow].join('|');

/** Creates a tracker with nothing recorded. */
export function createQueueTracker(): QueueTracker {
  let sinceReportMs = 0;
  let lastLost = 0;
  let lastLossAtMs = -Infinity;
  let run: RunRecord | null = null;

  function follow(s: QueueSnapshot): RunRecord {
    if (s.lost > lastLost) lastLossAtMs = s.timeMs;
    lastLost = s.lost;

    const settings = settingsKey(s);
    if (run?.settings !== settings) {
      run = { settings, startMs: null, lostBefore: s.lost, longestWaitMs: 0, longestLine: 0 };
    }
    // A backlog left by the settings before shouldn't count against these.
    if (run.startMs === null && s.waiting <= MAX_LINE) {
      run.startMs = s.timeMs;
      run.lostBefore = s.lost;
    }
    if (run.startMs !== null) {
      run.longestWaitMs = Math.max(run.longestWaitMs, longestWaitMs(s.waits, run.startMs));
      run.longestLine = Math.max(run.longestLine, s.waiting);
    }
    return run;
  }

  return {
    observe(snapshot, frameMs) {
      const record = follow(snapshot);
      sinceReportMs += frameMs;
      if (sinceReportMs < REPORT_INTERVAL_MS) return null;
      sinceReportMs = 0;
      const { lastRush, timeMs } = snapshot;
      return {
        metrics: {
          policy: snapshot.policy,
          capacity: snapshot.capacity,
          traffic: snapshot.traffic,
          consumers: snapshot.consumers,
          waiting: snapshot.waiting,
          rushSent: lastRush.sent,
          rushDone: lastRush.done,
          rushLost: lastRush.lost,
          rushSeconds:
            lastRush.startedMs === null
              ? 0
              : ((lastRush.endedMs ?? timeMs) - lastRush.startedMs) / 1000,
          runSeconds: record.startMs === null ? 0 : (timeMs - record.startMs) / 1000,
          runLongestWait: record.longestWaitMs / 1000,
          runLongestLine: record.longestLine,
          runLost: record.startMs === null ? 0 : snapshot.lost - record.lostBefore,
        },
        longestWaitMs: longestWaitMs(snapshot.waits),
        lost: snapshot.lost,
        losing: timeMs - lastLossAtMs < RECENT_LOSS_MS,
        pausedShare: snapshot.pausedShare,
      };
    },
    reset() {
      sinceReportMs = 0;
      lastLost = 0;
      lastLossAtMs = -Infinity;
      run = null;
    },
  };
}
