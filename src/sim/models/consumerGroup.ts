/**
 * A Kafka consumer group under stress: consumers come, go, crash and freeze,
 * and the group has to carry on without charging anybody twice.
 *
 * - Every message is a payment. Handling it has two moments: the card is
 *   charged, and a little later the consumer is done and may save its place.
 * - A partition has a position (what its consumer reads next) and a saved
 *   bookmark. A consumer that takes over knows only the bookmark. With the
 *   bookmark behind the position, a crash repeats what lies between them.
 *   With the bookmark ahead, a crash skips it.
 * - A consumer that goes silent is only missed after a timeout. Then, as
 *   after every other change of the team, partitions are handed out again,
 *   and the ones being handed over are not read for a moment.
 * - Every charge is on a list. With `checkFirst`, a consumer looks there
 *   before it charges, so a repeat does no harm.
 *
 * Crashes wait for the worst moment on purpose: between the charge and the
 * save, or between the save and the charge. Real ones only hit it sometimes,
 * which is exactly why the bug is so easy to miss.
 */
import { createSimulation, type SimContext, type SimModel, type Simulation } from '../engine';
import type { EventId } from '../eventQueue';
import { assign } from './kafkaTopic';

/** Length of one simulation tick in milliseconds (20 ticks per second). */
export const GROUP_TICK_MS = 50;
/** Partitions of the topic the group reads. */
export const GROUP_PARTITIONS = 6;
/** Places for consumers, running or not. */
export const CONSUMER_SLOTS = 4;
/** Top of the traffic slider, in messages per second. */
export const MAX_GROUP_TRAFFIC = 12;
/** Most messages a consumer may handle before it saves its offset. */
export const MAX_SAVE_EVERY = 8;
/** Shortest and longest silence the group can be told to put up with. */
export const TIMEOUT_RANGE_MS = [1000, 10_000] as const;
/** How long a partition is not read while it is handed over. */
export const HANDOVER_MS = 1500;
/** How long a frozen consumer stands still. */
export const FREEZE_MS = 3000;
/** Messages a snapshot holds on each side of a partition's position. */
export const VIEW_BEHIND = 13;
export const VIEW_AHEAD = 9;

/** Messages per partition that are already handled when a run starts. */
const HISTORY = 10;
/** Share of the handling time after which the card is charged. */
const CHARGE_AT = 0.65;
/** Time it takes to see that a payment is on the list already. */
const RECOGNISE_MS = 80;
/** A crash waits this long for the worst moment of the consumer it picked, then takes any. */
const PICKY_MS = 1000;
/** Without any message to handle there is no worst moment, so after this it just happens. */
const STRIKE_WITHIN_MS = 4000;
/** Shortest and longest gap between two messages, as a multiple of the usual one. */
const GAP_SPREAD = [0.5, 1.5] as const;

/** When a consumer saves its place: once payments are charged, or before it starts on them. */
export type SaveWhen = 'after' | 'before';
/** Who stops during a handover: the whole group, or only partitions that change hands. */
export type HandoverStyle = 'all' | 'moved';
/** `leaving` finishes what it has in hand; `down` has crashed; `off` is a free place. */
export type ConsumerState = 'off' | 'up' | 'leaving' | 'frozen' | 'down';

/** One payment in a partition. */
export interface PaymentView {
  readonly offset: number;
  /** Times the card was charged. Should be exactly one in the end. */
  readonly charges: number;
  /** Skipped for good: nobody will read it again. */
  readonly missed: boolean;
}

/** One partition around the place it is being read. */
export interface GroupPartitionView {
  readonly id: number;
  readonly length: number;
  /** Offset that is being handled, or is next. */
  readonly position: number;
  /** The bookmark: where the next consumer would start. */
  readonly saved: number;
  readonly owner: number | null;
  /** Being handed over, so nobody reads it. */
  readonly paused: boolean;
  readonly messages: readonly PaymentView[];
}

