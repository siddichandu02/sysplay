/**
 * CAP, played with one theatre and two ticket offices. Both offices keep their
 * own copy of the same seat plan and are joined by a single line.
 *
 * - Customers ask for one particular seat. The office holds it and asks the
 *   other one. Only when the other one agrees is the ticket sold, and the sale
 *   is then copied over.
 * - While the line is cut, no answer comes. The office can't tell that apart
 *   from a slow answer, so it waits as long as its patience lasts. Then it has
 *   to decide alone: refuse (the plans stay true, customers go home), sell (nobody
 *   goes home, but the other one may have sold the same seat), or sell only
 *   from its own half of the seats, as agreed beforehand.
 * - When the line is back, the plans are compared seat by seat. A seat sold
 *   twice goes to whoever bought it first, and the other one gets an apology.
 *
 * So the choice only exists during a cut. With a working line every customer
 * gets an answer and both plans agree, whatever the rule for cuts says.
 */
import { createSimulation, type SimContext, type SimModel, type Simulation } from '../engine';
import type { EventId } from '../eventQueue';

/** Length of one simulation tick in milliseconds (20 ticks per second). */
export const TICKET_TICK_MS = 50;
/** How long a message between the offices is on its way. */
export const TICKET_MESSAGE_MS = 450;
/** How long a sale takes to show up on the other plan. */
export const COPY_MS = 600;
/** Time between two seats while the plans are compared after a cut. */
export const COMPARE_MS = 260;
/** How long both offices look at the result before they open again, so learners can too. */
export const AGREED_MS = 2200;
/** Customers walk up, then to their seat or back home. */
export const ARRIVE_MS = 500;
export const LEAVE_MS = 700;

/** Seats per ring, from the stage outward. Even, so every ring splits into equal halves. */
export const SEAT_RINGS = [4, 8, 12, 14, 18] as const;
/** Seats in the whole hall. */
export const SEAT_COUNT = SEAT_RINGS.reduce((sum, seats) => sum + seats, 0);
/** Customers pick among this many of the best free seats in their part of the theatre. */
const WISHES = 4;
/** With fewer free seats than this in either part, the next show goes on sale. */
const NEXT_SHOW_FREE = 13;
/** Seats sold before the simulation starts, so there is something to see. */
const FIRST_SALES = 14;

/** Fewest and most customers per second at each office. */
export const CUSTOMER_RANGE = [0.3, 1.5] as const;
/** Shortest and longest wait for an answer. Even the shortest outlasts a working line. */
export const PATIENCE_RANGE = [1500, 8000] as const;

/** The two offices by index: 0 is West, 1 is East. */
export type Office = 0 | 1;
/** What an office does when no answer comes. */
export type CutRule = 'refuse' | 'sell' | 'share';
/** `merging` is the time after a cut in which the plans are compared. */
export type LinePhase = 'whole' | 'cut' | 'merging';
/** Where a customer is: walking up, in line, at a seat or on the way home. */
export type CustomerStage = 'arrive' | 'wait' | 'seat' | 'leave';

/** One customer at an office. */
export interface CustomerView {
  readonly id: number;
  readonly office: Office;
  readonly seat: number;
  readonly stage: CustomerStage;
  /** 0 to 1 through the stage; stays 0 while waiting. */
  readonly progress: number;
}

/** A question or a yes on the line between the offices. */
export interface TicketMessageView {
  readonly id: number;
  readonly kind: 'ask' | 'yes';
  readonly from: Office;
  readonly progress: number;
  /** It runs into the cut. */
  readonly lost: boolean;
}

/** A sale on its way to the other plan. */
export interface SeatCopyView {
  readonly id: number;
  readonly seat: number;
  readonly from: Office;
  /** Who sold it. */
  readonly seller: Office;
  readonly progress: number;
  readonly lost: boolean;
}

/** One office and its plan. */
export interface OfficeView {
  /** Who sold each seat, or null while it is free, by seat number. */
  readonly sold: readonly (Office | null)[];
  /** Customers waiting at the counter. */
  readonly waiting: number;
  /** What is left of the patience with the longest waiting one, 1 to 0. Null unless cut. */
  readonly patience: number | null;
}

