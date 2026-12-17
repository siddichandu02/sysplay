/**
 * Turns the cache's snapshots into what the lesson page and the readouts
 * need: the challenge metrics (with their clocks for "since the scan",
 * "since the shift" and "since the restart") and the numbers the panel
 * shows. Kept apart from the sandbox component so the timing rules are plain
 * code with tests.
 */
import { CACHE_WINDOW_MS, type CacheSnapshot } from '../../sim/models/cache';
import { TREND_HIT_RATE, type CachingMetrics } from './challenges';

/** How often metrics go out, in real milliseconds. */
export const REPORT_INTERVAL_MS = 250;
/**
 * After a scan stops sending keys, its last misses are still on their way to
 * the database. The scan only counts as over once they have had time to land.
 */
export const SCAN_SETTLE_MS = 3000;
/** Share of a scan's progress bar spent sending keys; the rest is settling. */
const SCAN_SENDING_SHARE = 0.8;
/** A drop this recent (sim time) counts as "dropping now". */
const RECENT_DROP_MS = 2000;

/** One report: the metrics plus what the readouts show. */
export interface CacheReport {
  metrics: CachingMetrics;
  dbPerSecond: number;
  dbCapacity: number;
  dropped: number;
  /** True if anything was dropped in the last couple of seconds. */
  dropping: boolean;
  lostWrites: number;
  /** Entries changed in the cache and not yet saved to the database. */
  unsaved: number;
}

/** Keeps the clocks behind the metrics. Mutated only through its methods. */
export interface CacheTracker {
  /** Notes a snapshot; returns a report when one is due, else null. */
  observe(snapshot: CacheSnapshot, frameMs: number): CacheReport | null;
  /** The learner shifted what's popular at `nowMs`. */
  markShift(nowMs: number): void;
  /** The learner restarted the cache at `nowMs`, with `dropped` requests dropped so far. */
  markRestart(nowMs: number, dropped: number, traffic: number): void;
  reset(): void;
}

interface ScanClock {
  startedMs: number;
  /** When it stopped sending keys, or null while it still is. */
  endedMs: number | null;
  droppedAtStart: number;
  minTraffic: number;
}

interface RestartClock {
  atMs: number;
  droppedAtRestart: number;
  minTraffic: number;
}

/** Creates a tracker with every clock cleared. */
export function createCacheTracker(): CacheTracker {
  let sinceReportMs = 0;
  let lastDropped = 0;
  let lastDropAtMs = -Infinity;
  let wasScanning = false;
  let scan: ScanClock | null = null;
  /** The hit rate hold counts from here: the shift (plus one window) or the last dip. */
  let trendLowAtMs: number | null = null;
  let restart: RestartClock | null = null;

  function follow(snapshot: CacheSnapshot): void {
    const { timeMs, dropped, traffic } = snapshot;
    if (dropped > lastDropped) lastDropAtMs = timeMs;
    lastDropped = dropped;

    if (snapshot.scanning && !wasScanning) {
      scan = { startedMs: timeMs, endedMs: null, droppedAtStart: dropped, minTraffic: traffic };
    }
    if (!snapshot.scanning && wasScanning && scan) scan.endedMs = timeMs;
    wasScanning = snapshot.scanning;
    if (scan && scanPhase(scan, timeMs) !== 'over') {
      scan.minTraffic = Math.min(scan.minTraffic, traffic);
    }

    if (trendLowAtMs !== null && snapshot.hitRate < TREND_HIT_RATE) {
      trendLowAtMs = Math.max(trendLowAtMs, timeMs);
    }
    if (restart) restart.minTraffic = Math.min(restart.minTraffic, traffic);
  }

  function metricsFor(snapshot: CacheSnapshot): CachingMetrics {
    const { timeMs } = snapshot;
    const phase = scan ? scanPhase(scan, timeMs) : 'none';
    return {
      policy: snapshot.policy,
      ttlMs: snapshot.ttlMs,
      coalesce: snapshot.coalesce,
      traffic: snapshot.traffic,
      capacity: snapshot.capacity,
      hitRate: snapshot.hitRate,
      scanPhase: phase,
      scanProgress: scan ? scanProgressAt(scan, snapshot) : 0,
      scanDrops: scan ? snapshot.dropped - scan.droppedAtStart : 0,
      scanMinTraffic: scan?.minTraffic ?? snapshot.traffic,
      shifted: trendLowAtMs !== null,
      trendHoldSeconds: trendLowAtMs === null ? 0 : Math.max(0, timeMs - trendLowAtMs) / 1000,
      restarted: restart !== null,
      secondsSinceRestart: restart ? (timeMs - restart.atMs) / 1000 : 0,
      dropsSinceRestart: restart ? snapshot.dropped - restart.droppedAtRestart : 0,
      restartMinTraffic: restart?.minTraffic ?? snapshot.traffic,
    };
  }

  return {
    observe(snapshot, frameMs) {
      follow(snapshot);
      sinceReportMs += frameMs;
      if (sinceReportMs < REPORT_INTERVAL_MS) return null;
      sinceReportMs = 0;
      return {
        metrics: metricsFor(snapshot),
        dbPerSecond: snapshot.dbPerSecond,
        dbCapacity: snapshot.dbCapacity,
        dropped: snapshot.dropped,
        dropping: snapshot.timeMs - lastDropAtMs < RECENT_DROP_MS,
        lostWrites: snapshot.lostWrites,
        unsaved: snapshot.slots.filter((slot) => slot.dirty).length,
      };
    },
    markShift(nowMs) {
      // The hit rate is measured over a window, so for a while it still
      // shows reads from before the shift. The hold only counts after that.
      trendLowAtMs = nowMs + CACHE_WINDOW_MS;
    },
    markRestart(nowMs, dropped, traffic) {
      restart = { atMs: nowMs, droppedAtRestart: dropped, minTraffic: traffic };
    },
    reset() {
      sinceReportMs = 0;
      lastDropped = 0;
      lastDropAtMs = -Infinity;
      wasScanning = false;
      scan = null;
      trendLowAtMs = null;
      restart = null;
    },
  };
}

function scanPhase(scan: ScanClock, nowMs: number): CachingMetrics['scanPhase'] {
  if (scan.endedMs === null) return 'running';
  return nowMs - scan.endedMs >= SCAN_SETTLE_MS ? 'over' : 'settling';
}

function scanProgressAt(scan: ScanClock, snapshot: CacheSnapshot): number {
  if (scan.endedMs === null) return snapshot.scanProgress * SCAN_SENDING_SHARE;
  const settled = Math.min((snapshot.timeMs - scan.endedMs) / SCAN_SETTLE_MS, 1);
  return SCAN_SENDING_SHARE + (1 - SCAN_SENDING_SHARE) * settled;
}