/** One place for a consumer. */
export interface GroupConsumerView {
  readonly id: number;
  readonly state: ConsumerState;
  /** False once the group has given up on it. */
  readonly member: boolean;
  readonly partitions: readonly number[];
  readonly work: {
    readonly partition: number;
    readonly offset: number;
    /** 0 to 1. */
    readonly progress: number;
    readonly charged: boolean;
  } | null;
  /** How much of the timeout its silence has used up, 0 to 1. */
  readonly silence: number;
}

/** What the group as a whole is doing. */
export type GroupPhase = 'working' | 'silent' | 'handover';

/** Everything the renderer and the lesson need for one frame. */
export interface GroupSnapshot {
  readonly timeMs: number;
  readonly saveWhen: SaveWhen;
  readonly saveEvery: number;
  readonly checkFirst: boolean;
  readonly handoverStyle: HandoverStyle;
  readonly timeoutMs: number;
  readonly messagesPerSecond: number;
  readonly partitions: readonly GroupPartitionView[];
  readonly consumers: readonly GroupConsumerView[];
  readonly phase: GroupPhase;
  /** How far the handover is, 0 to 1. */
  readonly handover: number;
  /** Nothing is going wrong right now, so the learner can cause the next thing. */
  readonly calm: boolean;
  readonly running: number;
  /** Messages nobody has handled yet. */
  readonly waiting: number;
  readonly chargedTwice: number;
  readonly missed: number;
  /** Repeats that were found on the list and not charged again. */
  readonly recognised: number;
  /** Consumers lost in a row without a payment charged twice or missed. */
  readonly survived: number;
  /** Planned changes of the team in a row that stopped few partitions. */
  readonly smoothChanges: number;
  /** Partitions the last planned change stopped, or null before the first. */
  readonly lastStopped: number | null;
  /** With the current timeout: whether a frozen consumer kept its place. */
  readonly freezeKept: boolean | null;
  /** With the current timeout: how long a crash left partitions unread. */
  readonly crashStalledMs: number | null;
}

/** A planned change counts as smooth when it stops at most this many partitions. */
export const SMOOTH_STOPPED = 2;

/** Tunable numbers. Every field has a default chosen to teach well. */
export interface GroupConfig {
  seed: number;
  consumers: number;
  messagesPerSecond: number;
  saveWhen: SaveWhen;
  /** Messages per partition between two saves. */
  saveEvery: number;
  checkFirst: boolean;
  handoverStyle: HandoverStyle;
  timeoutMs: number;
  /** Shortest and longest time for one payment. Must stay well under {@link HANDOVER_MS}. */
  handleMs: readonly [number, number];
}

/** Defaults. Three consumers keep up easily, two just about, one doesn't. */
export const DEFAULT_GROUP_CONFIG: GroupConfig = {
  seed: 7,
  consumers: 3,
  messagesPerSecond: 6,
  saveWhen: 'after',
  saveEvery: 4,
  checkFirst: false,
  handoverStyle: 'all',
  timeoutMs: 2000,
  handleMs: [200, 300],
};

interface Payment {
  charges: number;
  missed: boolean;
}

interface Partition {
  log: Payment[];
  position: number;
  saved: number;
  owner: number | null;
  /** Its consumer was given up on, so only the bookmark counts. */
  lost: boolean;
}

interface Work {
  partition: number;
  offset: number;
  startMs: number;
  doneMs: number;
  charged: boolean;
  events: EventId[];
}

interface Consumer {
  id: number;
  state: ConsumerState;
  member: boolean;
  /** Counts up with every message, so its partitions take turns. */
  turn: number;
  work: Work | null;
  silentSinceMs: number | null;
}

/** A crash or freeze: first waiting for its moment, then until it is over. */
interface Trouble {
  kind: 'crash' | 'freeze';
  consumer: number;
  askedMs: number;
  struckMs: number | null;
  timeoutMs: number;
  /** The event that ends the wait: the strike itself, then the timeout. */
  event: EventId;
}

