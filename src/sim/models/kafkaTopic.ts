/**
 * A Kafka topic: one stream of messages split over partitions, read by
 * groups of consumers.
 *
 * - Every order sends four messages, one after the other: placed, paid,
 *   packed, sent. The producer picks a partition for each: any of them, or
 *   the one the order number (the key) hashes to.
 * - A partition is a log. Messages are added at the end, get the next
 *   number (the offset) and stay there after they have been read.
 * - A group keeps one bookmark per partition: the offset it reads next.
 *   Reading only moves the bookmark, so groups never get in each other's way.
 * - Within a group every partition has exactly one consumer, and a consumer
 *   handles one message at a time. Consumers without a partition sit idle.
 *
 * A message counts as a mix-up when it is handled before an earlier message
 * of the same order. That can only happen across partitions.
 */
import { createSimulation, type SimContext, type SimModel, type Simulation } from '../engine';
import type { EventId } from '../eventQueue';
import { hash32 } from '../hash';

/** Length of one simulation tick in milliseconds (20 ticks per second). */
export const TOPIC_TICK_MS = 50;
/** What happens to an order, in order. A {@link TopicMessage} has an index into this list. */
export const ORDER_STEPS = ['placed', 'paid', 'packed', 'sent'] as const;
/** Partitions a new topic starts with. */
export const START_PARTITIONS = 3;
/** Most partitions the learner can add. */
export const MAX_PARTITIONS = 6;
/** Most consumers in the group. */
export const MAX_CONSUMERS = 6;
/** Top of the traffic slider, in orders per second. */
export const MAX_TOPIC_TRAFFIC = 16;
/** Newest messages of each partition that a snapshot holds. */
export const PARTITION_VIEW = 12;
/** How far "read again" moves every bookmark back. */
export const REWIND = 6;
/** Messages the share of mix-ups is worked out over. */
export const MIX_UP_WINDOW = 20;
/** Orders that are already through when a run starts, so the logs aren't empty. */
export const HISTORY_ORDERS = 5;

/** Time the handled-per-second readout looks back. */
const RATE_WINDOW_MS = 3000;
/** Shortest and longest gap between two orders, as a multiple of the usual one. */
const ORDER_GAP_SPREAD = [0.5, 1.5] as const;
/** Order numbers shown go from 1 to this and then start over, so they stay short. */
const ORDER_NUMBERS = 99;

/** How the producer picks a partition. */
export type Routing = 'any' | 'key';
/** Where a new group's bookmarks start: at the first message, or after the newest. */
export type StartFrom = 'first' | 'newest';

/** One message in a partition. */
export interface TopicMessage {
  readonly offset: number;
  /** The order it belongs to. Also its key. */
  readonly order: number;
  /** Index into {@link ORDER_STEPS}. */
  readonly step: number;
  /** The shipping team handled it before an earlier message of the same order. */
  readonly mixedUp: boolean;
}

/** One partition, its newest messages and how far each group has read. */
export interface PartitionView {
  readonly id: number;
  /** Messages in the log, which is also the offset the next one gets. */
  readonly length: number;
  /** The newest messages, oldest first. */
  readonly messages: readonly TopicMessage[];
  /** Offset the shipping team reads next. */
  readonly shipping: number;
  /** The same for the reports team, or null while there is none. */
  readonly reports: number | null;
}

/** A message on its way from the producer to a partition. */
export interface SendingView {
  readonly id: number;
  readonly order: number;
  readonly step: number;
  readonly partition: number;
  /** 0 to 1. */
  readonly progress: number;
}

/** One consumer of the shipping team. */
export interface ConsumerView {
  readonly id: number;
  /** The partitions it reads, always next to each other. Empty when idle. */
  readonly partitions: readonly number[];
  /** The message it is handling. */
  readonly work: {
    readonly partition: number;
    readonly offset: number;
    readonly order: number;
    readonly progress: number;
  } | null;
}

/** A message that was handled too early, and the one that should have come first. */
export interface MixUp {
  readonly order: number;
  readonly step: number;
  readonly before: number;
}

/** The second group. */
export interface ReportsView {
  /** Messages that were already there when it started and that it never reads. */
  readonly skipped: number;
  readonly waiting: number;
}

