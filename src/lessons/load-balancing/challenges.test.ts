/**
 * Load balancing challenges: how beating round robin, losing a server and the
 * noisy neighbour are judged, step by step.
 */
import { describe, expect, it } from 'vitest';
import {
  beatRoundRobin,
  loseAServer,
  noisyNeighbour,
  P99_TARGET_MS,
  type LoadBalancingMetrics,
} from './challenges';

const healthy: LoadBalancingMetrics = {
  strategy: 'round-robin',
  traffic: 12,
  serversUp: 4,
  serverCount: 4,
  bigUp: true,
  slowCount: 0,
  p99Ms: 900,
  steadySeconds: 0,
  calmSeconds: 0,
};

describe('beat round robin', () => {
  it('needs a healthy cluster and enough traffic', () => {
    expect(beatRoundRobin.check({ ...healthy, slowCount: 1, steadySeconds: 30 }).done).toBe(false);
    expect(beatRoundRobin.check({ ...healthy, traffic: 8, steadySeconds: 30 }).done).toBe(false);
  });

  it('fills over ten steady seconds', () => {
    expect(beatRoundRobin.check({ ...healthy, steadySeconds: 5.5 }).progress).toBeCloseTo(0.5);
    expect(beatRoundRobin.check({ ...healthy, steadySeconds: 10 }).done).toBe(true);
  });

  it('says so when p99 is over the target', () => {
    const status = beatRoundRobin.check({ ...healthy, p99Ms: P99_TARGET_MS + 1 });
    expect(status.note).toMatch(/over/);
  });
});

describe('lose a server', () => {
  const onThree = { ...healthy, serversUp: 3, traffic: 9 };

  it('wants exactly one small server down', () => {
    expect(loseAServer.check({ ...healthy, steadySeconds: 30 }).done).toBe(false);
    const bigDown = loseAServer.check({ ...onThree, bigUp: false, steadySeconds: 30 });
    expect(bigDown.done).toBe(false);
    expect(bigDown.note).toMatch(/big server/);
  });

  it('finishes after ten steady seconds', () => {
    expect(loseAServer.check({ ...onThree, steadySeconds: 10.1 }).done).toBe(true);
  });
});

describe('noisy neighbour', () => {
  const slowed = { ...healthy, slowCount: 1, traffic: 10 };

  it('needs one slow server and everyone up', () => {
    expect(noisyNeighbour.check({ ...healthy, calmSeconds: 30 }).done).toBe(false);
    expect(noisyNeighbour.check({ ...slowed, serversUp: 3, calmSeconds: 30 }).done).toBe(false);
  });

  it('counts drop-free seconds and ignores p99', () => {
    expect(noisyNeighbour.check({ ...slowed, calmSeconds: 9, p99Ms: 9000 }).done).toBe(false);
    expect(noisyNeighbour.check({ ...slowed, calmSeconds: 15, p99Ms: 9000 }).done).toBe(true);
  });
});