interface Handover {
  startMs: number;
  event: EventId;
  paused: Set<number>;
  /** The learner started or stopped a consumer, as opposed to a crash. */
  planned: boolean;
}

/** Partitions being read again after a loss, until they are back where they were. */
interface Recovery {
  targets: Map<number, number>;
  harmed: boolean;
}

interface GroupState {
  config: GroupConfig;
  partitions: Partition[];
  consumers: Consumer[];
  arrival: EventId | null;
  trouble: Trouble | null;
  handover: Handover | null;
  recovery: Recovery | null;
  chargedTwice: number;
  missed: number;
  recognised: number;
  survived: number;
  smoothChanges: number;
  lastStopped: number | null;
  freezeKept: boolean | null;
  crashStalledMs: number | null;
}

type GroupEvent =
  | { type: 'arrive'; atMs: number }
  | { type: 'charge'; consumer: number; atMs: number }
  | { type: 'done'; consumer: number; atMs: number }
  | { type: 'strike' }
  | { type: 'give-up'; consumer: number }
  | { type: 'wake'; consumer: number }
  | { type: 'handed-over' };

/** What the learner can do. */
export type GroupInput =
  | { type: 'traffic'; perSecond: number }
  | { type: 'save-when'; when: SaveWhen }
  | { type: 'save-every'; messages: number }
  | { type: 'check-first'; on: boolean }
  | { type: 'handover-style'; style: HandoverStyle }
  | { type: 'timeout'; ms: number }
  | { type: 'start' }
  | { type: 'stop' }
  | { type: 'crash' }
  | { type: 'freeze' };

type Ctx = SimContext<GroupEvent>;

const clampTo = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);
const between = (ctx: Ctx, [min, max]: readonly [number, number]) =>
  min + ctx.rng.next() * (max - min);

/**
 * Shares partitions out evenly while moving as few as possible: everybody
 * keeps what they have up to their share, and only the rest changes hands.
 *
 * @param owners Current owner per partition; null for one that needs an owner.
 * @param members Ids of the consumers to share them over.
 * @returns The new owner per partition, or null everywhere without members.
 */
export function keepAssignment(
  owners: readonly (number | null)[],
  members: readonly number[],
): (number | null)[] {
  if (members.length === 0) return owners.map(() => null);
  const held = (id: number) => owners.filter((owner) => owner === id).length;
  // Whoever has the most gets the bigger shares, or a partition would move for nothing.
  const byHeld = [...members].sort((a, b) => held(b) - held(a) || a - b);
  const sizes = assign(owners.length, members.length).map((share) => share.length);
  const room = new Map(byHeld.map((id, at) => [id, sizes[at] as number]));
  const take = (id: number | null | undefined) => {
    const left = id === null || id === undefined ? 0 : (room.get(id) ?? 0);
    if (left > 0) room.set(id as number, left - 1);
    return left > 0;
  };
  const kept = owners.map((owner) => (take(owner) ? owner : null));
  return kept.map((owner) => {
    if (owner !== null) return owner;
    const next = members.find((id) => (room.get(id) ?? 0) > 0);
    take(next);
    return next ?? null;
  });
}

function scheduleArrival(state: GroupState, fromMs: number, ctx: Ctx): void {
  const atMs = fromMs + (1000 / state.config.messagesPerSecond) * between(ctx, GAP_SPREAD);
  state.arrival = Number.isFinite(atMs) ? ctx.scheduleAt(atMs, { type: 'arrive', atMs }) : null;
}

const isPaused = ({ handover }: GroupState, partition: number) =>
  handover?.paused.has(partition) ?? false;

const consumerOf = ({ consumers }: GroupState, id: number) => consumers[id] as Consumer;

const runningIds = ({ consumers }: GroupState) =>
  consumers.filter(({ state }) => state === 'up').map(({ id }) => id);

