/**
 * Scenarios for the "Design a system" page: a product to build a system for,
 * with a budget, a speed to reach and a launch to get through.
 *
 * Everything here is data plus pure checks. A scenario describes its launch as
 * a list of phases (how much traffic, and what breaks); `launch.ts` plays them
 * against the learner's design. The numbers follow from `PART_SPECS`, and
 * `scenarios.test.ts` proves for each scenario which designs get through and
 * which tempting ones don't, so change them together.
 */
import {
  addLink,
  addPart,
  EMPTY_DESIGN,
  partById,
  STARTER_DESIGN,
  type Design,
  type PartKind,
} from './design';
import type { TrafficSnapshot } from './models/designTraffic';
import { formatCount } from './trafficReport';
import { callsFor, PART_SPECS, type RequestType, type RoutingView } from './trafficRoutes';

/** One stretch of a launch. */
export interface LaunchPhase {
  /** What is going on, in two or three words. */
  readonly label: string;
  readonly seconds: number;
  /** Requests a second. */
  readonly traffic: number;
  /** The busiest component of this kind breaks as the phase begins. */
  readonly breaks?: PartKind;
  /**
   * Seconds before the goals count. Covers what no design can avoid, like the
   * moment until a load balancer notices that a server is gone.
   */
  readonly graceSeconds: number;
}

/** A product to design a system for. */
export interface Scenario {
  /** URL slug, storage key and progress key, so never rename it. */
  readonly id: string;
  readonly title: string;
  /** What is needed, in two sentences at most. */
  readonly brief: string;
  /** Share of requests that only read, from 0 to 1. Whole tenths, like the slider. */
  readonly readShare: number;
  /** Dollars a month that may be spent. */
  readonly budget: number;
  /** The slowest 1% of answers may take this long, in ms. */
  readonly p99Ms: number;
  readonly phases: readonly LaunchPhase[];
  /** What is on the board to begin with. */
  readonly start: Design;
  /** A nudge for learners who are stuck. */
  readonly hint: string;
  /** Id of the lesson that teaches the idea behind it. */
  readonly lesson: string;
  /** Why the design that got through works, shown afterwards. */
  readonly takeaway: string;
}

/** Until the answer times and errors only cover the running launch. */
const WARM_UP = 3;
/** Until a broken component has been noticed and has left the measured window. */
const RECOVERY = 5.5;

