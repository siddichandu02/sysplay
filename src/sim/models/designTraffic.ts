/**
 * Runs traffic through a design from the "Design a system" page.
 *
 * Thousands of requests a second are too many to follow one by one, so the
 * model looks at the same system in three ways, all using the rules in
 * `trafficRoutes.ts`:
 *
 * - Streams: every tick, whole amounts of reads and writes move through the
 *   components in the order of their links. This decides who is busy, who has
 *   requests waiting and who has to turn some away. No randomness involved,
 *   so a design either copes or it doesn't.
 * - Probes: a handful of single requests per tick are walked through the
 *   system as it is right now. Their answer times and failures give the
 *   percentiles and the error rate.
 * - Dots: a few requests travel slowly enough to watch. They are a picture of
 *   the traffic and influence nothing.
 */
import type { Design, DesignLink, PartKind } from '../design';
import { createSimulation, type SimContext, type SimModel, type Simulation } from '../engine';
import type { Rng } from '../random';
import { percentile } from '../stats';
import {
  CACHE_HIT_SHARE,
  callsFor,
  PART_SPECS,
  type PartSpec,
  type RequestType,
  type RoutingPart,
  type RoutingView,
} from '../trafficRoutes';
import { clamp } from '../math';

/** Length of one simulation tick in ms. */
export const TRAFFIC_TICK_MS = 50;
const TICK_SECONDS = TRAFFIC_TICK_MS / 1000;
/** Answer times and errors are taken over requests from this recently. */
export const METRICS_WINDOW_MS = 3000;
/** Single requests walked through the system every tick. */
const PROBES_PER_TICK = 20;
/** The percentiles need sorting, so they are worked out only every few ticks. */
const METRICS_EVERY_TICKS = 4;

/** A component turns requests away rather than let them wait longer than this. */
export const MAX_WAIT_SECONDS = 1;
/** Jobs a queue has room for. */
export const QUEUE_ROOM = 5000;
/** How long a load balancer keeps sending requests to a broken server. */
export const NOTICE_MS = 2000;
/** An empty cache closes most of the gap to its best hit share in this time. */
const CACHE_WARMUP_MS = 4000;
/** Time every call spends on the network, there and back. */
const NETWORK_MS = 1;
/** Above this, a line in front of a component is long enough to be counted in `waiting`. */
const MAX_STEADY_LOAD = 0.98;

/** How long a dot takes along one cable. */
const DOT_TRAVEL_MS = 850;
/** How long the end of a dot stays visible. */
const DOT_FADE_MS = 500;
/** Dots sent out per second, at the lowest and the highest traffic. */
const DOTS_PER_SECOND = { min: 4, max: 18 };
/** Most dots at a time, so a dense design stays smooth and readable. */
const MAX_DOTS = 220;

/** The least and the most traffic there can be, in requests a second. */
export const TRAFFIC_RANGE = { min: 50, max: 20_000 };

/** How one component is doing. */
export interface PartTraffic {
  readonly id: string;
  readonly kind: PartKind;
  readonly down: boolean;
  /** Requests a second arriving; for a client, leaving. */
  readonly gets: number;
  /** Requests a second it can handle. */
  readonly capacity: number;
  /** Arriving requests as a share of what it can handle. More than 1 is too much. */
  readonly load: number;
  /** Requests waiting in line; for a queue, jobs it holds. */
  readonly waiting: number;
  /** How full its line is, from 0 to 1. */
  readonly lineFill: number;
  /** Share of arriving requests it turns away. */
  readonly rejected: number;
  /** For a cache: share of reads it answers by itself. */
  readonly hitShare: number;
  /** For a queue: jobs a second the servers behind it fetch. */
  readonly fetched: number;
}

/** Where a dot is in its life. */
export type DotStage = 'travel' | 'done' | 'failed';

/** One request, as the renderer sees it. */
export interface TrafficDot {
  readonly id: number;
  readonly stage: DotStage;
  readonly progress: number;
  readonly type: RequestType;
  /** The cable it is on, or came in by. */
  readonly link: string;
  /** The component it is going to, or ended at. */
  readonly to: string;
}