const isCalm = ({ trouble, handover, recovery, consumers }: GroupState) =>
  !trouble &&
  !handover &&
  !recovery &&
  // One that was given up on is still about: frozen, or finishing what it had in hand.
  consumers.every(({ state, member }) => member || state === 'off' || state === 'down');

/** Gives every free consumer its next message, if there is one it may read. */
function startIdle(state: GroupState, atMs: number, ctx: Ctx): void {
  const { partitions, config } = state;
  for (const consumer of state.consumers) {
    if (consumer.state !== 'up' || !consumer.member || consumer.work) continue;
    const readable = partitions.flatMap(({ owner, lost, log, position }, id) =>
      owner === consumer.id && !lost && !isPaused(state, id) && position < log.length ? [id] : [],
    );
    if (readable.length === 0) continue;
    const id = readable[consumer.turn++ % readable.length] as number;
    const partition = partitions[id] as Partition;
    const { position, log } = partition;
    if (config.saveWhen === 'before' && position >= partition.saved) {
      partition.saved = Math.min(position + config.saveEvery, log.length);
    }
    const known = config.checkFirst && (log[position]?.charges ?? 0) > 0;
    const doneMs = atMs + (known ? RECOGNISE_MS : between(ctx, config.handleMs));
    consumer.work = {
      partition: id,
      offset: position,
      startMs: atMs,
      doneMs,
      charged: false,
      events: [],
    };
    scheduleWork(consumer, ctx);
    const { trouble } = state;
    // Saved but not charged, or not charged yet when somebody else takes over.
    const worst = trouble?.kind === 'freeze' || config.saveWhen === 'before';
    if (worst) strikeNow(state, consumer.id, ctx);
  }
}

function scheduleWork({ id, work }: Consumer, ctx: Ctx): void {
  if (!work) return;
  const { startMs, doneMs } = work;
  const chargeMs = startMs + (doneMs - startMs) * CHARGE_AT;
  work.events = [ctx.scheduleAt(doneMs, { type: 'done', consumer: id, atMs: doneMs })];
  if (work.charged) return;
  work.events.push(ctx.scheduleAt(chargeMs, { type: 'charge', consumer: id, atMs: chargeMs }));
}

/** Somebody was charged twice, or never. */
function recordHarm(state: GroupState): void {
  state.survived = 0;
  if (state.recovery) state.recovery.harmed = true;
}

function charge(state: GroupState, id: number, ctx: Ctx): void {
  const { work } = consumerOf(state, id);
  const payment = work && state.partitions[work.partition]?.log[work.offset];
  if (!work || !payment) return;
  work.charged = true;
  if (state.config.checkFirst && payment.charges > 0) {
    state.recognised += 1;
  } else {
    payment.charges += 1;
    if (payment.charges === 2) state.chargedTwice += 1;
    if (payment.charges > 1) recordHarm(state);
    // A frozen consumer can still get to one that everybody else skipped.
    if (payment.missed) state.missed -= 1;
    payment.missed = false;
  }
  const crashing = state.trouble?.kind === 'crash';
  if (crashing && state.config.saveWhen === 'after') strikeNow(state, id, ctx);
}

function finish(state: GroupState, id: number, atMs: number, ctx: Ctx): void {
  const consumer = consumerOf(state, id);
  const { work } = consumer;
  if (!work) return;
  consumer.work = null;
  const partition = state.partitions[work.partition] as Partition;
  // Somebody the group gave up on may finish, but its save is refused.
  if (consumer.member && partition.owner === id && !partition.lost) {
    partition.position = work.offset + 1;
    const { saveWhen, saveEvery } = state.config;
    if (saveWhen === 'after' && partition.position - partition.saved >= saveEvery) {
      partition.saved = partition.position;
    }
    checkRecovery(state);
  }
  if (consumer.state === 'up' && !consumer.member) join(state, consumer, false, ctx);
  startIdle(state, atMs, ctx);
}

