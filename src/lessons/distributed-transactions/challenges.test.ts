/**
 * Distributed transaction challenges, played on the real sim over many seeds:
 * when a saga or two-phase commit is the only answer. Also the hint notes, the
 * tracker and the narration.
 */
import { describe, expect, it } from 'vitest';
import { createTripBooking, type TripConfig } from '../../sim/models/tripBooking';
import type { Challenge, ChallengeStatus } from '../types';
import { allOrNothing, nobodyWaits, nothingToUndo, type TripMetrics } from './challenges';
import { describeDesk } from './narration';
import { createTripTracker, REPORT_INTERVAL_MS } from './tracker';

/** Seeds and warm-up times to play each case with, so a pass is never down to luck. */
const SEEDS = [7, 11, 23, 42, 99];
const WARM_UPS_MS = [0, 6350];
const CASES = SEEDS.length * WARM_UPS_MS.length;
const PLAY_MS = 90_000;
/** How long the desk stays up and down in a play with crashes. */
const UP_MS = 2000;
const DOWN_MS = 12_000;

interface Plan extends Partial<TripConfig> {
  /** Crash the desk over and over. */
  crashes?: boolean;
}

/** Warms up with the defaults, then plays a plan until the challenge is won or time is up. */
function play(
  challenge: Challenge<TripMetrics>,
  { crashes = false, ...config }: Plan,
  seed: number,
  warmMs: number,
): boolean {
  const desk = createTripBooking({ seed });
  const tracker = createTripTracker();
  desk.sim.runFor(warmMs);
  if (config.plan) desk.setPlan(config.plan);
  if (config.carStep) desk.setCarStep(config.carStep);
  if (config.noCarShare !== undefined) desk.setNoCarShare(config.noCarShare);
  if (config.tripsPerSecond) desk.setTripsPerSecond(config.tripsPerSecond);
  let status: ChallengeStatus = { progress: 0, done: false, note: '' };
  let upMs = 0;
  for (let t = 0; t < PLAY_MS && !status.done; t += REPORT_INTERVAL_MS) {
    desk.sim.runFor(REPORT_INTERVAL_MS);
    const snapshot = desk.snapshot();
    const metrics = tracker.observe(snapshot, REPORT_INTERVAL_MS);
    if (metrics) status = challenge.check(metrics);
    if (!crashes) continue;
    upMs = snapshot.desk === 'up' ? upMs + REPORT_INTERVAL_MS : 0;
    if (upMs >= UP_MS) desk.crash();
    if (snapshot.desk === 'down' && (snapshot.outage?.lengthMs ?? 0) >= DOWN_MS) desk.restart();
  }
  return status.done;
}

/** Plays every seed and warm-up; returns how many cases finished. */
function passes(challenge: Challenge<TripMetrics>, plan: Plan): number {
  return SEEDS.flatMap((seed) =>
    WARM_UPS_MS.map((warmMs) => play(challenge, plan, seed, warmMs)),
  ).filter(Boolean).length;
}

describe('transaction challenges on the real sim', () => {
  it('only a saga keeps walk-ins out of a crash', () => {
    for (const tripsPerSecond of [0.2, 0.35, 0.8]) {
      const plan = { crashes: true, tripsPerSecond };
      expect(passes(nobodyWaits, { ...plan, plan: 'saga' })).toBe(CASES);
      expect(passes(nobodyWaits, { ...plan, plan: 'commit' })).toBe(0);
    }
    expect(passes(nobodyWaits, { plan: 'saga' })).toBe(0);
  });

  it('only two-phase commit never shows a half booked trip', () => {
    expect(passes(allOrNothing, { plan: 'commit', noCarShare: 0.4 })).toBe(CASES);
    expect(passes(allOrNothing, { plan: 'commit' })).toBe(0);
    expect(passes(allOrNothing, { plan: 'saga', noCarShare: 0.4 })).toBe(0);
    expect(passes(allOrNothing, { plan: 'saga', noCarShare: 0.4, carStep: 'first' })).toBe(0);
  });

  it('only a saga that starts with the car has nothing to undo', () => {
    const plan = { plan: 'saga', noCarShare: 0.4 } as const;
    expect(passes(nothingToUndo, { ...plan, carStep: 'first' })).toBe(CASES);
    expect(passes(nothingToUndo, { ...plan, carStep: 'last' })).toBe(0);
    expect(passes(nothingToUndo, { ...plan, carStep: 'first', noCarShare: 0 })).toBe(0);
    expect(passes(nothingToUndo, { ...plan, plan: 'commit' })).toBe(0);
  });
});

