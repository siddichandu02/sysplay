/**
 * Distributed transactions, played with a travel desk. A trip needs a flight, a
 * hotel and a car, and each of them is a service of its own that handles one
 * booking at a time. The desk coordinates, in one of two ways:
 *
 * - Two-phase commit: ask all three at once. Each one checks, says yes or no,
 *   and after a yes holds its place until the desk has decided. Three times yes
 *   books everything, a single no calls everything off.
 * - Saga: one step after the other, each one booked for real right away. When a
 *   step fails, the desk undoes the earlier ones in reverse order.
 *
 * Every service also has walk-in customers who have nothing to do with the desk.
 * They are the ones who pay for a lock: while a service holds its place for a
 * trip, they wait. That only becomes dramatic when the desk crashes between the
 * votes and the decision, so a crash waits for exactly that moment (or, for a
 * saga, for the moment between two steps).
 *
 * The desk writes down everything it decides. After a crash it calls off trips
 * it had not decided about, and goes on with its sagas where it left off.
 */
import { createSimulation, type SimContext, type SimModel, type Simulation } from '../engine';

/** Length of one simulation tick in milliseconds (20 ticks per second). */
export const TRIP_TICK_MS = 50;
/** How long a message between the desk and a service is on its way. */
export const TRIP_MESSAGE_MS = 500;
/** How long a service works on one booking, or on undoing one. */
export const WORK_MS = 600;
/** How long a finished trip stays in the snapshot, for a farewell. */
export const FAREWELL_MS = 900;
/** How far back the snapshot remembers what the services did. */
export const HISTORY_MS = 11_000;

/** The services by index. The car is the one that can be sold out. */
export const SERVICES = ['Flight', 'Hotel', 'Car'] as const;
/** Index into {@link SERVICES}. */
export type Service = 0 | 1 | 2;
const ALL: readonly Service[] = [0, 1, 2];
const CAR: Service = 2;

/** Walk-in customers per second at every service. */
const WALK_INS_PER_SECOND = 0.3;
/** Walk-ins who see a longer line than this don't even join. */
const LONGEST_WALK_IN_LINE = 4;
/** The desk takes no more trips while this many are open. */
const MAX_OPEN_TRIPS = 5;
/** How many finished trips the snapshot lists. */
const REMEMBERED_TRIPS = 12;

/** Fewest and most trips per second. At the top, two-phase commit can't keep up. */
export const TRIP_RANGE = [0.2, 0.8] as const;
/** Smallest and largest share of trips that find no car. */
export const NO_CAR_RANGE = [0, 0.6] as const;

/** `commit` is two-phase commit. */
export type TripPlan = 'commit' | 'saga';
/** Which step of a saga the car is. */
export type CarStep = 'last' | 'first';
/** `crashing` waits for the worst moment, which is never far away. */
export type DeskPhase = 'up' | 'crashing' | 'down';
/**
 * What became of a bar on the paper: still `open`, `booked`, let go without
 * being booked (`off`), refused by the service (`no`), booked but `undone`
 * later, or simply `done` for walk-ins and undo steps.
 */
export type WorkResult = 'open' | 'booked' | 'off' | 'no' | 'undone' | 'done';
/** What a message between the trip desk and a service says. */
export type MessageKind = 'ask' | 'yes' | 'no' | 'commit' | 'cancel' | 'undo' | 'undone';

/** One stretch of time in which a service was taken. */
export interface WorkView {
  readonly id: number;
  readonly service: Service;
  /** Trip number, or null for a walk-in. */
  readonly trip: number | null;
  readonly kind: 'book' | 'undo' | 'walk-in';
  readonly startMs: number;
  /** When the work was done and only the holding began. Null if it never came to that. */
  readonly heldMs: number | null;
  /** Null while the service is still taken. */
  readonly endMs: number | null;
  readonly result: WorkResult;
}

/** Someone in line at a service. */
export interface WaitingView {
  readonly id: number;
  readonly trip: number | null;
}

