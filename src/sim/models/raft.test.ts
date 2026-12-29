/**
 * Raft election lesson model: one leader per term whatever happens, failover
 * through timers and votes, stale leaders stepping down, and split votes.
 */
import { describe, expect, it } from 'vitest';
import { replay } from '../engine';
import {
  createRaftCluster,
  createRaftModel,
  MAJORITY,
  MESSAGE_MS,
  RAFT_SERVERS,
  type RaftCluster,
  type RaftSnapshot,
  SETTLE_MS,
} from './raft';

const SEEDS = [1, 7, 11, 23, 42, 99];
const LIMIT_TICKS = 4000;

/** Ticks until `when` holds, and returns that snapshot. */
function until(cluster: RaftCluster, when: (snapshot: RaftSnapshot) => boolean): RaftSnapshot {
  for (let i = 0; i < LIMIT_TICKS; i += 1) {
    const snapshot = cluster.snapshot();
    if (when(snapshot)) return snapshot;
    cluster.tick();
  }
  throw new Error('It never happened');
}
const hasLeader = ({ leader }: RaftSnapshot) => leader !== null;

describe('a raft election', () => {
  it('turns the first timer that runs out into a leader everybody follows', () => {
    for (const seed of SEEDS) {
      const cluster = createRaftCluster({ seed });
      expect(cluster.snapshot()).toMatchObject({ leader: null, term: 0, running: RAFT_SERVERS });
      const { leader, servers } = until(cluster, hasLeader);
      expect(servers[leader as number]?.votes).toBeGreaterThanOrEqual(MAJORITY);
      cluster.sim.runFor(MESSAGE_MS + 50);
      const { term, servers: after } = cluster.snapshot();
      after.forEach((server) => {
        expect(server.term).toBe(term);
        expect(server.role).toBe(server.id === leader ? 'leader' : 'follower');
      });
    }
  });

  it('lasts as long as the heartbeats do', () => {
    const cluster = createRaftCluster();
    const { leader, term } = until(cluster, hasLeader);
    cluster.sim.runFor(60_000);
    expect(cluster.snapshot()).toMatchObject({ leader, term, needless: 0 });
  });

  it('never makes two leaders in one term, whatever happens', () => {
    for (const seed of SEEDS) {
      const cluster = createRaftCluster({ seed, waitMs: 1000, spreadMs: 1000 });
      const leaders = new Map<number, number>();
      const moves = [
        cluster.crashLeader,
        cluster.bringBack,
        cluster.freezeLeader,
        cluster.crashFollower,
        cluster.bringBack,
        cluster.bringBack,
      ];
      for (let i = 0; i < 3000; i += 1) {
        if (i % 47 === 0) moves[(i / 47) % moves.length]?.();
        cluster.tick();
        for (const { role, term, id } of cluster.snapshot().servers) {
          if (role !== 'leader') continue;
          expect(leaders.get(term) ?? id).toBe(id);
          leaders.set(term, id);
        }
      }
      expect(leaders.size).toBeGreaterThan(3);
    }
  });
});

describe('losing the leader', () => {
  it('leads to a new one in a higher term, after a timer and two messages', () => {
    const cluster = createRaftCluster({ spreadMs: 1000 });
    const before = until(cluster, hasLeader);
    cluster.crashLeader();
    expect(cluster.snapshot()).toMatchObject({ leader: null, running: 4 });
    const after = until(cluster, hasLeader);
    expect(after.leader).not.toBe(before.leader);
    expect(after.term).toBeGreaterThan(before.term);
    // The last heartbeat arrives, a timer runs out, the question and the votes travel.
    expect(after.lastOutage?.ms).toBeGreaterThanOrEqual(3000 + 3 * MESSAGE_MS);
    expect(after.leaderlessMs).toBe(0);
  });

  it('lets one that comes back follow the new leader', () => {
    const cluster = createRaftCluster();
    const { leader: old } = until(cluster, hasLeader);
    cluster.crashLeader();
    const { leader, term } = until(cluster, hasLeader);
    cluster.bringBack();
    cluster.sim.runFor(5000);
    expect(cluster.snapshot()).toMatchObject({ leader, term, running: RAFT_SERVERS });
    expect(cluster.snapshot().servers[old as number]).toMatchObject({ role: 'follower', term });
  });

  it('lets a frozen one wake up as leader of an old term, then step down', () => {
    const cluster = createRaftCluster();
    const { leader: old } = until(cluster, hasLeader);
    cluster.freezeLeader();
    const { leader, term } = until(cluster, hasLeader);
    cluster.bringBack();
    const both = cluster.snapshot();
    expect(both).toMatchObject({ leader, formerLeader: old });
    expect(both.messages.some(({ stale, kind }) => stale && kind === 'heartbeat')).toBe(true);
    until(cluster, ({ formerLeader }) => formerLeader === null);
    cluster.sim.runFor(5000);
    expect(cluster.snapshot()).toMatchObject({ leader, term, needless: 0 });
  });
});