function checkRecovery(state: GroupState): void {
  const { recovery, partitions } = state;
  if (!recovery) return;
  for (const [id, target] of recovery.targets) {
    if ((partitions[id] as Partition).position < target) return;
  }
  if (!recovery.harmed) state.survived += 1;
  state.recovery = null;
}

/** Who reads what once the current members have shared it out. */
function plan(state: GroupState): (number | null)[] {
  const members = state.consumers
    .filter((consumer) => consumer.member && consumer.state !== 'leaving')
    .map(({ id }) => id);
  if (state.config.handoverStyle === 'moved') {
    const owners = state.partitions.map(({ owner, lost }) => (lost ? null : owner));
    return keepAssignment(owners, members);
  }
  const shares = assign(GROUP_PARTITIONS, Math.max(members.length, 1));
  return state.partitions.map(
    (_, id) => members[shares.findIndex((share) => share.includes(id))] ?? null,
  );
}

/** Stops the partitions concerned and hands them out after a moment. */
function startHandover(state: GroupState, planned: boolean, ctx: Ctx): void {
  // A change during a handover starts it over.
  if (state.handover) ctx.cancel(state.handover.event);
  const next = plan(state);
  const all = state.config.handoverStyle === 'all';
  const concerned = state.partitions.flatMap(({ owner, lost }, id) =>
    all || lost || owner !== next[id] ? [id] : [],
  );
  const event = ctx.schedule(HANDOVER_MS, { type: 'handed-over' });
  state.handover = { startMs: ctx.nowMs, event, paused: new Set(concerned), planned };
}

function finishHandover(state: GroupState, ctx: Ctx): void {
  const { handover, partitions, config } = state;
  if (!handover) return;
  const next = plan(state);
  const targets = new Map<number, number>();
  let skipped = 0;
  for (const id of handover.paused) {
    const partition = partitions[id] as Partition;
    if (partition.lost) {
      const { position, saved, log } = partition;
      targets.set(id, Math.min(position + 1, log.length));
      for (const payment of log.slice(position, saved)) {
        if (payment.charges > 0) continue;
        payment.missed = true;
        skipped += 1;
      }
      partition.position = saved;
    } else {
      // Whoever hands over in good order saves the exact place.
      partition.saved = partition.position;
    }
    partition.lost = false;
    partition.owner = next[id] ?? null;
  }
  for (const consumer of state.consumers) {
    if (consumer.state === 'leaving') Object.assign(consumer, { state: 'off', member: false });
  }
  state.handover = null;
  if (handover.planned) {
    state.lastStopped = handover.paused.size;
    state.smoothChanges = handover.paused.size <= SMOOTH_STOPPED ? state.smoothChanges + 1 : 0;
  }
  if (targets.size > 0) state.recovery = { targets, harmed: false };
  state.missed += skipped;
  if (skipped > 0) recordHarm(state);

  const { trouble } = state;
  if (trouble?.struckMs != null) {
    if (trouble.kind === 'crash' && trouble.timeoutMs === config.timeoutMs) {
      state.crashStalledMs = ctx.nowMs - trouble.struckMs;
    }
    state.trouble = null;
  }
  checkRecovery(state);
  startIdle(state, ctx.nowMs, ctx);
}

function join(state: GroupState, consumer: Consumer, planned: boolean, ctx: Ctx): void {
  consumer.state = 'up';
  consumer.member = true;
  consumer.silentSinceMs = null;
  startHandover(state, planned, ctx);
}

/** The running consumer with the most to lose: the one furthest from its bookmarks. */
function worstPlaced(state: GroupState): number | undefined {
  const gap = (id: number) =>
    state.partitions.reduce(
      (total, { owner, position, saved }) =>
        owner === id ? total + Math.abs(position - saved) : total,
      0,
    );
  return runningIds(state).sort((a, b) => gap(b) - gap(a) || a - b)[0];
}

