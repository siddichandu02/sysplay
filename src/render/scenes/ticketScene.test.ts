/**
 * Theatre scene for CAP and partitions: mirrored seat plans, room for the
 * line, seats sold twice marked once, and the status line.
 */
import { describe, expect, it } from 'vitest';
import {
  createTicketOffices,
  SEAT_COUNT,
  type TicketOffices,
  type TicketSnapshot,
} from '../../sim/models/ticketOffices';
import {
  createTicketVisuals,
  queueSpot,
  seatSpot,
  TICKET_SCENE_HEIGHT,
  TICKET_SCENE_WIDTH,
  ticketStatus,
  updateTicketVisuals,
} from './ticketScene';

const SEATS = Array.from({ length: SEAT_COUNT }, (_, seat) => seat);

function until(offices: TicketOffices, when: (snapshot: TicketSnapshot) => boolean): void {
  for (let i = 0; i < 4000; i += 1) {
    if (when(offices.snapshot())) return;
    offices.tick();
  }
  throw new Error('It never happened');
}

describe('theatre layout', () => {
  it('mirrors the two plans, torn or not', () => {
    for (const torn of [0, 0.4, 1]) {
      for (const seat of SEATS) {
        const west = seatSpot(0, seat, torn);
        const east = seatSpot(1, seat, torn);
        expect(west.y).toBe(east.y);
        expect(west.x + east.x).toBeCloseTo(TICKET_SCENE_WIDTH, 6);
        expect(west.x).toBeLessThan(east.x);
      }
    }
  });

  it('leaves room between seats and for the line in the aisle', () => {
    for (const a of SEATS) {
      const spot = seatSpot(0, a, 0);
      expect(Math.abs(spot.y - 165)).toBeGreaterThan(8);
      for (const b of SEATS.slice(a + 1)) {
        const next = seatSpot(0, b, 0);
        expect(Math.hypot(spot.x - next.x, spot.y - next.y)).toBeGreaterThan(12.5);
      }
    }
  });

  it('keeps long queues in the picture', () => {
    for (const office of [0, 1] as const) {
      for (let at = 0; at < 18; at += 1) {
        const { x, y } = queueSpot(office, at);
        expect(Math.min(x, TICKET_SCENE_WIDTH - x)).toBeGreaterThan(20);
        expect(y).toBeLessThan(TICKET_SCENE_HEIGHT - 25);
      }
    }
  });
});

describe('theatre status', () => {
  it('is quiet while the line works and names the choice when it does not', () => {
    const offices = createTicketOffices({ rule: 'sell' });
    const says = () => ticketStatus(offices.snapshot());
    expect(says()).toBeNull();
    offices.cut();
    offices.sim.runFor(8000);
    expect(says()?.[0]).toBe('the plans drift apart');
    expect(says()?.[1]).toMatch(/^\d+ seats differ$/);
    offices.setRule('refuse');
    expect(says()?.[1]).toBe('nobody gets a ticket');
    offices.setRule('share');
    expect(says()?.[0]).toBe('each sells its half');
    offices.reconnect();
    expect(says()?.[0]).toBe('comparing the plans');
  });
});

describe('theatre visuals', () => {
  it('settle on the plans, mark seats sold twice and say sorry for them once', () => {
    const offices = createTicketOffices({ rule: 'sell' });
    const visuals = createTicketVisuals();
    const settle = () => {
      for (let i = 0; i < 300; i += 1) updateTicketVisuals(visuals, offices.snapshot(), 16);
    };
    updateTicketVisuals(visuals, offices.snapshot(), 16);
    offices.snapshot().offices[0].sold.forEach((seller, seat) => {
      expect(visuals.seats[0][seat]?.by[0]).toBeCloseTo(seller === 0 ? 1 : 0, 3);
    });

    offices.cut();
    until(offices, ({ twice }) => twice >= 2);
    offices.sim.runFor(1000);
    settle();
    expect(visuals.torn).toBeCloseTo(1, 2);
    const marked = visuals.seats[0].filter(({ twice }) => twice > 0.9).length;
    expect(marked).toBe(offices.snapshot().twice);

    offices.reconnect();
    let apologies = 0;
    let last = 0;
    until(offices, (snapshot) => {
      updateTicketVisuals(visuals, snapshot, 50);
      apologies += Math.max(visuals.apologies.length - last, 0);
      last = visuals.apologies.length;
      return snapshot.phase === 'whole';
    });
    expect(apologies).toBe(offices.snapshot().twice);
    settle();
    expect(visuals.seats[0].every(({ twice }) => twice < 0.01)).toBe(true);
  });
});
