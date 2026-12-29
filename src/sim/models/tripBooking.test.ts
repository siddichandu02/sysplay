/**
 * Distributed transactions lesson model: two-phase commit and its stuck desk,
 * sagas and their undo steps, and the throughput of each.
 */
import { describe, expect, it } from 'vitest';
import { replay } from '../engine';
import { createRng } from '../random';
import {
  createTripBooking,
  createTripModel,
  type TripBooking,
  type TripPlan,
  type TripSnapshot,
} from './tripBooking';

const SEEDS = [7, 11, 23, 42, 99];

function until(desk: TripBooking, when: (snapshot: TripSnapshot) => boolean): TripSnapshot {
  for (let i = 0; i < 4000; i += 1) {
    const snapshot = desk.snapshot();
    if (when(snapshot)) return snapshot;
    desk.tick();
  }
  throw new Error('It never happened');
}

/** Bars of one trip, in the order they started. */
const barsOf = ({ work }: TripSnapshot, trip: number) => work.filter((one) => one.trip === trip);

describe('two-phase commit', () => {
  it('asks everybody at once and books everything at the same moment', () => {
    const desk = createTripBooking();
    const held = until(desk, ({ holding }) => holding === 3);
    expect(held).toMatchObject({ booked: 0, half: 0 });
    const done = until(desk, ({ booked }) => booked === 1);
    const bars = barsOf(done, 1);
    expect(bars.map(({ result }) => result)).toEqual(['booked', 'booked', 'booked']);
    expect(new Set(bars.map(({ endMs }) => endMs)).size).toBe(1);
    expect(done.finished).toEqual([
      { id: 1, plan: 'commit', booked: true, noCar: false, undone: 0, wasHalf: false },
    ]);
  });

  it('calls everything off after a single no', () => {
    const desk = createTripBooking({ noCarShare: 0.6 });
    const done = until(desk, ({ calledOff }) => calledOff === 1);
    const [trip] = done.finished.slice(-1);
    expect(trip).toMatchObject({ booked: false, noCar: true, undone: 0, wasHalf: false });
    const results = barsOf(done, trip?.id ?? 0).map(({ service, result }) => [service, result]);
    expect(results).toContainEqual([0, 'off']);
    expect(results).toContainEqual([1, 'off']);
    expect(results).toContainEqual([2, 'no']);
  });

  it('leaves every service stuck when the desk crashes after the votes', () => {
    for (const seed of SEEDS) {
      const desk = createTripBooking({ seed });
      desk.sim.runFor(4000);
      desk.crash();
      until(desk, (snapshot) => snapshot.desk === 'down');
      desk.sim.runFor(10_000);
      const stuck = desk.snapshot();
      expect(stuck.holding).toBe(3);
      expect(stuck.half).toBe(0);
      expect(stuck.outage?.longestWaitMs).toBeGreaterThan(4000);

      // Nothing was decided, so the desk calls the trip off and everybody moves on.
      const before = stuck.calledOff;
      desk.restart();
      until(desk, ({ calledOff }) => calledOff > before);
      until(desk, ({ waitMs }) => waitMs === 0);
      expect(desk.snapshot().half).toBe(0);
    }
  });
});

describe('a saga', () => {
  it('books one step after the other, each for real', () => {
    const desk = createTripBooking({ plan: 'saga' });
    const halfway = until(desk, ({ half }) => half === 1);
    expect(barsOf(halfway, 1).map(({ result }) => result)).toEqual(['booked']);
    const done = until(desk, ({ booked }) => booked === 1);
    const bars = barsOf(done, 1);
    expect(bars.map(({ service }) => service)).toEqual([0, 1, 2]);
    for (const [at, bar] of bars.slice(1).entries()) {
      expect(bar.startMs).toBeGreaterThan(bars[at]?.endMs ?? Infinity);
    }
    expect(done.holding).toBe(0);
  });

  it('undoes its steps in reverse when a later one fails', () => {
    const desk = createTripBooking({ plan: 'saga', noCarShare: 0.6 });
    const done = until(desk, ({ calledOff }) => calledOff === 1);
    const trip = done.finished.at(-1);
    expect(trip).toMatchObject({ booked: false, noCar: true, undone: 2, wasHalf: true });
    const bars = barsOf(done, trip?.id ?? 0);
    expect(bars.map(({ service, kind }) => [service, kind])).toEqual([
      [0, 'book'],
      [1, 'book'],
      [2, 'book'],
      [1, 'undo'],
      [0, 'undo'],
    ]);
    expect(bars.map(({ result }) => result)).toEqual(['undone', 'undone', 'no', 'done', 'done']);
  });

  it('has nothing to undo if the step that can fail comes first', () => {
    const desk = createTripBooking({ plan: 'saga', noCarShare: 0.6, carStep: 'first' });
    const done = until(desk, ({ calledOff }) => calledOff === 3);
    for (const trip of done.finished.filter(({ booked }) => !booked)) {
      expect(trip).toMatchObject({ undone: 0, wasHalf: false });
    }
  });

  it('never makes walk-ins wait for a crashed desk, and goes on afterwards', () => {
    for (const seed of SEEDS) {
      const desk = createTripBooking({ seed, plan: 'saga' });
      desk.sim.runFor(4000);
      desk.crash();
      until(desk, (snapshot) => snapshot.desk === 'down');
      desk.sim.runFor(10_000);
      const { half, holding, outage, booked } = desk.snapshot();
      expect(half).toBeGreaterThan(0);
      expect(holding).toBe(0);
      expect(outage?.longestWaitMs).toBeLessThan(2000);
      desk.restart();
      until(desk, (snapshot) => snapshot.booked >= booked + half);
      expect(desk.snapshot().calledOff).toBe(0);
    }
  });
});