/** Picks a consumer for a crash or freeze, which then waits for the worst moment. */
function causeTrouble(state: GroupState, kind: Trouble['kind'], ctx: Ctx): void {
  const consumer = worstPlaced(state);
  if (consumer === undefined) return;
  const event = ctx.schedule(STRIKE_WITHIN_MS, { type: 'strike' });
  const { timeoutMs } = state.config;
  state.trouble = { kind, consumer, askedMs: ctx.nowMs, struckMs: null, timeoutMs, event };
}

/** Lets a waiting crash or freeze happen to `id`, if it is the one or has waited long enough. */
function strikeNow(state: GroupState, id: number, ctx: Ctx): void {
  const { trouble } = state;
  if (!trouble || trouble.struckMs !== null) return;
  if (trouble.consumer !== id && ctx.nowMs - trouble.askedMs < PICKY_MS) return;
  trouble.consumer = id;
  const consumer = consumerOf(state, id);
  ctx.cancel(trouble.event);
  consumer.work?.events.forEach((event) => ctx.cancel(event));
  consumer.silentSinceMs = ctx.nowMs;
  trouble.struckMs = ctx.nowMs;
  trouble.timeoutMs = state.config.timeoutMs;
  if (trouble.kind === 'crash') {
    consumer.state = 'down';
    consumer.work = null;
  } else {
    consumer.state = 'frozen';
    ctx.schedule(FREEZE_MS, { type: 'wake', consumer: id });
  }
  trouble.event = ctx.schedule(trouble.timeoutMs, { type: 'give-up', consumer: id });
}

/** The timeout is over: the group goes on without this consumer. */
function giveUp(state: GroupState, id: number, ctx: Ctx): void {
  const consumer = consumerOf(state, id);
  consumer.member = false;
  // Nobody waits for a crashed one any more. A frozen one is still to wake up.
  if (consumer.state === 'down') consumer.silentSinceMs = null;
  for (const partition of state.partitions) {
    if (partition.owner === id) partition.lost = true;
  }
  startHandover(state, false, ctx);
}

/** A frozen consumer goes on as if nothing had happened, whether or not it is still in. */
function wake(state: GroupState, id: number, ctx: Ctx): void {
  const consumer = consumerOf(state, id);
  consumer.state = 'up';
  consumer.silentSinceMs = null;
  const { trouble, config } = state;
  const sameTimeout = !trouble || trouble.timeoutMs === config.timeoutMs;
  if (sameTimeout) state.freezeKept = consumer.member;
  if (consumer.member && trouble) {
    ctx.cancel(trouble.event);
    state.trouble = null;
  }
  if (consumer.work) {
    consumer.work.startMs += FREEZE_MS;
    consumer.work.doneMs += FREEZE_MS;
    scheduleWork(consumer, ctx);
  } else if (!consumer.member) {
    join(state, consumer, false, ctx);
  }
  startIdle(state, ctx.nowMs, ctx);
}

function setSaveWhen(state: GroupState, when: SaveWhen): void {
  state.config.saveWhen = when;
  if (when === 'before') return;
  // What was saved ahead is taken back, or it would still be skipped.
  for (const partition of state.partitions) {
    const running = partition.owner !== null && consumerOf(state, partition.owner).state === 'up';
    if (running && !partition.lost) {
      partition.saved = Math.min(partition.saved, partition.position);
    }
  }
}