/** What one cut did to the customers. */
export interface CutRecord {
  /** Customers who needed an answer while the line was cut. */
  readonly asked: number;
  /** Tickets an office sold without asking. */
  readonly soldAlone: number;
  readonly refused: number;
  /** Seats both offices sold. */
  readonly twice: number;
  readonly lengthMs: number;
}

/** Everything the renderer and the lesson need for one frame. */
export interface TicketSnapshot {
  readonly timeMs: number;
  readonly phase: LinePhase;
  readonly rule: CutRule;
  readonly offices: readonly [OfficeView, OfficeView];
  readonly customers: readonly CustomerView[];
  readonly messages: readonly TicketMessageView[];
  readonly copies: readonly SeatCopyView[];
  /** Seats the two plans disagree about. */
  readonly differing: number;
  /** The current cut, or the latest one. Null before the first. */
  readonly record: CutRecord | null;
  /** Totals since the start. */
  readonly sold: number;
  readonly refused: number;
  readonly twice: number;
  /** Counts up whenever the next show goes on sale and the plans empty. */
  readonly show: number;
}

/** Tunable numbers. Every field has a default chosen to teach well. */
export interface TicketConfig {
  seed: number;
  customersPerSecond: number;
  patienceMs: number;
  rule: CutRule;
}

/** Defaults. The rule is the strict one, so selling alone is the learner's decision. */
export const DEFAULT_TICKET_CONFIG: TicketConfig = {
  seed: 7,
  customersPerSecond: 0.7,
  patienceMs: 2000,
  rule: 'refuse',
};

interface Sale {
  customer: number;
  seller: Office;
  atMs: number;
}

interface Customer {
  id: number;
  office: Office;
  seat: number;
  stage: CustomerStage;
  stageMs: number;
  /** Set while the office waits for an answer about it. */
  asked: { atMs: number; timeout: EventId } | null;
}

interface Message {
  id: number;
  kind: 'ask' | 'yes';
  from: Office;
  customer: number;
  seat: number;
  sentMs: number;
  lost: boolean;
}

interface SeatCopy {
  id: number;
  seat: number;
  from: Office;
  sale: Sale;
  startMs: number;
  lost: boolean;
}

interface OfficeState {
  sold: (Sale | null)[];
  /** Seats the other office was told yes about, by customer. Not for sale here. */
  promised: Map<number, number>;
}

type Writable<T> = { -readonly [K in keyof T]: T[K] };

interface TicketState {
  config: TicketConfig;
  phase: LinePhase;
  cutMs: number;
  offices: [OfficeState, OfficeState];
  customers: Customer[];
  messages: Message[];
  copies: SeatCopy[];
  /** Seats still to be compared after a cut. */
  toCompare: number[];
  nextId: number;
  record: Writable<CutRecord> | null;
  sold: number;
  refused: number;
  twice: number;
  show: number;
}

type TicketEvent =
  | { type: 'arrival'; office: Office; atMs: number }
  | { type: 'at-counter'; customer: number; atMs: number }
  | { type: 'gone'; customer: number }
  | { type: 'deliver'; message: number; atMs: number }
  | { type: 'timeout'; customer: number; atMs: number }
  | { type: 'copied'; copy: number; atMs: number }
  | { type: 'compare'; atMs: number }
  | { type: 'reopen'; atMs: number };

/** What the learner can do. */
export type TicketInput =
  | { type: 'customers'; perSecond: number }
  | { type: 'patience'; ms: number }
  | { type: 'rule'; rule: CutRule }
  | { type: 'cut' }
  | { type: 'reconnect' };

type Ctx = SimContext<TicketEvent>;

const OFFICES: readonly Office[] = [0, 1];
const other = (office: Office): Office => (office === 0 ? 1 : 0);
const clampTo = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

/** Which office may sell each seat alone under the `share` rule. */
const SHARES: readonly Office[] = SEAT_RINGS.flatMap((seats) =>
  Array.from({ length: seats }, (_, at): Office => (at < seats / 2 ? 0 : 1)),
);

/** The office whose share a seat is in: West has the upper half, East the lower one. */
export const shareOf = (seat: number): Office => SHARES[seat] as Office;

