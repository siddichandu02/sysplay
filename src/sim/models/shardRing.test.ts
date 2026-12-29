/**
 * Sharding lesson model: key placement on a hash ring vs by remainder, how
 * many keys move when servers change, gradual copying, and per-server load.
 */
import { describe, expect, it } from 'vitest';
import { replay } from '../engine';
import {
  createShardRing,
  createShardRingModel,
  HOT_KEY,
  KEY_COUNT,
  MAX_POINTS,
  MAX_SHARDS,
  MIN_SHARDS,
  nextPoint,
  SHARD_LIMIT,
  type ShardRing,
  type ShardSnapshot,
} from './shardRing';

/** Long enough for every key to be copied, whatever changed. */
const SETTLE_MS = 6000;

const owners = (snapshot: ShardSnapshot) => snapshot.keys.map(({ owner }) => owner);
const fullest = (snapshot: ShardSnapshot) => Math.max(...snapshot.servers.map(({ keys }) => keys));
const busiest = (snapshot: ShardSnapshot) => Math.max(...snapshot.servers.map(({ load }) => load));

function settled(ring: ShardRing): ShardSnapshot {
  ring.sim.runFor(SETTLE_MS);
  const snapshot = ring.snapshot();
  expect(snapshot.moving).toBe(0);
  return snapshot;
}

describe('placing keys', () => {
  it('gives every key to one server', () => {
    for (const placement of ['remainder', 'ring'] as const) {
      const { servers } = createShardRing({ placement }).snapshot();
      expect(servers.reduce((sum, { keys }) => sum + keys, 0)).toBe(KEY_COUNT);
    }
  });

  it('gives a key to the next point clockwise, past the top if needed', () => {
    const points = [0.2, 0.6].map((at, server) => ({ server, index: 0, at }));
    expect([0.1, 0.2, 0.3, 0.7].map((at) => nextPoint(points, at))).toEqual([0, 0, 1, 0]);
    const { keys, points: ring } = createShardRing({ placement: 'ring' }).snapshot();
    for (const { at, owner } of keys) expect(ring[nextPoint(ring, at)]?.server).toBe(owner);
  });

  it('evens out the shares with more points', () => {
    const share = (pointsPerServer: number) =>
      fullest(createShardRing({ placement: 'ring', pointsPerServer }).snapshot());
    expect(share(1)).toBeGreaterThan(55);
    expect(share(MAX_POINTS)).toBeLessThan(35);
  });

  it('is the same for every seed', () => {
    const keysWith = (seed: number) => createShardRing({ seed, placement: 'ring' }).snapshot().keys;
    expect(keysWith(1)).toEqual(keysWith(2));
  });
});

describe('changing the servers', () => {
  it('moves most keys when the remainder decides', () => {
    const ring = createShardRing();
    ring.addServer();
    expect(ring.snapshot().lastChange).toMatchObject({ kind: 'add' });
    expect(ring.snapshot().lastChange?.moved).toBeGreaterThan(KEY_COUNT * 0.7);
  });

  it('only moves keys to the new server on a ring', () => {
    const ring = createShardRing({ placement: 'ring', pointsPerServer: MAX_POINTS });
    const before = owners(ring.snapshot());
    ring.addServer();
    const moved = ring.snapshot().lastChange?.moved ?? 0;
    const after = owners(settled(ring));
    const changed = after.filter((owner, key) => owner !== before[key]);
    expect(changed).toHaveLength(moved);
    expect(new Set(changed)).toEqual(new Set([4]));
    expect(moved).toBeLessThan(KEY_COUNT * 0.3);
    // Taking it away again puts everything back.
    ring.removeServer();
    expect(owners(settled(ring))).toEqual(before);
  });

  it('keeps answering from the old server until a key is copied', () => {
    const ring = createShardRing();
    const before = owners(ring.snapshot());
    ring.removeServer();
    const during = ring.snapshot();
    expect(owners(during)).toEqual(before);
    expect(during.activeCount).toBe(3);
    expect(during.servers.at(-1)).toMatchObject({ id: 3, active: false });
    expect(settled(ring).servers.map(({ id }) => id)).toEqual([0, 1, 2]);
  });

  it('copies keys a few at a time and survives a change of mind', () => {
    const ring = createShardRing();
    ring.addServer();
    ring.sim.runFor(1000);
    const during = ring.snapshot();
    expect(during.copying.length).toBeGreaterThan(5);
    expect(during.moving).toBeGreaterThan(during.copying.length);
    ring.removeServer();
    ring.setPlacement('ring');
    const { keys, points } = settled(ring);
    for (const { at, owner } of keys) expect(points[nextPoint(points, at)]?.server).toBe(owner);
  });

  it('stays between the fewest and the most servers', () => {
    const ring = createShardRing();
    for (let i = 0; i < 9; i += 1) ring.addServer();
    expect(ring.snapshot().activeCount).toBe(MAX_SHARDS);
    for (let i = 0; i < 9; i += 1) ring.removeServer();
    expect(ring.snapshot().activeCount).toBe(MIN_SHARDS);
  });
});

