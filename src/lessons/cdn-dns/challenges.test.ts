/**
 * CDN and DNS challenges, played on the real sim over many seeds: only a short
 * DNS TTL, a purge or coalescing passes its challenge. Also the hint notes,
 * the tracker and the narration.
 */
import { describe, expect, it } from 'vitest';
import {
  createEdgeNetwork,
  type CityIndex,
  type EdgeConfig,
  type EdgeNetwork,
} from '../../sim/models/edgeNetwork';
import type { Challenge, ChallengeStatus } from '../types';
import { backOnline, calmLaunch, freshUpdate, type EdgeMetrics } from './challenges';
import { describeNetwork } from './narration';
import { createEdgeTracker, REPORT_INTERVAL_MS } from './tracker';

/** Seeds and warm-up times to play each case with, so a pass is never down to luck. */
const SEEDS = [7, 11, 23, 42, 99];
const WARM_UPS_MS = [6000, 23_350];
const CASES = SEEDS.length * WARM_UPS_MS.length;
const PLAY_MS = 40_000;

interface Plan extends Partial<EdgeConfig> {
  /** What the learner does once, right after the settings. */
  act: (network: EdgeNetwork) => void;
}

/** Warms up with the defaults, then plays a plan until the challenge is won or time is up. */
function play(
  challenge: Challenge<EdgeMetrics>,
  { act, ...config }: Plan,
  seed: number,
  warmMs: number,
): boolean {
  const network = createEdgeNetwork({ seed });
  const tracker = createEdgeTracker();
  network.sim.runFor(warmMs);
  if (config.dnsTtlMs) network.setDnsTtl(config.dnsTtlMs);
  if (config.edgeTtlMs) network.setEdgeTtl(config.edgeTtlMs);
  if (config.coalesce !== undefined) network.setCoalesce(config.coalesce);
  if (config.visitorsPerSecond) network.setVisitorsPerSecond(config.visitorsPerSecond);
  // New settings count for new answers and copies; let them come in first.
  network.sim.runFor(Math.max(config.dnsTtlMs ?? 0, config.edgeTtlMs ?? 0) > 0 ? 32_000 : 0);
  act(network);
  let status: ChallengeStatus = { progress: 0, done: false, note: '' };
  for (let t = 0; t < PLAY_MS && !status.done; t += REPORT_INTERVAL_MS) {
    network.sim.runFor(REPORT_INTERVAL_MS);
    const metrics = tracker.observe(network.snapshot(), REPORT_INTERVAL_MS);
    if (metrics) status = challenge.check(metrics);
  }
  return status.done;
}

/** Plays every seed and warm-up; returns how many cases finished. */
function passes(challenge: Challenge<EdgeMetrics>, plan: Plan): number {
  return SEEDS.flatMap((seed) =>
    WARM_UPS_MS.map((warmMs) => play(challenge, plan, seed, warmMs)),
  ).filter(Boolean).length;
}

const breaking = (edge: CityIndex) => (network: EdgeNetwork) => network.breakEdge(edge);
const publish = (network: EdgeNetwork) => network.publish();
const publishAndPurge = (network: EdgeNetwork) => {
  network.publish();
  network.purge();
};
const launch = (network: EdgeNetwork) => network.launch();

