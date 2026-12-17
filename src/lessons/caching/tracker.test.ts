import { describe, expect, it } from 'vitest';
import { CACHE_WINDOW_MS, type CacheSnapshot } from '../../sim/models/cache';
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
    p99Ms: 0,
    ...changes,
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

  it('follows a scan from start to over, counting its drops', () => {
    const tracker = createCacheTracker();
    expect(report(tracker, snapshot(0)).metrics.scanPhase).toBe('none');
    const start = report(tracker, snapshot(100, { scanning: true, scanProgress: 0.5, dropped: 2 }));
    expect(start.metrics.scanPhase).toBe('running');
    expect(start.metrics.scanDrops).toBe(0);
    const ended = report(tracker, snapshot(2000, { dropped: 3 }));
    expect(ended.metrics.scanPhase).toBe('settling');
    expect(ended.metrics.scanDrops).toBe(1);
    const over = report(tracker, snapshot(2000 + SCAN_SETTLE_MS, { dropped: 3 }));
    expect(over.metrics.scanPhase).toBe('over');
    expect(over.metrics.scanProgress).toBe(1);
  });

  it('only counts the trend hold once the hit rate window has moved past the shift', () => {
    const tracker = createCacheTracker();
    tracker.markShift(1000);
    expect(report(tracker, snapshot(3000)).metrics.trendHoldSeconds).toBe(0);
    const later = report(tracker, snapshot(1000 + CACHE_WINDOW_MS + 2000));
    expect(later.metrics.trendHoldSeconds).toBe(2);
    report(tracker, snapshot(8000, { hitRate: 0.5 }));
    expect(report(tracker, snapshot(9000)).metrics.trendHoldSeconds).toBe(1);
  });

  it('counts drops and the lowest traffic since a restart', () => {
    const tracker = createCacheTracker();
    report(tracker, snapshot(0, { dropped: 4, traffic: 20 }));
    tracker.markRestart(0, 4, 20);
    report(tracker, snapshot(1000, { dropped: 4, traffic: 14 }));
    const next = report(tracker, snapshot(2000, { dropped: 6, traffic: 20 }));
    expect(next.metrics.dropsSinceRestart).toBe(2);
    expect(next.metrics.restartMinTraffic).toBe(14);
    expect(next.dropping).toBe(true);
  });

  it('forgets everything on reset', () => {
    const tracker = createCacheTracker();
    tracker.markShift(0);
    tracker.markRestart(0, 0, 20);
    tracker.reset();
    const fresh = report(tracker, snapshot(0));
    expect(fresh.metrics.shifted).toBe(false);
    expect(fresh.metrics.restarted).toBe(false);
  });
});
