/**
 * Raft log lesson model: writes confirmed by a majority, catch-up of a server
 * that was away, a cut network, and a leader that crashes before confirming.
 */
import { describe, expect, it } from 'vitest';
import { replay } from '../engine';
import { createRng } from '../random';
import { MAJORITY } from './raft';
import {
  BATCH,
  createLogCluster,
  createLogModel,
  FIRST_WRITES,
  LOG_MESSAGE_MS,
  STALL_MS,
  type LogCluster,
  type LogServerView,
  type LogSnapshot,
} from './raftLog';

const SEEDS = [1, 7, 11, 23, 42, 99];
const LIMIT_TICKS = 4000;

/** Ticks until `when` holds, and returns that snapshot. */
function until(cluster: LogCluster, when: (snapshot: LogSnapshot) => boolean): LogSnapshot {
  for (let i = 0; i < LIMIT_TICKS; i += 1) {
    const snapshot = cluster.snapshot();
    if (when(snapshot)) return snapshot;
    cluster.tick();
  }
  throw new Error('It never happened');
}

const serverIn = ({ servers }: LogSnapshot, id: number | null) =>
  servers[id as number] as LogServerView;
const idsOf = ({ entries }: LogServerView) => entries.map(({ id }) => id);
/** Ids a server knows to be confirmed, as far as the snapshot shows them. */
const confirmedIds = ({ viewStart }: LogSnapshot, server: LogServerView) =>
  idsOf(server).slice(0, Math.max(server.confirmed - viewStart, 0));

describe('a write', () => {
  it('is confirmed once three servers have it, and the others hear of it later', () => {
    const cluster = createLogCluster();
    const taken = until(cluster, ({ servers }) => servers[0]?.length === FIRST_WRITES + 1);
    expect(taken).toMatchObject({ confirmed: FIRST_WRITES, waiting: 1 });
    const copied = until(cluster, ({ unannounced }) => unannounced > 0);
    expect(copied.confirmed).toBe(FIRST_WRITES);
    const confirmed = until(cluster, (snapshot) => snapshot.confirmed > FIRST_WRITES);
    expect(confirmed.timeMs - copied.timeMs).toBe(LOG_MESSAGE_MS);
    expect(serverIn(confirmed, 0).confirmed).toBe(FIRST_WRITES + 1);
    expect(serverIn(confirmed, 1).confirmed).toBe(FIRST_WRITES);
    until(cluster, ({ servers }) => servers.every((s) => s.confirmed > FIRST_WRITES));
  });

  it('keeps up at every speed without two leaders or elections', () => {
    for (const writesPerSecond of [0.5, 1, 3]) {
      const cluster = createLogCluster({ writesPerSecond });
      cluster.sim.runFor(60_000);
      const { confirmed, waiting, servers, discarded } = cluster.snapshot();
      expect(confirmed).toBeGreaterThan(
        FIRST_WRITES + 60 * writesPerSecond - 3 * writesPerSecond - 2,
      );
      expect(waiting).toBeLessThan(3 * writesPerSecond + 2);
      expect(discarded).toBe(0);
      expect(servers.every(({ term }) => term === 1)).toBe(true);
    }
  });

  it('waits when only two servers are left, and goes through with a third', () => {
    const cluster = createLogCluster();
    for (let i = 0; i < 3; i += 1) cluster.crashFollower();
    cluster.sim.runFor(2000);
    const before = cluster.snapshot();
    cluster.sim.runFor(10_000);
    const after = cluster.snapshot();
    expect(after).toMatchObject({ leader: 0, reach: 2, confirmed: before.confirmed });
    expect(after.waiting).toBe(before.waiting + 10);
    cluster.bringBack();
    cluster.sim.runFor(6000);
    expect(cluster.snapshot().confirmed).toBeGreaterThan(after.confirmed + 10);
  });
});

describe('a server that was away', () => {
  it('catches up a few writes at a time', () => {
    const cluster = createLogCluster();
    cluster.crashFollower();
    cluster.sim.runFor(20_000);
    cluster.bringBack();
    let length = serverIn(cluster.snapshot(), 4).length;
    let steps = 0;
    until(cluster, (snapshot) => {
      const now = serverIn(snapshot, 4).length;
      expect(now - length).toBeLessThanOrEqual(BATCH);
      if (now > length) steps += 1;
      length = now;
      return snapshot.inStep;
    });
    expect(steps).toBeGreaterThan(1);
    expect(cluster.snapshot().servers.every(({ term }) => term === 1)).toBe(true);
  });

  it('gets no votes while it has missed writes', () => {
    let refused = 0;
    for (const seed of SEEDS) {
      const cluster = createLogCluster({ seed });
      cluster.cutOffFollowers();
      cluster.sim.runFor(20_000);
      const { confirmed } = cluster.snapshot();
      cluster.reconnect();
      const { leader } = until(cluster, (snapshot) => {
        refused += snapshot.servers.filter(({ outdated }) => outdated).length;
        return snapshot.leader !== null && serverIn(snapshot, snapshot.leader).term > 1;
      });
      // Whoever leads now has everything that was confirmed before.
      expect(serverIn(cluster.snapshot(), leader).length).toBeGreaterThanOrEqual(confirmed);
    }
    expect(refused).toBeGreaterThan(0);
  });
});

