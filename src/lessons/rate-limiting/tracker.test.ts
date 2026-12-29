/**
 * The limiter tracker: busiest second of an edge burst, clocks that restart on
 * a setting change, and recent drops.
 */
import { describe, expect, it } from 'vitest';
import type { Decision, LimiterSnapshot } from '../../sim/models/rateLimiter';
import { createLimiterTracker, EDGE_WATCH_MS, REPORT_INTERVAL_MS } from './tracker';

function snapshot(timeMs: number, changes: Partial<LimiterSnapshot> = {}): LimiterSnapshot {
  return {
    timeMs,
    algorithm: 'fixed-window',
    limit: 10,
    burst: 10,
    traffic: 4,
    spiky: false,
    tokens: 10,
    held: 0,
    windowCount: 0,
    windowProgress: 0,
    slidingTimes: [],
    packets: [],
    decisions: [],
    lastBurst: { startedMs: null, sent: 0, allowed: 0, rejected: 0, maxWaitMs: 0, pending: 0 },
    offered: 0,
    allowed: 0,
    rejected: 0,
    serverDrops: 0,
    served: 0,
    serverLoad: 0,
    serverCapacity: 13,
    p99Ms: 0,
    ...changes,
  };
}

const allowedAt = (...times: number[]): Decision[] =>
  times.map((atMs) => ({ atMs, allowed: true }));

/** Observes one snapshot as a full report interval, so a report always comes back. */
function report(tracker: ReturnType<typeof createLimiterTracker>, shot: LimiterSnapshot) {
  const next = tracker.observe(shot, REPORT_INTERVAL_MS);
  if (!next) throw new Error('expected a report');
  return next;
}

describe('limiter tracker', () => {
  it('reports only every interval', () => {
    const tracker = createLimiterTracker();
    expect(tracker.observe(snapshot(0), REPORT_INTERVAL_MS / 2)).toBeNull();
    expect(tracker.observe(snapshot(50), REPORT_INTERVAL_MS / 2)).not.toBeNull();
  });

  it('keeps the busiest second of an edge burst, counting only what came after it', () => {
    const tracker = createLimiterTracker();
    tracker.markEdge(snapshot(1000));
    const busy = allowedAt(500, 600, 700, ...Array.from({ length: 12 }, (_, i) => 1800 + i * 30));
    report(tracker, snapshot(2200, { decisions: busy }));
    const later = report(tracker, snapshot(3000, { decisions: allowedAt(2900) }));
    expect(later.metrics).toMatchObject({ edgePhase: 'running', edgePeak: 12, edgeLimit: 10 });
    const over = report(tracker, snapshot(1000 + EDGE_WATCH_MS + 50));
    expect(over.metrics.edgePhase).toBe('over');
    expect(over.metrics.edgeProgress).toBe(1);
  });

  it('forgets the edge limit if the limit or algorithm changes during the burst', () => {
    const tracker = createLimiterTracker();
    tracker.markEdge(snapshot(0));
    report(tracker, snapshot(500, { algorithm: 'sliding-window' }));
    expect(report(tracker, snapshot(600)).metrics.edgeLimit).toBeNull();
  });

  it('starts the spiky clock over when a setting changes', () => {
    const tracker = createLimiterTracker();
    report(tracker, snapshot(1000, { spiky: true, offered: 10, serverDrops: 2 }));
    const run = report(tracker, snapshot(5000, { spiky: true, offered: 50, serverDrops: 3 }));
    expect(run.metrics).toMatchObject({ spikySeconds: 4, spikyOffered: 40, spikyServerDrops: 1 });
    const changed = report(
      tracker,
      snapshot(6000, { spiky: true, algorithm: 'leaky-bucket', serverDrops: 3 }),
    );
    expect(changed.metrics).toMatchObject({ spikySeconds: 0, spikyServerDrops: 0 });
    expect(report(tracker, snapshot(7000)).metrics.spikySeconds).toBe(0);
  });

  it('notices recent server drops and the share turned away', () => {
    const tracker = createLimiterTracker();
    const decisions = [...allowedAt(100, 200, 300), { atMs: 400, allowed: false }];
    const next = report(tracker, snapshot(1000, { serverDrops: 1, decisions }));
    expect(next.dropping).toBe(true);
    expect(next.rejectedShare).toBeCloseTo(0.25);
    expect(next.busiest).toBe(3);
    expect(report(tracker, snapshot(4000, { serverDrops: 1 })).dropping).toBe(false);
  });
});
