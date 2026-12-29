/**
 * First system challenges: how finding the breaking point and surviving on two
 * servers are judged, step by step.
 */
import { describe, expect, it } from 'vitest';
import { breakingPoint, surviveOnTwo, type FirstSystemMetrics } from './challenges';

const healthy: FirstSystemMetrics = {
  traffic: 6,
  serversUp: 3,
  serverCount: 3,
  recentDrops: 0,
  calmSeconds: 0,
};

describe('find the breaking point', () => {
  it('grows with traffic but never finishes without a drop', () => {
    const low = breakingPoint.check(healthy);
    const high = breakingPoint.check({ ...healthy, traffic: 14 });
    expect(low.progress).toBeLessThan(high.progress);
    expect(high.progress).toBeLessThan(1);
    expect(high.done).toBe(false);
  });

  it('finishes on a drop with every server up', () => {
    expect(breakingPoint.check({ ...healthy, traffic: 9, recentDrops: 2 }).done).toBe(true);
  });

  it('does not count drops caused by a dead server', () => {
    const status = breakingPoint.check({ ...healthy, serversUp: 2, recentDrops: 3 });
    expect(status.done).toBe(false);
    expect(status.progress).toBe(0);
  });
});

describe('survive on two', () => {
  const onTwo = { ...healthy, serversUp: 2 };

  it('needs exactly one server down', () => {
    expect(surviveOnTwo.check({ ...healthy, calmSeconds: 30 }).done).toBe(false);
    expect(surviveOnTwo.check({ ...healthy, serversUp: 1, calmSeconds: 30 }).done).toBe(false);
  });

  it('needs real traffic', () => {
    expect(surviveOnTwo.check({ ...onTwo, traffic: 2, calmSeconds: 30 }).done).toBe(false);
  });

  it('counts calm seconds in whole steps and finishes at ten', () => {
    expect(surviveOnTwo.check({ ...onTwo, calmSeconds: 4.7 }).progress).toBeCloseTo(0.4);
    const done = surviveOnTwo.check({ ...onTwo, calmSeconds: 10.2 });
    expect(done).toMatchObject({ progress: 1, done: true });
  });
});