const model = (
  config: GroupConfig,
): SimModel<GroupState, GroupEvent, GroupInput, GroupSnapshot> => ({
  tickMs: GROUP_TICK_MS,

  init(ctx) {
    const state: GroupState = {
      config: { ...config },
      partitions: Array.from({ length: GROUP_PARTITIONS }, () => ({
        log: Array.from({ length: HISTORY }, () => ({ charges: 1, missed: false })),
        position: HISTORY,
        saved: HISTORY,
        owner: null,
        lost: false,
      })),
      consumers: Array.from({ length: CONSUMER_SLOTS }, (_, id) => ({
        id,
        state: id < config.consumers ? 'up' : 'off',
        member: id < config.consumers,
        turn: 0,
        work: null,
        silentSinceMs: null,
      })),
      arrival: null,
      trouble: null,
      handover: null,
      recovery: null,
      chargedTwice: 0,
      missed: 0,
      recognised: 0,
      survived: 0,
      smoothChanges: 0,
      lastStopped: null,
      freezeKept: null,
      crashStalledMs: null,
    };
    const owners = plan(state);
    state.partitions.forEach((partition, id) => (partition.owner = owners[id] ?? null));
    scheduleArrival(state, 0, ctx);
    return state;
  },

  onEvent(state, event, ctx) {
    switch (event.type) {
      case 'arrive': {
        const partition = state.partitions[Math.floor(ctx.rng.next() * GROUP_PARTITIONS)];
        partition?.log.push({ charges: 0, missed: false });
        scheduleArrival(state, event.atMs, ctx);
        startIdle(state, event.atMs, ctx);
        return;
      }
      case 'charge':
        charge(state, event.consumer, ctx);
        return;
      case 'done':
        finish(state, event.consumer, event.atMs, ctx);
        return;
      case 'strike':
        if (state.trouble) strikeNow(state, state.trouble.consumer, ctx);
        return;
      case 'give-up':
        giveUp(state, event.consumer, ctx);
        return;
      case 'wake':
        wake(state, event.consumer, ctx);
        return;
      case 'handed-over':
        finishHandover(state, ctx);
        return;
    }
  },

  onInput(state, input, ctx) {
    const { config } = state;
    switch (input.type) {
      case 'traffic':
        config.messagesPerSecond = clampTo(input.perSecond, 0, MAX_GROUP_TRAFFIC);
        if (state.arrival !== null) ctx.cancel(state.arrival);
        scheduleArrival(state, ctx.nowMs, ctx);
        return;
      case 'save-when':
        setSaveWhen(state, input.when);
        return;
      case 'save-every':
        config.saveEvery = Math.round(clampTo(input.messages, 1, MAX_SAVE_EVERY));
        return;
      case 'check-first':
        config.checkFirst = input.on;
        return;
      case 'handover-style':
        config.handoverStyle = input.style;
        return;
      case 'timeout': {
        const timeoutMs = clampTo(input.ms, ...TIMEOUT_RANGE_MS);
        if (timeoutMs === config.timeoutMs) return;
        config.timeoutMs = timeoutMs;
        state.freezeKept = null;
        state.crashStalledMs = null;
        return;
      }
    }
    // One thing at a time, or nobody could tell what caused what.
    if (!isCalm(state)) return;
    const running = runningIds(state);
    if (input.type === 'start') {
      const free = state.consumers.find(({ state: now }) => now === 'off' || now === 'down');
      if (free) join(state, free, true, ctx);
      return;
    }
    // Somebody has to be left to carry on.
    if (running.length < 2) return;
    if (input.type === 'stop') {
      consumerOf(state, running.at(-1) as number).state = 'leaving';
      startHandover(state, true, ctx);
      return;
    }
    causeTrouble(state, input.type, ctx);
  },

  snapshot(state, ctx) {
    const { config, partitions, consumers, trouble, handover } = state;
    const { nowMs } = ctx;
    return {
      timeMs: nowMs,
      saveWhen: config.saveWhen,
      saveEvery: config.saveEvery,
      checkFirst: config.checkFirst,
      handoverStyle: config.handoverStyle,
      timeoutMs: config.timeoutMs,
      messagesPerSecond: config.messagesPerSecond,
      partitions: partitions.map(({ log, position, saved, owner }, id) => {
        const first = Math.max(position - VIEW_BEHIND, 0);
        return {
          id,
          length: log.length,
          position,
          saved,
          owner,
          paused: isPaused(state, id),
          messages: log
            .slice(first, position + VIEW_AHEAD)
            .map((payment, at) => ({ ...payment, offset: first + at })),
        };
      }),
      consumers: consumers.map(({ id, state: now, member, work, silentSinceMs }) => ({
        id,
        state: now,
        member,
        partitions: partitions.flatMap(({ owner }, at) => (owner === id ? [at] : [])),
        work: work && {
          partition: work.partition,
          offset: work.offset,
          // A frozen one stays where it was.
          progress: clampTo(
            ((silentSinceMs ?? nowMs) - work.startMs) / (work.doneMs - work.startMs),
            0,
            1,
          ),
          charged: work.charged,
        },
        silence:
          silentSinceMs === null || !trouble
            ? 0
            : clampTo((nowMs - silentSinceMs) / trouble.timeoutMs, 0, 1),
      })),
      phase: handover ? 'handover' : trouble && trouble.struckMs !== null ? 'silent' : 'working',
      handover: handover ? clampTo((nowMs - handover.startMs) / HANDOVER_MS, 0, 1) : 0,
      calm: isCalm(state),
      running: runningIds(state).length,
      waiting: partitions.reduce((total, { log, position }) => total + log.length - position, 0),
      chargedTwice: state.chargedTwice,
      missed: state.missed,
      recognised: state.recognised,
      survived: state.survived,
      smoothChanges: state.smoothChanges,
      lastStopped: state.lastStopped,
      freezeKept: state.freezeKept,
      crashStalledMs: state.crashStalledMs,
    };
  },
});