/** Whether an office could sell a seat, as far as it knows. */
function isFree({ sold, promised }: OfficeState, seat: number): boolean {
  return sold[seat] === null && ![...promised.values()].includes(seat);
}

/**
 * The seat a new customer asks for: one of the best still free on this office's
 * plan. While the line works, seats the other office is busy with are left out
 * too. Real offices would settle such a tie with one more message; here it
 * would only distract from the cut.
 */
function wishFor(state: TicketState, office: Office, ctx: Ctx): number | null {
  const taken = new Set(
    state.customers
      .filter(
        ({ office: at, stage }) =>
          (stage === 'arrive' || stage === 'wait') && (at === office || state.phase === 'whole'),
      )
      .map(({ seat }) => seat),
  );
  const plans = state.phase === 'whole' ? state.offices : [state.offices[office]];
  const free = SHARES.map((_, seat) => seat).filter(
    (seat) => !taken.has(seat) && plans.every((plan) => isFree(plan, seat)),
  );
  const upper = free.filter((seat) => shareOf(seat) === 0);
  const lower = free.filter((seat) => shareOf(seat) === 1);
  // Half of them like the upper part of the theatre better, the rest the lower one.
  const [liked, rest] = ctx.rng.next() < 0.5 ? [upper, lower] : [lower, upper];
  const choice = liked.length > 0 ? liked : rest;
  return choice[Math.floor(ctx.rng.next() * Math.min(WISHES, choice.length))] ?? null;
}

const soldOutSoon = ({ offices }: TicketState) =>
  OFFICES.some(
    (part) =>
      SHARES.filter((share, seat) => share === part && offices[0].sold[seat] === null).length <
      NEXT_SHOW_FREE,
  );

/** Empties both plans for the next show. */
function nextShow(state: TicketState): void {
  for (const plan of state.offices) plan.sold.fill(null);
  state.show += 1;
}

function scheduleArrival(state: TicketState, office: Office, fromMs: number, ctx: Ctx): void {
  // Steadier than real crowds, so the length of a cut decides how many it hits.
  const gapMs = (1000 / state.config.customersPerSecond) * (0.5 + ctx.rng.next());
  const atMs = fromMs + gapMs;
  ctx.scheduleAt(atMs, { type: 'arrival', office, atMs });
}

function arrive(state: TicketState, office: Office, atMs: number, ctx: Ctx): void {
  scheduleArrival(state, office, atMs, ctx);
  if (state.phase === 'whole' && soldOutSoon(state)) {
    // Let everything in progress finish first, so both plans empty at once.
    const busy =
      state.copies.length > 0 ||
      state.customers.some(({ stage }) => stage === 'arrive' || stage === 'wait');
    if (busy) return;
    nextShow(state);
  }
  const seat = wishFor(state, office, ctx);
  if (seat === null) return;
  const id = state.nextId++;
  state.customers.push({ id, office, seat, stage: 'arrive', stageMs: atMs, asked: null });
  ctx.scheduleAt(atMs + ARRIVE_MS, { type: 'at-counter', customer: id, atMs: atMs + ARRIVE_MS });
}

function send(
  state: TicketState,
  kind: Message['kind'],
  from: Office,
  { id: customer, seat }: Pick<Customer, 'id' | 'seat'>,
  atMs: number,
  ctx: Ctx,
): void {
  const id = state.nextId++;
  const lost = state.phase === 'cut';
  state.messages.push({ id, kind, from, customer, seat, sentMs: atMs, lost });
  const arrivesMs = atMs + TICKET_MESSAGE_MS;
  ctx.scheduleAt(arrivesMs, { type: 'deliver', message: id, atMs: arrivesMs });
}

/** Asks the other office about a customer's seat and starts to wait. */
function ask(state: TicketState, customer: Customer, atMs: number, ctx: Ctx): void {
  const endMs = atMs + state.config.patienceMs;
  const timeout = ctx.scheduleAt(endMs, { type: 'timeout', customer: customer.id, atMs: endMs });
  customer.asked = { atMs, timeout };
  if (state.phase === 'cut' && state.record) state.record.asked += 1;
  send(state, 'ask', customer.office, customer, atMs, ctx);
}