/** A message on its way, as the scene draws it. */
export interface TripMessageView {
  readonly id: number;
  readonly kind: MessageKind;
  readonly trip: number;
  readonly service: Service;
  /** 0 to 1 along the way. */
  readonly progress: number;
}

/** A trip that is over. */
export interface FinishedTrip {
  readonly id: number;
  readonly plan: TripPlan;
  readonly booked: boolean;
  /** No car was to be had for it. */
  readonly noCar: boolean;
  /** Steps that had to be undone. */
  readonly undone: number;
  /** It was half booked at some point, for everybody to see. */
  readonly wasHalf: boolean;
}

/** What one crash did to the walk-ins. */
export interface OutageRecord {
  readonly lengthMs: number;
  /** Longest wait of a walk-in, counted from the crash on. */
  readonly longestWaitMs: number;
}

/** Everything the renderer and the lesson need for one frame. */
export interface TripSnapshot {
  readonly timeMs: number;
  readonly plan: TripPlan;
  readonly desk: DeskPhase;
  readonly work: readonly WorkView[];
  /** The line at each service. */
  readonly lines: readonly (readonly WaitingView[])[];
  readonly messages: readonly TripMessageView[];
  /** Trips that just ended, with how far their farewell is. */
  readonly farewells: readonly { id: number; booked: boolean; progress: number }[];
  /** Latest finished trips, oldest first. */
  readonly finished: readonly FinishedTrip[];
  /** Services that hold a place and can do nothing but wait for the desk. */
  readonly holding: number;
  /** Trips that have one or two of their three bookings right now. */
  readonly half: number;
  /** Longest wait among the walk-ins in line right now. */
  readonly waitMs: number;
  readonly outage: OutageRecord | null;
  readonly booked: number;
  readonly calledOff: number;
}

/** Tunable numbers. Every field has a default chosen to teach well. */
export interface TripConfig {
  seed: number;
  plan: TripPlan;
  carStep: CarStep;
  tripsPerSecond: number;
  noCarShare: number;
}

/** Settings a fresh sandbox starts with. */
export const DEFAULT_TRIP_CONFIG: TripConfig = {
  seed: 7,
  plan: 'commit',
  carStep: 'last',
  tripsPerSecond: 0.35,
  noCarShare: 0,
};

type Writable<T> = { -readonly [K in keyof T]: T[K] };

interface Trip {
  id: number;
  plan: TripPlan;
  /** Order of the steps. Only a saga cares. */
  order: readonly Service[];
  noCar: boolean;
  /** Where it is booked right now. */
  placed: Service[];
  /** Two-phase commit: who said yes, and what the desk decided. */
  votes: number;
  decision: 'commit' | 'cancel' | null;
  /** Services that have not heard the decision yet. */
  untold: number;
  /** Saga: steps undone so far. */
  undone: number;
  wasHalf: boolean;
}

/** Something a service has to do. */
interface Job {
  id: number;
  trip: number | null;
  kind: WorkView['kind'];
  arrivedMs: number;
}

interface ServiceState {
  line: Job[];
  /** What it is working on, or holding a place for. */
  busy: { job: Job; work: Writable<WorkView> } | null;
}

interface Message {
  id: number;
  kind: MessageKind;
  trip: number;
  service: Service;
  sentMs: number;
}

interface TripState {
  config: TripConfig;
  desk: DeskPhase;
  downMs: number;
  trips: Map<number, Trip>;
  services: ServiceState[];
  messages: Message[];
  /** Messages that arrived while the desk was down. */
  inbox: Message[];
  work: Writable<WorkView>[];
  farewells: { id: number; booked: boolean; atMs: number }[];
  finished: FinishedTrip[];
  outage: Writable<OutageRecord> | null;
  /** Adds up the share of trips without a car, so the share is met exactly. */
  noCarCarry: number;
  nextId: number;
  nextTrip: number;
  booked: number;
  calledOff: number;
}

type TripEvent =
  | { type: 'trip'; atMs: number }
  | { type: 'walk-in'; service: Service; atMs: number }
  | { type: 'deliver'; message: number; atMs: number }
  | { type: 'worked'; service: Service; job: number; atMs: number };