/** A running group with friendly names for what the learner can do. */
export interface ConsumerGroup {
  readonly sim: Simulation<GroupInput, GroupSnapshot>;
  tick(): void;
  snapshot(): GroupSnapshot;
  setTraffic(perSecond: number): void;
  setSaveWhen(when: SaveWhen): void;
  setSaveEvery(messages: number): void;
  /** Look on the list of charges before charging. */
  setCheckFirst(on: boolean): void;
  setHandoverStyle(style: HandoverStyle): void;
  setTimeoutMs(ms: number): void;
  /** Starts a consumer on a free place. Ignored, like the next three, unless the group is calm. */
  start(): void;
  /** Stops one in good order: it finishes, saves and leaves. */
  stop(): void;
  /** Crashes the one with the most to lose, at the worst moment. */
  crash(): void;
  /** Makes it stand still for {@link FREEZE_MS}, then go on as if nothing had happened. */
  freeze(): void;
}

/** The engine model, for replays and tests. */
export const createConsumerGroupModel = (config: Partial<GroupConfig> = {}) =>
  model({ ...DEFAULT_GROUP_CONFIG, ...config });

/** Creates a running group. */
export function createConsumerGroup(config: Partial<GroupConfig> = {}): ConsumerGroup {
  const sim = createSimulation(
    createConsumerGroupModel(config),
    config.seed ?? DEFAULT_GROUP_CONFIG.seed,
  );
  return {
    sim,
    tick: () => sim.step(),
    snapshot: () => sim.snapshot(),
    setTraffic: (perSecond) => sim.send({ type: 'traffic', perSecond }),
    setSaveWhen: (when) => sim.send({ type: 'save-when', when }),
    setSaveEvery: (messages) => sim.send({ type: 'save-every', messages }),
    setCheckFirst: (on) => sim.send({ type: 'check-first', on }),
    setHandoverStyle: (style) => sim.send({ type: 'handover-style', style }),
    setTimeoutMs: (ms) => sim.send({ type: 'timeout', ms }),
    start: () => sim.send({ type: 'start' }),
    stop: () => sim.send({ type: 'stop' }),
    crash: () => sim.send({ type: 'crash' }),
    freeze: () => sim.send({ type: 'freeze' }),
  };
}