/** Everything the page needs for one frame. */
export interface TrafficSnapshot {
  readonly timeMs: number;
  /** Requests per second from all clients together. */
  readonly traffic: number;
  /** Share of requests that are reads. */
  readonly readShare: number;
  readonly parts: ReadonlyMap<string, PartTraffic>;
  /** Requests a second on each cable. */
  readonly linkRates: ReadonlyMap<string, number>;
  readonly dots: readonly TrafficDot[];
  /** How many requests one dot stands for. */
  readonly requestsPerDot: number;
  /** Median time to an answer, in ms. 0 while nothing gets through. */
  readonly p50Ms: number;
  /** 99th percentile of the time to an answer, in ms. */
  readonly p99Ms: number;
  /** Share of requests that fail. */
  readonly errorShare: number;
  /** Dollars a month for all components. */
  readonly costPerMonth: number;
}

/** Settings of a run. */
export interface DesignTrafficConfig {
  seed: number;
  design: Design;
  traffic: number;
  readShare: number;
}

/** Defaults: the example design is about half busy, and most requests are reads. */
export const DEFAULT_TRAFFIC = { seed: 7, traffic: 1000, readShare: 0.9 };

/** What the learner can do. */
export type TrafficInput =
  | { type: 'design'; design: Design }
  | { type: 'traffic'; requestsPerSecond: number }
  | { type: 'reads'; share: number }
  | { type: 'break'; id: string; down: boolean };

/** Amounts of requests by type. */
type Amounts = Record<RequestType, number>;

interface PartState extends RoutingPart {
  readonly spec: PartSpec;
  /** When it broke, or null while it works. */
  downSinceMs: number | null;
  /** How far a cache has filled up, from 0 to 1. */
  warmth: number;
  /** Requests that arrived in this tick. */
  arrived: Amounts;
  waiting: Amounts;
  /** Requests handled in this tick, including fetched jobs. */
  handled: number;
  rejected: number;
  /** For a queue: jobs each of its servers may fetch this tick. */
  jobsEach: number;
  fetched: number;
}

interface DotState {
  id: number;
  stage: DotStage;
  progress: number;
  type: RequestType;
  link: DesignLink;
}

/** What the probes of one tick found. */
interface ProbeBatch {
  readonly atMs: number;
  readonly answersMs: readonly number[];
  readonly failed: number;
}

interface TrafficState {
  traffic: number;
  readShare: number;
  design: Design;
  /** Every component, ordered so that links only ever point forward. */
  parts: Map<string, PartState>;
  /** Requests on each cable in this tick. */
  linkFlow: Map<string, number>;
  /** Fetched jobs per cable that have not been shown as a dot yet. */
  jobDebt: Map<string, number>;
  /** Clients that are connected to something. */
  senders: PartState[];
  dots: DotState[];
  nextDotId: number;
  /** Share of the next dot that is due. */
  dotDebt: number;
  batches: ProbeBatch[];
  metrics: { p50Ms: number; p99Ms: number; errorShare: number };
}

const NOTHING_MEASURED = { p50Ms: 0, p99Ms: 0, errorShare: 0 };
const sum = ({ read, write }: Amounts) => read + write;

/** Component ids in an order in which every link points forward. Designs have no circles. */
function flowOrder(design: Design): string[] {
  const open = new Map(design.parts.map(({ id }) => [id, 0]));
  for (const { to } of design.links) open.set(to, (open.get(to) ?? 0) + 1);
  const order = design.parts.filter(({ id }) => open.get(id) === 0).map(({ id }) => id);
  // The list grows while it is walked, until everything is in it.
  for (const id of order) {
    for (const { from, to } of design.links) {
      if (from !== id) continue;
      const left = (open.get(to) ?? 0) - 1;
      open.set(to, left);
      if (left === 0) order.push(to);
    }
  }
  return order;
}