/** Sends a customer to the seat or home. */
function dismiss(customer: Customer, stage: 'seat' | 'leave', atMs: number, ctx: Ctx): void {
  if (customer.asked) ctx.cancel(customer.asked.timeout);
  customer.asked = null;
  customer.stage = stage;
  customer.stageMs = atMs;
  ctx.scheduleAt(atMs + LEAVE_MS, { type: 'gone', customer: customer.id });
}

function copyOver(
  state: TicketState,
  seat: number,
  from: Office,
  sale: Sale,
  atMs: number,
  ctx: Ctx,
): void {
  const id = state.nextId++;
  state.copies.push({ id, seat, from, sale, startMs: atMs, lost: state.phase === 'cut' });
  ctx.scheduleAt(atMs + COPY_MS, { type: 'copied', copy: id, atMs: atMs + COPY_MS });
}

function sell(state: TicketState, customer: Customer, atMs: number, ctx: Ctx): void {
  const { office, seat } = customer;
  const sale: Sale = { customer: customer.id, seller: office, atMs };
  state.offices[office].sold[seat] = sale;
  state.sold += 1;
  dismiss(customer, 'seat', atMs, ctx);
  if (state.phase === 'whole') copyOver(state, seat, office, sale, atMs, ctx);
}

/** Patience is over, and the office has to decide without the other one. */
function decideAlone(state: TicketState, customer: Customer, atMs: number, ctx: Ctx): void {
  const { rule } = state.config;
  const { office, seat } = customer;
  const { record } = state;
  if (!record) return;
  if (rule === 'sell' || (rule === 'share' && shareOf(seat) === office)) {
    const there = state.offices[other(office)].sold[seat];
    record.soldAlone += 1;
    if (there) {
      record.twice += 1;
      state.twice += 1;
    }
    sell(state, customer, atMs, ctx);
    return;
  }
  record.refused += 1;
  state.refused += 1;
  dismiss(customer, 'leave', atMs, ctx);
}

function deliver(state: TicketState, message: Message, atMs: number, ctx: Ctx): void {
  if (message.lost) return;
  const { kind, from, customer: id, seat } = message;
  if (kind === 'ask') {
    // Nobody else can want it while the line works (see `wishFor`), so it's always a yes.
    state.offices[other(from)].promised.set(id, seat);
    send(state, 'yes', other(from), { id, seat }, atMs, ctx);
    return;
  }
  const customer = state.customers.find((one) => one.id === id);
  if (customer?.asked) sell(state, customer, atMs, ctx);
}

function cutLine(state: TicketState, nowMs: number): void {
  state.phase = 'cut';
  state.cutMs = nowMs;
  const asked = state.customers.filter((customer) => customer.asked).length;
  state.record = { asked, soldAlone: 0, refused: 0, twice: 0, lengthMs: 0 };
  for (const message of state.messages) message.lost = true;
  for (const copy of state.copies) copy.lost = true;
}

const differs = ({ offices }: TicketState, seat: number) =>
  offices[0].sold[seat]?.customer !== offices[1].sold[seat]?.customer;

const firstSaleMs = ({ offices }: TicketState, seat: number) =>
  Math.min(...offices.map(({ sold }) => sold[seat]?.atMs ?? Infinity));

function reconnect(state: TicketState, nowMs: number, ctx: Ctx): void {
  state.phase = 'merging';
  // Old questions are void. Whoever still waits is asked about again after the merge.
  for (const customer of state.customers) {
    if (customer.asked) ctx.cancel(customer.asked.timeout);
    customer.asked = null;
  }
  for (const plan of state.offices) plan.promised.clear();
  state.toCompare = SHARES.map((_, seat) => seat)
    .filter((seat) => differs(state, seat))
    .sort((a, b) => firstSaleMs(state, a) - firstSaleMs(state, b));
  if (state.toCompare.length === 0) finishMerge(state, nowMs, ctx);
  else compareNext(state, nowMs, ctx);
}

