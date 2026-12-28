/**
 * Paper roll scene for distributed transactions: a steady pace, room for the
 * longest line at each service, bars that glide and are forgotten, and what
 * a crash leaves behind.
 */
import { describe, expect, it } from 'vitest';
import {
  createTripBooking,
  HISTORY_MS,
  type TripBooking,
  type TripSnapshot,
} from '../../sim/models/tripBooking';
import {
  createTripVisuals,
  lineSpot,
  paperX,
  TRIP_SCENE_HEIGHT,
  tripStatus,
  updateTripVisuals,
} from './tripScene';

function until(desk: TripBooking, when: (snapshot: TripSnapshot) => boolean): TripSnapshot {
  for (let i = 0; i < 4000; i += 1) {
    const snapshot = desk.snapshot();
    if (when(snapshot)) return snapshot;
    desk.tick();
  }
  throw new Error('It never happened');
}

describe('the paper', () => {
  it('moves at a steady pace and ends before the model forgets', () => {
    const now = 60_000;
    const pace = paperX(now, now) - paperX(now - 1000, now);
    expect(paperX(now - 1000, now) - paperX(now - 2000, now)).toBeCloseTo(pace, 6);
    expect(paperX(now - HISTORY_MS, now)).toBeLessThan(0);
  });

  it('has room for the longest line at every service', () => {
    for (const service of [0, 1, 2] as const) {
      const { x, y } = lineSpot(service, 8);
      expect(x).toBeGreaterThan(150);
      expect(y).toBeLessThan(TRIP_SCENE_HEIGHT - 25);
    }
  });
});

describe('trip visuals', () => {
  it('start in place and then glide', () => {
    const desk = createTripBooking();
    const visuals = createTripVisuals();
    const held = until(desk, ({ holding }) => holding === 3);
    updateTripVisuals(visuals, held, 16);
    const bar = held.work.find(({ heldMs }) => heldMs !== null);
    expect(visuals.bars.get(bar?.id ?? -1)?.held).toBeCloseTo(1, 5);

    const booked = until(desk, (snapshot) => snapshot.booked === 1);
    updateTripVisuals(visuals, booked, 16);
    const solid = visuals.bars.get(bar?.id ?? -1)?.solid ?? 0;
    expect(solid).toBeGreaterThan(0);
    expect(solid).toBeLessThan(0.5);
  });

  it('forget bars and people that are gone', () => {
    const desk = createTripBooking({ tripsPerSecond: 0.8 });
    const visuals = createTripVisuals();
    for (let i = 0; i < 1200; i += 1) {
      desk.tick();
      updateTripVisuals(visuals, desk.snapshot(), 50);
    }
    const { work, lines } = desk.snapshot();
    expect(visuals.bars.size).toBe(work.length);
    // Somebody may still be on the way in.
    expect(visuals.people.size).toBeLessThanOrEqual(lines.flat().length + 3);
  });

  it('let the desk go dark slowly', () => {
    const desk = createTripBooking();
    const visuals = createTripVisuals();
    updateTripVisuals(visuals, desk.snapshot(), 16);
    desk.crash();
    const down = until(desk, (snapshot) => snapshot.desk === 'down');
    updateTripVisuals(visuals, down, 100);
    expect(visuals.life).toBeGreaterThan(0.5);
    for (let i = 0; i < 40; i += 1) updateTripVisuals(visuals, down, 100);
    expect(visuals.life).toBeLessThan(0.02);
  });
});

describe('trip status', () => {
  it('says what a crash leaves behind', () => {
    expect(tripStatus({ desk: 'up', holding: 3, half: 0 })).toBeNull();
    expect(tripStatus({ desk: 'down', holding: 3, half: 0 })?.[1]).toBe('3 services stuck');
    expect(tripStatus({ desk: 'down', holding: 0, half: 1 })?.[1]).toBe('1 trip half booked');
    expect(tripStatus({ desk: 'down', holding: 0, half: 0 })?.[1]).toBe('nothing left open');
  });
});