/** Takes over a new design. Components that were there before carry on as they were. */
function setDesign(state: TrafficState, design: Design, ctx: SimContext<never>): void {
  const old = state.parts;
  const kinds = new Map(design.parts.map(({ id, kind }) => [id, kind]));
  state.design = design;
  state.parts = new Map();
  for (const id of flowOrder(design)) {
    const kind = kinds.get(id);
    if (!kind) continue;
    const before = old.get(id);
    state.parts.set(id, {
      id,
      kind,
      spec: PART_SPECS[kind],
      links: design.links.filter(({ from }) => from === id),
      facesClients: design.links.some((l) => l.to === id && kinds.get(l.from) === 'client'),
      downSinceMs: before?.downSinceMs ?? null,
      // A cache added to a running system starts out empty.
      warmth: before?.warmth ?? (ctx.tick === 0 ? 1 : 0),
      arrived: { read: 0, write: 0 },
      waiting: before?.waiting ?? { read: 0, write: 0 },
      handled: before?.handled ?? 0,
      rejected: before?.rejected ?? 0,
      jobsEach: 0,
      fetched: before?.fetched ?? 0,
    });
  }
  state.senders = [...state.parts.values()].filter(
    (p) => p.kind === 'client' && p.links.length > 0,
  );
  const links = new Set(design.links.map(({ id }) => id));
  state.dots = state.dots.filter(({ link }) => links.has(link.id));
  state.jobDebt = new Map([...state.jobDebt].filter(([id]) => links.has(id)));
}

/** The routing rules' view of the system at this moment. */
function viewOf(state: TrafficState, nowMs: number): RoutingView {
  const downSince = (id: string) => state.parts.get(id)?.downSinceMs ?? null;
  return {
    part: (id) => state.parts.get(id),
    isDown: (id) => downSince(id) !== null,
    isKnownDown: (id) => {
      const since = downSince(id);
      return since !== null && nowMs - since >= NOTICE_MS;
    },
    hitShare: (id) => CACHE_HIT_SHARE * (state.parts.get(id)?.warmth ?? 0),
  };
}

/** Sends an amount of requests on from a component, split the way its calls say. */
function sendOn(state: TrafficState, part: PartState, amounts: Amounts, view: RoutingView): void {
  for (const type of ['read', 'write'] as const) {
    if (amounts[type] === 0) continue;
    for (const { links, chance } of callsFor(part, type, view)) {
      const each = (amounts[type] * chance) / links.length;
      if (each === 0) continue;
      for (const { id, to } of links) {
        state.linkFlow.set(id, (state.linkFlow.get(id) ?? 0) + each);
        const target = state.parts.get(to);
        if (target) target.arrived[type] += each;
      }
    }
  }
}

/** A queue takes in jobs and sets aside a fair share for each of its servers. */
function runQueue(state: TrafficState, queue: PartState): void {
  const arrived = sum(queue.arrived);
  const accepted = Math.min(
    arrived,
    queue.spec.capacity * TICK_SECONDS,
    QUEUE_ROOM - queue.waiting.write,
  );
  queue.waiting.write += accepted;
  queue.handled = accepted;
  queue.rejected = arrived > 0 ? 1 - accepted / arrived : 0;
  const servers = queue.links.filter(({ to }) => state.parts.get(to)?.downSinceMs === null);
  queue.jobsEach = servers.length > 0 ? queue.waiting.write / servers.length : 0;
  queue.fetched = 0;
}

/** Jobs a server fetches from its queues with the time it has left. */
function fetchJobs(state: TrafficState, server: PartState, spare: number): number {
  let left = spare;
  for (const queue of state.parts.values()) {
    const link = queue.kind === 'queue' && queue.links.find(({ to }) => to === server.id);
    if (!link || queue.downSinceMs !== null) continue;
    const jobs = Math.min(left, queue.jobsEach);
    if (jobs <= 0) continue;
    left -= jobs;
    queue.waiting.write = Math.max(0, queue.waiting.write - jobs);
    queue.fetched += jobs;
    state.linkFlow.set(link.id, jobs);
    state.jobDebt.set(link.id, (state.jobDebt.get(link.id) ?? 0) + jobs);
  }
  return spare - left;
}