/** Compares one seat after the other. The offices open again a moment after the last one. */
function compareNext(state: TicketState, atMs: number, ctx: Ctx): void {
  const seat = state.toCompare.shift();
  if (seat === undefined) {
    if (state.copies.some(({ lost }) => !lost)) return;
    const reopenMs = atMs + AGREED_MS;
    ctx.scheduleAt(reopenMs, { type: 'reopen', atMs: reopenMs });
    return;
  }
  const [west, east] = state.offices.map(({ sold }) => sold[seat] ?? null);
  // First come, first served. Only the model can be sure who was first: real
  // clocks are never quite in step.
  const from: Office = !east || (west && west.atMs <= east.atMs) ? 0 : 1;
  copyOver(state, seat, from, state.offices[from].sold[seat] as Sale, atMs, ctx);
  ctx.scheduleAt(atMs + COMPARE_MS, { type: 'compare', atMs: atMs + COMPARE_MS });
}

function finishMerge(state: TicketState, atMs: number, ctx: Ctx): void {
  state.phase = 'whole';
  const waiting = state.customers.filter(({ stage }) => stage === 'wait');
  const walking = state.customers.filter(({ stage }) => stage === 'arrive');
  if (soldOutSoon(state)) nextShow(state);
  // Their seat may be gone by now, or wanted by someone at the other office.
  const claimed = new Set<number>();
  for (const customer of [...waiting, ...walking]) {
    const gone = state.offices[0].sold[customer.seat] !== null || claimed.has(customer.seat);
    if (gone) customer.seat = wishFor(state, customer.office, ctx) ?? customer.seat;
    claimed.add(customer.seat);
  }
  for (const customer of waiting) ask(state, customer, atMs, ctx);
}

