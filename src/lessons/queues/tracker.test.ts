/**
 * The queue tracker judges a run only from the last settings change, waits for
 * old backlogs to drain and remembers recent losses.
 */
import { describe, expect, it } from 'vitest';
import { createWorkQueue, type QueueSnapshot } from '../../sim/models/workQueue';
import { createQueueTracker, REPORT_INTERVAL_MS } from './tracker';

const START = createWorkQueue().snapshot();

const snapshot = (timeMs: number, changes: Partial<QueueSnapshot> = {}): QueueSnapshot => ({
  ...START,
  timeMs,
  ...changes,
});

/** Observes one snapshot as a full report interval, so a report always comes back. */
function report(tracker: ReturnType<typeof createQueueTracker>, shot: QueueSnapshot) {
  const next = tracker.observe(shot, REPORT_INTERVAL_MS);
  if (!next) throw new Error('expected a report');
  return next;
}

describe('queue tracker', () => {
  it('reports only every interval', () => {
    const tracker = createQueueTracker();
    expect(tracker.observe(snapshot(0), REPORT_INTERVAL_MS / 2)).toBeNull();
    expect(tracker.observe(snapshot(50), REPORT_INTERVAL_MS / 2)).not.toBeNull();
  });

  it('judges a run only on what happened since the settings changed', () => {
    const tracker = createQueueTracker();
    report(tracker, snapshot(1000, { waiting: 18, lost: 4 }));
    const old = { joinedMs: 1500, waitMs: 4000 };
    const fresh = { joinedMs: 5200, waitMs: 800 };
    report(tracker, snapshot(5000, { policy: 'drop', waiting: 12, lost: 4 }));
    const { metrics } = report(
      tracker,
      snapshot(7000, { policy: 'drop', waiting: 9, lost: 5, waits: [old, fresh] }),
    );
    expect(metrics).toMatchObject({
      runSeconds: 2,
      runLost: 1,
      runLongestWait: 0.8,
      runLongestLine: 12,
    });
  });

  it('holds the clock until an old backlog has drained', () => {
    const tracker = createQueueTracker();
    const backlog = report(tracker, snapshot(1000, { waiting: 45, lost: 2 }));
    expect(backlog.metrics).toMatchObject({ runSeconds: 0, runLost: 0, runLongestLine: 0 });
    report(tracker, snapshot(5000, { waiting: 20, lost: 2 }));
    expect(report(tracker, snapshot(8000, { waiting: 14, lost: 2 })).metrics).toMatchObject({
      runSeconds: 3,
      runLongestLine: 20,
    });
  });

  it('stops the rush clock when the rush is over', () => {
    const tracker = createQueueTracker();
    const lastRush = { sent: 30, done: 30, lost: 0, startedMs: 1000, endedMs: 4200 };
    expect(report(tracker, snapshot(9000, { lastRush })).metrics.rushSeconds).toBeCloseTo(3.2);
    const running = { ...lastRush, done: 12, endedMs: null };
    expect(report(tracker, snapshot(3000, { lastRush: running })).metrics.rushSeconds).toBe(2);
  });

  it('notices recent losses and forgets them after a while', () => {
    const tracker = createQueueTracker();
    expect(report(tracker, snapshot(1000, { lost: 1 })).losing).toBe(true);
    expect(report(tracker, snapshot(4000, { lost: 1 })).losing).toBe(false);
    tracker.reset();
    expect(report(tracker, snapshot(0)).losing).toBe(false);
  });
});
