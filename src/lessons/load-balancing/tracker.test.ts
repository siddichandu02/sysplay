/**
 * The balancer tracker: traffic shares, steady clocks that restart on a
 * change, and which servers are down or slow.
 */
import { describe, expect, it } from 'vitest';
import { createLoadBalancer } from '../../sim/models/loadBalancer';
import { P99_TARGET_MS } from './challenges';
import { createBalancerTracker, REPORT_INTERVAL_MS, type BalancerReport } from './tracker';

/** Runs the sim and tracker together for `ms`, like the render loop does, and returns the last report. */
function drive(
  lb: ReturnType<typeof createLoadBalancer>,
  tracker: ReturnType<typeof createBalancerTracker>,
  ms: number,
): BalancerReport | null {
  let last: BalancerReport | null = null;
  for (let elapsed = 0; elapsed < ms; elapsed += lb.sim.tickMs) {
    lb.tick();
    last = tracker.observe(lb.snapshot(), lb.sim.tickMs) ?? last;
  }
  return last;
}

describe('balancer tracker', () => {
  it('reports at most every interval', () => {
    const lb = createLoadBalancer();
    const tracker = createBalancerTracker();
    lb.tick();
    expect(tracker.observe(lb.snapshot(), REPORT_INTERVAL_MS / 2)).toBeNull();
    expect(tracker.observe(lb.snapshot(), REPORT_INTERVAL_MS / 2)).not.toBeNull();
  });

  it('shows weighted traffic as shares', () => {
    const lb = createLoadBalancer({ strategy: 'weighted' });
    const report = drive(lb, createBalancerTracker(), 10_000);
    const shares = report?.shares ?? [];
    expect(shares.reduce((sum, share) => sum + share, 0)).toBeCloseTo(1);
    expect(shares[3]).toBeGreaterThan(0.4);
  });

  it('restarts both clocks on a change', () => {
    const lb = createLoadBalancer({ strategy: 'weighted' });
    const tracker = createBalancerTracker();
    const before = drive(lb, tracker, 6000);
    expect(before?.metrics.calmSeconds).toBeGreaterThan(5);
    tracker.markChange(lb.snapshot().timeMs);
    const after = drive(lb, tracker, 1000);
    expect(after?.metrics.calmSeconds).toBeLessThan(1.5);
    expect(after?.metrics.steadySeconds).toBeLessThan(1.5);
  });

  it('holds the steady clock at zero while p99 is over target', () => {
    const lb = createLoadBalancer({ traffic: 15 });
    const report = drive(lb, createBalancerTracker(), 20_000);
    expect(report?.metrics.p99Ms).toBeGreaterThan(P99_TARGET_MS);
    expect(report?.metrics.steadySeconds).toBe(0);
  });

  it('notices the big server going down and servers slowing', () => {
    const lb = createLoadBalancer();
    lb.setServerUp(3, false);
    lb.setServerSlow(0, true);
    const report = drive(lb, createBalancerTracker(), 500);
    expect(report?.metrics).toMatchObject({ bigUp: false, serversUp: 3, slowCount: 1 });
  });
});
