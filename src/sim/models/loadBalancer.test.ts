/**
 * Load balancing lesson model: each strategy's share of traffic, how it copes
 * with a slow or crashed server, and the p99 it reaches under load.
 */
import { describe, expect, it } from 'vitest';
import { replay } from '../engine';
import {
  createLoadBalancer,
  DEFAULT_LB_CONFIG,
  loadBalancerModel,
  type LbSnapshot,
  type Strategy,
} from './loadBalancer';

/** Runs a fresh balancer for `ms` and returns its last snapshot. */
function runFor(
  ms: number,
  strategy: Strategy,
  setup?: (lb: ReturnType<typeof createLoadBalancer>) => void,
) {
  const lb = createLoadBalancer({ strategy });
  setup?.(lb);
  lb.sim.runFor(ms);
  return lb.snapshot();
}

const sentBy = (snapshot: LbSnapshot) => snapshot.servers.map((server) => server.sent);

describe('load balancer', () => {
  it('replays exactly from its seed and inputs', () => {
    const lb = createLoadBalancer();
    lb.sim.runFor(2000);
    lb.setStrategy('least-connections');
    lb.setServerSlow(1, true);
    lb.sim.runFor(2000);
    lb.setServerUp(3, false);
    lb.setTraffic(14);
    lb.sim.runFor(3000);
    const copy = replay(
      loadBalancerModel(DEFAULT_LB_CONFIG),
      lb.sim.seed,
      lb.sim.inputs(),
      lb.sim.tick,
    );
    expect(copy.snapshot()).toEqual(lb.snapshot());
  });

  it('round robin gives every server the same share', () => {
    const sent = sentBy(runFor(20_000, 'round-robin'));
    expect(Math.max(...sent) - Math.min(...sent)).toBeLessThanOrEqual(1);
  });

  it('weighted gives the big server three times a small one', () => {
    const [small = 0, , , big = 0] = sentBy(runFor(20_000, 'weighted'));
    expect(big / small).toBeCloseTo(3, 1);
  });

  it('least connections steers around a slow server', () => {
    const sent = sentBy(runFor(20_000, 'least-connections', (lb) => lb.setServerSlow(1, true)));
    expect(sent[1]).toBeLessThan((sent[0] ?? 0) * 0.6);
  });

  it('weights ignore a slowdown, which is why weighted suffers', () => {
    const snapshot = runFor(1000, 'weighted', (lb) => lb.setServerSlow(3, true));
    expect(snapshot.servers[3]).toMatchObject({ slow: true, weight: 3 });
    expect(snapshot.servers[3]?.speed).toBeLessThan(1);
  });

  it('sends nothing to a server that is down', () => {
    for (const strategy of ['round-robin', 'least-connections', 'weighted'] as const) {
      const lb = createLoadBalancer({ strategy });
      lb.setServerUp(2, false);
      lb.sim.runFor(10_000);
      expect(lb.snapshot().servers[2]?.sent).toBe(0);
    }
  });

  it('drops a crashed server queue', () => {
    const lb = createLoadBalancer({ traffic: 16 });
    lb.sim.runFor(6000);
    const before = lb.snapshot();
    const waiting = before.servers[0]?.queued ?? 0;
    expect(waiting).toBeGreaterThan(0);
    lb.setServerUp(0, false);
    expect(lb.snapshot().dropped).toBe(before.dropped + waiting);
  });

  it('reports latency percentiles once requests finish', () => {
    const lb = createLoadBalancer();
    expect(lb.snapshot().p99Ms).toBe(0);
    lb.sim.runFor(8000);
    const { p50Ms, p99Ms } = lb.snapshot();
    expect(p50Ms).toBeGreaterThan(0);
    expect(p99Ms).toBeGreaterThanOrEqual(p50Ms);
  });

  it('keeps p99 lower with a smarter strategy under heavy traffic', () => {
    const busy = (strategy: Strategy) => runFor(30_000, strategy, (lb) => lb.setTraffic(13)).p99Ms;
    expect(busy('weighted')).toBeLessThan(busy('round-robin'));
    expect(busy('least-connections')).toBeLessThan(busy('round-robin'));
  });

  it('switching strategy takes effect', () => {
    const lb = createLoadBalancer();
    lb.setStrategy('weighted');
    expect(lb.snapshot().strategy).toBe('weighted');
  });
});