describe('a cut network', () => {
  it('leaves a leader on each side, but only the bigger side confirms', () => {
    for (const seed of SEEDS) {
      const cluster = createLogCluster({ seed });
      cluster.sim.runFor(3000);
      cluster.cutOffLeader();
      const two = until(cluster, ({ formerLeader }) => formerLeader !== null);
      expect(two).toMatchObject({ formerLeader: 0, cut: true, reach: MAJORITY });
      const stuckAt = serverIn(two, 0).confirmed;
      cluster.sim.runFor(8000);
      const later = cluster.snapshot();
      expect(serverIn(later, 0).confirmed).toBe(stuckAt);
      expect(serverIn(later, 0).length).toBeGreaterThan(stuckAt + 8);
      expect(serverIn(later, later.leader).confirmed).toBeGreaterThan(stuckAt + 3);

      cluster.reconnect();
      const healed = until(cluster, (snapshot) => snapshot.inStep);
      expect(healed.formerLeader).toBeNull();
      expect(healed.mostDropped).toBeGreaterThan(8);
      expect(healed.discarded).toBeGreaterThan(8);
    }
  });

  it('is ignored while there is one already or nobody leads', () => {
    const cluster = createLogCluster();
    cluster.crashLeader();
    cluster.cutOffLeader();
    expect(cluster.snapshot().cut).toBe(false);
    until(cluster, ({ leader }) => leader !== null);
    cluster.cutOffFollowers();
    const { servers } = cluster.snapshot();
    cluster.cutOffLeader();
    expect(cluster.snapshot().servers.map(({ cutOff }) => cutOff)).toEqual(
      servers.map(({ cutOff }) => cutOff),
    );
  });
});

describe('a leader that crashes before confirming', () => {
  it('leaves the write to the next one if it was copied, and loses it if not', () => {
    for (const seed of SEEDS) {
      const copied = createLogCluster({ seed });
      until(copied, ({ unannounced }) => unannounced > 0);
      copied.crashLeader();
      until(copied, ({ inherited }) => inherited === 1);

      const alone = createLogCluster({ seed });
      until(alone, ({ servers, messages }) => {
        const lead = servers[0] as LogServerView;
        return lead.length > FIRST_WRITES && messages.every(({ count }) => count === 0);
      });
      alone.crashLeader();
      until(alone, ({ leader }) => leader !== null);
      alone.bringBack();
      until(alone, ({ discarded }) => discarded === 1);
      expect(alone.snapshot().inherited).toBe(0);
    }
  });
});

describe('time with servers missing', () => {
  it('is steady without two followers, but not without the leader', () => {
    const calm = createLogCluster();
    calm.sim.runFor(5000);
    calm.crashFollower();
    calm.cutOffFollowers();
    calm.reconnect();
    calm.crashFollower();
    calm.sim.runFor(10_000);
    expect(calm.snapshot()).toMatchObject({ away: 2, stalled: false, steadyMs: 10_000 });

    const bumpy = createLogCluster();
    bumpy.sim.runFor(5000);
    bumpy.cutOffLeader();
    bumpy.sim.runFor(30_000);
    expect(bumpy.snapshot().stalled).toBe(true);
    expect(bumpy.snapshot().steadyMs).toBeLessThanOrEqual(STALL_MS);
  });
});

describe('whatever happens', () => {
  it('never loses or reorders a confirmed write', () => {
    for (const seed of SEEDS) {
      const cluster = createLogCluster({ seed, writesPerSecond: 2 });
      const dice = createRng(seed * 31);
      const moves = [
        cluster.crashLeader,
        cluster.crashFollower,
        cluster.bringBack,
        cluster.bringBack,
        cluster.cutOffLeader,
        cluster.cutOffFollowers,
        cluster.reconnect,
        cluster.reconnect,
      ];
      /** What was confirmed at each position, by whoever said so first. */
      const truth: number[] = [];
      const leaders = new Map<number, number>();
      for (let i = 0; i < 4000; i += 1) {
        if (dice.next() < 0.02) moves[Math.floor(dice.next() * moves.length)]?.();
        cluster.tick();
        const snapshot = cluster.snapshot();
        for (const server of snapshot.servers) {
          confirmedIds(snapshot, server).forEach((id, at) => {
            const pos = snapshot.viewStart + at;
            if ((truth[pos] ??= id) !== id) {
              throw new Error(`seed ${seed}: position ${pos} changed from ${truth[pos]} to ${id}`);
            }
          });
          if (server.role !== 'leader') continue;
          expect(leaders.get(server.term) ?? server.id).toBe(server.id);
          leaders.set(server.term, server.id);
        }
      }
      expect(truth.length).toBeGreaterThan(50);
      expect(leaders.size).toBeGreaterThan(1);

      // Once everything is back, all five end up with the same log.
      cluster.reconnect();
      for (let i = 0; i < 5; i += 1) cluster.bringBack();
      until(cluster, ({ inStep }) => inStep);
    }
  });

  it('replays the same way', () => {
    const cluster = createLogCluster({ seed: 5 });
    cluster.sim.runFor(3000);
    cluster.cutOffLeader();
    cluster.sim.runFor(9000);
    cluster.reconnect();
    cluster.setWritesPerSecond(3);
    cluster.sim.runFor(5000);
    const again = replay(createLogModel({ seed: 5 }), 5, cluster.sim.inputs(), cluster.sim.tick);
    expect(again.snapshot()).toEqual(cluster.snapshot());
  });
});