const model = (
  config: TicketConfig,
): SimModel<TicketState, TicketEvent, TicketInput, TicketSnapshot> => ({
  tickMs: TICKET_TICK_MS,

  init(ctx) {
    const plan = (): OfficeState => ({
      sold: Array.from({ length: SEAT_COUNT }, () => null),
      promised: new Map(),
    });
    const state: TicketState = {
      config: { ...config },
      phase: 'whole',
      cutMs: 0,
      offices: [plan(), plan()],
      customers: [],
      messages: [],
      copies: [],
      toCompare: [],
      nextId: 0,
      record: null,
      sold: 0,
      refused: 0,
      twice: 0,
      show: 1,
    };
    for (let i = 0; i < FIRST_SALES; i += 1) {
      const seller: Office = i % 2 === 0 ? 0 : 1;
      const seat = wishFor(state, seller, ctx) as number;
      const sale: Sale = { customer: state.nextId++, seller, atMs: 0 };
      for (const { sold } of state.offices) sold[seat] = sale;
    }
    for (const office of OFFICES) scheduleArrival(state, office, 0, ctx);
    return state;
  },

  onEvent(state, event, ctx) {
    switch (event.type) {
      case 'arrival':
        arrive(state, event.office, event.atMs, ctx);
        return;
      case 'at-counter': {
        const customer = state.customers.find(({ id }) => id === event.customer);
        if (!customer) return;
        customer.stage = 'wait';
        customer.stageMs = event.atMs;
        if (state.phase !== 'merging') ask(state, customer, event.atMs, ctx);
        return;
      }
      case 'gone':
        state.customers = state.customers.filter(({ id }) => id !== event.customer);
        return;
      case 'deliver': {
        const at = state.messages.findIndex(({ id }) => id === event.message);
        const [message] = state.messages.splice(at, 1);
        if (message) deliver(state, message, event.atMs, ctx);
        return;
      }
      case 'timeout': {
        const customer = state.customers.find(({ id }) => id === event.customer);
        if (customer?.asked) decideAlone(state, customer, event.atMs, ctx);
        return;
      }
      case 'copied': {
        const at = state.copies.findIndex(({ id }) => id === event.copy);
        const [copy] = state.copies.splice(at, 1);
        if (!copy || copy.lost) return;
        const plan = state.offices[other(copy.from)];
        plan.sold[copy.seat] = copy.sale;
        plan.promised.delete(copy.sale.customer);
        if (state.phase === 'merging' && state.toCompare.length === 0) {
          compareNext(state, event.atMs, ctx);
        }
        return;
      }
      case 'compare':
        // After the last seat, its copy has to arrive first (see `copied`).
        if (state.toCompare.length > 0) compareNext(state, event.atMs, ctx);
        return;
      case 'reopen':
        finishMerge(state, event.atMs, ctx);
        return;
    }
  },

  onTick(state, ctx) {
    if (state.phase === 'cut' && state.record) state.record.lengthMs = ctx.nowMs - state.cutMs;
  },

  onInput(state, input, ctx) {
    const { config } = state;
    switch (input.type) {
      case 'customers':
        config.customersPerSecond = clampTo(input.perSecond, ...CUSTOMER_RANGE);
        return;
      case 'patience':
        // Counts from the next question on. Who is waiting already keeps the old deadline.
        config.patienceMs = clampTo(input.ms, ...PATIENCE_RANGE);
        return;
      case 'rule':
        config.rule = input.rule;
        return;
      case 'cut':
        if (state.phase === 'whole') cutLine(state, ctx.nowMs);
        return;
      case 'reconnect':
        if (state.phase === 'cut') reconnect(state, ctx.nowMs, ctx);
        return;
    }
  },

  snapshot(state, ctx) {
    const { nowMs } = ctx;
    const part = (sinceMs: number, lengthMs: number) => clampTo((nowMs - sinceMs) / lengthMs, 0, 1);
    const view = (office: Office): OfficeView => {
      const waiting = state.customers.filter(
        (customer) => customer.office === office && customer.stage === 'wait',
      );
      const askedMs = Math.min(...waiting.map(({ asked }) => asked?.atMs ?? Infinity));
      const isCut = state.phase === 'cut' && askedMs < Infinity;
      return {
        sold: state.offices[office].sold.map((sale) => sale?.seller ?? null),
        waiting: waiting.length,
        patience: isCut ? 1 - part(askedMs, state.config.patienceMs) : null,
      };
    };
    return {
      timeMs: nowMs,
      phase: state.phase,
      rule: state.config.rule,
      offices: [view(0), view(1)],
      customers: state.customers.map(({ id, office, seat, stage, stageMs }) => ({
        id,
        office,
        seat,
        stage,
        progress: stage === 'wait' ? 0 : part(stageMs, stage === 'arrive' ? ARRIVE_MS : LEAVE_MS),
      })),
      messages: state.messages.map(({ id, kind, from, sentMs, lost }) => ({
        id,
        kind,
        from,
        progress: part(sentMs, TICKET_MESSAGE_MS),
        lost,
      })),
      copies: state.copies.map(({ id, seat, from, sale, startMs, lost }) => ({
        id,
        seat,
        from,
        seller: sale.seller,
        progress: part(startMs, COPY_MS),
        lost,
      })),
      differing: SHARES.filter((_, seat) => differs(state, seat)).length,
      record: state.record && { ...state.record },
      sold: state.sold,
      refused: state.refused,
      twice: state.twice,
      show: state.show,
    };
  },
});

/** The two running offices with friendly names for what the learner can do. */
export interface TicketOffices {
  readonly sim: Simulation<TicketInput, TicketSnapshot>;
  tick(): void;
  snapshot(): TicketSnapshot;
  setCustomersPerSecond(perSecond: number): void;
  setPatience(ms: number): void;
  setRule(rule: CutRule): void;
  /** Cuts the line. Ignored unless it is whole and the plans agree. */
  cut(): void;
  reconnect(): void;
}

/** The engine model, for replays and tests. */
export const createTicketModel = (config: Partial<TicketConfig> = {}) =>
  model({ ...DEFAULT_TICKET_CONFIG, ...config });

/** Creates two connected offices with a few tickets sold. */
export function createTicketOffices(config: Partial<TicketConfig> = {}): TicketOffices {
  const sim = createSimulation(
    createTicketModel(config),
    config.seed ?? DEFAULT_TICKET_CONFIG.seed,
  );
  return {
    sim,
    tick: () => sim.step(),
    snapshot: () => sim.snapshot(),
    setCustomersPerSecond: (perSecond) => sim.send({ type: 'customers', perSecond }),
    setPatience: (ms) => sim.send({ type: 'patience', ms }),
    setRule: (rule) => sim.send({ type: 'rule', rule }),
    cut: () => sim.send({ type: 'cut' }),
    reconnect: () => sim.send({ type: 'reconnect' }),
  };
}