/** What the learner can do. */
export type TripInput =
  | { type: 'plan'; plan: TripPlan }
  | { type: 'car-step'; step: CarStep }
  | { type: 'trips'; perSecond: number }
  | { type: 'no-car'; share: number }
  | { type: 'crash' }
  | { type: 'restart' };

type Ctx = SimContext<TripEvent>;

const clampTo = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

const isHalf = ({ placed }: Trip) => placed.length > 0 && placed.length < ALL.length;

/** Messages that go from a service to the desk. The others go the opposite way. */
export const isReply = (kind: MessageKind): boolean =>
  kind === 'yes' || kind === 'no' || kind === 'undone';

/** Steadier than real customers, so the settings decide what happens, not luck. */
const nextArrival = (fromMs: number, perSecond: number, ctx: Ctx) =>
  fromMs + (1000 / perSecond) * (0.5 + ctx.rng.next());

function send(
  state: TripState,
  kind: MessageKind,
  trip: number,
  service: Service,
  atMs: number,
  ctx: Ctx,
): void {
  const id = state.nextId++;
  state.messages.push({ id, kind, trip, service, sentMs: atMs });
  const arrivesMs = atMs + TRIP_MESSAGE_MS;
  ctx.scheduleAt(arrivesMs, { type: 'deliver', message: id, atMs: arrivesMs });
}

// The desk

function startTrip(state: TripState, atMs: number, ctx: Ctx): void {
  const { config } = state;
  const nextMs = nextArrival(atMs, config.tripsPerSecond, ctx);
  ctx.scheduleAt(nextMs, { type: 'trip', atMs: nextMs });
  if (state.desk === 'down' || state.trips.size >= MAX_OPEN_TRIPS) return;
  // The tiny extra keeps ten times 0.1 from falling just short of 1.
  state.noCarCarry += config.noCarShare + 1e-9;
  const noCar = state.noCarCarry >= 1;
  if (noCar) state.noCarCarry -= 1;
  const trip: Trip = {
    id: state.nextTrip++,
    plan: config.plan,
    order: config.carStep === 'last' ? ALL : [CAR, 0, 1],
    noCar,
    placed: [],
    votes: 0,
    decision: null,
    untold: 0,
    undone: 0,
    wasHalf: false,
  };
  state.trips.set(trip.id, trip);
  const asked = trip.plan === 'commit' ? ALL : trip.order.slice(0, 1);
  for (const service of asked) send(state, 'ask', trip.id, service, atMs, ctx);
}

function decide(
  state: TripState,
  trip: Trip,
  decision: 'commit' | 'cancel',
  atMs: number,
  ctx: Ctx,
): void {
  trip.decision = decision;
  trip.untold = ALL.length;
  for (const service of ALL) send(state, decision, trip.id, service, atMs, ctx);
}

function finish(state: TripState, trip: Trip, booked: boolean, atMs: number): void {
  const { id, plan, noCar, undone, wasHalf } = trip;
  state.trips.delete(id);
  state.finished.push({ id, plan, booked, noCar, undone, wasHalf });
  if (state.finished.length > REMEMBERED_TRIPS) state.finished.shift();
  state.farewells.push({ id, booked, atMs });
  if (booked) state.booked += 1;
  else state.calledOff += 1;
}

/** Undoes the latest booking of a saga, or ends it when none is left. */
function undoNext(state: TripState, trip: Trip, atMs: number, ctx: Ctx): void {
  const latest = trip.placed.at(-1);
  if (latest === undefined) finish(state, trip, false, atMs);
  else send(state, 'undo', trip.id, latest, atMs, ctx);
}

/**
 * A desk that is about to crash does it when that hurts the most. Trips that
 * began under another plan end first, so a crash only shows the chosen one.
 */
function isWorstMoment({ trips, config }: TripState, trip: Trip, { kind }: Message): boolean {
  if (kind !== 'yes' || [...trips.values()].some(({ plan }) => plan !== config.plan)) return false;
  return trip.plan === 'commit'
    ? trip.decision === null && trip.votes === ALL.length - 1
    : trip.placed.length < ALL.length;
}

