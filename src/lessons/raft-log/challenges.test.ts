/**
 * Raft log challenges, played on the real sim over many seeds: a leader
 * without a majority, missing followers, and a crash between copy and answer.
 * Also the notes, the tracker and the narration.
 */
import { describe, expect, it } from 'vitest';
import { createLogCluster, type LogCluster, type LogSnapshot } from '../../sim/models/raftLog';
import type { Challenge, ChallengeStatus } from '../types';
import { lastWords, nobodyNotices, talkingToItself, type LogMetrics } from './challenges';
import { describeLog } from './narration';
import { createLogTracker, REPORT_INTERVAL_MS } from './tracker';

/** Seeds and warm-up times to play each case with, so a pass is never down to luck. */
const SEEDS = [7, 11, 23, 42, 99];
const WARM_UPS_MS = [0, 6350];
const CASES = SEEDS.length * WARM_UPS_MS.length;
const PLAY_MS = 90_000;

/** What a learner does on seeing a report. `t` is the time since the start. */
type Player = (cluster: LogCluster, snapshot: LogSnapshot, t: number) => void;

function play(
  challenge: Challenge<LogMetrics>,
  player: Player,
  seed: number,
  warmMs: number,
  writesPerSecond: number,
): boolean {
  const cluster = createLogCluster({ seed, writesPerSecond });
  const tracker = createLogTracker();
  cluster.sim.runFor(warmMs);
  let status: ChallengeStatus = { progress: 0, done: false, note: '' };
  for (let t = 0; t < PLAY_MS && !status.done; t += REPORT_INTERVAL_MS) {
    cluster.sim.runFor(REPORT_INTERVAL_MS);
    const snapshot = cluster.snapshot();
    const metrics = tracker.observe(snapshot, REPORT_INTERVAL_MS);
    if (metrics) status = challenge.check(metrics);
    player(cluster, snapshot, t);
  }
  return status.done;
}

/** Plays every seed and warm-up; returns how many cases finished. */
function passes(challenge: Challenge<LogMetrics>, player: Player, writesPerSecond = 1): number {
  return SEEDS.flatMap((seed) =>
    WARM_UPS_MS.map((warmMs) => play(challenge, player, seed, warmMs, writesPerSecond)),
  ).filter(Boolean).length;
}

const nothing: Player = () => {};
/** Does one thing at the start and another one after `ms`, over and over. */
const alternate =
  (ms: number, first: (c: LogCluster) => void, second: (c: LogCluster) => void): Player =>
  (cluster, _, t) => {
    if (t % (2 * ms) === 0) first(cluster);
    else if (t % ms === 0) second(cluster);
  };

const reconnect = (cluster: LogCluster) => cluster.reconnect();
const restartAll = (cluster: LogCluster) => {
  for (let i = 0; i < 5; i += 1) cluster.bringBack();
};

describe('raft log challenges on the real sim', () => {
  it('only a leader without a majority collects writes in vain', () => {
    expect(passes(talkingToItself, nothing)).toBe(0);
    for (const rate of [1, 3]) {
      const followers = alternate(15_000, (c) => c.cutOffFollowers(), reconnect);
      expect(passes(talkingToItself, followers, rate)).toBe(0);
      const crash = alternate(15_000, (c) => c.crashLeader(), restartAll);
      expect(passes(talkingToItself, crash, rate)).toBe(0);
    }
    const leader = alternate(15_000, (c) => c.cutOffLeader(), reconnect);
    expect(passes(talkingToItself, leader)).toBe(CASES);
  });

  it('clients miss the leader, but not two followers', () => {
    const crashTwo = (cluster: LogCluster) => {
      cluster.crashFollower();
      cluster.crashFollower();
    };
    const leaderToo = (cluster: LogCluster) => {
      cluster.crashFollower();
      cluster.crashLeader();
    };
    for (const rate of [0.5, 1, 3]) {
      expect(passes(nobodyNotices, nothing, rate)).toBe(0);
      const cutLeader = alternate(20_000, (c) => c.cutOffLeader(), reconnect);
      expect(passes(nobodyNotices, cutLeader, rate)).toBe(0);
      expect(passes(nobodyNotices, alternate(20_000, leaderToo, restartAll), rate)).toBe(0);
      expect(passes(nobodyNotices, alternate(20_000, crashTwo, restartAll), rate)).toBe(CASES);
      const cutTwo = alternate(20_000, (c) => c.cutOffFollowers(), reconnect);
      expect(passes(nobodyNotices, cutTwo, rate)).toBe(CASES);
    }
  });

  it('a write survives its leader if the crash comes between copy and answer', () => {
    const crashWhen =
      (ripe: (snapshot: LogSnapshot) => boolean): Player =>
      (cluster, snapshot) => {
        if (snapshot.running === 5 && snapshot.leader !== null && ripe(snapshot)) {
          cluster.crashLeader();
        }
      };
    expect(passes(lastWords, nothing)).toBe(0);
    expect(
      passes(
        lastWords,
        crashWhen(({ waiting }) => waiting === 0),
      ),
    ).toBe(0);
    expect(
      passes(
        lastWords,
        crashWhen(({ unannounced }) => unannounced > 0),
      ),
    ).toBe(CASES);
  });
});

