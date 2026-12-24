/**
 * A content delivery network and the DNS in front of it, on a small map. One
 * origin server holds the site. Three edge servers sit close to three cities
 * and keep copies of its files. Every message travels at the same speed, so
 * the time a trip takes is simply its length on the map.
 *
 * - A city asks DNS which edge to use and keeps the answer for the DNS time
 *   to live (TTL). When it runs out, the city asks again, and its visitors wait
 *   for the new answer. DNS always names the nearest working edge.
 * - An edge answers from its copy while the copy is fresh, and otherwise fetches
 *   the file from the origin first. A copy lives for the edge TTL.
 * - Publishing an update changes the files at the origin. Edges go on serving
 *   their old copies until they run out, unless the origin purges them.
 * - Launching a new file sends a rush of visitors to a file no edge has yet.
 *   Without request coalescing, every one of them is a trip to the origin.
 *
 * An edge that is broken stays broken for its visitors until their city asks
 * DNS again. To make that exact, the edge breaks right after its city asked,
 * which is the worst moment, like the crashes in the other lessons.
 */
import { createSimulation, type SimContext, type SimModel, type Simulation } from '../engine';

/** Length of one simulation tick in milliseconds (20 ticks per second). */
export const EDGE_TICK_MS = 50;
/** One way travel time per unit of map distance. The map is 1000 x 500 units. */
export const MS_PER_UNIT = 0.6;
/** How long the origin works on one fetch, and how many it works on at once. */
export const ORIGIN_WORK_MS = 120;
const ORIGIN_SLOTS = 4;
/** How long an answer that just arrived stays in the snapshot, for a farewell. */
export const FAREWELL_MS = 600;

/** A spot on the map, in map units. */
export interface MapPoint {
  readonly x: number;
  readonly y: number;
}

/** Where things are. Index `i` of `edges` is the edge built for city `i`. */
export const PLACES = {
  origin: { x: 70, y: 300 },
  dns: { x: 520, y: 40 },
  edges: [
    { x: 290, y: 250 },
    { x: 570, y: 300 },
    { x: 890, y: 230 },
  ],
  cities: [
    { x: 250, y: 410 },
    { x: 610, y: 430 },
    { x: 850, y: 390 },
  ],
} as const satisfies {
  origin: MapPoint;
  dns: MapPoint;
  edges: readonly MapPoint[];
  cities: readonly MapPoint[];
};

/** Names of the cities, and of the edge next to each one. */
export const CITY_NAMES = ['Near', 'Middle', 'Far'] as const;
/** Index into {@link CITY_NAMES}; also names the edge next to that city. */
export type CityIndex = 0 | 1 | 2;
const CITIES: readonly CityIndex[] = [0, 1, 2];
/** The city whose waits the readouts follow. */
export const FAR_CITY: CityIndex = 2;

/** Files of the site, by popularity. A few are asked for a lot, most rarely. */
export const SITE_FILES = 8;
/** The file a launch brings out. It comes after the site's files. */
export const NEW_FILE = SITE_FILES;

/** Fewest and most visitors per second in each city. */
export const VISITOR_RANGE = [1, 6] as const;
/** Shortest and longest life of a copy at an edge. */
export const EDGE_TTL_RANGE = [1000, 60_000] as const;
/** Shortest and longest time a city keeps a DNS answer. */
export const DNS_TTL_RANGE = [2000, 30_000] as const;

/** How long a launch draws its rush, and how many more visitors it brings. */
export const LAUNCH_MS = 6000;
const LAUNCH_RUSH = 3;
/** How many answers the share served by the edges is taken over. */
export const HIT_WINDOW = 60;
/** How many answers the far city's wait is averaged over. */
const WAIT_WINDOW = 20;
/** How far back origin load is counted. */
const LOAD_WINDOW_MS = 5000;

/** A place on the map, for messages. */
export type PlaceRef =
  | { readonly kind: 'origin' }
  | { readonly kind: 'dns' }
  | { readonly kind: 'edge'; readonly index: CityIndex }
  | { readonly kind: 'city'; readonly index: CityIndex };

/** What a message on the map carries: DNS lookups and answers, visitor requests and responses, origin fetches and copies, and purges. */
export type EdgeMessageKind =
  'lookup' | 'answer' | 'request' | 'response' | 'fetch' | 'copy' | 'purge';

