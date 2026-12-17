/**
 * Turns the cache's snapshots into what the lesson page and the readouts
 * need: the challenge metrics (what the latest scan did to the cache, which
 * old favourites survive a popularity shift, what a restart cost the
 * database) and the numbers the panel shows. Kept apart from the sandbox
 * component so the rules are plain code with tests.
 */
import { SCAN_KEY_BASE, type CacheSnapshot } from '../../sim/models/cache';
import type { CachingMetrics } from './challenges';

/** How often metrics go out, in real milliseconds. */
export const REPORT_INTERVAL_MS = 250;
/**
 * After a scan stops sending keys, its last misses are still on their way
 * back from the database and can still take slots. The scan only counts as
 * over once they have had time to land.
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

/** Keeps the clocks and records behind the metrics. Mutated only through its methods. */
export interface CacheTracker {
  /** Notes a snapshot; returns a report when one is due, else null. */
  observe(snapshot: CacheSnapshot, frameMs: number): CacheReport | null;
  /** Call just before shifting what's popular, with the snapshot from then. */
  markShift(before: CacheSnapshot): void;
  /** Call just before restarting the cache, with the snapshot from then. */
  markRestart(before: CacheSnapshot): void;
  reset(): void;
}

interface ScanRecord {
  /** When it stopped sending keys, or null while it still is. */
  endedMs: number | null;
  capacity: number;
  sameSize: boolean;
  peakSlots: number;
}

interface RestartRecord {
  atMs: number;
  hitRate: number;
  dropped: number;
  duplicates: number;
  minTraffic: number;
}

const scanSlotsIn = (snapshot: CacheSnapshot) =>
  snapshot.slots.filter((slot) => slot.key !== null && slot.key >= SCAN_KEY_BASE).length;

/** Creates a tracker with nothing recorded. */
export function createCacheTracker(): CacheTracker {
  let sinceReportMs = 0;
  let lastDropped = 0;
  let lastDropAtMs = -Infinity;
  let wasScanning = false;
  let scan: ScanRecord | null = null;
  /** Popular keys cached at the last shift, or null before any shift. */
  let favourites: ReadonlySet<number> | null = null;
  let restart: RestartRecord | null = null;

  function follow(snapshot: CacheSnapshot): void {
    const { timeMs, dropped } = snapshot;
    if (dropped > lastDropped) lastDropAtMs = timeMs;
    lastDropped = dropped;

    if (snapshot.scanning && !wasScanning) {
      scan = { endedMs: null, capacity: snapshot.capacity, sameSize: true, peakSlots: 0 };
    }
    if (!snapshot.scanning && wasScanning && scan) scan.endedMs = timeMs;
    wasScanning = snapshot.scanning;
    if (scan && scanPhase(scan, timeMs) !== 'over') {
      scan.peakSlots = Math.max(scan.peakSlots, scanSlotsIn(snapshot));
      if (snapshot.capacity !== scan.capacity) scan.sameSize = false;
    }

    if (restart) restart.minTraffic = Math.min(restart.minTraffic, snapshot.traffic);
  }

  function metricsFor(snapshot: CacheSnapshot): CachingMetrics {
    const { timeMs } = snapshot;
    const cached = new Set(snapshot.slots.map((slot) => slot.key));
    const left = favourites ? [...favourites].filter((key) => cached.has(key)).length : 0;
    return {
      policy: snapshot.policy,
      ttlMs: snapshot.ttlMs,
      coalesce: snapshot.coalesce,
      traffic: snapshot.traffic,
      capacity: snapshot.capacity,
      hitRate: snapshot.hitRate,
      scanPhase: scan ? scanPhase(scan, timeMs) : 'none',
      scanProgress: scan ? scanProgressAt(scan, snapshot) : 0,
      scanSlots: scanSlotsIn(snapshot),
      scanPeakSlots: scan?.peakSlots ?? 0,
      scanSameSize: scan?.sameSize ?? true,
      scanCapacity: scan?.capacity ?? snapshot.capacity,
      shifted: favourites !== null,
      favouritesAtShift: favourites?.size ?? 0,
      favouritesLeft: left,
      restarted: restart !== null,
      restartHitRate: restart?.hitRate ?? 0,
      secondsSinceRestart: restart ? (timeMs - restart.atMs) / 1000 : 0,
      dropsSinceRestart: restart ? snapshot.dropped - restart.dropped : 0,
      duplicatesSinceRestart: restart ? snapshot.duplicateFetches - restart.duplicates : 0,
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
    markShift(before) {
      // "Popular" means among as many top keys as the cache has slots.
      const popular = before.slots.filter((slot) => slot.rank >= 0 && slot.rank < before.capacity);
      favourites = new Set(popular.map((slot) => slot.key as number));
    },
    markRestart(before) {
      restart = {
        atMs: before.timeMs,
        hitRate: before.hitRate,
        dropped: before.dropped,
        duplicates: before.duplicateFetches,
        minTraffic: before.traffic,
      };
    },
    reset() {
      sinceReportMs = 0;
      lastDropped = 0;
      lastDropAtMs = -Infinity;
      wasScanning = false;
      scan = null;
      favourites = null;
      restart = null;
    },
  };
}

function scanPhase(scan: ScanRecord, nowMs: number): CachingMetrics['scanPhase'] {
  if (scan.endedMs === null) return 'running';
  return nowMs - scan.endedMs >= SCAN_SETTLE_MS ? 'over' : 'settling';
}

function scanProgressAt(scan: ScanRecord, snapshot: CacheSnapshot): number {
  if (scan.endedMs === null) return snapshot.scanProgress * SCAN_SENDING_SHARE;
  const settled = Math.min((snapshot.timeMs - scan.endedMs) / SCAN_SETTLE_MS, 1);
  return SCAN_SENDING_SHARE + (1 - SCAN_SENDING_SHARE) * settled;
}
