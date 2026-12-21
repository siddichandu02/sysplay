/**
 * Plays every scenario with designs a learner would come up with. The good
 * ideas have to get through and the tempting ones have to fail, with several
 * seeds, because the answer times are sampled.
 */
import { describe, expect, it } from 'vitest';
import { assemble, STARTER_DESIGN, type Design, type PartKind } from './design';
import { createLaunch, type LaunchState } from './launch';
import { createDesignTraffic } from './models/designTraffic';
import {
  costOf,
  everydayTraffic,
  findScenario,
  launchProblem,
  nextScenario,
  reachesData,
  SCENARIOS,
  type Scenario,
} from './scenarios';

const SEEDS = [7, 11, 23, 58, 91];

/** How many of each kind a web app has. Everything is wired up the usual way. */
interface WebApp {
  front?: number;
  servers: number;
  caches?: number;
  databases?: number;
  /** Servers behind a queue that takes the writes. */
  workers?: number;
}

function webApp({ front = 0, servers, caches = 0, databases = 1, workers = 0 }: WebApp): Design {
  const ids = (kind: PartKind, count: number, from = 1) =>
    Array.from({ length: count }, (_, at) => `${kind}-${at + from}`);
  const times = (kind: PartKind, count: number) => Array<PartKind>(count).fill(kind);
  const queue = workers > 0 ? ['queue-1'] : [];
  const stores = ids('database', databases);
  const fronts = ids('cache', front);
  const inner = ids('cache', caches, front + 1);
  return assemble(
    [
      'client',
      'balancer',
      ...times('server', servers + workers),
      ...times('cache', front + caches),
      ...times('queue', queue.length),
      ...times('database', databases),
    ],
    [
      ...(front > 0
        ? fronts.flatMap((id) => [`client-1>${id}`, `${id}>balancer-1`])
        : ['client-1>balancer-1']),
      ...ids('server', servers).flatMap((id) => [
        `balancer-1>${id}`,
        ...[...inner, ...queue, ...stores].map((to) => `${id}>${to}`),
      ]),
      ...ids('server', workers, servers + 1).flatMap((id) => [
        `queue-1>${id}`,
        ...stores.map((to) => `${id}>${to}`),
      ]),
    ],
  );
}

function scenario(id: string): Scenario {
  const found = findScenario(id);
  if (!found) throw new Error(`No scenario ${id}`);
  return found;
}

/** Runs the launch to its end. */
function play(id: string, design: Design, seed = 7): LaunchState {
  const wanted = scenario(id);
  const traffic = createDesignTraffic(design, {
    seed,
    traffic: everydayTraffic(wanted),
    readShare: wanted.readShare,
  });
  const launch = createLaunch(traffic, wanted, design);
  while (launch.state().running) {
    traffic.tick();
    launch.advance(traffic.snapshot());
  }
  return launch.state();
}

/** Whether a design may be launched and then gets through with every seed. */
const wins = (id: string, design: Design) =>
  launchProblem(scenario(id), design) === null &&
  SEEDS.every((seed) => play(id, design, seed).passed);
/** Whether it is refused, or fails with every seed. */
const loses = (id: string, design: Design) =>
  launchProblem(scenario(id), design) !== null ||
  SEEDS.every((seed) => !play(id, design, seed).passed);

describe('designs that get through', () => {
  const GOOD: [string, string, Design][] = [
    ['blog', 'two servers behind a balancer', webApp({ servers: 2 })],
    ['url-shortener', 'a cache in front', webApp({ front: 1, servers: 4, databases: 2 })],
    ['url-shortener', 'two layers of caches', webApp({ front: 1, servers: 4, caches: 1 })],
    ['ticket-sale', 'a queue with one worker', webApp({ servers: 3, workers: 1 })],
    ['photo-feed', 'two caches', webApp({ servers: 4, caches: 2 })],
    [
      'live-scores',
      'one cache in front',
      webApp({ front: 1, servers: 7, caches: 1, databases: 2 }),
    ],
    ['live-scores', 'two in front', webApp({ front: 2, servers: 7, caches: 1, databases: 2 })],
  ];
  it.each(GOOD)('%s: %s', (id, _, design) => {
    expect(wins(id, design)).toBe(true);
  });
});