/** Everything the renderer and the lesson need for one frame. */
export interface TopicSnapshot {
  readonly timeMs: number;
  readonly routing: Routing;
  readonly messagesPerSecond: number;
  readonly partitions: readonly PartitionView[];
  readonly sending: readonly SendingView[];
  readonly consumers: readonly ConsumerView[];
  readonly idle: number;
  /** Messages the shipping team still has to handle. */
  readonly waiting: number;
  readonly handledPerSecond: number;
  /** Mix-ups among the last {@link MIX_UP_WINDOW} messages handled. */
  readonly recentMixUps: number;
  /** Messages handled in the right order since the last mix-up or change of partitions. */
  readonly streak: number;
  readonly lastMixUp: MixUp | null;
  readonly reports: ReportsView | null;
  /** Messages in all partitions together. */
  readonly total: number;
}

/** Tunable numbers. Every field has a default chosen to teach well. */
export interface TopicConfig {
  seed: number;
  routing: Routing;
  consumers: number;
  messagesPerSecond: number;
  /** Shortest and longest pause between two messages of one order. */
  stepGapMs: readonly [number, number];
  /** Time from the producer to a partition. */
  sendMs: number;
  /** Shortest and longest time the shipping team needs for a message. */
  handleMs: readonly [number, number];
  /** Time the reports team needs. It only counts, so it is fast. */
  countMs: number;
}

/** Defaults. Two consumers keep up with the starting traffic, one doesn't. */
export const DEFAULT_TOPIC_CONFIG: TopicConfig = {
  seed: 7,
  routing: 'any',
  consumers: 2,
  messagesPerSecond: 4,
  stepGapMs: [60, 200],
  sendMs: 450,
  handleMs: [200, 440],
  countMs: 50,
};

interface Message {
  order: number;
  step: number;
  mixedUp: boolean;
}

interface Sending extends Message {
  id: number;
  partition: number;
  startMs: number;
}

type GroupName = 'shipping' | 'reports';

interface Work {
  partition: number;
  startMs: number;
  doneMs: number;
  event: EventId;
}

interface Consumer {
  id: number;
  partitions: number[];
  /** Counts up with every message, so its partitions take turns. */
  turn: number;
  work: Work | null;
}

interface Group {
  consumers: Consumer[];
  /** Next offset per partition. */
  bookmarks: number[];
  skipped: number;
}

interface TopicState {
  config: TopicConfig;
  logs: Message[][];
  sending: Sending[];
  groups: Record<GroupName, Group | null>;
  arrival: EventId | null;
  nextOrder: number;
  nextSendId: number;
  /** Per order, one bit for every step the shipping team has handled. */
  handledSteps: number[];
  /** The last messages handled for the first time: true for a mix-up. */
  recent: boolean[];
  handledAt: number[];
  streak: number;
  lastMixUp: MixUp | null;
}

type TopicEvent =
  | { type: 'order'; atMs: number }
  | { type: 'send'; order: number; step: number; atMs: number }
  | { type: 'land'; id: number; atMs: number }
  | { type: 'done'; group: GroupName; consumer: number; atMs: number };

/** What the learner can do. */
export type TopicInput =
  | { type: 'routing'; routing: Routing }
  | { type: 'add-partition' }
  | { type: 'consumers'; count: number }
  | { type: 'traffic'; perSecond: number }
  | { type: 'rewind' }
  | { type: 'reports'; from: StartFrom | null };

type Ctx = SimContext<TopicEvent>;

const clampTo = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);
const between = (ctx: Ctx, [min, max]: readonly [number, number]) =>
  min + ctx.rng.next() * (max - min);
const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);

/** The short number an order goes by on screen. */
export const orderNumber = (order: number) => (order % ORDER_NUMBERS) + 1;

/** The partition a key always goes to, as long as their number stays the same. */
export function partitionOf(order: number, partitions: number): number {
  return hash32(`order-${order}`) % partitions;
}

/**
 * Shares partitions out over consumers: neighbours stay together, and the
 * first consumers get one more when it doesn't divide evenly.
 */
export function assign(partitions: number, consumers: number): number[][] {
  const base = Math.floor(partitions / consumers);
  const extra = partitions % consumers;
  let next = 0;
  return Array.from({ length: consumers }, (_, consumer) =>
    Array.from({ length: base + (consumer < extra ? 1 : 0) }, () => next++),
  );
}

function pickPartition(state: TopicState, order: number, ctx: Ctx): number {
  const count = state.logs.length;
  return state.config.routing === 'key'
    ? partitionOf(order, count)
    : Math.floor(ctx.rng.next() * count);
}