/** Puts a design together from kinds and `from>to` links. Ids count up per kind. */
export function assemble(kinds: readonly PartKind[], links: readonly string[]): Design {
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

/** Every scenario, easiest first. */
export const SCENARIOS: readonly Scenario[] = [
  {
    id: 'blog',
    title: 'A blog that stays up',
    brief:
      'A small blog with loyal readers. One server is plenty for the traffic, but the day it breaks, the blog has to stay online.',
    readShare: 0.9,
    budget: 220,
    p99Ms: 100,
    phases: [
      { label: 'A normal day', seconds: 6, traffic: 500, graceSeconds: WARM_UP },
      {
        label: 'A server breaks',
        seconds: 9,
        traffic: 500,
        breaks: 'server',
        graceSeconds: RECOVERY,
      },
    ],
    start: assemble(['client', 'server', 'database'], ['client-1>server-1', 'server-1>database-1']),
    hint: 'A second server only helps if something sends requests to it when the first one is gone.',
    lesson: 'load-balancing',
    takeaway:
      'Two servers are not there for speed here. The spare one keeps the blog online, and the load balancer notices within two seconds that it is needed.',
  },
  {
    id: 'url-shortener',
    title: 'A URL shortener',
    brief:
      'When links go viral, 10,000 requests a second come in, and nine out of ten just follow a link that already exists. Enough servers for all of them would cost twice what you have.',
    readShare: 0.9,
    budget: 450,
    p99Ms: 100,
    phases: [
      { label: 'Early morning', seconds: 5, traffic: 2000, graceSeconds: WARM_UP },
      { label: 'Links go viral', seconds: 7, traffic: 10_000, graceSeconds: WARM_UP },
      {
        label: 'A server breaks',
        seconds: 9,
        traffic: 10_000,
        breaks: 'server',
        graceSeconds: RECOVERY,
      },
    ],
    start: STARTER_DESIGN,
    hint: 'Most clicks ask for the same few links. Answer those before they get to a server at all.',
    lesson: 'caching',
    takeaway:
      'A cache in front answers four out of five clicks for $30 a month. Without it you would need three times as many servers for the same traffic.',
  },
  {
    id: 'ticket-sale',
    title: 'A ticket sale',
    brief:
      'Nothing happens all week, then the sale opens and everybody orders at once. Orders have to be saved, but not in that same second.',
    readShare: 0.1,
    budget: 360,
    p99Ms: 100,
    phases: [
      { label: 'Waiting', seconds: 5, traffic: 500, graceSeconds: WARM_UP },
      { label: 'Sale opens', seconds: 2.5, traffic: 2700, graceSeconds: 0 },
      { label: 'Sold out', seconds: 7.5, traffic: 500, graceSeconds: 0 },
    ],
    start: assemble(
      ['client', 'balancer', 'server', 'server', 'server', 'database'],
      [
        'client-1>balancer-1',
        'balancer-1>server-1',
        'balancer-1>server-2',
        'balancer-1>server-3',
        'server-1>database-1',
        'server-2>database-1',
        'server-3>database-1',
      ],
    ),
    hint: 'The database is only too slow for a few seconds. Give the orders a place to wait, and a server that brings them to the database no faster than it can take.',
    lesson: 'queues',
    takeaway:
      'The queue takes the rush and hands it on at a pace the database can keep. You pay for the average load instead of the busiest three seconds.',
  },
  {
    id: 'photo-feed',
    title: 'A photo feed',
    brief:
      'Everyone scrolls, few post. The cache keeps the database calm, until the cache itself goes down.',
    readShare: 0.9,
    budget: 390,
    p99Ms: 100,
    phases: [
      { label: 'Evening scroll', seconds: 6, traffic: 3000, graceSeconds: WARM_UP },
      {
        label: 'A cache breaks',
        seconds: 9,
        traffic: 3000,
        breaks: 'cache',
        graceSeconds: RECOVERY,
      },
    ],
    start: assemble(
      ['client', 'balancer', 'server', 'server', 'server', 'server', 'cache', 'database'],
      [
        'client-1>balancer-1',
        ...[1, 2, 3, 4].flatMap((n) => [
          `balancer-1>server-${n}`,
          `server-${n}>cache-1`,
          `server-${n}>database-1`,
        ]),
      ],
    ),
    hint: 'A second database costs too much. How much would the database have to take over if only half of the cache were gone?',
    lesson: 'sharding',
    takeaway:
      'With the photos spread over two caches, losing one sends only half of the reads to the database. It gets close to its limit, but it copes.',
  },
  {
    id: 'live-scores',
    title: 'Live scores',
    brief:
      'It’s the night of the final, and 20,000 requests a second come in at kick-off. A server picks that moment to break.',
    readShare: 0.9,
    budget: 700,
    p99Ms: 100,
    phases: [
      { label: 'Before the match', seconds: 5, traffic: 5000, graceSeconds: WARM_UP },
      { label: 'Kick-off', seconds: 7, traffic: 20_000, graceSeconds: WARM_UP },
      {
        label: 'A server breaks',
        seconds: 9,
        traffic: 20_000,
        breaks: 'server',
        graceSeconds: RECOVERY,
      },
    ],
    start: assemble(['client'], []),
    hint: 'Work from the front to the back. What does the cache let through, how many servers does that take, and what is left for the databases once the servers have a cache too?',
    lesson: 'cdn-dns',
    takeaway:
      'Every layer passes on only a part of what it gets: 20,000 requests at the front become less than 3,000 at the databases, the most expensive place to answer them.',
  },
];

/** Where finished scenarios are kept in the saved progress. No lesson may use this id. */
export const SCENARIO_PROGRESS_ID = 'build';

/** The scenario with this id, or undefined. */
export function findScenario(id: string | undefined): Scenario | undefined {
  return SCENARIOS.find((scenario) => scenario.id === id);
}

/** The scenario after this one, or undefined at the end. */
export function nextScenario(id: string): Scenario | undefined {
  const index = SCENARIOS.findIndex((scenario) => scenario.id === id);
  return index === -1 ? undefined : SCENARIOS[index + 1];
}

/** Length of a scenario's launch in seconds. */
export function launchSeconds({ phases }: Scenario): number {
  return phases.reduce((total, { seconds }) => total + seconds, 0);
}

/** The most traffic there is during a launch, in requests a second. */
export function peakTraffic({ phases }: Scenario): number {
  return Math.max(...phases.map(({ traffic }) => traffic));
}

/** The traffic a learner designs with: what the launch starts out with. */
export function everydayTraffic({ phases }: Scenario): number {
  return phases[0]?.traffic ?? 0;
}

/** Dollars a month for everything on the board. */
export function costOf(design: Design): number {
  return design.parts.reduce((total, { kind }) => total + PART_SPECS[kind].costPerMonth, 0);
}

/**
 * Whether every request can get to a server and, through it, to a database.
 * Without this, a cache on its own would be the cheapest answer to anything.
 */
export function reachesData(design: Design): boolean {
  // The routing rules, asked about a system in which everything works.
  const view: RoutingView = {
    part: (id) => {
      const part = partById(design, id);
      return (
        part && {
          ...part,
          links: design.links.filter(({ from }) => from === id),
          facesClients: design.links.some(
            ({ from, to }) => to === id && partById(design, from)?.kind === 'client',
          ),
        }
      );
    },
    isDown: () => false,
    isKnownDown: () => false,
    hitShare: () => 0,
  };
  const getsThere = (id: string, type: RequestType, sawServer: boolean): boolean => {
    const part = view.part(id);
    if (!part) return false;
    if (part.kind === 'database') return sawServer;
    const seen = sawServer || part.kind === 'server';
    // A queue is where a request ends for the visitor, but its job goes on to a server.
    const calls = part.kind === 'queue' ? [{ links: part.links }] : callsFor(part, type, view);
    // One of the calls has to get there, whichever component it ends up at.
    return calls.some(
      ({ links }) => links.length > 0 && links.every(({ to }) => getsThere(to, type, seen)),
    );
  };
  const clients = design.parts.filter(({ kind }) => kind === 'client');
  return (
    clients.length > 0 &&
    clients.every(({ id }) => getsThere(id, 'read', false) && getsThere(id, 'write', false))
  );
}

/** What a scenario asks for. `data` and `budget` depend on the design alone. */
export type GoalId = 'data' | 'budget' | 'answers' | 'speed';

/** One goal and how the design does on it right now. */
export interface GoalStatus {
  readonly id: GoalId;
  readonly label: string;
  readonly met: boolean;
  /** Where things stand, e.g. "$260". Empty when there is nothing to add. */
  readonly now: string;
}

/** Checks every goal of a scenario. `traffic` must be running through `design`. */
export function checkGoals(
  scenario: Scenario,
  design: Design,
  { errorShare, p99Ms, traffic }: TrafficSnapshot,
): readonly GoalStatus[] {
  const connected = reachesData(design);
  const cost = costOf(design);
  // Nothing measured is not the same as nothing wrong.
  const measured = p99Ms > 0;
  return [
    {
      id: 'data',
      label: 'Every request can reach a server and a database',
      met: connected,
      now: '',
    },
    {
      id: 'budget',
      label: `At most $${formatCount(scenario.budget)} a month`,
      met: cost <= scenario.budget,
      now: `$${formatCount(cost)}`,
    },
    {
      id: 'answers',
      label: 'No failed requests',
      met: traffic > 0 && measured && errorShare === 0,
      now: measured || errorShare > 0 ? `${formatCount(Math.ceil(errorShare * 100))}%` : '',
    },
    {
      id: 'speed',
      label: `99% answered within ${formatCount(scenario.p99Ms)} ms`,
      met: measured && p99Ms <= scenario.p99Ms,
      now: measured ? `${formatCount(p99Ms)} ms` : '',
    },
  ];
}

/** Why a design can't be launched yet, or null if it can. */
export function launchProblem(scenario: Scenario, design: Design): string | null {
  if (!reachesData(design)) {
    return 'Some requests can’t reach a server and a database yet.';
  }
  const over = costOf(design) - scenario.budget;
  return over > 0 ? `That is $${formatCount(over)} a month over the budget.` : null;
}