function crash(state: TripState, atMs: number): void {
  state.desk = 'down';
  state.downMs = atMs;
  state.outage = { lengthMs: 0, longestWaitMs: 0 };
}

function deskReceives(state: TripState, message: Message, atMs: number, ctx: Ctx): void {
  const trip = state.trips.get(message.trip);
  if (!trip) return;
  if (state.desk === 'crashing' && isWorstMoment(state, trip, message)) crash(state, atMs);
  if (state.desk === 'down') {
    state.inbox.push(message);
    return;
  }
  if (trip.plan === 'commit') {
    // A vote that comes in after the first no changes nothing any more.
    if (trip.decision) return;
    if (message.kind === 'no') decide(state, trip, 'cancel', atMs, ctx);
    else if (++trip.votes === ALL.length) decide(state, trip, 'commit', atMs, ctx);
    return;
  }
  if (message.kind !== 'yes') {
    undoNext(state, trip, atMs, ctx);
    return;
  }
  const next = trip.order[trip.placed.length];
  if (next === undefined) finish(state, trip, true, atMs);
  else send(state, 'ask', trip.id, next, atMs, ctx);
}

function restart(state: TripState, nowMs: number, ctx: Ctx): void {
  state.desk = 'up';
  // Nothing in its book about a decision means there was none, so calling the
  // trip off is safe. The votes that came in are worth nothing any more.
  for (const trip of state.trips.values()) {
    if (trip.plan === 'commit' && !trip.decision) decide(state, trip, 'cancel', nowMs, ctx);
  }
  for (const message of state.inbox.splice(0)) deskReceives(state, message, nowMs, ctx);
}

// The services

function startNext(state: TripState, service: Service, atMs: number, ctx: Ctx): void {
  const place = state.services[service] as ServiceState;
  if (place.busy) return;
  const job = place.line.shift();
  if (!job) return;
  const work: Writable<WorkView> = {
    id: job.id,
    service,
    trip: job.trip,
    kind: job.kind,
    startMs: atMs,
    heldMs: null,
    endMs: null,
    result: 'open',
  };
  state.work.push(work);
  place.busy = { job, work };
  const doneMs = atMs + WORK_MS;
  ctx.scheduleAt(doneMs, { type: 'worked', service, job: job.id, atMs: doneMs });
}

function lineUp(
  state: TripState,
  service: Service,
  trip: number | null,
  kind: Job['kind'],
  atMs: number,
  ctx: Ctx,
): void {
  state.services[service]?.line.push({ id: state.nextId++, trip, kind, arrivedMs: atMs });
  startNext(state, service, atMs, ctx);
}

/** Frees a service and lets the next one in. */
function release(
  state: TripState,
  service: Service,
  result: WorkResult,
  atMs: number,
  ctx: Ctx,
): void {
  const place = state.services[service] as ServiceState;
  if (!place.busy) return;
  place.busy.work.endMs = atMs;
  place.busy.work.result = result;
  place.busy = null;
  startNext(state, service, atMs, ctx);
}

/** A service is done with what it was working on. After a yes to two-phase commit it holds. */
function worked(state: TripState, service: Service, jobId: number, atMs: number, ctx: Ctx): void {
  const busy = state.services[service]?.busy;
  // The trip may have been called off in the meantime.
  if (!busy || busy.job.id !== jobId) return;
  const { job, work } = busy;
  const trip = job.trip === null ? undefined : state.trips.get(job.trip);
  if (!trip) {
    release(state, service, 'done', atMs, ctx);
    return;
  }
  if (job.kind === 'undo') {
    trip.placed = trip.placed.filter((one) => one !== service);
    trip.undone += 1;
    const original = state.work.find(
      (one) => one.trip === trip.id && one.service === service && one.kind === 'book',
    );
    if (original) original.result = 'undone';
    send(state, 'undone', trip.id, service, atMs, ctx);
    release(state, service, 'done', atMs, ctx);
    return;
  }
  if (service === CAR && trip.noCar) {
    // Whoever says no has nothing to hold.
    send(state, 'no', trip.id, service, atMs, ctx);
    release(state, service, 'no', atMs, ctx);
    return;
  }
  send(state, 'yes', trip.id, service, atMs, ctx);
  if (trip.plan === 'commit') {
    work.heldMs = atMs;
    return;
  }
  trip.placed.push(service);
  trip.wasHalf ||= isHalf(trip);
  release(state, service, 'booked', atMs, ctx);
}