/** One tick of a component that answers requests: as many as it can, the rest waits or fails. */
function runPart(state: TrafficState, part: PartState, view: RoutingView): void {
  const budget = part.spec.capacity * TICK_SECONDS;
  const arrived = sum(part.arrived);
  const demand = arrived + sum(part.waiting);
  const served = Math.min(demand, budget);
  const servedShare = demand > 0 ? served / demand : 0;
  const rest = demand - served;
  const keep = Math.min(rest, part.spec.capacity * MAX_WAIT_SECONDS);
  const keepShare = demand > 0 ? keep / demand : 0;

  const out: Amounts = { read: 0, write: 0 };
  for (const type of ['read', 'write'] as const) {
    const amount = part.arrived[type] + part.waiting[type];
    out[type] = amount * servedShare;
    part.waiting[type] = amount * keepShare;
  }
  // Visitors come first; jobs from a queue get what is left of the server's time.
  const jobs = part.kind === 'server' ? fetchJobs(state, part, budget - served) : 0;
  out.write += jobs;
  part.handled = served + jobs;
  part.rejected = arrived > 0 ? Math.min(1, (rest - keep) / arrived) : 0;
  if (part.kind === 'cache' && part.arrived.read > 0) {
    part.warmth += (1 - part.warmth) * (1 - Math.exp(-TRAFFIC_TICK_MS / CACHE_WARMUP_MS));
  }
  sendOn(state, part, out, view);
}

/** Moves one tick's worth of requests through the whole design. */
function runStreams(state: TrafficState, view: RoutingView): void {
  state.linkFlow.clear();
  for (const part of state.parts.values()) part.arrived = { read: 0, write: 0 };
  const perClient = (state.traffic * TICK_SECONDS) / Math.max(1, state.senders.length);
  for (const part of state.parts.values()) {
    if (part.downSinceMs !== null) {
      part.handled = 0;
      part.fetched = 0;
      part.rejected = 1;
    } else if (part.kind === 'client') {
      if (part.links.length === 0) continue;
      const read = perClient * state.readShare;
      part.arrived = { read, write: perClient - read };
      sendOn(state, part, part.arrived, view);
    } else if (part.kind === 'queue') runQueue(state, part);
    else runPart(state, part, view);
  }
}

/** Work done as a share of capacity. */
function busyShare(part: PartState): number {
  return part.handled / (part.spec.capacity * TICK_SECONDS);
}

/** Time one request spends at a component, waiting included. Varies from one to the next. */
function timeAt(part: PartState, rng: Rng): number {
  const { capacity, serviceMs } = part.spec;
  let ms = serviceMs * (0.6 + 0.8 * rng.next());
  if (part.kind === 'queue' || serviceMs === 0) return ms;
  // How many requests it works on at once, by Little's law. With many at once,
  // a new request rarely has to wait until the component is nearly full.
  const atOnce = Math.max(1, (capacity * serviceMs) / 1000);
  const busy = Math.min(busyShare(part), MAX_STEADY_LOAD);
  if (rng.next() < busy ** Math.sqrt(2 * (atOnce + 1))) {
    ms += rng.exponentialMs((atOnce * (1 - busy) * 1000) / serviceMs);
  }
  return ms + (sum(part.waiting) / capacity) * 1000;
}

const pick = <T>(items: readonly T[], rng: Rng): T | undefined =>
  items[Math.floor(rng.next() * items.length)];

/** Follows one request from a component on. Returns ms until the answer, or null if it fails. */
function probe(
  state: TrafficState,
  part: PartState | undefined,
  type: RequestType,
  view: RoutingView,
  rng: Rng,
): number | null {
  if (!part || part.downSinceMs !== null || rng.next() < part.rejected) return null;
  let ms = timeAt(part, rng);
  for (const { links, chance } of callsFor(part, type, view)) {
    if (rng.next() >= chance) continue;
    const link = pick(links, rng);
    const answer = link ? probe(state, state.parts.get(link.to), type, view, rng) : null;
    if (answer === null) return null;
    ms += NETWORK_MS + answer;
  }
  return ms;
}

const drawType = (state: TrafficState, rng: Rng): RequestType =>
  rng.next() < state.readShare ? 'read' : 'write';