/** `failing` breaks at the next worst moment, which is never far away. */
export type EdgeState = 'up' | 'failing' | 'down';

/** Where a map point is, measured in travel time. */
export function travelMs(from: MapPoint, to: MapPoint): number {
  return Math.hypot(to.x - from.x, to.y - from.y) * MS_PER_UNIT;
}

/** The map point of a place. */
export function pointOf(place: PlaceRef): MapPoint {
  switch (place.kind) {
    case 'origin':
      return PLACES.origin;
    case 'dns':
      return PLACES.dns;
    case 'edge':
      return PLACES.edges[place.index];
    case 'city':
      return PLACES.cities[place.index];
  }
}

/** A message on its way, as the scene draws it. */
export interface EdgeMessageView {
  readonly id: number;
  readonly kind: EdgeMessageKind;
  readonly from: PlaceRef;
  readonly to: PlaceRef;
  /** 0 to 1 along the way. */
  readonly progress: number;
  /** A response or copy with an outdated version of the site. */
  readonly stale: boolean;
  /** A response straight from the edge's copy. */
  readonly hit: boolean;
}

/** A copy at an edge. */
export interface CopyView {
  readonly version: number;
  /** Share of its life that is left, 1 to 0. */
  readonly life: number;
  /** Older than what the origin has now. */
  readonly stale: boolean;
}

/** One edge server, as the scene draws it. */
export interface EdgeView {
  readonly state: EdgeState;
  /** One entry per file, the new file last. */
  readonly copies: readonly (CopyView | null)[];
  /** Fetches on their way to the origin and back. */
  readonly fetching: number;
}

/** One city of visitors, as the scene draws it. */
export interface CityView {
  /** The edge DNS named, or null before the first answer. */
  readonly edge: CityIndex | null;
  /** Share of the DNS answer's life that is left, 1 to 0. */
  readonly life: number;
  readonly lookingUp: boolean;
  /** Visitors waiting for a DNS answer. */
  readonly waiting: number;
}

/** A visitor who just got an answer, or failed at a broken edge. */
export interface FarewellView {
  readonly id: number;
  readonly city: CityIndex;
  /** The edge the visitor was sent to. */
  readonly edge: CityIndex;
  readonly outcome: 'hit' | 'miss' | 'failed';
  readonly stale: boolean;
  readonly progress: number;
}

/** What breaking an edge did. */
export interface FailoverRecord {
  readonly edge: CityIndex;
  readonly failedMs: number;
  /** When no city was sent there any more. Null until then. */
  readonly movedMs: number | null;
  /** Visitors who arrived at the broken edge. */
  readonly failed: number;
}

/** What publishing an update did. */
export interface UpdateRecord {
  readonly atMs: number;
  readonly version: number;
  /** The edge TTL when it was published. */
  readonly edgeTtlMs: number;
  /** When a visitor last got the old version. Null if nobody did. */
  readonly lastStaleMs: number | null;
}

/** What launching a new file did. */
export interface LaunchRecord {
  readonly atMs: number;
  readonly untilMs: number;
  /** Fetches of the new file that reached the origin during the launch. */
  readonly originRequests: number;
  /** Edges that were up when it began, so the most it can take with coalescing. */
  readonly edgesUp: number;
}

/** Everything the renderer and the lesson need for one frame. */
export interface EdgeSnapshot {
  readonly timeMs: number;
  /** The site's version at the origin. */
  readonly version: number;
  readonly coalesce: boolean;
  /** Life of new copies at the edges, and of new DNS answers. */
  readonly edgeTtlMs: number;
  readonly dnsTtlMs: number;
  readonly edges: readonly EdgeView[];
  readonly cities: readonly CityView[];
  /** Fetches the origin works on, and fetches waiting for it. */
  readonly originBusy: number;
  readonly originLine: number;
  readonly messages: readonly EdgeMessageView[];
  readonly farewells: readonly FarewellView[];
  /** Share of recent answers that came from an edge's copy. */
  readonly hitShare: number;
  /** Average wait of the far city's recent visitors, in ms. */
  readonly farWaitMs: number;
  /** Fetches per second that reached the origin lately. */
  readonly originPerSecond: number;
  /** DNS lookups per minute lately, all cities together. */
  readonly lookupsPerMinute: number;
  readonly failover: FailoverRecord | null;
  readonly update: UpdateRecord | null;
  readonly launch: LaunchRecord | null;
  /** A launch is drawing its rush right now. */
  readonly launching: boolean;
}

