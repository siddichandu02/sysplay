/**
 * CAP lesson model: two ticket offices during a cut line, where the strict
 * rule loses customers and the open rule sells seats twice, checked over
 * random play.
 */
import { describe, expect, it } from 'vitest';
import { replay } from '../engine';
import { createRng } from '../random';
import {
  createTicketModel,
  createTicketOffices,
  SEAT_COUNT,
  SEAT_RINGS,
  shareOf,
  type CutRule,
  type TicketOffices,
  type TicketSnapshot,
} from './ticketOffices';

const SEEDS = [7, 11, 23, 42, 99];

function until(
  offices: TicketOffices,
  when: (snapshot: TicketSnapshot) => boolean,
): TicketSnapshot {
  for (let i = 0; i < 4000; i += 1) {
    const snapshot = offices.snapshot();
    if (when(snapshot)) return snapshot;
    offices.tick();
  }
  throw new Error('It never happened');
}

/** Cuts the line for a while, reconnects, and returns what that did. */
function playCut(rule: CutRule, seed: number, cutMs = 15_000) {
  const offices = createTicketOffices({ seed, rule });
  offices.sim.runFor(3000);
  offices.cut();
  offices.sim.runFor(cutMs);
  const torn = offices.snapshot();
  offices.reconnect();
  const healed = until(offices, ({ phase }) => phase === 'whole');
  return { offices, torn, healed };
}

describe('two ticket offices with a working line', () => {
  it.each(['refuse', 'sell', 'share'] as const)(
    'serve everybody and agree, whatever the rule for cuts says (%s)',
    (rule) => {
      for (const seed of SEEDS) {
        const offices = createTicketOffices({ seed, rule, customersPerSecond: 1.5 });
        offices.sim.runFor(60_000);
        const { sold, refused, twice, show } = offices.snapshot();
        expect(sold).toBeGreaterThan(120);
        expect(refused).toBe(0);
        expect(twice).toBe(0);
        expect(show).toBeGreaterThan(1);
        // Differences are only ever sales that are being copied right now.
        until(offices, ({ copies, differing }) => copies.length === 0 && differing === 0);
      }
    },
  );

  it('sell a seat only after the other office said yes', () => {
    const offices = createTicketOffices();
    const asking = until(offices, ({ messages }) => messages.some(({ kind }) => kind === 'ask'));
    expect(asking.sold).toBe(0);
    until(offices, ({ messages }) => messages.some(({ kind }) => kind === 'yes'));
    expect(offices.snapshot().sold).toBe(0);
    const sold = until(offices, (snapshot) => snapshot.sold > 0);
    expect(sold.copies).toHaveLength(1);
    expect(sold.differing).toBe(1);
  });
});

describe('a cut line', () => {
  it('costs the strict rule its customers, but the plans stay true', () => {
    for (const seed of SEEDS) {
      const { torn, healed } = playCut('refuse', seed);
      expect(torn.record?.refused).toBeGreaterThan(10);
      expect(torn.record?.soldAlone).toBe(0);
      expect(healed.twice).toBe(0);
    }
  });

  it('costs the open rule the truth, but nobody goes home', () => {
    for (const seed of SEEDS) {
      const { torn, healed } = playCut('sell', seed);
      expect(torn.record?.refused).toBe(0);
      expect(torn.record?.soldAlone).toBeGreaterThan(10);
      expect(torn.record?.twice).toBeGreaterThan(0);
      expect(torn.differing).toBeGreaterThan(torn.record?.twice ?? 0);
      expect(healed.differing).toBe(0);
    }
  });

  it('leaves each office half of the seats if they agreed on that before', () => {
    for (const seed of SEEDS) {
      const { torn, healed } = playCut('share', seed);
      expect(torn.record?.soldAlone).toBeGreaterThan(3);
      expect(torn.record?.refused).toBeGreaterThan(3);
      expect(healed.twice).toBe(0);
    }
    const upper = Array.from({ length: SEAT_COUNT }, (_, seat) => shareOf(seat)).filter(
      (share) => share === 0,
    );
    expect(upper).toHaveLength(SEAT_COUNT / 2);
    expect(SEAT_RINGS.every((seats) => seats % 2 === 0)).toBe(true);
  });

  it('gives a seat sold twice to whoever was first', () => {
    const offices = createTicketOffices({ rule: 'sell' });
    offices.cut();
    const before = until(offices, ({ twice }) => twice === 1);
    const [west, east] = before.offices;
    const seat = west.sold.findIndex(
      (seller, at) => seller === 0 && east.sold[at] === 1 && seller !== null,
    );
    // The second sale just happened, so the one that was there before wins.
    const late = before.customers.filter(({ stage }) => stage === 'seat').at(-1);
    offices.reconnect();
    const healed = until(offices, ({ phase }) => phase === 'whole');
    expect(late?.seat).toBe(seat);
    expect(healed.offices[0].sold[seat]).toBe(late?.office === 0 ? 1 : 0);
    expect(healed.offices[1].sold[seat]).toBe(healed.offices[0].sold[seat]);
  });

  it('goes unnoticed if it is shorter than the patience', () => {
    for (const seed of SEEDS) {
      const offices = createTicketOffices({ seed, rule: 'sell', patienceMs: 8000 });
      offices.sim.runFor(3000);
      offices.cut();
      offices.sim.runFor(6000);
      const { record, offices: views } = offices.snapshot();
      expect(record).toMatchObject({ soldAlone: 0, refused: 0 });
      expect(views[0].waiting + views[1].waiting).toBeGreaterThan(2);
      offices.reconnect();
      // A sale that was being copied when the line broke takes a short merge first.
      until(offices, ({ phase }) => phase === 'whole');
      offices.sim.runFor(2000);
      expect(offices.snapshot()).toMatchObject({ refused: 0, twice: 0 });
      expect(offices.snapshot().sold).toBeGreaterThan(3);
    }
  });

  it('can only happen once at a time', () => {
    const offices = createTicketOffices({ rule: 'sell' });
    offices.reconnect();
    expect(offices.snapshot().phase).toBe('whole');
    offices.cut();
    offices.sim.runFor(8000);
    offices.reconnect();
    expect(offices.snapshot().phase).toBe('merging');
    offices.cut();
    expect(offices.snapshot().phase).toBe('merging');
  });
});

describe('random play', () => {
  it('never breaks what each rule promises', () => {
    for (let seed = 1; seed <= 40; seed += 1) {
      const rng = createRng(seed);
      const rule = (['refuse', 'sell', 'share'] as const)[seed % 3] as CutRule;
      const offices = createTicketOffices({ seed, rule, customersPerSecond: 1.5 });
      for (let i = 0; i < 40; i += 1) {
        offices.sim.runFor(rng.next() * 4000);
        if (rng.next() < 0.5) offices.cut();
        else offices.reconnect();
        if (rng.next() < 0.2) offices.setPatience(1500 + rng.next() * 6500);
        const { refused, twice } = offices.snapshot();
        if (rule === 'sell') expect(refused).toBe(0);
        else expect(twice).toBe(0);
      }
      offices.reconnect();
      until(offices, ({ phase }) => phase === 'whole');
      // With the line back, both plans find together again.
      until(offices, ({ differing, copies }) => differing === 0 && copies.length === 0);
    }
  });

  it('replays the same from the same seed and inputs', () => {
    const { offices } = playCut('sell', 5);
    const again = replay(
      createTicketModel({ seed: 5, rule: 'sell' }),
      5,
      offices.sim.inputs(),
      offices.sim.tick,
    );
    expect(again.snapshot()).toEqual(offices.snapshot());
  });
});