/** Sends this tick's probes and, now and then, sums up the recent ones. */
function measure(state: TrafficState, view: RoutingView, ctx: SimContext<never>): void {
  const { rng, nowMs } = ctx;
  if (state.senders.length === 0) {
    state.batches = [];
    state.metrics = NOTHING_MEASURED;
    return;
  }
  const answersMs: number[] = [];
  for (let i = 0; i < PROBES_PER_TICK; i += 1) {
    const answer = probe(state, pick(state.senders, rng), drawType(state, rng), view, rng);
    if (answer !== null) answersMs.push(answer);
  }
  state.batches.push({ atMs: nowMs, answersMs, failed: PROBES_PER_TICK - answersMs.length });
  if (ctx.tick % METRICS_EVERY_TICKS !== 0) return;

  state.batches = state.batches.filter(({ atMs }) => atMs > nowMs - METRICS_WINDOW_MS);
  const answers = state.batches.flatMap((batch) => batch.answersMs);
  const failed = state.batches.reduce((total, batch) => total + batch.failed, 0);
  state.metrics = {
    p50Ms: percentile(answers, 50),
    p99Ms: percentile(answers, 99),
    errorShare: failed / Math.max(1, failed + answers.length),
  };
}

/** Dots a second for an amount of traffic. Ten times the traffic is a few more, not ten times. */
function dotsPerSecond(traffic: number): number {
  const { min, max } = TRAFFIC_RANGE;
  const share = Math.log(Math.max(traffic, min) / min) / Math.log(max / min);
  return DOTS_PER_SECOND.min + (DOTS_PER_SECOND.max - DOTS_PER_SECOND.min) * share;
}

function addDot(state: TrafficState, link: DesignLink, type: RequestType, progress: number): void {
  if (state.dots.length >= MAX_DOTS) return;
  state.dots.push({ id: state.nextDotId, stage: 'travel', progress, type, link });
  state.nextDotId += 1;
}

/** A dot reaches a component: it goes on along one cable per call, or ends here. */
function arrive(state: TrafficState, dot: DotState, view: RoutingView, rng: Rng): void {
  const part = state.parts.get(dot.link.to);
  dot.progress = 0;
  if (!part || part.downSinceMs !== null || rng.next() < part.rejected) {
    dot.stage = 'failed';
    return;
  }
  const calls = callsFor(part, dot.type, view).filter(({ chance }) => rng.next() < chance);
  const next = calls.map(({ links }) => pick(links, rng));
  if (next.length === 0) dot.stage = 'done';
  else if (next.includes(undefined)) dot.stage = 'failed';
  else {
    const [first, ...others] = next as DesignLink[];
    if (first) dot.link = first;
    for (const link of others) addDot(state, link, dot.type, 0);
  }
}

/** Moves the dots, and sends out new ones. */
function runDots(state: TrafficState, view: RoutingView, rng: Rng): void {
  for (const dot of [...state.dots]) {
    dot.progress += TRAFFIC_TICK_MS / (dot.stage === 'travel' ? DOT_TRAVEL_MS : DOT_FADE_MS);
    if (dot.stage === 'travel' && dot.progress >= 1) arrive(state, dot, view, rng);
  }
  state.dots = state.dots.filter(({ progress }) => progress < 1);

  const rate = dotsPerSecond(state.traffic);
  if (state.senders.length > 0) state.dotDebt += rate * TICK_SECONDS;
  while (state.dotDebt >= 1) {
    state.dotDebt -= 1;
    const link = pick(pick(state.senders, rng)?.links ?? [], rng);
    if (link) addDot(state, link, drawType(state, rng), 0);
  }
  const perDot = state.traffic / rate;
  for (const [id, jobs] of state.jobDebt) {
    const link = jobs >= perDot && state.design.links.find((other) => other.id === id);
    if (!link) continue;
    state.jobDebt.set(id, jobs % perDot);
    addDot(state, link, 'write', 0);
  }
}

function partSnapshot(part: PartState, hitShare: number): PartTraffic {
  const perTick = part.spec.capacity * TICK_SECONDS;
  const arrived = sum(part.arrived);
  const waiting = sum(part.waiting);
  const room = part.kind === 'queue' ? QUEUE_ROOM : part.spec.capacity * MAX_WAIT_SECONDS;
  // A server is as busy as its visitors and the jobs it fetched make it.
  const demand = Math.max(arrived, part.handled);
  const isClient = part.kind === 'client';
  return {
    id: part.id,
    kind: part.kind,
    down: part.downSinceMs !== null,
    gets: demand / TICK_SECONDS,
    capacity: part.spec.capacity,
    load: isClient ? 0 : demand / perTick,
    waiting,
    lineFill: isClient ? 0 : Math.min(1, waiting / room),
    rejected: part.rejected,
    hitShare,
    fetched: part.fetched / TICK_SECONDS,
  };
}

