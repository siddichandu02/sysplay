/** Tests for traffic through a learner's design: load, failures, caches and queues. */
import { describe, expect, it } from 'vitest';
import {
  addLink,
  addPart,
  EMPTY_DESIGN,
  removePart,
  STARTER_DESIGN,
  type Design,
  type PartKind,
} from '../design';
import {
  createDesignTraffic,
  NOTICE_MS,
  QUEUE_ROOM,
  type DesignTraffic,
  type PartTraffic,
} from './designTraffic';

/** Builds a design from kinds and `from>to` links; ids count up per kind. */
function build(kinds: readonly PartKind[], links: readonly string[]): Design {
  let design = EMPTY_DESIGN;
  for (const kind of kinds) design = addPart(design, kind)?.design ?? design;
  for (const link of links) {
    const [from = '', to = ''] = link.split('>');
    const next = addLink(design, from, to);
    if (next === design) throw new Error(`Link refused: ${link}`);
    design = next;
  }
  return design;
}

function partOf(traffic: DesignTraffic, id: string): PartTraffic {
  const part = traffic.snapshot().parts.get(id);
  if (!part) throw new Error(`No ${id}`);
  return part;
}

/** Long enough for lines to fill up, caches to warm and the metrics to follow. */
const SETTLE_MS = 20_000;

describe('load', () => {
  it('splits the example’s traffic evenly and answers everything', () => {
    const traffic = createDesignTraffic(STARTER_DESIGN, { traffic: 1000 });
    traffic.sim.runFor(SETTLE_MS);
    expect(partOf(traffic, 'server-1').load).toBeCloseTo(0.5);
    expect(partOf(traffic, 'server-2').load).toBeCloseTo(0.5);
    expect(partOf(traffic, 'database-1').gets).toBeCloseTo(1000);
    const { errorShare, p50Ms, p99Ms, costPerMonth } = traffic.snapshot();
    expect(errorShare).toBe(0);
    expect(p50Ms).toBeGreaterThan(20);
    expect(p99Ms).toBeGreaterThan(p50Ms);
    expect(p99Ms).toBeLessThan(80);
    expect(costPerMonth).toBe(20 + 2 * 40 + 120);
  });

  it('makes requests wait, then turns them away, when a server gets too many', () => {
    const design = build(['client', 'server'], ['client-1>server-1']);
    const traffic = createDesignTraffic(design, { traffic: 1250 });
    traffic.sim.runFor(1000);
    expect(partOf(traffic, 'server-1').waiting).toBeCloseTo(250);
    expect(partOf(traffic, 'server-1').rejected).toBe(0);
    traffic.sim.runFor(SETTLE_MS);
    expect(partOf(traffic, 'server-1').rejected).toBeCloseTo(0.2);
    expect(traffic.snapshot().errorShare).toBeGreaterThan(0.15);
    expect(traffic.snapshot().errorShare).toBeLessThan(0.25);
    expect(traffic.snapshot().p50Ms).toBeGreaterThan(1000);
  });

  it('recovers once there is room again', () => {
    const traffic = createDesignTraffic(STARTER_DESIGN, { traffic: 3000 });
    traffic.sim.runFor(SETTLE_MS);
    expect(traffic.snapshot().errorShare).toBeGreaterThan(0.2);
    traffic.setTraffic(500);
    traffic.sim.runFor(SETTLE_MS);
    expect(traffic.snapshot().errorShare).toBe(0);
    expect(traffic.snapshot().p99Ms).toBeLessThan(80);
  });

  it('gets slower for the unlucky ones before anything fails', () => {
    const p99At = (rate: number) => {
      const traffic = createDesignTraffic(STARTER_DESIGN, { traffic: rate });
      traffic.sim.runFor(SETTLE_MS);
      expect(traffic.snapshot().errorShare).toBe(0);
      return traffic.snapshot().p99Ms;
    };
    expect(p99At(1900)).toBeGreaterThan(p99At(1000) * 1.5);
  });

  it('stays quiet while no client is connected', () => {
    const traffic = createDesignTraffic(build(['client', 'server'], []));
    traffic.sim.runFor(SETTLE_MS);
    expect(traffic.snapshot()).toMatchObject({ dots: [], p99Ms: 0, errorShare: 0 });
  });
});

describe('caches', () => {
  const aside = build(
    ['client', 'server', 'cache', 'database'],
    ['client-1>server-1', 'server-1>cache-1', 'server-1>database-1'],
  );

  it('keep most reads away from the database, but no writes', () => {
    const traffic = createDesignTraffic(aside, { traffic: 1000, readShare: 0.9 });
    traffic.sim.runFor(SETTLE_MS);
    expect(partOf(traffic, 'cache-1').gets).toBeCloseTo(900);
    expect(partOf(traffic, 'database-1').gets).toBeCloseTo(900 * 0.2 + 100);
    traffic.setReadShare(0);
    traffic.sim.runFor(SETTLE_MS);
    expect(partOf(traffic, 'database-1').gets).toBeCloseTo(1000);
  });

  it('fetch what they miss when they are connected to the database themselves', () => {
    const through = build(
      ['client', 'server', 'cache', 'database'],
      ['client-1>server-1', 'server-1>cache-1', 'cache-1>database-1'],
    );
    const traffic = createDesignTraffic(through, { traffic: 1000, readShare: 0.9 });
    traffic.sim.runFor(SETTLE_MS);
    expect(partOf(traffic, 'database-1').gets).toBeCloseTo(280);
    expect(traffic.snapshot().errorShare).toBe(0);
  });

  it('come back empty after a crash and fill up again', () => {
    const traffic = createDesignTraffic(aside, { traffic: 800, readShare: 1 });
    traffic.sim.runFor(1000);
    traffic.setDown('cache-1', true);
    traffic.sim.runFor(SETTLE_MS);
    // Nothing fails: the database answers everything instead.
    expect(partOf(traffic, 'database-1').gets).toBeCloseTo(800);
    expect(traffic.snapshot().errorShare).toBe(0);
    traffic.setDown('cache-1', false);
    traffic.sim.runFor(500);
    expect(partOf(traffic, 'database-1').gets).toBeGreaterThan(650);
    traffic.sim.runFor(2 * SETTLE_MS);
    expect(partOf(traffic, 'database-1').gets).toBeLessThan(170);
  });

  it('cannot answer a client’s misses with nothing behind them', () => {
    const design = build(['client', 'cache'], ['client-1>cache-1']);
    const traffic = createDesignTraffic(design, { readShare: 1 });
    traffic.sim.runFor(SETTLE_MS);
    expect(traffic.snapshot().errorShare).toBeCloseTo(0.2, 1);
  });
});