function scheduleOrder(state: TopicState, fromMs: number, ctx: Ctx): void {
  const gapMs = (1000 * ORDER_STEPS.length) / state.config.messagesPerSecond;
  // Orders already come as bursts of four. Gaps that vary less than real ones
  // keep it clear whether a team is too small or just had a bad moment.
  // Chained from the exact time of the last one, or every gap rounds up to a tick.
  const atMs = fromMs + gapMs * between(ctx, ORDER_GAP_SPREAD);
  state.arrival = Number.isFinite(atMs) ? ctx.scheduleAt(atMs, { type: 'order', atMs }) : null;
}

function send(state: TopicState, order: number, step: number, atMs: number, ctx: Ctx): void {
  const id = state.nextSendId++;
  const partition = pickPartition(state, order, ctx);
  state.sending.push({ id, order, step, partition, mixedUp: false, startMs: atMs });
  const landMs = atMs + state.config.sendMs;
  ctx.scheduleAt(landMs, { type: 'land', id, atMs: landMs });
  if (step + 1 === ORDER_STEPS.length) return;
  const nextMs = atMs + between(ctx, state.config.stepGapMs);
  ctx.scheduleAt(nextMs, { type: 'send', order, step: step + 1, atMs: nextMs });
}

/** Adds a message to the end of its partition. */
function land(state: TopicState, id: number, atMs: number, ctx: Ctx): void {
  const at = state.sending.findIndex((message) => message.id === id);
  const [message] = state.sending.splice(at, 1);
  if (!message) return;
  const { order, step, partition } = message;
  state.logs[partition]?.push({ order, step, mixedUp: false });
  startIdle(state, atMs, ctx);
}

const unread = ({ logs }: TopicState, { bookmarks }: Group, partition: number) =>
  (logs[partition]?.length ?? 0) - (bookmarks[partition] ?? 0);

/** Gives every consumer that isn't busy its next message, if there is one. */
function startIdle(state: TopicState, atMs: number, ctx: Ctx): void {
  for (const name of ['shipping', 'reports'] as const) {
    const group = state.groups[name];
    if (!group) continue;
    for (const consumer of group.consumers) {
      if (consumer.work) continue;
      const { partitions, turn } = consumer;
      const inTurn = partitions.map((_, i) => partitions[(turn + i) % partitions.length] as number);
      const partition = inTurn.find((id) => unread(state, group, id) > 0);
      if (partition === undefined) continue;
      const { handleMs, countMs } = state.config;
      const doneMs = atMs + (name === 'shipping' ? between(ctx, handleMs) : countMs);
      const done = { type: 'done', group: name, consumer: consumer.id, atMs: doneMs } as const;
      consumer.turn = partitions.indexOf(partition) + 1;
      consumer.work = { partition, startMs: atMs, doneMs, event: ctx.scheduleAt(doneMs, done) };
    }
  }
}

/** Notes that the shipping team handled a message, and whether it came too early. */
function recordHandled(state: TopicState, message: Message, atMs: number): void {
  const { order, step } = message;
  state.handledAt.push(atMs);
  const seen = state.handledSteps[order] ?? 0;
  // Reading a message again says nothing new about the order.
  if (seen & (1 << step)) return;
  state.handledSteps[order] = seen | (1 << step);
  const before = ORDER_STEPS.findIndex((_, earlier) => earlier < step && !(seen & (1 << earlier)));
  message.mixedUp = before !== -1;
  state.recent = [...state.recent, message.mixedUp].slice(-MIX_UP_WINDOW);
  state.streak = message.mixedUp ? 0 : state.streak + 1;
  if (message.mixedUp) state.lastMixUp = { order, step, before };
}

function finish(
  state: TopicState,
  { group: name, consumer: id, atMs }: Extract<TopicEvent, { type: 'done' }>,
  ctx: Ctx,
): void {
  const group = state.groups[name];
  const consumer = group?.consumers.find((other) => other.id === id);
  if (!group || !consumer?.work) return;
  const { partition } = consumer.work;
  const offset = group.bookmarks[partition] as number;
  const message = state.logs[partition]?.[offset];
  if (name === 'shipping' && message) recordHandled(state, message, atMs);
  group.bookmarks[partition] = offset + 1;
  consumer.work = null;
  startIdle(state, atMs, ctx);
}

function dropWork(consumer: Consumer, ctx: Ctx): void {
  if (consumer.work) ctx.cancel(consumer.work.event);
  consumer.work = null;
}