describe('quick replacements', () => {
  // A seed whose first two elections go through without a split vote.
  const quick = { seed: 23, waitMs: 1500, spreadMs: 2000 };

  it('count once the new leader has settled', () => {
    const cluster = createRaftCluster(quick);
    until(cluster, hasLeader);
    cluster.crashLeader();
    expect(until(cluster, hasLeader)).toMatchObject({ settling: true, quickInRow: 0 });
    cluster.sim.runFor(SETTLE_MS + 50);
    expect(cluster.snapshot()).toMatchObject({ settling: false, quickInRow: 1 });
  });

  it('do not count when the new leader goes before that', () => {
    const cluster = createRaftCluster(quick);
    until(cluster, hasLeader);
    cluster.crashLeader();
    until(cluster, hasLeader);
    cluster.crashLeader();
    expect(cluster.snapshot()).toMatchObject({ settling: false, quickInRow: 0 });
  });
});

describe('votes without a winner', () => {
  it('are split again and again when nothing is left to chance', () => {
    for (const seed of SEEDS) {
      const cluster = createRaftCluster({ seed });
      until(cluster, hasLeader);
      cluster.setSpreadMs(0);
      cluster.crashLeader();
      cluster.sim.runFor(30_000);
      const stuck = cluster.snapshot();
      expect(stuck).toMatchObject({ leader: null, failed: 'split' });
      expect(stuck.splitsNow).toBeGreaterThanOrEqual(7);
      cluster.setSpreadMs(3000);
      expect(until(cluster, hasLeader).lastOutage?.splits).toBeGreaterThanOrEqual(7);
    }
  });

  it('are the rule with fewer than three servers, until one comes back', () => {
    const cluster = createRaftCluster();
    for (let i = 0; i < 3; i += 1) {
      until(cluster, hasLeader);
      cluster.crashLeader();
    }
    cluster.sim.runFor(40_000);
    expect(cluster.snapshot()).toMatchObject({ leader: null, running: 2, failed: 'too-few' });
    cluster.bringBack();
    expect(until(cluster, hasLeader).lastOutage).toMatchObject({ stuck: true, running: 3 });
  });

  it('come from timers too short for the votes to return', () => {
    const cluster = createRaftCluster({ waitMs: 500, spreadMs: 0 });
    cluster.crashFollower();
    cluster.crashFollower();
    cluster.sim.runFor(20_000);
    expect(cluster.snapshot().leader).toBeNull();
  });
});

describe('impatient timers', () => {
  it('challenge a leader that is fine', () => {
    const cluster = createRaftCluster();
    until(cluster, hasLeader);
    cluster.setWaitMs(500);
    cluster.setSpreadMs(1000);
    cluster.sim.runFor(20_000);
    expect(cluster.snapshot().needless).toBeGreaterThan(0);
    expect(cluster.snapshot().quickInRow).toBe(0);
  });

  it('are fine as long as heartbeats come more often', () => {
    const cluster = createRaftCluster({ waitMs: 1500, spreadMs: 1500 });
    until(cluster, hasLeader);
    cluster.sim.runFor(60_000);
    expect(cluster.snapshot().needless).toBe(0);
    cluster.setHeartbeatMs(3000);
    cluster.sim.runFor(20_000);
    expect(cluster.snapshot().needless).toBeGreaterThan(0);
  });
});

describe('the raft model', () => {
  it('copes with every server being down', () => {
    const cluster = createRaftCluster();
    for (let i = 0; i < RAFT_SERVERS; i += 1) cluster.crashFollower();
    cluster.sim.runFor(10_000);
    expect(cluster.snapshot()).toMatchObject({ running: 0, leader: null, messages: [] });
    for (let i = 0; i < RAFT_SERVERS; i += 1) cluster.bringBack();
    expect(until(cluster, hasLeader).running).toBe(RAFT_SERVERS);
  });

  it('replays exactly and starts over on reset', () => {
    const cluster = createRaftCluster({ seed: 5 });
    const start = cluster.snapshot();
    cluster.sim.runFor(8000);
    cluster.freezeLeader();
    cluster.sim.runFor(9000);
    cluster.bringBack();
    cluster.setHeartbeatMs(2000);
    cluster.sim.runFor(9000);
    const again = replay(createRaftModel({ seed: 5 }), 5, cluster.sim.inputs(), cluster.sim.tick);
    expect(again.snapshot()).toEqual(cluster.snapshot());
    cluster.sim.reset();
    expect(cluster.snapshot()).toEqual(start);
  });
});
