/**
 * First system lesson model: a balancer with three servers that spreads
 * traffic, loses a dead server's queue, and drops once too few are left.
 */
import { describe, expect, it } from 'vitest';
import { replay } from '../engine';
import {
  createMiniCluster,
  DEFAULT_MINI_CONFIG,
  miniClusterModel,
  MINI_TICK_MS,
  type MiniCluster,
} from './miniCluster';

/** Runs the cluster for a stretch of simulated time. */
function run(cluster: MiniCluster, seconds: number): void {
  const ticks = Math.round((seconds * 1000) / MINI_TICK_MS);
  for (let i = 0; i < ticks; i += 1) cluster.tick();
}

describe('createMiniCluster', () => {
  it('replays identically for the same seed and inputs', () => {
    const a = createMiniCluster({ seed: 11 });
    const b = createMiniCluster({ seed: 11 });
    for (const cluster of [a, b]) {
      run(cluster, 5);
      cluster.setServerUp(1, false);
      run(cluster, 5);
    }
    expect(a.snapshot()).toEqual(b.snapshot());
  });

  it('serves the default traffic with three servers without dropping', () => {
    const cluster = createMiniCluster();
    run(cluster, 30);
    const snapshot = cluster.snapshot();
    expect(snapshot.served).toBeGreaterThan(100);
    expect(snapshot.dropped).toBe(0);
  });

  it('spreads requests over every server that is up', () => {
    const cluster = createMiniCluster({ capacityPerSecond: 0.01 });
    run(cluster, 4);
    const queued = cluster.snapshot().servers.map((server) => server.queued);
    expect(Math.max(...queued) - Math.min(...queued)).toBeLessThanOrEqual(1);
  });

  it('stops sending to a dead server and loses its queue', () => {
    const cluster = createMiniCluster({ capacityPerSecond: 0.01 });
    run(cluster, 3);
    const before = cluster.snapshot();
    cluster.setServerUp(0, false);
    const after = cluster.snapshot();
    expect(after.servers[0]).toMatchObject({ up: false, queued: 0, load: 0 });
    expect(after.dropped).toBe(before.dropped + (before.servers[0]?.queued ?? 0));

    run(cluster, 3);
    expect(cluster.snapshot().servers[0]?.queued).toBe(0);
  });

  it('falls behind and drops when only one server is left', () => {
    const cluster = createMiniCluster();
    cluster.setServerUp(0, false);
    cluster.setServerUp(1, false);
    run(cluster, 20);
    const snapshot = cluster.snapshot();
    expect(snapshot.dropped).toBeGreaterThan(0);
    // One server can finish at most 3.2 requests a second.
    expect(snapshot.served).toBeLessThanOrEqual(Math.ceil(3.2 * 20));
  });

  it('drops everything at the balancer when all servers are down', () => {
    const cluster = createMiniCluster();
    for (let i = 0; i < 3; i += 1) cluster.setServerUp(i, false);
    run(cluster, 5);
    const snapshot = cluster.snapshot();
    expect(snapshot.served).toBe(0);
    expect(snapshot.dropped).toBeGreaterThan(10);
  });

  it('sends nothing at zero traffic', () => {
    const cluster = createMiniCluster({ traffic: 0 });
    run(cluster, 5);
    expect(cluster.snapshot().packets).toHaveLength(0);
  });

  it('keeps snapshots unchanged as the sim moves on', () => {
    const cluster = createMiniCluster();
    run(cluster, 2);
    const snapshot = cluster.snapshot();
    const copy = structuredClone(snapshot);
    run(cluster, 2);
    expect(snapshot).toEqual(copy);
  });

  it('replays a visitor session from its input log', () => {
    const live = createMiniCluster();
    run(live, 3);
    live.setTraffic(11);
    run(live, 2);
    live.setServerUp(2, false);
    run(live, 4);
    live.setServerUp(2, true);
    live.setTraffic(3);
    run(live, 3);

    const { sim } = live;
    const copy = replay(miniClusterModel(DEFAULT_MINI_CONFIG), sim.seed, sim.inputs(), sim.tick);
    expect(copy.snapshot()).toEqual(live.snapshot());
  });

  it('starts fresh after a reset', () => {
    const cluster = createMiniCluster();
    const fresh = cluster.snapshot();
    cluster.setServerUp(0, false);
    run(cluster, 4);
    cluster.sim.reset();
    expect(cluster.snapshot()).toEqual(fresh);
  });
});