/** Tunable numbers. Every field has a default chosen to teach well. */
export interface EdgeConfig {
  seed: number;
  /** Visitors per second in each city. */
  visitorsPerSecond: number;
  /** How long an edge keeps its copy of a file before it asks the origin again. */
  edgeTtlMs: number;
  /** How long a city trusts a DNS answer before it looks the edge up again. */
  dnsTtlMs: number;
  /** Whether an edge sends one fetch for many waiting visitors instead of one each. */
  coalesce: boolean;
}

/** Settings a fresh sandbox starts with. */
export const DEFAULT_EDGE_CONFIG: EdgeConfig = {
  seed: 7,
  visitorsPerSecond: 3,
  edgeTtlMs: 20_000,
  dnsTtlMs: 20_000,
  coalesce: false,
};

type Writable<T> = { -readonly [K in keyof T]: T[K] };

interface Visitor {
  id: number;
  city: CityIndex;
  file: number;
  bornMs: number;
}

interface Copy {
  version: number;
  storedMs: number;
  expiresMs: number;
}

interface Fetch {
  id: number;
  edge: CityIndex;
  file: number;
  visitors: Visitor[];
}

interface EdgeServer {
  state: EdgeState;
  copies: (Copy | null)[];
  /** Fetches on their way, by id. */
  fetches: Map<number, Fetch>;
  /** With coalescing: the fetch already on its way for a file. */
  fetchFor: Map<number, number>;
  /** When the latest purge left the origin. Copies served before that are not kept. */
  purgedMs: number;
}

interface City {
  edge: CityIndex | null;
  expiresMs: number;
  lookingUp: boolean;
  waiting: Visitor[];
}

interface Message {
  id: number;
  kind: EdgeMessageKind;
  from: PlaceRef;
  to: PlaceRef;
  sentMs: number;
  durationMs: number;
  /** What it carries; only some kinds use each field. */
  visitor?: Visitor;
  fetch?: number;
  version?: number;
  answer?: CityIndex;
  hit?: boolean;
}

interface NetworkState {
  config: EdgeConfig;
  version: number;
  edges: EdgeServer[];
  cities: City[];
  origin: { busy: number; line: { edge: CityIndex; fetch: number }[] };
  messages: Message[];
  farewells: (Omit<FarewellView, 'progress'> & { atMs: number })[];
  /** Recent answers: from a copy or not. */
  hits: boolean[];
  farWaits: number[];
  originArrivals: number[];
  lookups: number[];
  failover: Writable<FailoverRecord> | null;
  update: Writable<UpdateRecord> | null;
  launch: Writable<LaunchRecord> | null;
  nextId: number;
}

type EdgeEvent =
  | { type: 'visit'; city: CityIndex; atMs: number }
  | { type: 'expire'; city: CityIndex; atMs: number }
  | { type: 'arrive'; message: number; atMs: number }
  | { type: 'served'; edge: CityIndex; fetch: number; atMs: number };

/** What the learner can do. */
export type EdgeInput =
  | { type: 'visitors'; perSecond: number }
  | { type: 'edge-ttl'; ms: number }
  | { type: 'dns-ttl'; ms: number }
  | { type: 'coalesce'; on: boolean }
  | { type: 'break'; edge: CityIndex }
  | { type: 'repair'; edge: CityIndex }
  | { type: 'publish' }
  | { type: 'purge' }
  | { type: 'launch' };

type Ctx = SimContext<EdgeEvent>;

const clampTo = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

const edgeRef = (index: CityIndex): PlaceRef => ({ kind: 'edge', index });
const cityRef = (index: CityIndex): PlaceRef => ({ kind: 'city', index });
const ORIGIN: PlaceRef = { kind: 'origin' };
const DNS: PlaceRef = { kind: 'dns' };

/** Popularity of the site's files: the first is asked for most (Zipf-like). */
const WEIGHTS = Array.from({ length: SITE_FILES }, (_, rank) => 1 / (rank + 1));
const WEIGHT_SUM = WEIGHTS.reduce((sum, weight) => sum + weight, 0);