/** Deals the partitions out again. A message being handled starts over if its reader changes. */
function reassign(state: TopicState, group: Group, count: number, ctx: Ctx): void {
  for (const consumer of group.consumers.slice(count)) dropWork(consumer, ctx);
  group.consumers = assign(state.logs.length, count).map((partitions, id) => {
    const consumer = group.consumers[id] ?? { id, partitions, turn: 0, work: null };
    consumer.partitions = partitions;
    if (consumer.work && !partitions.includes(consumer.work.partition)) dropWork(consumer, ctx);
    return consumer;
  });
}

function addPartition(state: TopicState, ctx: Ctx): void {
  if (state.logs.length >= MAX_PARTITIONS) return;
  state.logs.push([]);
  for (const group of Object.values(state.groups)) {
    if (!group) continue;
    group.bookmarks.push(0);
    reassign(state, group, group.consumers.length, ctx);
  }
  forgetStreak(state);
}

/** What was handled so far says nothing about the new way of spreading messages. */
function forgetStreak(state: TopicState): void {
  state.streak = 0;
  state.recent = [];
  state.lastMixUp = null;
}

function setReports(state: TopicState, from: StartFrom | null, ctx: Ctx): void {
  const old = state.groups.reports;
  for (const consumer of old?.consumers ?? []) dropWork(consumer, ctx);
  state.groups.reports = null;
  if (!from) return;
  const bookmarks = state.logs.map((log) => (from === 'first' ? 0 : log.length));
  const group: Group = { consumers: [], bookmarks, skipped: sum(bookmarks) };
  reassign(state, group, 1, ctx);
  state.groups.reports = group;
}

/** A few orders that were sent and handled before the run starts. */
function addHistory(state: TopicState, ctx: Ctx): void {
  for (let step = 0; step < HISTORY_ORDERS * ORDER_STEPS.length; step += 1) {
    const order = Math.floor(step / ORDER_STEPS.length);
    const message = { order, step: step % ORDER_STEPS.length, mixedUp: false };
    state.logs[pickPartition(state, order, ctx)]?.push(message);
    state.handledSteps[order] = (state.handledSteps[order] ?? 0) | (1 << message.step);
  }
  state.nextOrder = HISTORY_ORDERS;
}

const waitingFor = (state: TopicState, group: Group) =>
  sum(state.logs.map((_, partition) => unread(state, group, partition)));

