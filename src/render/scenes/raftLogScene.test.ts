/**
 * Raft log scene: rows for servers that are cut off, the zoom while a cut off
 * leader collects writes, and the status line.
 */
import { describe, expect, it } from 'vitest';
import { createLogCluster, type LogCluster, type LogSnapshot } from '../../sim/models/raftLog';
import {
  createLogVisuals,
  LOG_SCENE_HEIGHT,
  logPitchFor,
  logRowsOf,
  logRowYs,
  logStatus,
  updateLogVisuals,
} from './raftLogScene';

function until(cluster: LogCluster, when: (snapshot: LogSnapshot) => boolean): void {
  for (let i = 0; i < 4000; i += 1) {
    if (when(cluster.snapshot())) return;
    cluster.tick();
  }
  throw new Error('It never happened');
}

describe('raft log rows', () => {
  it('move whoever is cut off to the bottom, with a gap above', () => {
    const cluster = createLogCluster();
    expect(logRowsOf(cluster.snapshot().servers)).toEqual([0, 1, 2, 3, 4]);
    cluster.cutOffLeader();
    const { servers } = cluster.snapshot();
    expect(logRowsOf(servers)).toEqual([3, 0, 1, 2, 4]);
    const ys = logRowYs(servers).sort((a, b) => a - b);
    const gaps = ys.slice(1).map((y, i) => y - (ys[i] as number));
    expect(Math.max(...gaps)).toBe(gaps[2]);
    expect(ys[0]).toBeGreaterThan(62);
    expect(ys[4]).toBeLessThan(LOG_SCENE_HEIGHT - 45);
  });

  it('zoom out while a cut off leader collects writes, and back in afterwards', () => {
    const cluster = createLogCluster();
    cluster.sim.runFor(5000);
    const before = logPitchFor(cluster.snapshot());
    cluster.cutOffLeader();
    cluster.sim.runFor(25_000);
    expect(logPitchFor(cluster.snapshot())).toBeLessThan(before * 0.7);
    cluster.reconnect();
    until(cluster, ({ inStep }) => inStep);
    cluster.sim.runFor(3000);
    expect(logPitchFor(cluster.snapshot())).toBe(before);
  });
});

describe('raft log status', () => {
  it('is quiet while all is well and names what is wrong', () => {
    const cluster = createLogCluster();
    const says = () => logStatus(cluster.snapshot())?.[0];
    cluster.sim.runFor(5000);
    expect(says()).toBeUndefined();
    cluster.cutOffLeader();
    expect(says()).toBe('nothing is confirmed');
    until(cluster, ({ formerLeader }) => formerLeader !== null);
    expect(says()).toBe('two leaders');
    cluster.reconnect();
    until(cluster, ({ inStep }) => inStep);
    cluster.crashLeader();
    expect(says()).toBe('no leader');
  });

  it('tells who catches up', () => {
    const cluster = createLogCluster();
    cluster.crashFollower();
    cluster.sim.runFor(12_000);
    cluster.bringBack();
    expect(logStatus(cluster.snapshot())?.[0]).toBe('E catches up');
  });
});

describe('raft log visuals', () => {
  it('settle on the logs, and let go of what was thrown away', () => {
    const cluster = createLogCluster();
    const visuals = createLogVisuals();
    const settle = () => {
      for (let i = 0; i < 300; i += 1) updateLogVisuals(visuals, cluster.snapshot(), 16);
    };
    const inPlace = () => {
      cluster.snapshot().servers.forEach(({ id, entries, confirmed, role }) => {
        const row = visuals.rows[id];
        expect([...(row?.tiles.keys() ?? [])].sort((a, b) => a - b)).toEqual(
          entries.map((entry) => entry.id).sort((a, b) => a - b),
        );
        expect(row?.line).toBeCloseTo(confirmed, 2);
        expect(row?.leading).toBeCloseTo(role === 'leader' ? 1 : 0, 2);
      });
    };
    updateLogVisuals(visuals, cluster.snapshot(), 16);
    inPlace();
    cluster.cutOffLeader();
    cluster.sim.runFor(12_000);
    settle();
    inPlace();
    cluster.reconnect();
    until(cluster, ({ inStep }) => inStep);
    settle();
    inPlace();
    cluster.sim.reset();
    settle();
    inPlace();
  });
});