function pickFile(ctx: Ctx): number {
  let left = ctx.rng.next() * WEIGHT_SUM;
  for (let file = 0; file < SITE_FILES; file += 1) {
    left -= WEIGHTS[file] as number;
    if (left < 0) return file;
  }
  return SITE_FILES - 1;
}

const isLaunching = ({ launch }: NetworkState, nowMs: number) =>
  launch !== null && nowMs < launch.untilMs;

/** Keeps the latest `limit` entries of a rolling list. */
function remember<T>(list: T[], value: T, limit: number): void {
  list.push(value);
  if (list.length > limit) list.shift();
}

function send(
  state: NetworkState,
  message: Omit<Message, 'id' | 'sentMs' | 'durationMs'>,
  atMs: number,
  ctx: Ctx,
): void {
  const id = state.nextId++;
  const durationMs = travelMs(pointOf(message.from), pointOf(message.to));
  state.messages.push({ ...message, id, sentMs: atMs, durationMs });
  const arrivesMs = atMs + durationMs;
  ctx.scheduleAt(arrivesMs, { type: 'arrive', message: id, atMs: arrivesMs });
}

// DNS and the cities

/** The working edge nearest to a city. DNS learns at once when an edge breaks. */
export function nearestEdge(city: CityIndex, broken: readonly boolean[]): CityIndex {
  const from = PLACES.cities[city];
  let best: CityIndex = city;
  let bestMs = Number.POSITIVE_INFINITY;
  for (const edge of CITIES) {
    const ms = travelMs(from, PLACES.edges[edge]);
    if (!broken[edge] && ms < bestMs) {
      best = edge;
      bestMs = ms;
    }
  }
  return best;
}

function lookUp(state: NetworkState, city: CityIndex, atMs: number, ctx: Ctx): void {
  const place = state.cities[city] as City;
  if (place.lookingUp) return;
  place.lookingUp = true;
  state.lookups.push(atMs);
  send(state, { kind: 'lookup', from: cityRef(city), to: DNS }, atMs, ctx);
}

function visit(state: NetworkState, city: CityIndex, atMs: number, ctx: Ctx): void {
  const rush = isLaunching(state, atMs) ? LAUNCH_RUSH : 1;
  // Steadier than real visitors, so the settings decide what happens, not luck.
  const gapMs = (1000 / (state.config.visitorsPerSecond * rush)) * (0.5 + ctx.rng.next());
  ctx.scheduleAt(atMs + gapMs, { type: 'visit', city, atMs: atMs + gapMs });
  const visitor: Visitor = {
    id: state.nextId++,
    city,
    file: isLaunching(state, atMs) ? NEW_FILE : pickFile(ctx),
    bornMs: atMs,
  };
  const place = state.cities[city] as City;
  if (place.edge !== null && atMs < place.expiresMs) {
    sendVisitor(state, visitor, place.edge, atMs, ctx);
    return;
  }
  place.waiting.push(visitor);
  lookUp(state, city, atMs, ctx);
}

function sendVisitor(
  state: NetworkState,
  visitor: Visitor,
  edge: CityIndex,
  atMs: number,
  ctx: Ctx,
): void {
  send(
    state,
    { kind: 'request', from: cityRef(visitor.city), to: edgeRef(edge), visitor },
    atMs,
    ctx,
  );
}

/** A city gets its DNS answer. An edge waiting to break does it now. */
function hearAnswer(
  state: NetworkState,
  city: CityIndex,
  edge: CityIndex,
  atMs: number,
  ctx: Ctx,
): void {
  const place = state.cities[city] as City;
  place.edge = edge;
  place.expiresMs = atMs + state.config.dnsTtlMs;
  place.lookingUp = false;
  // Like a resolver that refreshes on its own, so the delay doesn't depend on traffic.
  ctx.scheduleAt(place.expiresMs, { type: 'expire', city, atMs: place.expiresMs });
  const server = state.edges[edge] as EdgeServer;
  if (server.state === 'failing') breakEdge(state, edge, atMs);
  for (const visitor of place.waiting.splice(0)) sendVisitor(state, visitor, edge, atMs, ctx);
  noteMoved(state, atMs);
}