const model = (
  config: TopicConfig,
): SimModel<TopicState, TopicEvent, TopicInput, TopicSnapshot> => ({
  tickMs: TOPIC_TICK_MS,

  init(ctx) {
    const shipping: Group = { consumers: [], bookmarks: [], skipped: 0 };
    const state: TopicState = {
      config: { ...config },
      logs: Array.from({ length: START_PARTITIONS }, () => []),
      sending: [],
      groups: { shipping, reports: null },
      arrival: null,
      nextOrder: 0,
      nextSendId: 0,
      handledSteps: [],
      recent: [],
      handledAt: [],
      streak: 0,
      lastMixUp: null,
    };
    addHistory(state, ctx);
    shipping.bookmarks = state.logs.map((log) => log.length);
    reassign(state, shipping, config.consumers, ctx);
    scheduleOrder(state, 0, ctx);
    return state;
  },

  onEvent(state, event, ctx) {
    switch (event.type) {
      case 'order':
        send(state, state.nextOrder++, 0, event.atMs, ctx);
        scheduleOrder(state, event.atMs, ctx);
        return;
      case 'send':
        send(state, event.order, event.step, event.atMs, ctx);
        return;
      case 'land':
        land(state, event.id, event.atMs, ctx);
        return;
      case 'done':
        finish(state, event, ctx);
        return;
    }
  },

  onTick(state, ctx) {
    state.handledAt = state.handledAt.filter((atMs) => atMs > ctx.nowMs - RATE_WINDOW_MS);
  },

  onInput(state, input, ctx) {
    const { config, groups } = state;
    const shipping = groups.shipping as Group;
    switch (input.type) {
      case 'routing':
        if (config.routing === input.routing) return;
        config.routing = input.routing;
        forgetStreak(state);
        return;
      case 'add-partition':
        addPartition(state, ctx);
        break;
      case 'consumers': {
        const count = Math.round(clampTo(input.count, 1, MAX_CONSUMERS));
        if (count === shipping.consumers.length) return;
        reassign(state, shipping, count, ctx);
        break;
      }
      case 'traffic':
        config.messagesPerSecond = clampTo(input.perSecond, 0, MAX_TOPIC_TRAFFIC);
        if (state.arrival !== null) ctx.cancel(state.arrival);
        scheduleOrder(state, ctx.nowMs, ctx);
        return;
      case 'rewind':
        shipping.consumers.forEach((consumer) => dropWork(consumer, ctx));
        shipping.bookmarks = shipping.bookmarks.map((offset) => Math.max(offset - REWIND, 0));
        break;
      case 'reports':
        setReports(state, input.from, ctx);
        break;
    }
    startIdle(state, ctx.nowMs, ctx);
  },

  snapshot(state, ctx) {
    const { config, logs, sending, groups } = state;
    const shipping = groups.shipping as Group;
    const { reports } = groups;
    return {
      timeMs: ctx.nowMs,
      routing: config.routing,
      messagesPerSecond: config.messagesPerSecond,
      partitions: logs.map((log, id) => {
        const first = Math.max(log.length - PARTITION_VIEW, 0);
        return {
          id,
          length: log.length,
          messages: log.slice(first).map((message, at) => ({ ...message, offset: first + at })),
          shipping: shipping.bookmarks[id] as number,
          reports: reports ? (reports.bookmarks[id] as number) : null,
        };
      }),
      sending: sending.map(({ id, order, step, partition, startMs }) => ({
        id,
        order,
        step,
        partition,
        progress: clampTo((ctx.nowMs - startMs) / config.sendMs, 0, 1),
      })),
      consumers: shipping.consumers.map(({ id, partitions, work }) => {
        if (!work) return { id, partitions: [...partitions], work: null };
        const { partition, startMs, doneMs } = work;
        const offset = shipping.bookmarks[partition] as number;
        const progress = clampTo((ctx.nowMs - startMs) / (doneMs - startMs), 0, 1);
        const order = logs[partition]?.[offset]?.order ?? 0;
        return { id, partitions: [...partitions], work: { partition, offset, order, progress } };
      }),
      idle: shipping.consumers.filter(({ partitions }) => partitions.length === 0).length,
      waiting: waitingFor(state, shipping),
      handledPerSecond:
        state.handledAt.length / (clampTo(ctx.nowMs, TOPIC_TICK_MS, RATE_WINDOW_MS) / 1000),
      recentMixUps: state.recent.filter(Boolean).length,
      streak: state.streak,
      lastMixUp: state.lastMixUp && { ...state.lastMixUp },
      reports: reports && { skipped: reports.skipped, waiting: waitingFor(state, reports) },
      total: sum(logs.map((log) => log.length)),
    };
  },
});

/** A running topic with friendly names for what the learner can do. */
export interface KafkaTopic {
  readonly sim: Simulation<TopicInput, TopicSnapshot>;
  tick(): void;
  snapshot(): TopicSnapshot;
  setRouting(routing: Routing): void;
  /** Adds an empty partition. They can never be taken away again. */
  addPartition(): void;
  /** Sets the size of the shipping team. */
  setConsumers(count: number): void;
  setTraffic(perSecond: number): void;
  /** Moves the shipping team's bookmarks back by {@link REWIND}. */
  rewind(): void;
  /** Starts the reports team at the first or the newest message. */
  startReports(from: StartFrom): void;
  /** Ends it, bookmarks and all. */
  stopReports(): void;
}

/** The engine model, for replays and tests. */
export const createKafkaTopicModel = (config: Partial<TopicConfig> = {}) =>
  model({ ...DEFAULT_TOPIC_CONFIG, ...config });

/** Creates a running topic. */
export function createKafkaTopic(config: Partial<TopicConfig> = {}): KafkaTopic {
  const sim = createSimulation(
    createKafkaTopicModel(config),
    config.seed ?? DEFAULT_TOPIC_CONFIG.seed,
  );
  return {
    sim,
    tick: () => sim.step(),
    snapshot: () => sim.snapshot(),
    setRouting: (routing) => sim.send({ type: 'routing', routing }),
    addPartition: () => sim.send({ type: 'add-partition' }),
    setConsumers: (count) => sim.send({ type: 'consumers', count }),
    setTraffic: (perSecond) => sim.send({ type: 'traffic', perSecond }),
    rewind: () => sim.send({ type: 'rewind' }),
    startReports: (from) => sim.send({ type: 'reports', from }),
    stopReports: () => sim.send({ type: 'reports', from: null }),
  };
}
