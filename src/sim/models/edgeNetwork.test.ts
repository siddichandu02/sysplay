/**
 * CDN and DNS lesson model: latency grows with distance, cities go to their
 * nearest working edge, edge TTLs and purges, and coalesced origin requests
 * when a new file launches.
 */
import { describe, expect, it } from 'vitest';
import { replay } from '../engine';
import {
  createEdgeModel,
  createEdgeNetwork,
  DNS_TTL_RANGE,
  LAUNCH_MS,
  nearestEdge,
  NEW_FILE,
  PLACES,
  travelMs,
  type EdgeNetwork,
} from './edgeNetwork';

/** Ticks until `done` holds, or fails after `limitMs` of sim time. */
function runUntil(network: EdgeNetwork, done: () => boolean, limitMs = 60_000): void {
  for (let ms = 0; ms < limitMs && !done(); ms += network.sim.tickMs) network.tick();
  expect(done()).toBe(true);
}

describe('edge network map', () => {
  it('takes longer the further a message goes', () => {
    const { origin, edges, cities } = PLACES;
    expect(travelMs(cities[2], edges[2])).toBeLessThan(travelMs(edges[2], origin) / 3);
    expect(travelMs(edges[0], origin)).toBeLessThan(travelMs(edges[2], origin));
  });

  it('sends every city to its own edge, and to the next nearest when that one is broken', () => {
    expect([0, 1, 2].map((city) => nearestEdge(city as 0 | 1 | 2, [false, false, false]))).toEqual([
      0, 1, 2,
    ]);
    expect(nearestEdge(2, [false, false, true])).toBe(1);
    expect(nearestEdge(0, [true, false, false])).toBe(1);
  });
});

describe('edge caching', () => {
  it('serves most visitors from the edges once the copies are there', () => {
    const network = createEdgeNetwork();
    network.sim.runFor(60_000);
    const snapshot = network.snapshot();
    expect(snapshot.hitShare).toBeGreaterThan(0.75);
    expect(snapshot.cities.map(({ edge }) => edge)).toEqual([0, 1, 2]);
  });

  it('sends more to the origin with short lived copies', () => {
    const load = (edgeTtlMs: number) => {
      const network = createEdgeNetwork({ edgeTtlMs });
      network.sim.runFor(40_000);
      return network.snapshot().originPerSecond;
    };
    expect(load(1000)).toBeGreaterThan(3 * load(30_000));
  });

  it('makes the far city wait longer for a miss than for a hit', () => {
    const network = createEdgeNetwork({ edgeTtlMs: 60_000 });
    network.sim.runFor(50_000);
    const warm = network.snapshot().farWaitMs;
    const { cities, edges, origin } = PLACES;
    expect(warm).toBeLessThan(2.5 * travelMs(cities[2], edges[2]));
    expect(warm).toBeGreaterThan(2 * travelMs(cities[2], edges[2]) - 1);
    expect(2 * travelMs(edges[2], origin)).toBeGreaterThan(3 * warm);
  });

  it('keeps the old version at the edges after an update, until a purge', () => {
    const network = createEdgeNetwork();
    network.sim.runFor(20_000);
    network.publish();
    network.sim.runFor(6000);
    const update = network.snapshot().update;
    expect(update?.lastStaleMs).toBeGreaterThan((update?.atMs ?? 0) + 4000);
    expect(network.snapshot().edges.some(({ copies }) => copies.some((copy) => copy?.stale))).toBe(
      true,
    );

    network.publish();
    network.purge();
    const atMs = network.snapshot().timeMs;
    network.sim.runFor(8000);
    const after = network.snapshot();
    expect(after.update?.lastStaleMs ?? atMs).toBeLessThan(atMs + 2000);
    expect(after.edges.every(({ copies }) => copies.every((copy) => !copy?.stale))).toBe(true);
  });
});

describe('launching a new file', () => {
  it('sends every early visitor to the origin without coalescing', () => {
    const network = createEdgeNetwork();
    network.sim.runFor(10_000);
    network.launch();
    expect(network.snapshot().launching).toBe(true);
    network.sim.runFor(LAUNCH_MS + 2000);
    const { launch, launching } = network.snapshot();
    expect(launching).toBe(false);
    expect(launch?.originRequests).toBeGreaterThan(10);
  });

  it('asks the origin once per edge with coalescing', () => {
    const network = createEdgeNetwork({ coalesce: true });
    network.sim.runFor(10_000);
    network.launch();
    network.sim.runFor(LAUNCH_MS + 2000);
    expect(network.snapshot().launch).toMatchObject({ originRequests: 3, edgesUp: 3 });
    const copies = network.snapshot().edges.map(({ copies }) => copies[NEW_FILE]);
    expect(copies.every((copy) => copy !== null)).toBe(true);
  });
});

describe('breaking an edge', () => {
  it.each([2000, 6000, 12_000])(
    'keeps its city there for one DNS TTL of %i ms, plus the new lookup',
    (dnsTtlMs) => {
      const network = createEdgeNetwork({ dnsTtlMs });
      network.sim.runFor(5000);
      network.breakEdge(2);
      expect(network.snapshot().edges[2]?.state).toBe('failing');
      runUntil(network, () => network.snapshot().failover?.movedMs != null);
      const failover = network.snapshot().failover;
      const lookupMs = 2 * travelMs(PLACES.cities[2], PLACES.dns);
      expect((failover?.movedMs ?? 0) - (failover?.failedMs ?? 0)).toBeCloseTo(
        dnsTtlMs + lookupMs,
        -2,
      );
      expect(failover?.failed).toBeGreaterThan(0);
      expect(network.snapshot().cities[2]?.edge).toBe(1);
    },
  );

  it('allows one broken edge at a time and sends the city home after a repair', () => {
    const network = createEdgeNetwork({ dnsTtlMs: DNS_TTL_RANGE[0] });
    network.sim.runFor(3000);
    network.breakEdge(0);
    runUntil(network, () => network.snapshot().edges[0]?.state === 'down');
    network.breakEdge(1);
    expect(network.snapshot().edges[1]?.state).toBe('up');
    network.repairEdge(0);
    network.sim.runFor(5000);
    expect(network.snapshot().cities[0]?.edge).toBe(0);
  });
});

describe('edge network replay', () => {
  it('replays the same run from the same inputs', () => {
    const network = createEdgeNetwork({ seed: 5 });
    network.sim.runFor(4000);
    network.setCoalesce(true);
    network.launch();
    network.sim.runFor(3000);
    network.breakEdge(1);
    network.sim.runFor(3000);
    network.publish();
    network.purge();
    network.sim.runFor(3000);
    const again = replay(createEdgeModel({ seed: 5 }), 5, network.sim.inputs(), network.sim.tick);
    expect(again.snapshot()).toEqual(network.snapshot());
  });
});