/** Traffic through a design, as a sim engine model. */
export function designTrafficModel(
  config: Readonly<DesignTrafficConfig>,
): SimModel<TrafficState, never, TrafficInput, TrafficSnapshot> {
  return {
    tickMs: TRAFFIC_TICK_MS,

    init(ctx) {
      const state: TrafficState = {
        traffic: config.traffic,
        readShare: config.readShare,
        design: config.design,
        parts: new Map(),
        linkFlow: new Map(),
        jobDebt: new Map(),
        senders: [],
        dots: [],
        nextDotId: 1,
        dotDebt: 0,
        batches: [],
        metrics: NOTHING_MEASURED,
      };
      setDesign(state, config.design, ctx);
      return state;
    },

    onTick(state, ctx) {
      const view = viewOf(state, ctx.nowMs);
      runStreams(state, view);
      measure(state, view, ctx);
      runDots(state, view, ctx.rng);
    },

    onInput(state, input, ctx) {
      switch (input.type) {
        case 'design':
          setDesign(state, input.design, ctx);
          return;
        case 'traffic':
          state.traffic = Math.max(0, input.requestsPerSecond);
          return;
        case 'reads':
          state.readShare = clamp(input.share, 0, 1);
          return;
        case 'break': {
          const part = state.parts.get(input.id);
          if (!part || part.kind === 'client' || input.down === (part.downSinceMs !== null)) return;
          part.downSinceMs = input.down ? ctx.nowMs : null;
          part.rejected = input.down ? 1 : 0;
          // What was in memory is gone. A queue keeps its jobs on disk.
          part.warmth = 0;
          if (part.kind !== 'queue') part.waiting = { read: 0, write: 0 };
          return;
        }
      }
    },

    snapshot(state, ctx) {
      const view = viewOf(state, ctx.nowMs);
      const parts = [...state.parts.values()];
      return {
        timeMs: ctx.nowMs,
        traffic: state.traffic,
        readShare: state.readShare,
        parts: new Map(parts.map((part) => [part.id, partSnapshot(part, view.hitShare(part.id))])),
        linkRates: new Map([...state.linkFlow].map(([id, flow]) => [id, flow / TICK_SECONDS])),
        dots: state.dots.map(({ id, stage, progress, type, link }) => ({
          id,
          stage,
          progress,
          type,
          link: link.id,
          to: link.to,
        })),
        requestsPerDot: state.traffic / dotsPerSecond(state.traffic),
        ...state.metrics,
        costPerMonth: parts.reduce((total, { spec }) => total + spec.costPerMonth, 0),
      };
    },
  };
}

/** Running traffic: the simulation plus friendly names for its inputs. */
export interface DesignTraffic {
  readonly sim: Simulation<TrafficInput, TrafficSnapshot>;
  tick(): void;
  snapshot(): TrafficSnapshot;
  /** Swaps in an edited design without stopping the traffic. */
  setDesign(design: Design): void;
  setTraffic(requestsPerSecond: number): void;
  setReadShare(share: number): void;
  /** Breaks a component, or repairs it. */
  setDown(id: string, down: boolean): void;
}

/** Creates traffic for `design`. A reset keeps the latest design and settings. */
export function createDesignTraffic(
  design: Design,
  overrides: Partial<Omit<DesignTrafficConfig, 'design'>> = {},
): DesignTraffic {
  // The model starts from this object, so keeping it up to date is what makes a
  // reset clear the traffic but not the learner's work.
  const config: DesignTrafficConfig = { ...DEFAULT_TRAFFIC, ...overrides, design };
  const sim = createSimulation(designTrafficModel(config), config.seed);
  return {
    sim,
    tick: () => sim.step(),
    snapshot: () => sim.snapshot(),
    setDesign(next) {
      config.design = next;
      sim.send({ type: 'design', design: next });
    },
    setTraffic(requestsPerSecond) {
      config.traffic = requestsPerSecond;
      sim.send({ type: 'traffic', requestsPerSecond });
    },
    setReadShare(share) {
      config.readShare = share;
      sim.send({ type: 'reads', share });
    },
    setDown: (id, down) => sim.send({ type: 'break', id, down }),
  };
}