/** A service hears what the desk decided about a trip. */
function hearDecision(state: TripState, trip: Trip, message: Message, atMs: number, ctx: Ctx) {
  const { kind, service } = message;
  const place = state.services[service] as ServiceState;
  if (kind === 'commit') trip.placed.push(service);
  place.line = place.line.filter((job) => job.trip !== trip.id);
  if (place.busy?.job.trip === trip.id) {
    release(state, service, kind === 'commit' ? 'booked' : 'off', atMs, ctx);
  }
  trip.untold -= 1;
  if (trip.untold === 0) finish(state, trip, kind === 'commit', atMs);
}

function deliver(state: TripState, message: Message, atMs: number, ctx: Ctx): void {
  if (isReply(message.kind)) {
    deskReceives(state, message, atMs, ctx);
    return;
  }
  const trip = state.trips.get(message.trip);
  if (!trip) return;
  if (message.kind === 'ask') lineUp(state, message.service, trip.id, 'book', atMs, ctx);
  else if (message.kind === 'undo') lineUp(state, message.service, trip.id, 'undo', atMs, ctx);
  else hearDecision(state, trip, message, atMs, ctx);
}

/** Longest wait among walk-ins in line, counted from `sinceMs` at the earliest. */
function longestWait({ services }: TripState, nowMs: number, sinceMs = 0): number {
  return services
    .flatMap(({ line }) => line)
    .filter(({ kind }) => kind === 'walk-in')
    .reduce((longest, { arrivedMs }) => Math.max(longest, nowMs - Math.max(arrivedMs, sinceMs)), 0);
}