/** Notes when the last city stopped being sent to a broken edge. */
function noteMoved(state: NetworkState, atMs: number): void {
  const { failover } = state;
  if (!failover || failover.movedMs !== null) return;
  if (state.edges[failover.edge]?.state !== 'down') return;
  if (state.cities.some(({ edge }) => edge === failover.edge)) return;
  failover.movedMs = atMs;
}

// The edges and the origin

function breakEdge(state: NetworkState, edge: CityIndex, atMs: number): void {
  const server = state.edges[edge] as EdgeServer;
  server.state = 'down';
  server.copies = server.copies.map(() => null);
  // Whoever waited there for the origin is lost with it.
  for (const { visitors } of server.fetches.values()) {
    for (const visitor of visitors) farewell(state, visitor, edge, 'failed', false, atMs);
  }
  server.fetches.clear();
  server.fetchFor.clear();
  state.failover = { edge, failedMs: atMs, movedMs: null, failed: 0 };
  noteMoved(state, atMs);
}

function farewell(
  state: NetworkState,
  visitor: Visitor,
  edge: CityIndex,
  outcome: FarewellView['outcome'],
  stale: boolean,
  atMs: number,
): void {
  state.farewells.push({ id: visitor.id, city: visitor.city, edge, outcome, stale, atMs });
}

function respond(
  state: NetworkState,
  edge: CityIndex,
  visitor: Visitor,
  version: number,
  hit: boolean,
  atMs: number,
  ctx: Ctx,
): void {
  send(
    state,
    { kind: 'response', from: edgeRef(edge), to: cityRef(visitor.city), visitor, version, hit },
    atMs,
    ctx,
  );
}

/** A visitor reaches an edge: answered from the copy, or a fetch from the origin. */
function arriveAtEdge(
  state: NetworkState,
  edge: CityIndex,
  visitor: Visitor,
  atMs: number,
  ctx: Ctx,
): void {
  const server = state.edges[edge] as EdgeServer;
  if (server.state === 'down') {
    if (state.failover?.edge === edge) state.failover.failed += 1;
    farewell(state, visitor, edge, 'failed', false, atMs);
    return;
  }
  const copy = server.copies[visitor.file];
  if (copy && atMs < copy.expiresMs) {
    respond(state, edge, visitor, copy.version, true, atMs, ctx);
    return;
  }
  const waitingFor = state.config.coalesce ? server.fetchFor.get(visitor.file) : undefined;
  const joined = waitingFor === undefined ? undefined : server.fetches.get(waitingFor);
  if (joined) {
    joined.visitors.push(visitor);
    return;
  }
  const fetch: Fetch = { id: state.nextId++, edge, file: visitor.file, visitors: [visitor] };
  server.fetches.set(fetch.id, fetch);
  if (state.config.coalesce) server.fetchFor.set(visitor.file, fetch.id);
  send(state, { kind: 'fetch', from: edgeRef(edge), to: ORIGIN, fetch: fetch.id }, atMs, ctx);
}

function startOriginWork(state: NetworkState, atMs: number, ctx: Ctx): void {
  const { origin } = state;
  while (origin.busy < ORIGIN_SLOTS && origin.line.length > 0) {
    const next = origin.line.shift() as (typeof origin.line)[number];
    origin.busy += 1;
    const doneMs = atMs + ORIGIN_WORK_MS;
    ctx.scheduleAt(doneMs, { type: 'served', edge: next.edge, fetch: next.fetch, atMs: doneMs });
  }
}

function arriveAtOrigin(state: NetworkState, edge: CityIndex, fetchId: number, atMs: number) {
  state.originArrivals.push(atMs);
  const fetch = state.edges[edge]?.fetches.get(fetchId);
  if (fetch?.file === NEW_FILE && state.launch && atMs < state.launch.untilMs) {
    state.launch.originRequests += 1;
  }
  state.origin.line.push({ edge, fetch: fetchId });
}