describe('cdn challenges on the real sim', () => {
  it('only a short DNS TTL moves visitors off a broken edge in time', () => {
    for (const edge of [0, 2] as const) {
      expect(passes(backOnline, { dnsTtlMs: 4000, act: breaking(edge) })).toBe(CASES);
      expect(passes(backOnline, { dnsTtlMs: 5000, act: breaking(edge) })).toBe(0);
      expect(passes(backOnline, { act: breaking(edge) })).toBe(0);
    }
  });

  it('only a purge gets an update out quickly while copies live long', () => {
    expect(passes(freshUpdate, { act: publishAndPurge })).toBe(CASES);
    expect(passes(freshUpdate, { edgeTtlMs: 60_000, act: publishAndPurge })).toBe(CASES);
    expect(passes(freshUpdate, { act: publish })).toBe(0);
    expect(passes(freshUpdate, { edgeTtlMs: 2000, act: publish })).toBe(0);
    expect(passes(freshUpdate, { edgeTtlMs: 2000, act: publishAndPurge })).toBe(0);
  });

  it('only coalescing keeps a launch to one trip per edge', () => {
    expect(passes(calmLaunch, { coalesce: true, act: launch })).toBe(CASES);
    expect(passes(calmLaunch, { act: launch })).toBe(0);
    expect(passes(calmLaunch, { coalesce: true, visitorsPerSecond: 1, act: launch })).toBe(CASES);
    // Copies that run out during the launch send the edges back again.
    expect(passes(calmLaunch, { coalesce: true, edgeTtlMs: 2000, act: launch })).toBe(0);
  });
});

describe('cdn challenge notes', () => {
  const after = (config: Partial<EdgeConfig>, act: (network: EdgeNetwork) => void, ms: number) => {
    const network = createEdgeNetwork(config);
    network.sim.runFor(8000);
    act(network);
    network.sim.runFor(ms);
    return network.snapshot();
  };
  const nothing = () => undefined;

  it('say what went wrong and what to do next', () => {
    expect(backOnline.check(after({}, nothing, 0)).note).toMatch(/How long/);
    expect(backOnline.check(after({}, breaking(2), 0)).note).toMatch(/right after/);
    expect(backOnline.check(after({}, breaking(2), 3000)).note).toMatch(/old answer/);
    expect(backOnline.check(after({}, breaking(2), 9000)).note).toMatch(/dead edge/);
    expect(backOnline.check(after({}, breaking(2), 30_000)).note).toMatch(/^It took 20\.6 s/);
    expect(freshUpdate.check(after({}, nothing, 0)).note).toMatch(/Publish an update/);
    expect(freshUpdate.check(after({ edgeTtlMs: 5000 }, publish, 0)).note).toMatch(/only 5 s/);
    expect(freshUpdate.check(after({}, publish, 6000)).note).toMatch(/old version/);
    expect(freshUpdate.check(after({}, publishAndPurge, 1000)).note).toMatch(/update is out/);
    expect(calmLaunch.check(after({}, nothing, 0)).note).toMatch(/Launch a new file/);
    expect(calmLaunch.check(after({}, launch, 3000)).note).toMatch(/all the way/);
    expect(calmLaunch.check(after({ coalesce: true }, launch, 3000)).note).toMatch(/so far/);
    expect(calmLaunch.check(after({ coalesce: true, edgeTtlMs: 1000 }, launch, 5000)).note).toMatch(
      /ran out/,
    );
  });
});

describe('cdn tracker and narration', () => {
  it('reports every interval', () => {
    const tracker = createEdgeTracker();
    const snapshot = createEdgeNetwork().snapshot();
    expect(tracker.observe(snapshot, REPORT_INTERVAL_MS / 2)).toBeNull();
    expect(tracker.observe(snapshot, REPORT_INTERVAL_MS / 2)).not.toBeNull();
    expect(tracker.observe(snapshot, REPORT_INTERVAL_MS / 2)).toBeNull();
  });

  it('tells where visitors go and what is wrong', () => {
    const network = createEdgeNetwork({ dnsTtlMs: 3000 });
    network.sim.runFor(20_000);
    const says = () => describeNetwork(network.snapshot());
    expect(says()).toMatch(/\d+% of visitors get their file from an edge/);
    network.breakEdge(2);
    expect(says()).toMatch(/about to break/);
    network.sim.runFor(1500);
    expect(says()).toMatch(/send visitors into nothing/);
    network.sim.runFor(4000);
    expect(says()).toMatch(/next nearest edge/);
    network.publish();
    expect(says()).toMatch(/version 2, but 2 edges still hand out older copies/);
    network.launch();
    expect(says()).toMatch(/new file is out/);
  });
});