const model = (config: TripConfig): SimModel<TripState, TripEvent, TripInput, TripSnapshot> => ({
  tickMs: TRIP_TICK_MS,

  init(ctx) {
    const state: TripState = {
      config: { ...config },
      desk: 'up',
      downMs: 0,
      trips: new Map(),
      services: ALL.map(() => ({ line: [], busy: null })),
      messages: [],
      inbox: [],
      work: [],
      farewells: [],
      finished: [],
      outage: null,
      noCarCarry: 0,
      nextId: 0,
      nextTrip: 1,
      booked: 0,
      calledOff: 0,
    };
    // The first trip comes right away, so there is something to see.
    ctx.scheduleAt(0, { type: 'trip', atMs: 0 });
    for (const service of ALL) {
      const atMs = nextArrival(0, WALK_INS_PER_SECOND, ctx);
      ctx.scheduleAt(atMs, { type: 'walk-in', service, atMs });
    }
    return state;
  },

  onEvent(state, event, ctx) {
    switch (event.type) {
      case 'trip':
        startTrip(state, event.atMs, ctx);
        return;
      case 'walk-in': {
        const { service } = event;
        const atMs = nextArrival(event.atMs, WALK_INS_PER_SECOND, ctx);
        ctx.scheduleAt(atMs, { type: 'walk-in', service, atMs });
        const line = state.services[service]?.line ?? [];
        if (line.filter(({ kind }) => kind === 'walk-in').length >= LONGEST_WALK_IN_LINE) return;
        lineUp(state, service, null, 'walk-in', event.atMs, ctx);
        return;
      }
      case 'deliver': {
        const at = state.messages.findIndex(({ id }) => id === event.message);
        const [message] = state.messages.splice(at, 1);
        if (message) deliver(state, message, event.atMs, ctx);
        return;
      }
      case 'worked':
        worked(state, event.service, event.job, event.atMs, ctx);
        return;
    }
  },

  onTick(state, ctx) {
    const { nowMs } = ctx;
    state.work = state.work.filter(({ endMs }) => endMs === null || nowMs - endMs < HISTORY_MS);
    state.farewells = state.farewells.filter(({ atMs }) => nowMs - atMs < FAREWELL_MS);
    if (state.desk === 'down' && state.outage) {
      const { outage, downMs } = state;
      outage.lengthMs = nowMs - downMs;
      outage.longestWaitMs = Math.max(outage.longestWaitMs, longestWait(state, nowMs, downMs));
    }
  },

  onInput(state, input, ctx) {
    const { config } = state;
    switch (input.type) {
      case 'plan':
        // Counts from the next trip on. Open trips end the way they began.
        config.plan = input.plan;
        return;
      case 'car-step':
        config.carStep = input.step;
        return;
      case 'trips':
        config.tripsPerSecond = clampTo(input.perSecond, ...TRIP_RANGE);
        return;
      case 'no-car':
        config.noCarShare = clampTo(input.share, ...NO_CAR_RANGE);
        return;
      case 'crash':
        if (state.desk === 'up') state.desk = 'crashing';
        return;
      case 'restart':
        if (state.desk === 'down') restart(state, ctx.nowMs, ctx);
        return;
    }
  },

  snapshot(state, ctx) {
    const { nowMs } = ctx;
    const part = (sinceMs: number, lengthMs: number) => clampTo((nowMs - sinceMs) / lengthMs, 0, 1);
    return {
      timeMs: nowMs,
      plan: state.config.plan,
      desk: state.desk,
      work: state.work.map((one) => ({ ...one })),
      lines: state.services.map(({ line }) => line.map(({ id, trip }) => ({ id, trip }))),
      messages: state.messages.map(({ id, kind, trip, service, sentMs }) => ({
        id,
        kind,
        trip,
        service,
        progress: part(sentMs, TRIP_MESSAGE_MS),
      })),
      farewells: state.farewells.map(({ id, booked, atMs }) => ({
        id,
        booked,
        progress: part(atMs, FAREWELL_MS),
      })),
      finished: [...state.finished],
      holding: state.services.filter(({ busy }) => busy && busy.work.heldMs !== null).length,
      half: [...state.trips.values()].filter(isHalf).length,
      waitMs: longestWait(state, nowMs),
      outage: state.outage && { ...state.outage },
      booked: state.booked,
      calledOff: state.calledOff,
    };
  },
});

/** The running desk with friendly names for what the learner can do. */
export interface TripBooking {
  readonly sim: Simulation<TripInput, TripSnapshot>;
  tick(): void;
  snapshot(): TripSnapshot;
  setPlan(plan: TripPlan): void;
  setCarStep(step: CarStep): void;
  setTripsPerSecond(perSecond: number): void;
  setNoCarShare(share: number): void;
  /** Crashes the desk at the next worst moment. Ignored unless it is up. */
  crash(): void;
  restart(): void;
}

/** The engine model, for replays and tests. */
export const createTripModel = (config: Partial<TripConfig> = {}) =>
  model({ ...DEFAULT_TRIP_CONFIG, ...config });

/** Creates a travel desk with its three services. */
export function createTripBooking(config: Partial<TripConfig> = {}): TripBooking {
  const sim = createSimulation(createTripModel(config), config.seed ?? DEFAULT_TRIP_CONFIG.seed);
  return {
    sim,
    tick: () => sim.step(),
    snapshot: () => sim.snapshot(),
    setPlan: (plan) => sim.send({ type: 'plan', plan }),
    setCarStep: (step) => sim.send({ type: 'car-step', step }),
    setTripsPerSecond: (perSecond) => sim.send({ type: 'trips', perSecond }),
    setNoCarShare: (share) => sim.send({ type: 'no-car', share }),
    crash: () => sim.send({ type: 'crash' }),
    restart: () => sim.send({ type: 'restart' }),
  };
}