/** A copy comes back from the origin: keep it, and answer everyone who waited. */
function arriveCopy(state: NetworkState, message: Message, atMs: number, ctx: Ctx): void {
  const edge = (message.to as { index: CityIndex }).index;
  const server = state.edges[edge] as EdgeServer;
  const fetch = server.fetches.get(message.fetch as number);
  if (!fetch) return;
  server.fetches.delete(fetch.id);
  if (server.fetchFor.get(fetch.file) === fetch.id) server.fetchFor.delete(fetch.file);
  const version = message.version as number;
  // A copy the origin sent before a purge left is outdated already.
  if (message.sentMs >= server.purgedMs) {
    server.copies[fetch.file] = {
      version,
      storedMs: atMs,
      expiresMs: atMs + state.config.edgeTtlMs,
    };
  }
  for (const visitor of fetch.visitors) respond(state, edge, visitor, version, false, atMs, ctx);
}

/** A visitor gets the file. Counted only here, where the visitor sees it. */
function arriveAtCity(state: NetworkState, message: Message, atMs: number): void {
  const visitor = message.visitor as Visitor;
  const edge = (message.from as { index: CityIndex }).index;
  const stale = isStale(state, visitor.file, message.version as number);
  remember(state.hits, message.hit === true, HIT_WINDOW);
  if (visitor.city === FAR_CITY) remember(state.farWaits, atMs - visitor.bornMs, WAIT_WINDOW);
  if (stale && state.update && atMs >= state.update.atMs) state.update.lastStaleMs = atMs;
  farewell(state, visitor, edge, message.hit ? 'hit' : 'miss', stale, atMs);
}

const isStale = (state: NetworkState, file: number, version: number) =>
  file !== NEW_FILE && version < state.version;

function arrive(state: NetworkState, message: Message, atMs: number, ctx: Ctx): void {
  const { from, to } = message;
  switch (message.kind) {
    case 'lookup': {
      const city = (from as { index: CityIndex }).index;
      const broken = state.edges.map((server) => server.state === 'down');
      const answer = nearestEdge(city, broken);
      send(state, { kind: 'answer', from: DNS, to: cityRef(city), answer }, atMs, ctx);
      return;
    }
    case 'answer':
      hearAnswer(state, (to as { index: CityIndex }).index, message.answer as CityIndex, atMs, ctx);
      return;
    case 'request':
      arriveAtEdge(
        state,
        (to as { index: CityIndex }).index,
        message.visitor as Visitor,
        atMs,
        ctx,
      );
      return;
    case 'fetch':
      arriveAtOrigin(state, (from as { index: CityIndex }).index, message.fetch as number, atMs);
      startOriginWork(state, atMs, ctx);
      return;
    case 'copy':
      arriveCopy(state, message, atMs, ctx);
      return;
    case 'response':
      arriveAtCity(state, message, atMs);
      return;
    case 'purge': {
      const server = state.edges[(to as { index: CityIndex }).index] as EdgeServer;
      server.copies = server.copies.map(() => null);
      server.purgedMs = message.sentMs;
      return;
    }
  }
}

// Inputs

/** Breaks an edge right after the cities it serves have asked DNS again. */
function askToBreak(state: NetworkState, edge: CityIndex, nowMs: number, ctx: Ctx): void {
  const server = state.edges[edge] as EdgeServer;
  const others = state.edges.filter((one) => one !== server && one.state !== 'up');
  if (server.state !== 'up' || others.length > 0) return;
  server.state = 'failing';
  const served = CITIES.filter((city) => state.cities[city]?.edge === edge);
  if (served.length === 0) {
    breakEdge(state, edge, nowMs);
    return;
  }
  for (const city of served) {
    (state.cities[city] as City).expiresMs = nowMs;
    lookUp(state, city, nowMs, ctx);
  }
}

function launch(state: NetworkState, nowMs: number): void {
  if (isLaunching(state, nowMs)) return;
  // Every launch is a brand new file, so nobody has a copy yet.
  for (const server of state.edges) {
    server.copies[NEW_FILE] = null;
    server.fetchFor.delete(NEW_FILE);
  }
  const edgesUp = state.edges.filter(({ state: phase }) => phase !== 'down').length;
  state.launch = { atMs: nowMs, untilMs: nowMs + LAUNCH_MS, originRequests: 0, edgesUp };
}