describe('load', () => {
  it('adds up to all the traffic', () => {
    const ring = createShardRing({ placement: 'ring', hot: true, hotCopies: 3 });
    const { servers } = ring.snapshot();
    expect(servers.reduce((sum, { load }) => sum + load, 0)).toBeCloseTo(12);
  });

  it('turns away the part over the limit, and nothing below it', () => {
    const shareRefused = (ring: ShardRing) => {
      const refused = new Map<number, boolean>();
      for (let i = 0; i < 4000; i += 1) {
        ring.tick();
        for (const request of ring.snapshot().requests) refused.set(request.id, request.refused);
      }
      return [...refused.values()].filter(Boolean).length / refused.size;
    };
    const calm = createShardRing();
    expect(busiest(calm.snapshot())).toBeLessThan(SHARD_LIMIT);
    expect(shareRefused(calm)).toBe(0);
    const lumpy = createShardRing({ placement: 'ring' });
    const expected = lumpy.snapshot().refusedPerSecond / 12;
    expect(expected).toBeGreaterThan(0.1);
    expect(Math.abs(shareRefused(lumpy) - expected)).toBeLessThan(0.04);
  });

  it('keeps the popular key on as many different servers as asked', () => {
    for (const placement of ['remainder', 'ring'] as const) {
      const ring = createShardRing({ placement, hot: true });
      for (const copies of [1, 2, 3, 4]) {
        ring.setHotCopies(copies);
        const { servers, keys } = ring.snapshot();
        expect(servers.filter(({ hot }) => hot)).toHaveLength(copies);
        expect(servers.find(({ id }) => id === keys[HOT_KEY]?.owner)?.hot).toBe(true);
      }
    }
  });

  it('lets a request follow the ring only to where its key is', () => {
    const ring = createShardRing({ placement: 'ring' });
    ring.sim.runFor(3000);
    const { requests, points } = ring.snapshot();
    expect(requests.length).toBeGreaterThan(3);
    for (const { exitAt, server } of requests) {
      expect(points.find(({ at }) => at === exitAt)?.server).toBe(server);
    }
    ring.setPlacement('remainder');
    ring.sim.runFor(4000);
    expect(ring.snapshot().requests.every(({ exitAt }) => exitAt === null)).toBe(true);
  });

  it('sends as many requests as asked for', () => {
    const ring = createShardRing({ requestsPerSecond: 20 });
    ring.sim.runFor(60_000);
    const last = ring.snapshot().requests.at(-1)?.id ?? 0;
    expect(last / 60).toBeGreaterThan(18);
    expect(last / 60).toBeLessThan(22);
  });
});

it('replays the same run from the same inputs', () => {
  const ring = createShardRing();
  ring.sim.runFor(2000);
  ring.addServer();
  ring.sim.runFor(700);
  ring.setPlacement('ring');
  ring.setPoints(8);
  ring.setHot(true);
  ring.sim.runFor(1500);
  ring.setHotCopies(3);
  ring.setTraffic(18);
  ring.removeServer();
  ring.sim.runFor(3000);
  const again = replay(createShardRingModel(), ring.sim.seed, ring.sim.inputs(), ring.sim.tick);
  expect(again.snapshot()).toEqual(ring.snapshot());
});
