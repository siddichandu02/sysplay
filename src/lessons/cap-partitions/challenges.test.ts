/**
 * CAP challenges, played on the real sim over many seeds: only the right rule
 * gets through each cut line. Also the hint notes, the tracker and the
 * narration.
 */
import { describe, expect, it } from 'vitest';
import { createTicketOffices, type CutRule } from '../../sim/models/ticketOffices';
import type { Challenge, ChallengeStatus } from '../types';
import { neverSayNo, openAndRight, sitItOut, type TicketMetrics } from './challenges';
import { describeOffices } from './narration';
import { createTicketTracker, REPORT_INTERVAL_MS } from './tracker';

/** Seeds and warm-up times to play each case with, so a pass is never down to luck. */
const SEEDS = [7, 11, 23, 42, 99];
const WARM_UPS_MS = [0, 6350];
const CASES = SEEDS.length * WARM_UPS_MS.length;
const PLAY_MS = 90_000;
/** Time between two cuts. */
const REST_MS = 2000;

interface Plan {
  rule: CutRule;
  patienceMs?: number;
  customersPerSecond?: number;
  /** How long each cut lasts. */
  cutMs: number;
}

/** Cuts and reconnects over and over until the challenge is won or time is up. */
function play(
  challenge: Challenge<TicketMetrics>,
  { cutMs, ...config }: Plan,
  seed: number,
  warmMs: number,
): boolean {
  const offices = createTicketOffices({ seed, ...config });
  const tracker = createTicketTracker();
  offices.sim.runFor(warmMs);
  let status: ChallengeStatus = { progress: 0, done: false, note: '' };
  let restMs = REST_MS;
  for (let t = 0; t < PLAY_MS && !status.done; t += REPORT_INTERVAL_MS) {
    offices.sim.runFor(REPORT_INTERVAL_MS);
    const snapshot = offices.snapshot();
    const metrics = tracker.observe(snapshot, REPORT_INTERVAL_MS);
    if (metrics) status = challenge.check(metrics);
    if (snapshot.phase === 'cut') {
      if ((snapshot.record?.lengthMs ?? 0) >= cutMs) offices.reconnect();
      restMs = REST_MS;
    } else if (snapshot.phase === 'whole') {
      restMs -= REPORT_INTERVAL_MS;
      if (restMs <= 0) offices.cut();
    }
  }
  return status.done;
}

/** Plays every seed and warm-up; returns how many cases finished. */
function passes(challenge: Challenge<TicketMetrics>, plan: Plan): number {
  return SEEDS.flatMap((seed) =>
    WARM_UPS_MS.map((warmMs) => play(challenge, plan, seed, warmMs)),
  ).filter(Boolean).length;
}

describe('CAP challenges on the real sim', () => {
  it('only selling anyway sends nobody home', () => {
    for (const customersPerSecond of [0.7, 1.5]) {
      const plan = { cutMs: 25_000, customersPerSecond };
      expect(passes(neverSayNo, { ...plan, rule: 'sell' })).toBe(CASES);
      expect(passes(neverSayNo, { ...plan, rule: 'share' })).toBe(0);
      expect(passes(neverSayNo, { ...plan, rule: 'refuse' })).toBe(0);
    }
  });

  it('only fixed shares sell enough tickets without a double', () => {
    for (const customersPerSecond of [0.3, 0.7, 1.5]) {
      // Long enough for the slowest traffic, which needs up to 70 s.
      const plan = { cutMs: 85_000, customersPerSecond };
      expect(passes(openAndRight, { ...plan, rule: 'share' })).toBe(CASES);
      expect(passes(openAndRight, { ...plan, rule: 'sell' })).toBe(0);
      expect(passes(openAndRight, { ...plan, rule: 'refuse' })).toBe(0);
    }
  });

  it('only patience gets through a cut without a decision', () => {
    for (const rule of ['refuse', 'sell', 'share'] as const) {
      expect(passes(sitItOut, { rule, cutMs: 6000, patienceMs: 8000 })).toBe(CASES);
      expect(passes(sitItOut, { rule, cutMs: 6000 })).toBe(0);
      // Patience alone isn't enough: it ends at some point.
      expect(passes(sitItOut, { rule, cutMs: 15_000, patienceMs: 8000 })).toBe(0);
    }
  });
});

describe('CAP challenge notes', () => {
  const metricsAfter = (rule: CutRule, ms: number, patienceMs = 2000) => {
    const offices = createTicketOffices({ rule, patienceMs });
    offices.sim.runFor(3000);
    offices.cut();
    offices.sim.runFor(ms);
    return offices.snapshot();
  };
  const fresh = createTicketOffices().snapshot();

  it('say what went wrong and what to do next', () => {
    expect(neverSayNo.check(fresh).note).toMatch(/cut the line/);
    expect(neverSayNo.check(metricsAfter('refuse', 6000)).note).toMatch(/sent home/);
    expect(neverSayNo.check(metricsAfter('sell', 6000)).note).toMatch(/of 16 sold/);
    expect(neverSayNo.check(metricsAfter('sell', 25_000)).note).toMatch(/Now reconnect/);
    expect(openAndRight.check(fresh).note).toMatch(/both be safe/);
    expect(openAndRight.check(metricsAfter('refuse', 6000)).note).toMatch(/nothing is sold/);
    expect(openAndRight.check(metricsAfter('sell', 20_000)).note).toMatch(/sold twice/);
    expect(openAndRight.check(metricsAfter('share', 6000)).note).toMatch(/none twice/);
    expect(sitItOut.check(fresh).note).toMatch(/stop waiting/);
    expect(sitItOut.check(metricsAfter('refuse', 6000)).note).toMatch(/ran out of patience/);
    expect(sitItOut.check(metricsAfter('refuse', 2500, 8000)).note).toMatch(/Hold on/);
    expect(sitItOut.check(metricsAfter('refuse', 6000, 8000)).note).toMatch(/Long enough/);
  });
});

describe('CAP tracker and narration', () => {
  it('reports every interval', () => {
    const tracker = createTicketTracker();
    const snapshot = createTicketOffices().snapshot();
    expect(tracker.observe(snapshot, REPORT_INTERVAL_MS / 2)).toBeNull();
    expect(tracker.observe(snapshot, REPORT_INTERVAL_MS / 2)).not.toBeNull();
    expect(tracker.observe(snapshot, REPORT_INTERVAL_MS / 2)).toBeNull();
  });

  it('tells what the offices do and what it costs', () => {
    const offices = createTicketOffices({ rule: 'sell' });
    const says = () => describeOffices(offices.snapshot());
    expect(says()).toMatch(/both seat plans agree/);
    offices.cut();
    offices.sim.runFor(15_000);
    expect(says()).toMatch(/line is cut\. Both offices sell.*differ in \d+ seats.*Sold twice/);
    offices.reconnect();
    expect(says()).toMatch(/compare their plans/);
    while (offices.snapshot().phase !== 'whole') offices.tick();
    expect(says()).toMatch(/Sold twice in the last cut: \d+ seat/);
  });
});