describe('the travel desk', () => {
  it('keeps up with more trips as a saga than with locks', () => {
    const total = (plan: TripPlan) =>
      SEEDS.reduce((sum, seed) => {
        const desk = createTripBooking({ seed, plan, tripsPerSecond: 0.8 });
        desk.sim.runFor(60_000);
        return sum + desk.snapshot().booked;
      }, 0);
    expect(total('saga')).toBeGreaterThan(total('commit') * 1.3);
  });

  it('finds no car for exactly the share that was set', () => {
    const desk = createTripBooking({ plan: 'saga', noCarShare: 0.3 });
    const done = until(desk, ({ booked, calledOff }) => booked + calledOff >= 20);
    expect(done.calledOff).toBeGreaterThanOrEqual(5);
    expect(done.calledOff).toBeLessThanOrEqual(6);
  });

  it('only crashes once at a time', () => {
    const desk = createTripBooking();
    desk.restart();
    expect(desk.snapshot().desk).toBe('up');
    desk.crash();
    expect(desk.snapshot().desk).toBe('crashing');
    until(desk, (snapshot) => snapshot.desk === 'down');
    desk.crash();
    expect(desk.snapshot().desk).toBe('down');
  });
});

describe('random play', () => {
  it('never leaves a trip half done for good, whatever happens', () => {
    for (let seed = 1; seed <= 40; seed += 1) {
      const rng = createRng(seed);
      const desk = createTripBooking({ seed, plan: rng.next() < 0.5 ? 'commit' : 'saga' });
      for (let i = 0; i < 40; i += 1) {
        desk.sim.runFor(rng.next() * 4000);
        if (rng.next() < 0.4) desk.crash();
        if (rng.next() < 0.5) desk.restart();
        if (rng.next() < 0.2) desk.setPlan(rng.next() < 0.5 ? 'commit' : 'saga');
        if (rng.next() < 0.2) desk.setCarStep(rng.next() < 0.5 ? 'first' : 'last');
        if (rng.next() < 0.2) desk.setNoCarShare(rng.next() * 0.6);
        if (rng.next() < 0.2) desk.setTripsPerSecond(0.2 + rng.next() * 0.6);
        const { finished, work } = desk.snapshot();
        for (const trip of finished) {
          if (trip.plan === 'commit') expect(trip.wasHalf).toBe(false);
          // Every bar of a finished trip is settled, and all of them agree.
          const bars = work.filter((one) => one.trip === trip.id && one.kind === 'book');
          if (trip.booked) expect(bars.every(({ result }) => result === 'booked')).toBe(true);
          else expect(bars.some(({ result }) => result === 'booked')).toBe(false);
        }
        // A service never does two things at once.
        for (const service of [0, 1, 2]) {
          const bars = work.filter((one) => one.service === service);
          bars.slice(1).forEach(({ startMs }, at) => {
            expect(startMs).toBeGreaterThanOrEqual(bars[at]?.endMs ?? Infinity);
          });
        }
      }
      // With the desk back for good, no trip stays open forever.
      desk.setTripsPerSecond(0.2);
      if (desk.snapshot().desk === 'crashing') until(desk, (one) => one.desk === 'down');
      desk.restart();
      const { booked, calledOff } = desk.snapshot();
      until(desk, (one) => one.booked + one.calledOff >= booked + calledOff + 6);
    }
  });

  it('replays the same from the same seed and inputs', () => {
    const desk = createTripBooking({ seed: 5 });
    desk.sim.runFor(3000);
    desk.crash();
    desk.sim.runFor(8000);
    desk.restart();
    desk.setPlan('saga');
    desk.sim.runFor(8000);
    const again = replay(createTripModel({ seed: 5 }), 5, desk.sim.inputs(), desk.sim.tick);
    expect(again.snapshot()).toEqual(desk.snapshot());
  });
});
