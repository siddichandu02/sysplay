/**
 * Raft election scene: servers clear of the title and legend, messages led
 * round the ballots, and the status line through an election.
 */
import { describe, expect, it } from 'vitest';
import { createRaftCluster, RAFT_SERVERS, type RaftCluster } from '../../sim/models/raft';
import { bezierPoint } from '../geometry';
import {
  createRaftVisuals,
  RAFT_SCENE_HEIGHT,
  RAFT_SCENE_WIDTH,
  raftLink,
  raftServerAt,
  raftStatus,
  updateRaftVisuals,
} from './raftScene';

const IDS = Array.from({ length: RAFT_SERVERS }, (_, id) => id);

function untilLeader(cluster: RaftCluster) {
  while (cluster.snapshot().leader === null) cluster.tick();
}

describe('raft scene layout', () => {
  it('keeps servers clear of the edges, the title and the legend', () => {
    for (const { x, y } of IDS.map(raftServerAt)) {
      expect(x).toBeGreaterThan(100);
      expect(x).toBeLessThan(RAFT_SCENE_WIDTH - 100);
      expect(y).toBeGreaterThan(60);
      expect(y).toBeLessThan(RAFT_SCENE_HEIGHT - 60);
    }
  });

  it('leads messages around the ballots, the same way there and back', () => {
    const top = raftServerAt(0);
    const center = { x: top.x, y: top.y + 92 };
    for (const from of IDS) {
      for (const to of IDS.filter((id) => id !== from)) {
        const there = raftLink(from, to);
        for (let t = 0; t <= 1; t += 0.1) {
          const { x, y } = bezierPoint(there, t);
          expect(Math.hypot(x - center.x, y - center.y)).toBeGreaterThan(50);
        }
        expect(bezierPoint(raftLink(to, from), 0.3).x).toBeCloseTo(bezierPoint(there, 0.7).x, 6);
      }
    }
  });
});

describe('raft status', () => {
  it('follows an election from the silence to the leader', () => {
    const cluster = createRaftCluster();
    expect(raftStatus(cluster.snapshot())?.[0]).toBe('no leader');
    while (cluster.snapshot().term === 0) cluster.tick();
    expect(raftStatus(cluster.snapshot())?.[0]).toBe('election');
    untilLeader(cluster);
    expect(raftStatus(cluster.snapshot())).toBeNull();
  });

  it('tells why nobody wins, and who missed the news', () => {
    const cluster = createRaftCluster();
    untilLeader(cluster);
    cluster.freezeLeader();
    untilLeader(cluster);
    cluster.bringBack();
    expect(raftStatus(cluster.snapshot())?.[0]).toBe('two say they lead');
    cluster.sim.runFor(3000);
    cluster.setSpreadMs(0);
    cluster.crashLeader();
    cluster.sim.runFor(13_000);
    expect(raftStatus(cluster.snapshot())).toEqual(['split vote', '3 in a row']);
    cluster.crashFollower();
    cluster.crashFollower();
    expect(raftStatus(cluster.snapshot())).toEqual(['nobody can win', '2 running, 3 votes needed']);
  });
});

describe('raft visuals', () => {
  it('start in place and settle on the ballots, the term and the roles', () => {
    const cluster = createRaftCluster();
    const visuals = createRaftVisuals();
    const settle = () => {
      for (let i = 0; i < 200; i += 1) updateRaftVisuals(visuals, cluster.snapshot(), 16);
    };
    const inPlace = () => {
      const { servers, ballots, term } = cluster.snapshot();
      expect(visuals.term).toBe(term);
      expect(visuals.termShown).toBeCloseTo(1, 3);
      servers.forEach(({ id, role, timer }) => {
        const visual = visuals.servers[id];
        expect(visual?.ballot).toBe(ballots[id]);
        expect(visual?.ballotShown).toBeCloseTo(ballots[id] === null ? 0 : 1, 3);
        expect(visual?.leading).toBeCloseTo(role === 'leader' ? 1 : 0, 3);
        if (timer !== null) expect(visual?.timer).toBeCloseTo(timer, 3);
      });
    };
    updateRaftVisuals(visuals, cluster.snapshot(), 16);
    inPlace();
    untilLeader(cluster);
    settle();
    inPlace();
    cluster.crashLeader();
    untilLeader(cluster);
    settle();
    inPlace();
    cluster.sim.reset();
    settle();
    inPlace();
  });
});
