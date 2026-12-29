/**
 * Replication lesson model: follower lag, how long a save waits for its
 * followers, stale and fresh reads, and what a failover loses.
 */
import { describe, expect, it } from 'vitest';
import { replay } from '../engine';
import {
  createReplicaSet,
  createReplicaSetModel,
  DEFAULT_REPLICA_CONFIG,
  MAX_WAITING,
  READ_WINDOW,
  type ReplicaSet,
  type ReplicaSnapshot,
  type ServerId,
} from './replicaSet';

/** Ticks until `ready` holds and returns that snapshot. */
function until(set: ReplicaSet, ready: (snapshot: ReplicaSnapshot) => boolean): ReplicaSnapshot {
  for (let tick = 0; tick < 4000; tick += 1) {
    set.tick();
    const snapshot = set.snapshot();
    if (ready(snapshot)) return snapshot;
  }
  throw new Error('never happened');
}

const server = (snapshot: ReplicaSnapshot, id: ServerId) => {
  const found = snapshot.servers[id];
  if (!found) throw new Error(`no server ${id}`);
  return found;
};
const idsOf = (snapshot: ReplicaSnapshot, id: ServerId) =>
  server(snapshot, id).entries.map((entry) => entry.id);

describe('replica set copying', () => {
  it('takes in writes at the set rate', () => {
    const set = createReplicaSet({ writesPerSecond: 5 });
    const start = server(set.snapshot(), 0).length;
    const seconds = 100;
    set.sim.runFor(seconds * 1000);
    const rate = (server(set.snapshot(), 0).length - start) / seconds;
    expect(rate).toBeGreaterThan(4.4);
    expect(rate).toBeLessThan(5.6);
  });

  it('keeps every follower on a prefix of the leader, the far one further behind', () => {
    const set = createReplicaSet({ writesPerSecond: 6 });
    let near = 0;
    let far = 0;
    for (let tick = 0; tick < 1200; tick += 1) {
      set.tick();
      const snapshot = set.snapshot();
      near += server(snapshot, 1).behind;
      far += server(snapshot, 2).behind;
      for (const { entries } of snapshot.servers) {
        expect(entries.every((entry) => !entry.orphan)).toBe(true);
      }
    }
    expect(far).toBeGreaterThan(near * 1.6);
  });

  it('brings followers up to date once writes stop', () => {
    const set = createReplicaSet({ writesPerSecond: 6 });
    set.sim.runFor(5000);
    set.setTraffic(0);
    set.sim.runFor(3000);
    const snapshot = set.snapshot();
    expect(snapshot.servers.map(({ behind }) => behind)).toEqual([0, 0, 0]);
    expect(idsOf(snapshot, 2)).toEqual(idsOf(snapshot, 0));
  });
});

describe('replica set saving', () => {
  it('takes as long as the followers it waits for', () => {
    const saveMs = (waitFor: 'none' | 'one' | 'all') => {
      const set = createReplicaSet({ waitFor, writesPerSecond: 2 });
      set.sim.runFor(20_000);
      return set.snapshot().saveMs ?? -1;
    };
    const { delayMs } = DEFAULT_REPLICA_CONFIG;
    expect(saveMs('none')).toBe(0);
    expect(Math.abs(saveMs('one') - delayMs)).toBeLessThan(100);
    expect(Math.abs(saveMs('all') - delayMs * 2)).toBeLessThan(150);
  });

  it('stops when it waits for a follower that is down', () => {
    const set = createReplicaSet({ waitFor: 'all' });
    set.sim.runFor(3000);
    set.crash(2);
    const stuck = until(set, (s) => s.blocked);
    set.sim.runFor(3000);
    expect(set.snapshot().savedLength).toBe(stuck.savedLength);
    expect(set.snapshot().waiting).toBe(MAX_WAITING);
    set.restart();
    until(set, (s) => s.savedLength > stuck.savedLength);
  });
});