describe('designs that do not', () => {
  const BAD: [string, string, Design][] = [
    ['blog', 'one server', webApp({ servers: 1 })],
    ['blog', 'three servers', webApp({ servers: 3 })],
    ['url-shortener', 'servers alone', webApp({ servers: 10, databases: 5 })],
    ['url-shortener', 'no cache in front', webApp({ servers: 5, caches: 1 })],
    ['url-shortener', 'no spare server', webApp({ front: 1, servers: 3, databases: 2 })],
    ['ticket-sale', 'no queue', webApp({ servers: 3 })],
    ['ticket-sale', 'a second database', webApp({ servers: 3, databases: 2 })],
    ['ticket-sale', 'too few servers in front', webApp({ servers: 2, workers: 2 })],
    // Together they fetch more than the database can store.
    ['ticket-sale', 'too many workers', webApp({ servers: 3, workers: 2 })],
    ['photo-feed', 'one cache', webApp({ servers: 4, caches: 1 })],
    ['photo-feed', 'a second database', webApp({ servers: 4, caches: 1, databases: 2 })],
    ['photo-feed', 'three caches, three servers', webApp({ servers: 3, caches: 3 })],
    ['live-scores', 'no cache behind', webApp({ front: 1, servers: 7, databases: 2 })],
    ['live-scores', 'no spare server', webApp({ front: 1, servers: 6, caches: 1, databases: 2 })],
  ];
  it.each(BAD)('%s: %s', (id, _, design) => {
    expect(loses(id, design)).toBe(true);
  });

  it.each(SCENARIOS)('$id: what is on the board at the start', ({ id, start }) => {
    expect(loses(id, start)).toBe(true);
  });
});

describe('scenarios', () => {
  it('have ids that work in a url, and whole tenths of reads', () => {
    expect(new Set(SCENARIOS.map(({ id }) => id)).size).toBe(SCENARIOS.length);
    for (const { id, readShare } of SCENARIOS) {
      expect(id).toMatch(/^[a-z]+(-[a-z]+)*$/);
      expect(readShare * 10).toBeCloseTo(Math.round(readShare * 10));
    }
  });

  it('come one after the other', () => {
    expect(nextScenario('blog')?.id).toBe('url-shortener');
    expect(nextScenario(SCENARIOS.at(-1)?.id ?? '')).toBeUndefined();
  });
});

describe('reachesData', () => {
  it('needs a server and a database on every way', () => {
    expect(reachesData(STARTER_DESIGN)).toBe(true);
    expect(reachesData(webApp({ servers: 2, workers: 1 }))).toBe(true);
    expect(
      reachesData(
        assemble(['client', 'cache', 'database'], ['client-1>cache-1', 'cache-1>database-1']),
      ),
    ).toBe(false);
    expect(reachesData(webApp({ servers: 1, databases: 0 }))).toBe(false);
  });

  it('notices one server out of two that has nothing behind it', () => {
    const design = {
      ...STARTER_DESIGN,
      links: STARTER_DESIGN.links.filter(({ from }) => from !== 'server-2'),
    };
    expect(reachesData(design)).toBe(false);
  });
});

describe('a launch', () => {
  it('names the moment and the cause of a failure, and plays on to the end', () => {
    const state = play('ticket-sale', webApp({ servers: 3 }));
    expect(state.failure?.phase).toBe(1);
    expect(state.failure?.reason).toContain('Database');
    expect(state.elapsedMs).toBe(state.totalMs);
    expect(state.stopped).toBe(false);
  });

  it('leaves everything repaired and back to normal', () => {
    const wanted = scenario('blog');
    const design = webApp({ servers: 2 });
    const traffic = createDesignTraffic(design);
    const launch = createLaunch(traffic, wanted, design);
    while (launch.state().phase === 0) {
      traffic.tick();
      launch.advance(traffic.snapshot());
    }
    const isDown = () => [...traffic.snapshot().parts.values()].some(({ down }) => down);
    expect(isDown()).toBe(true);
    launch.stop();
    expect(launch.state()).toMatchObject({ running: false, stopped: true, passed: false });
    expect(isDown()).toBe(false);
    expect(traffic.snapshot().traffic).toBe(everydayTraffic(wanted));
  });

  it('is called off when the traffic is turned down on the way', () => {
    const design = webApp({ servers: 1 });
    const traffic = createDesignTraffic(design);
    const launch = createLaunch(traffic, scenario('blog'), design);
    traffic.setTraffic(50);
    traffic.tick();
    launch.advance(traffic.snapshot());
    expect(launch.state()).toMatchObject({ running: false, stopped: true });
  });

  it('is called off when a broken component is repaired on the way', () => {
    const design = webApp({ servers: 2 });
    const traffic = createDesignTraffic(design);
    const launch = createLaunch(traffic, scenario('blog'), design);
    while (launch.state().running) {
      traffic.tick();
      if (launch.state().phase === 1) traffic.setDown('server-1', false);
      if (launch.state().phase === 1) traffic.setDown('server-2', false);
      launch.advance(traffic.snapshot());
    }
    expect(launch.state()).toMatchObject({ stopped: true, passed: false });
  });
});

it('costs what its components cost', () => {
  expect(costOf(webApp({ front: 1, servers: 4, databases: 2 }))).toBe(20 + 30 + 160 + 240);
});