describe('transaction challenge notes', () => {
  const after = (config: Partial<TripConfig>, ms: number) => {
    const desk = createTripBooking(config);
    desk.sim.runFor(ms);
    return desk.snapshot();
  };
  const crashed = (config: Partial<TripConfig>, ms: number) => {
    const desk = createTripBooking(config);
    desk.sim.runFor(3000);
    desk.crash();
    while (desk.snapshot().desk !== 'down') desk.tick();
    desk.sim.runFor(ms);
    return desk.snapshot();
  };

  it('say what went wrong and what to do next', () => {
    expect(nobodyWaits.check(after({}, 1000)).note).toMatch(/never talk to/);
    expect(nobodyWaits.check(crashed({}, 8000)).note).toMatch(/Bring it back/);
    expect(nobodyWaits.check(crashed({ plan: 'saga' }, 5000)).note).toMatch(/get through/);
    expect(nobodyWaits.check(crashed({ plan: 'saga' }, 11_000)).note).toMatch(/half booked/);
    expect(allOrNothing.check(after({ plan: 'saga' }, 9000)).note).toMatch(/step by step/);
    expect(allOrNothing.check(after({}, 20_000)).note).toMatch(/Too easy/);
    expect(allOrNothing.check(after({}, 1000)).note).toMatch(/^0 of 6/);
    expect(nothingToUndo.check(after({}, 1000)).note).toMatch(/Switch over/);
    expect(nothingToUndo.check(after({ plan: 'saga' }, 20_000)).note).toMatch(/Too easy/);
    const trip = {
      id: 4,
      plan: 'saga',
      booked: false,
      noCar: true,
      undone: 2,
      wasHalf: true,
    } as const;
    const note = nothingToUndo.check({ ...after({ plan: 'saga' }, 0), finished: [trip] }).note;
    expect(note).toBe('No car for trip 4, so 2 bookings had to be undone.');
  });
});

describe('transaction tracker and narration', () => {
  it('reports every interval', () => {
    const tracker = createTripTracker();
    const snapshot = createTripBooking().snapshot();
    expect(tracker.observe(snapshot, REPORT_INTERVAL_MS / 2)).toBeNull();
    expect(tracker.observe(snapshot, REPORT_INTERVAL_MS / 2)).not.toBeNull();
    expect(tracker.observe(snapshot, REPORT_INTERVAL_MS / 2)).toBeNull();
  });

  it.each([
    ['commit', /3 services hold a place.*walk-ins wait/],
    ['saga', /go on with their walk-ins\. \d trips? (is|are) half booked/],
  ] as const)('tells what a crash means (%s)', (plan, expected) => {
    const desk = createTripBooking({ plan });
    const says = () => describeDesk(desk.snapshot());
    expect(says()).toMatch(plan === 'commit' ? /asks all three/ : /one step after the other/);
    desk.crash();
    expect(says()).toMatch(/about to crash/);
    while (desk.snapshot().desk !== 'down') desk.tick();
    desk.sim.runFor(5000);
    expect(says()).toMatch(expected);
    desk.restart();
    desk.sim.runFor(12_000);
    expect(says()).toMatch(/\d trips? booked/);
  });
});
