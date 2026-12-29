/**
 * Raft election challenges, played on the real sim over many seeds: ties and
 * random timers, a majority of five, and timers longer than a heartbeat. Also
 * the notes, the tracker and the narration.
 */
import { describe, expect, it } from 'vitest';
import { createRaftCluster, type RaftCluster, type RaftSnapshot } from '../../sim/models/raft';
import type { Challenge, ChallengeStatus } from '../types';
import { breakTheTie, justEnough, quickNotJumpy, type RaftMetrics } from './challenges';
import { describeRaft } from './narration';
import { createRaftTracker, REPORT_INTERVAL_MS } from './tracker';

/** Seeds and warm-up times to play each case with, so a pass is never down to luck. */
const SEEDS = [7, 11, 23, 42, 99];
const WARM_UPS_MS = [0, 6350];
const CASES = SEEDS.length * WARM_UPS_MS.length;
const PLAY_MS = 150_000;

/** What a learner does on seeing a report. */
type Player = (cluster: RaftCluster, snapshot: RaftSnapshot) => void;

function play(
  challenge: Challenge<RaftMetrics>,
  setUp: (cluster: RaftCluster) => void,
  player: Player,
  seed: number,
  warmMs: number,
): boolean {
  const cluster = createRaftCluster({ seed });
  const tracker = createRaftTracker();
  cluster.sim.runFor(warmMs);
  setUp(cluster);
  let status: ChallengeStatus = { progress: 0, done: false, note: '' };
  for (let t = 0; t < PLAY_MS && !status.done; t += REPORT_INTERVAL_MS) {
    cluster.sim.runFor(REPORT_INTERVAL_MS);
    const snapshot = cluster.snapshot();
    const metrics = tracker.observe(snapshot, REPORT_INTERVAL_MS);
    if (metrics) status = challenge.check(metrics);
    player(cluster, snapshot);
  }
  return status.done;
}

/** Plays every seed and warm-up; returns how many cases finished. */
function passes(
  challenge: Challenge<RaftMetrics>,
  setUp: (cluster: RaftCluster) => void,
  player: Player,
): number {
  return SEEDS.flatMap((seed) =>
    WARM_UPS_MS.map((warmMs) => play(challenge, setUp, player, seed, warmMs)),
  ).filter(Boolean).length;
}

const nothing = () => {};

/** Crashes every leader, and brings the old one back once there is a new one. */
const replaceLeaders: Player = (cluster, { leader, running, settling }) => {
  if (leader === null || settling) return;
  if (running < 5) cluster.bringBack();
  else cluster.crashLeader();
};

/** Crashes leaders until nobody wins, then brings `back` servers back. */
const starve =
  (back: number): Player =>
  (cluster, { leader, failed, running }) => {
    if (leader !== null) cluster.crashLeader();
    else if (failed === 'too-few' && running < 3) {
      for (let i = 0; i < back; i += 1) cluster.bringBack();
    }
  };

describe('raft election challenges on the real sim', () => {
  it('ties need timers without chance, and end with it', () => {
    const crash: Player = (cluster, { leader }) => {
      if (leader !== null) cluster.crashLeader();
    };
    const noChance = (cluster: RaftCluster) => cluster.setSpreadMs(0);
    expect(passes(breakTheTie, nothing, replaceLeaders)).toBe(0);
    expect(passes(breakTheTie, noChance, crash)).toBe(0);
    const thenChance: Player = (cluster, snapshot) => {
      if (snapshot.splitsNow >= 3) cluster.setSpreadMs(3000);
      else crash(cluster, snapshot);
    };
    expect(passes(breakTheTie, noChance, thenChance)).toBe(CASES);
  });

  it('three of five are enough, and it takes a failed try to see it', () => {
    expect(passes(justEnough, nothing, replaceLeaders)).toBe(0);
    expect(passes(justEnough, nothing, starve(0))).toBe(0);
    expect(passes(justEnough, nothing, starve(2))).toBe(0);
    expect(passes(justEnough, nothing, starve(1))).toBe(CASES);
  });

  it('timers have to be short, but longer than a heartbeat takes', () => {
    const within = (waitMs: number, spreadMs: number) =>
      passes(
        quickNotJumpy,
        (cluster) => {
          cluster.setWaitMs(waitMs);
          cluster.setSpreadMs(spreadMs);
        },
        replaceLeaders,
      );
    expect(within(3000, 3000)).toBe(0);
    expect(within(3000, 0)).toBe(0);
    expect(within(500, 1000)).toBe(0);
    expect(within(500, 1500)).toBe(0);
    expect(within(1500, 0)).toBe(0);
    for (const [waitMs, spreadMs] of [
      [1500, 1500],
      [1500, 2000],
      [2000, 2000],
    ] as const) {
      expect(within(waitMs, spreadMs)).toBe(CASES);
    }
  });
});

describe('raft election challenge notes', () => {
  const base: RaftMetrics = { ...createRaftCluster().snapshot(), leader: 0 };
  const outage = { ms: 5200, splits: 0, stuck: false, running: 4 };

  it('lead from the tie to its end', () => {
    const { check } = breakTheTie;
    expect(check(base).note).toMatch(/Chance keeps/);
    expect(check({ ...base, spreadMs: 0 }).note).toMatch(/Crash the leader/);
    expect(check({ ...base, spreadMs: 0, leader: null, splitsNow: 4 }).note).toMatch(/forever/);
  });

  it('say how many servers are missing', () => {
    const { check } = justEnough;
    expect(check({ ...base, running: 4 }).note).toMatch(/Crash another/);
    expect(check({ ...base, running: 2 }).note).toMatch(/Crash it too/);
    expect(check({ ...base, leader: null, running: 2, failed: 'too-few' }).note).toMatch(
      /Bring back/,
    );
    const wasteful = { ...outage, stuck: true };
    expect(check({ ...base, lastOutage: wasteful }).note).toMatch(/fewer servers/);
  });

  it('say which way the timers are off', () => {
    const { check } = quickNotJumpy;
    expect(check({ ...base, needless: 1, waitMs: 500 }).note).toMatch(/Too jumpy/);
    expect(check({ ...base, lastOutage: outage }).note).toMatch(/took 5.2 s.*waiting/);
    expect(check({ ...base, lastOutage: { ...outage, splits: 1 } }).note).toMatch(/split/);
  });
});

describe('raft election tracker and narration', () => {
  it('reports every interval', () => {
    const tracker = createRaftTracker();
    const snapshot = createRaftCluster().snapshot();
    expect(tracker.observe(snapshot, REPORT_INTERVAL_MS / 2)).toBeNull();
    expect(tracker.observe(snapshot, REPORT_INTERVAL_MS / 2)).not.toBeNull();
    expect(tracker.observe(snapshot, REPORT_INTERVAL_MS / 2)).toBeNull();
  });

  it('tells who leads, who is missing and who missed the news', () => {
    const cluster = createRaftCluster();
    const untilLeader = () => {
      while (cluster.snapshot().leader === null) cluster.tick();
    };
    expect(describeRaft(cluster.snapshot())).toMatch(/No leader.*All 5 servers/);
    untilLeader();
    expect(describeRaft(cluster.snapshot())).toMatch(/Server [A-E] leads in term 1/);
    cluster.freezeLeader();
    untilLeader();
    expect(describeRaft(cluster.snapshot())).toMatch(/4 of 5 servers are running: [A-E] is frozen/);
    cluster.bringBack();
    expect(describeRaft(cluster.snapshot())).toMatch(/still thinks it leads/);
  });
});
