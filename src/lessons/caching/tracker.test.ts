/**
 * The caching tracker: what it remembers about scans, shifts and restarts for
 * the challenges, and how often it reports.
 */
import { describe, expect, it } from 'vitest';
import { SCAN_KEY_BASE, type CacheSlot, type CacheSnapshot } from '../../sim/models/cache';
import { createCacheTracker, REPORT_INTERVAL_MS, SCAN_SETTLE_MS } from './tracker';

function snapshot(timeMs: number, changes: Partial<CacheSnapshot> = {}): CacheSnapshot {
  return {
    timeMs,
    policy: 'lru',
    writeMode: 'write-through',
    coalesce: false,
    ttlMs: 0,
    traffic: 12,
    capacity: 8,
    slots: [],
    packets: [],
    hitRate: 0.8,
    dbPerSecond: 3,
    dbCapacity: 8,
    dbLoad: 0.1,
    scanning: false,
    scanProgress: 0,
    served: 0,
    dropped: 0,
    lostWrites: 0,
    duplicateFetches: 0,
    p99Ms: 0,
    ...changes,
  };
}

/** A cached key at popularity `rank` (-1 for a scan key). */
function slot(key: number, rank = key): CacheSlot {
  return {
    key,
    rank,
    uses: 1,
    freshness: 1,
    dirty: false,
    lastHitMs: -Infinity,
    lastUsedMs: 0,
    nextOut: false,
  };
}

/** Observes one snapshot as a full report interval, so a report always comes back. */
function report(tracker: ReturnType<typeof createCacheTracker>, shot: CacheSnapshot) {
  const next = tracker.observe(shot, REPORT_INTERVAL_MS);
  if (!next) throw new Error('expected a report');
  return next;
}

describe('cache tracker', () => {
  it('reports only every interval', () => {
    const tracker = createCacheTracker();
    expect(tracker.observe(snapshot(0), REPORT_INTERVAL_MS / 2)).toBeNull();
    expect(tracker.observe(snapshot(50), REPORT_INTERVAL_MS / 2)).not.toBeNull();
  });

  it('follows a scan from start to over, keeping the most slots it took', () => {
    const tracker = createCacheTracker();
    expect(report(tracker, snapshot(0)).metrics.scanPhase).toBe('none');
    const scanKeys = [slot(SCAN_KEY_BASE, -1), slot(SCAN_KEY_BASE + 1, -1)];
    const start = report(
      tracker,
      snapshot(100, { scanning: true, scanProgress: 0.5, slots: scanKeys }),
    );
    expect(start.metrics.scanPhase).toBe('running');
    expect(start.metrics.scanPeakSlots).toBe(2);
    const ended = report(tracker, snapshot(2000, { slots: [slot(1)] }));
    expect(ended.metrics.scanPhase).toBe('settling');
    expect(ended.metrics.scanSlots).toBe(0);
    expect(ended.metrics.scanPeakSlots).toBe(2);
    const over = report(tracker, snapshot(2000 + SCAN_SETTLE_MS));
    expect(over.metrics.scanPhase).toBe('over');
    expect(over.metrics.scanProgress).toBe(1);
  });

  it('notices the cache being resized during a scan', () => {
    const tracker = createCacheTracker();
    report(tracker, snapshot(0, { scanning: true }));
    const resized = report(tracker, snapshot(500, { scanning: true, capacity: 4 }));
    expect(resized.metrics.scanSameSize).toBe(false);
    expect(resized.metrics.scanCapacity).toBe(8);
  });

  it('remembers the popular keys cached at a shift and counts those still there', () => {
    const tracker = createCacheTracker();
    tracker.markShift(snapshot(0, { slots: [slot(0), slot(1), slot(2), slot(20)] }));
    const later = report(tracker, snapshot(1000, { slots: [slot(0, 12), slot(14, 2)] }));
    expect(later.metrics.shifted).toBe(true);
    expect(later.metrics.favouritesAtShift).toBe(3);
    expect(later.metrics.favouritesLeft).toBe(1);
  });

  it('counts drops, duplicate fetches and the lowest traffic since a restart', () => {
    const tracker = createCacheTracker();
    tracker.markRestart(
      snapshot(0, { dropped: 4, duplicateFetches: 10, traffic: 20, hitRate: 0.9 }),
    );
    report(tracker, snapshot(1000, { dropped: 4, traffic: 14 }));
    const next = report(tracker, snapshot(2000, { dropped: 6, duplicateFetches: 13, traffic: 20 }));
    expect(next.metrics.dropsSinceRestart).toBe(2);
    expect(next.metrics.duplicatesSinceRestart).toBe(3);
    expect(next.metrics.restartMinTraffic).toBe(14);
    expect(next.metrics.restartHitRate).toBe(0.9);
    expect(next.metrics.secondsSinceRestart).toBe(2);
    expect(next.dropping).toBe(true);
  });

  it('forgets everything on reset', () => {
    const tracker = createCacheTracker();
    tracker.markShift(snapshot(0));
    tracker.markRestart(snapshot(0));
    tracker.reset();
    const fresh = report(tracker, snapshot(0));
    expect(fresh.metrics.shifted).toBe(false);
    expect(fresh.metrics.restarted).toBe(false);
  });
});