describe('queues', () => {
  const background = build(
    ['client', 'server', 'server', 'queue', 'database'],
    [
      'client-1>server-1',
      'server-1>queue-1',
      'queue-1>server-2',
      'server-2>database-1',
      'server-1>database-1',
    ],
  );

  it('hand writes to the servers behind them', () => {
    const traffic = createDesignTraffic(background, { traffic: 800, readShare: 0.5 });
    traffic.sim.runFor(SETTLE_MS);
    expect(partOf(traffic, 'server-2').gets).toBeCloseTo(400);
    expect(partOf(traffic, 'database-1').gets).toBeCloseTo(800);
    expect(partOf(traffic, 'queue-1').waiting).toBeLessThan(50);
  });

  it('hold the jobs while the server behind them is broken, and lose none', () => {
    const traffic = createDesignTraffic(background, { traffic: 800, readShare: 0.5 });
    traffic.sim.runFor(1000);
    traffic.setDown('server-2', true);
    traffic.sim.runFor(5000);
    expect(partOf(traffic, 'queue-1').waiting).toBeCloseTo(2000, -2);
    expect(traffic.snapshot().errorShare).toBe(0);
    traffic.setDown('server-2', false);
    traffic.sim.runFor(1000);
    expect(partOf(traffic, 'server-2').load).toBeCloseTo(1);
    traffic.sim.runFor(SETTLE_MS);
    expect(partOf(traffic, 'queue-1').waiting).toBeLessThan(50);
  });

  it('turn jobs away once they are full', () => {
    const design = build(['client', 'server', 'queue'], ['client-1>server-1', 'server-1>queue-1']);
    const traffic = createDesignTraffic(design, { traffic: 1000, readShare: 0 });
    traffic.sim.runFor(10_000);
    expect(partOf(traffic, 'queue-1').waiting).toBeCloseTo(QUEUE_ROOM);
    expect(traffic.snapshot().errorShare).toBeGreaterThan(0.9);
  });
});

describe('breaking things', () => {
  it('fails requests until the balancer notices, then uses the servers that are left', () => {
    const traffic = createDesignTraffic(STARTER_DESIGN, { traffic: 800 });
    traffic.sim.runFor(5000);
    traffic.setDown('server-1', true);
    traffic.sim.runFor(NOTICE_MS - 100);
    expect(traffic.snapshot().errorShare).toBeGreaterThan(0.2);
    traffic.sim.runFor(5000);
    expect(traffic.snapshot().errorShare).toBe(0);
    expect(partOf(traffic, 'server-2').load).toBeCloseTo(0.8);
  });

  it('takes everything down with the only database', () => {
    const traffic = createDesignTraffic(STARTER_DESIGN);
    traffic.setDown('database-1', true);
    traffic.sim.runFor(5000);
    expect(traffic.snapshot().errorShare).toBe(1);
    expect(traffic.snapshot().dots.some(({ stage }) => stage === 'failed')).toBe(true);
  });
});

describe('editing while it runs', () => {
  it('keeps the rest going and forgets what was removed', () => {
    const traffic = createDesignTraffic(STARTER_DESIGN, { traffic: 1800 });
    traffic.sim.runFor(5000);
    traffic.setDesign(removePart(STARTER_DESIGN, 'server-2'));
    const { parts, dots } = traffic.snapshot();
    expect(parts.has('server-2')).toBe(false);
    expect(dots.length).toBeGreaterThan(0);
    expect(dots.some(({ to }) => to === 'server-2')).toBe(false);
    traffic.sim.runFor(1000);
    expect(partOf(traffic, 'server-1').load).toBeCloseTo(1.8);
  });

  it('keeps the design and the settings on a reset, and repairs what was broken', () => {
    const traffic = createDesignTraffic(STARTER_DESIGN);
    traffic.setDesign(removePart(STARTER_DESIGN, 'server-2'));
    traffic.setTraffic(300);
    traffic.setDown('server-1', true);
    traffic.sim.runFor(1000);
    traffic.sim.reset();
    traffic.sim.runFor(1000);
    expect(traffic.snapshot().traffic).toBe(300);
    expect(traffic.snapshot().parts.has('server-2')).toBe(false);
    expect(partOf(traffic, 'server-1')).toMatchObject({ down: false });
    expect(partOf(traffic, 'server-1').load).toBeCloseTo(0.3);
  });

  it('plays the same way every time', () => {
    const play = () => {
      const traffic = createDesignTraffic(STARTER_DESIGN);
      traffic.sim.runFor(3000);
      traffic.setDown('server-2', true);
      traffic.sim.runFor(3000);
      return traffic.snapshot();
    };
    expect(play()).toEqual(play());
  });
});