const model = (config: EdgeConfig): SimModel<NetworkState, EdgeEvent, EdgeInput, EdgeSnapshot> => ({
  tickMs: EDGE_TICK_MS,

  init(ctx) {
    const state: NetworkState = {
      config: { ...config },
      version: 1,
      edges: CITIES.map(() => ({
        state: 'up',
        copies: Array.from({ length: SITE_FILES + 1 }, () => null),
        fetches: new Map(),
        fetchFor: new Map(),
        purgedMs: 0,
      })),
      cities: CITIES.map(() => ({ edge: null, expiresMs: 0, lookingUp: false, waiting: [] })),
      origin: { busy: 0, line: [] },
      messages: [],
      farewells: [],
      hits: [],
      farWaits: [],
      originArrivals: [],
      lookups: [],
      failover: null,
      update: null,
      launch: null,
      nextId: 0,
    };
    for (const city of CITIES) {
      // Every city asks DNS right away, so the map has its answers early.
      lookUp(state, city, 0, ctx);
      // Spread out, so the cities don't move in step.
      const atMs = ctx.rng.next() * (1000 / config.visitorsPerSecond);
      ctx.scheduleAt(atMs, { type: 'visit', city, atMs });
    }
    return state;
  },

  onEvent(state, event, ctx) {
    switch (event.type) {
      case 'visit':
        visit(state, event.city, event.atMs, ctx);
        return;
      case 'expire':
        // An answer that was replaced early has its own, later expiry.
        if (state.cities[event.city]?.expiresMs === event.atMs) {
          lookUp(state, event.city, event.atMs, ctx);
        }
        return;
      case 'arrive': {
        const at = state.messages.findIndex(({ id }) => id === event.message);
        const [message] = state.messages.splice(at, 1);
        if (message) arrive(state, message, event.atMs, ctx);
        return;
      }
      case 'served': {
        state.origin.busy -= 1;
        const { edge, fetch } = event;
        send(
          state,
          { kind: 'copy', from: ORIGIN, to: edgeRef(edge), fetch, version: state.version },
          event.atMs,
          ctx,
        );
        startOriginWork(state, event.atMs, ctx);
        return;
      }
    }
  },

  onTick(state, { nowMs }) {
    state.farewells = state.farewells.filter(({ atMs }) => nowMs - atMs < FAREWELL_MS);
    const recent = (times: number[], windowMs: number) =>
      times.filter((atMs) => nowMs - atMs < windowMs);
    state.originArrivals = recent(state.originArrivals, LOAD_WINDOW_MS);
    state.lookups = recent(state.lookups, 60_000);
  },

  onInput(state, input, ctx) {
    const { config } = state;
    switch (input.type) {
      case 'visitors':
        config.visitorsPerSecond = clampTo(input.perSecond, ...VISITOR_RANGE);
        return;
      case 'edge-ttl':
        // Counts for copies made from now on, like a new header from the origin.
        config.edgeTtlMs = clampTo(input.ms, ...EDGE_TTL_RANGE);
        return;
      case 'dns-ttl':
        config.dnsTtlMs = clampTo(input.ms, ...DNS_TTL_RANGE);
        return;
      case 'coalesce':
        config.coalesce = input.on;
        return;
      case 'break':
        askToBreak(state, input.edge, ctx.nowMs, ctx);
        return;
      case 'repair': {
        const server = state.edges[input.edge] as EdgeServer;
        if (server.state === 'down') server.state = 'up';
        return;
      }
      case 'publish':
        state.version += 1;
        state.update = {
          atMs: ctx.nowMs,
          version: state.version,
          edgeTtlMs: config.edgeTtlMs,
          lastStaleMs: null,
        };
        return;
      case 'purge':
        for (const edge of CITIES) {
          send(state, { kind: 'purge', from: ORIGIN, to: edgeRef(edge) }, ctx.nowMs, ctx);
        }
        return;
      case 'launch':
        launch(state, ctx.nowMs);
        return;
    }
  },

  snapshot(state, { nowMs }) {
    const part = (sinceMs: number, lengthMs: number) => clampTo((nowMs - sinceMs) / lengthMs, 0, 1);
    const life = (fromMs: number, untilMs: number) =>
      untilMs <= fromMs ? 0 : clampTo((untilMs - nowMs) / (untilMs - fromMs), 0, 1);
    const inFlight = state.messages.filter(({ kind }) => kind === 'fetch' || kind === 'copy');
    return {
      timeMs: nowMs,
      version: state.version,
      coalesce: state.config.coalesce,
      edgeTtlMs: state.config.edgeTtlMs,
      dnsTtlMs: state.config.dnsTtlMs,
      edges: state.edges.map((server, index) => ({
        state: server.state,
        copies: server.copies.map((copy, file) =>
          copy && nowMs < copy.expiresMs
            ? {
                version: copy.version,
                life: life(copy.storedMs, copy.expiresMs),
                stale: isStale(state, file, copy.version),
              }
            : null,
        ),
        fetching: inFlight.filter(
          ({ from, to }) =>
            (from.kind === 'edge' && from.index === index) ||
            (to.kind === 'edge' && to.index === index),
        ).length,
      })),
      cities: state.cities.map((city) => ({
        edge: city.edge,
        life: life(city.expiresMs - state.config.dnsTtlMs, city.expiresMs),
        lookingUp: city.lookingUp,
        waiting: city.waiting.length,
      })),
      originBusy: state.origin.busy,
      originLine: state.origin.line.length,
      messages: state.messages.map(
        ({ id, kind, from, to, sentMs, durationMs, visitor, version, hit }) => ({
          id,
          kind,
          from,
          to,
          progress: part(sentMs, durationMs),
          stale:
            (kind === 'response' || kind === 'copy') &&
            isStale(state, visitor?.file ?? 0, version ?? state.version),
          hit: hit === true,
        }),
      ),
      farewells: state.farewells.map(({ atMs, ...rest }) => ({
        ...rest,
        progress: part(atMs, FAREWELL_MS),
      })),
      hitShare: hitShare(state.hits),
      farWaitMs:
        state.farWaits.reduce((sum, ms) => sum + ms, 0) / Math.max(1, state.farWaits.length),
      originPerSecond: state.originArrivals.length / (LOAD_WINDOW_MS / 1000),
      lookupsPerMinute: state.lookups.length,
      failover: state.failover && { ...state.failover },
      update: state.update && { ...state.update },
      launch: state.launch && { ...state.launch },
      launching: isLaunching(state, nowMs),
    };
  },
});