describe('raft log challenge notes', () => {
  const metricsAfter = (act: (cluster: LogCluster) => void, ms: number) => {
    const cluster = createLogCluster();
    cluster.sim.runFor(3000);
    act(cluster);
    cluster.sim.runFor(ms);
    return cluster.snapshot();
  };

  it('follow the old leader until its writes are gone', () => {
    const { check } = talkingToItself;
    expect(check(metricsAfter(() => {}, 0)).note).toMatch(/three copies/);
    expect(check(metricsAfter((c) => c.cutOffFollowers(), 3000)).note).toMatch(/still reaches/);
    expect(check(metricsAfter((c) => c.cutOffLeader(), 2000)).note).toMatch(/their own leader/);
    expect(check(metricsAfter((c) => c.cutOffLeader(), 15_000)).note).toMatch(/Reconnect/);
  });

  it('count down while nobody notices', () => {
    const { check } = nobodyNotices;
    expect(check(metricsAfter((c) => c.crashFollower(), 1000)).note).toMatch(/another one/);
    expect(check(metricsAfter((c) => c.cutOffFollowers(), 5000)).note).toMatch(/10 s to go/);
    expect(check(metricsAfter((c) => c.cutOffFollowers(), 16_000)).note).toMatch(/bring both/);
    expect(check(metricsAfter((c) => c.cutOffLeader(), 4000)).note).toMatch(/too long/);
  });

  it('say when the moment has come', () => {
    const cluster = createLogCluster();
    expect(lastWords.check(cluster.snapshot()).note).toMatch(/Pause/);
    while (cluster.snapshot().unannounced === 0) cluster.tick();
    expect(lastWords.check(cluster.snapshot()).note).toMatch(/Now!/);
    cluster.crashLeader();
    expect(lastWords.check(cluster.snapshot()).note).toMatch(/next leader/);
  });
});

describe('raft log tracker and narration', () => {
  it('reports every interval', () => {
    const tracker = createLogTracker();
    const snapshot = createLogCluster().snapshot();
    expect(tracker.observe(snapshot, REPORT_INTERVAL_MS / 2)).toBeNull();
    expect(tracker.observe(snapshot, REPORT_INTERVAL_MS / 2)).not.toBeNull();
    expect(tracker.observe(snapshot, REPORT_INTERVAL_MS / 2)).toBeNull();
  });

  it('tells who leads, what is confirmed and who is missing', () => {
    const cluster = createLogCluster();
    const says = () => describeLog(cluster.snapshot());
    expect(says()).toMatch(/Server A leads and confirms writes.*All five logs agree/);
    cluster.cutOffLeader();
    expect(says()).toMatch(/reaches only 2 of 5.*A and E are alone/);
    while (cluster.snapshot().formerLeader === null) cluster.tick();
    expect(says()).toMatch(/A still leads an older term/);
    cluster.reconnect();
    while (!cluster.snapshot().inStep) cluster.tick();
    cluster.crashLeader();
    expect(says()).toMatch(/No leader.*Crashed/);
  });
});