describe('replica set reads', () => {
  /** Plays a while and returns the window of finished reads. */
  const readsWith = (config: Parameters<typeof createReplicaSet>[0]) => {
    const set = createReplicaSet(config);
    set.sim.runFor(20_000);
    const { results } = set.snapshot();
    expect(results).toHaveLength(READ_WINDOW);
    return results;
  };

  it('go stale on followers right after a write', () => {
    const stale = readsWith({ readFrom: 'followers' }).filter((r) => r.outcome === 'stale');
    expect(stale.length).toBeGreaterThanOrEqual(READ_WINDOW / 2 - 1);
  });

  it('are always fresh from the leader, which then does all the work', () => {
    const results = readsWith({ readFrom: 'leader' });
    expect(results.every((r) => r.outcome === 'fresh' && r.byLeader)).toBe(true);
  });

  it('are fresh from followers that caught up, and still shared out', () => {
    const results = readsWith({ readFrom: 'caught-up' });
    expect(results.every((r) => r.outcome === 'fresh')).toBe(true);
    expect(results.filter((r) => !r.byLeader).length).toBeGreaterThanOrEqual(4);
  });

  it('fail while the only server asked is down', () => {
    const set = createReplicaSet({ readFrom: 'leader' });
    set.sim.runFor(5000);
    set.crash(0);
    until(set, (s) => s.results.some((r) => r.outcome === 'failed'));
  });
});

describe('replica set failover', () => {
  it('promotes the follower that is least behind and loses what nobody else had', () => {
    const set = createReplicaSet({ writesPerSecond: 6 });
    const before = until(set, (s) => server(s, 1).behind >= 3);
    set.crash(0);
    const after = until(set, (s) => !s.leaderless);
    expect(after.leader).toBe(1);
    expect(after.lastFailover).toEqual({
      from: 0,
      to: 1,
      onTheirWay: server(before, 1).behind,
      savedLost: server(before, 1).behind,
    });
    expect(server(after, 0).entries.filter((e) => e.orphan)).toHaveLength(server(before, 1).behind);
  });

  it('loses nothing that was saved on two servers', () => {
    const set = createReplicaSet({ writesPerSecond: 6, waitFor: 'one' });
    until(set, (s) => server(s, 1).behind >= 3);
    set.crash(0);
    const { lastFailover } = until(set, (s) => !s.leaderless);
    expect(lastFailover?.onTheirWay).toBeGreaterThanOrEqual(3);
    expect(lastFailover?.savedLost).toBe(0);
  });

  it('makes the old leader drop its own writes and follow', () => {
    const set = createReplicaSet({ writesPerSecond: 6 });
    until(set, (s) => server(s, 1).behind >= 3);
    set.crash(0);
    set.restart(); // Too early: there is nobody to follow yet.
    expect(set.snapshot().down).toBe(0);
    until(set, (s) => !s.leaderless);
    set.sim.runFor(2000);
    set.restart();
    expect(server(set.snapshot(), 0).entries.some((e) => e.orphan)).toBe(false);
    set.setTraffic(0);
    set.sim.runFor(5000);
    const snapshot = set.snapshot();
    expect(idsOf(snapshot, 0)).toEqual(idsOf(snapshot, 1));
    expect(idsOf(snapshot, 2)).toEqual(idsOf(snapshot, 1));
  });

  it('takes one server down at a time', () => {
    const set = createReplicaSet();
    set.crash(2);
    set.crash(0);
    const { servers } = set.snapshot();
    expect(servers.map(({ up }) => up)).toEqual([true, true, false]);
  });

  it('catches up a long absence quickly', () => {
    const set = createReplicaSet({ writesPerSecond: 6 });
    set.crash(1);
    set.sim.runFor(120_000);
    set.restart();
    expect(server(set.snapshot(), 1).behind).toBeGreaterThan(500);
    set.sim.runFor(4000);
    expect(server(set.snapshot(), 1).behind).toBeLessThan(12);
  });
});

it('replays the same run from the same inputs', () => {
  const set = createReplicaSet();
  set.sim.runFor(2000);
  set.setWaitFor('one');
  set.setTraffic(5);
  set.sim.runFor(1500);
  set.crash(0);
  set.sim.runFor(4000);
  set.restart();
  set.setReadFrom('caught-up');
  set.sim.runFor(3000);
  const again = replay(createReplicaSetModel(), set.sim.seed, set.sim.inputs(), set.sim.tick);
  expect(again.snapshot()).toEqual(set.snapshot());
});