/** Share of `true` in a list of answers, 0 for none. */
function hitShare(hits: readonly boolean[]): number {
  return hits.length === 0 ? 0 : hits.filter(Boolean).length / hits.length;
}

/** The running network with friendly names for what the learner can do. */
export interface EdgeNetwork {
  readonly sim: Simulation<EdgeInput, EdgeSnapshot>;
  tick(): void;
  snapshot(): EdgeSnapshot;
  setVisitorsPerSecond(perSecond: number): void;
  setEdgeTtl(ms: number): void;
  setDnsTtl(ms: number): void;
  setCoalesce(on: boolean): void;
  /** Breaks an edge right after its city asked DNS. Only one edge can be broken at a time. */
  breakEdge(edge: CityIndex): void;
  repairEdge(edge: CityIndex): void;
  publish(): void;
  purge(): void;
  launch(): void;
}

/** The engine model, for replays and tests. */
export const createEdgeModel = (config: Partial<EdgeConfig> = {}) =>
  model({ ...DEFAULT_EDGE_CONFIG, ...config });

/** Creates the network with its origin, three edges and three cities. */
export function createEdgeNetwork(config: Partial<EdgeConfig> = {}): EdgeNetwork {
  const sim = createSimulation(createEdgeModel(config), config.seed ?? DEFAULT_EDGE_CONFIG.seed);
  return {
    sim,
    tick: () => sim.step(),
    snapshot: () => sim.snapshot(),
    setVisitorsPerSecond: (perSecond) => sim.send({ type: 'visitors', perSecond }),
    setEdgeTtl: (ms) => sim.send({ type: 'edge-ttl', ms }),
    setDnsTtl: (ms) => sim.send({ type: 'dns-ttl', ms }),
    setCoalesce: (on) => sim.send({ type: 'coalesce', on }),
    breakEdge: (edge) => sim.send({ type: 'break', edge }),
    repairEdge: (edge) => sim.send({ type: 'repair', edge }),
    publish: () => sim.send({ type: 'publish' }),
    purge: () => sim.send({ type: 'purge' }),
    launch: () => sim.send({ type: 'launch' }),
  };
}
