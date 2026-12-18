/**
 * A work queue between a producer and a pool of consumers. The producer
 * sends messages at its own pace, the queue holds them in order, and each
 * consumer takes the next one and works on it for a fixed time.
 *
 * As long as the consumers are faster on average, the queue soaks up bursts
 * and drains again. When they are not, something has to give, and the policy
 * picks what:
 *
 * - Keep everything: the queue grows, so waits grow with it, until the
 *   broker runs out of memory, loses the lot and needs a moment to restart.
 * - Drop when full: messages that find no room are lost. Waits stay bounded.
 * - Block when full: the producer pauses until there is room. Nothing is
 *   lost and waits stay bounded; the producer slows to the consumers' pace.
 *   This is back-pressure.
 *
 * Learner moves: change either side's speed, the policy and the room in the
 * queue, slow the consumers down, or send a rush of messages at once.
 *
 * Like every model it is a pure state machine on the sim engine. Messages
 * join and leave the queue on tick boundaries and consumers take a fixed
 * time, so the longest wait in a bounded queue is exact: `capacity` messages
 * at `drainRate` a second.
 */
import { createSimulation, type SimContext, type SimModel, type Simulation } from '../engine';

/** Length of one simulation tick in milliseconds (20 ticks per second). */
export const QUEUE_TICK_MS = 50;
/** Finished waits and producer pauses are remembered this long. */
export const QUEUE_HISTORY_MS = 5000;
/** Most consumers the learner can run; the scene has room for this many. */
export const MAX_CONSUMERS = 6;
/** Most room a bounded queue can be given. */
export const MAX_CAPACITY = 40;

/** What happens when messages arrive faster than they are worked off. */
export type QueuePolicy = 'keep' | 'drop' | 'block';

/** Where a message is on its trip. */
export type MessageStage =
  /** Producer to queue. */
  | 'sending'
  /** In line. */
  | 'waiting'
  /** Taken by a consumer, until the work is done. */
  | 'working'
  /** Finished; a ring at its consumer. */
  | 'done'
  /** Found no room (or no broker) at the queue's door. */
  | 'dropped'
  /** Was in line when the broker ran out of memory. */
  | 'lost';

/** One message, as the renderer sees it. */
export interface QueueMessage {
  readonly id: number;
  readonly stage: MessageStage;
  /** Progress through the current stage, 0 to 1 (0 while waiting). */
  readonly progress: number;
  /** Place in line (0 = next out), else -1. */
  readonly place: number;
  /** Which consumer has it, else -1. */
  readonly consumer: number;
  /** How long it has been in line so far, in ms; 0 unless waiting. */
  readonly waitedMs: number;
  /** Part of a rush. */
  readonly rush: boolean;
}

/** A message that left the line for a consumer, for wait statistics. */
export interface FinishedWait {
  readonly joinedMs: number;
  readonly waitMs: number;
}

/** How the latest rush went. */
export interface RushStats {
  readonly sent: number;
  readonly done: number;
  readonly lost: number;
  /** Sim time its first message reached the queue, or null before. */
  readonly startedMs: number | null;
  /** Sim time its last message was finished or lost, or null before. */
  readonly endedMs: number | null;
}

/** Everything the renderer and the lesson need for one frame. */
export interface QueueSnapshot {
  readonly timeMs: number;
  readonly policy: QueuePolicy;
  /** Room in line; only enforced when the policy is `drop` or `block`. */
  readonly capacity: number;
  /** Messages in line at which the broker falls over. */
  readonly memoryLimit: number;
  /** Messages the producer wants to send each second. */
  readonly traffic: number;
  readonly consumers: number;
  /** Consumers are taking longer over each message. */
  readonly slow: boolean;
  /** Messages the consumers can finish each second at most. */
  readonly drainRate: number;
  readonly waiting: number;
  /** Messages the producer is holding because it may not send yet. */
  readonly outbox: number;
  /** True while back-pressure is pausing the producer. */
  readonly blocked: boolean;
  /** Share of the last few seconds the producer spent paused, 0 to 1. */
  readonly pausedShare: number;
  /** Time until a crashed broker is back, or 0 while it is up. */
  readonly restartInMs: number;
  readonly messages: readonly QueueMessage[];
  /** Waits that ended in the last {@link QUEUE_HISTORY_MS}, oldest first. */
  readonly waits: readonly FinishedWait[];
  readonly lastRush: RushStats;
  readonly done: number;
  /** Dropped at the door plus lost in crashes. */
  readonly lost: number;
  readonly crashes: number;
}

/** Tunable numbers. Every field has a default chosen to teach well. */
export interface QueueConfig {
  seed: number;
  policy: QueuePolicy;
  capacity: number;
  memoryLimit: number;
  traffic: number;
  consumers: number;
  slow: boolean;
  /** Time one consumer spends on one message, normally and when slowed. */
  workMs: number;
  slowWorkMs: number;
  rushSize: number;
  rushSpanMs: number;
  /** How long a crashed broker takes to come back. */
  restartMs: number;
  sendMs: number;
  fadeMs: number;
}

/**
 * Defaults: three consumers finish six a second against four coming in, so
 * the queue hovers near empty until the learner tips the balance.
 */
export const DEFAULT_QUEUE_CONFIG: QueueConfig = {
  seed: 7,
  policy: 'keep',
  capacity: 20,
  memoryLimit: 60,
  traffic: 4,
  consumers: 3,
  slow: false,
  workMs: 500,
  slowWorkMs: 1000,
  rushSize: 30,
  rushSpanMs: 1000,
  restartMs: 3000,
  sendMs: 350,
  fadeMs: 500,
};

interface MessageState {
  id: number;
  stage: MessageStage;
  /** Sim time the current stage started, and how long it lasts (0 = until moved on). */
  stageStartMs: number;
  stageMs: number;
  joinedMs: number;
  consumer: number;
  /** Which rush it belongs to, or 0. */
  rushId: number;
}

interface QueueState {
  config: QueueConfig;
  messages: MessageState[];
  nextId: number;
  nextArrival: number | null;
  /** Rush ids (0 = steady) of messages the producer is holding, oldest first. */
  outbox: number[];
  /** In line, next out first. */
  line: MessageState[];
  /** What each consumer is working on. */
  working: (MessageState | null)[];
  downUntilMs: number;
  waits: FinishedWait[];
  /** Ticks in the recent past during which the producer was paused. */
  pausedTicks: number[];
  rushId: number;
  rush: {
    sent: number;
    done: number;
    lost: number;
    startedMs: number | null;
    endedMs: number | null;
  };
  done: number;
  lost: number;
  crashes: number;
}

type QueueEvent = { type: 'produce'; atMs: number } | { type: 'rush'; rushId: number };

/** What the learner can do. */
export type QueueInput =
  | { type: 'policy'; policy: QueuePolicy }
  | { type: 'capacity'; size: number }
  | { type: 'traffic'; messagesPerSecond: number }
  | { type: 'consumers'; count: number }
  | { type: 'slow'; on: boolean }
  | { type: 'send-rush' };

type Ctx = SimContext<QueueEvent>;

/** Stages that end in a short fade; the message is gone once it finishes. */
const FADING_STAGES: ReadonlySet<MessageStage> = new Set(['done', 'dropped', 'lost']);

const clampWhole = (value: number, max: number) => Math.round(Math.min(Math.max(value, 1), max));

const isDown = (state: QueueState, nowMs: number) => nowMs < state.downUntilMs;

const isFull = ({ config, line }: QueueState) =>
  config.policy !== 'keep' && line.length >= config.capacity;

function enter(message: MessageState, stage: MessageStage, nowMs: number, stageMs = 0): void {
  message.stage = stage;
  message.stageStartMs = nowMs;
  message.stageMs = stageMs;
}

/**
 * Whether the producer may put another message on the wire. Under
 * back-pressure, messages already on their way count against the room left,
 * so everything sent is sure to fit.
 */
function maySend(state: QueueState, nowMs: number): boolean {
  if (state.config.policy !== 'block') return true;
  if (isDown(state, nowMs)) return false;
  const onTheWay = state.messages.filter((message) => message.stage === 'sending').length;
  return state.line.length + onTheWay < state.config.capacity;
}

function send(state: QueueState, rushId: number, nowMs: number): void {
  state.messages.push({
    id: state.nextId,
    stage: 'sending',
    stageStartMs: nowMs,
    stageMs: state.config.sendMs,
    joinedMs: 0,
    consumer: -1,
    rushId,
  });
  state.nextId += 1;
}

/** The producer has a message: send it, or hold it behind the ones already held. */
function produce(state: QueueState, rushId: number, nowMs: number): void {
  if (state.outbox.length === 0 && maySend(state, nowMs)) send(state, rushId, nowMs);
  else state.outbox.push(rushId);
}

/**
 * Books the producer's next steady message. A producer holding messages makes
 * no new ones: pausing at the source is the whole point of back-pressure.
 *
 * The gap counts from `afterMs`, the exact time of the message before, not
 * from the tick that handled it; rounding every gap up to a tick would make
 * a fast producer noticeably slower than its setting.
 */
function scheduleNext(state: QueueState, afterMs: number, ctx: Ctx): void {
  if (state.nextArrival !== null || state.outbox.length > 0 || state.config.traffic <= 0) return;
  const atMs = afterMs + ctx.rng.exponentialMs(state.config.traffic);
  state.nextArrival = ctx.scheduleAt(atMs, { type: 'produce', atMs });
}

/** Counts a rush message that is finished with, one way or the other. */
function settleRush(state: QueueState, message: MessageState, how: 'done' | 'lost', nowMs: number) {
  if (message.rushId === 0 || message.rushId !== state.rushId) return;
  state.rush[how] += 1;
  if (state.rush.done + state.rush.lost === state.rush.sent) state.rush.endedMs = nowMs;
}

function lose(
  state: QueueState,
  message: MessageState,
  stage: 'dropped' | 'lost',
  nowMs: number,
): void {
  state.lost += 1;
  enter(message, stage, nowMs, state.config.fadeMs);
  settleRush(state, message, 'lost', nowMs);
}

/** A message reaches the queue's door. */
function join(state: QueueState, message: MessageState, nowMs: number): void {
  const { rush, config } = state;
  if (message.rushId > 0 && message.rushId === state.rushId) rush.startedMs ??= nowMs;
  const refused = isDown(state, nowMs) || isFull(state);
  if (refused && config.policy === 'block') {
    // Only happens when the rules changed while it was on its way: the
    // producer takes it back and sends it again once there is room.
    state.messages = state.messages.filter((other) => other !== message);
    state.outbox.unshift(message.rushId);
    return;
  }
  if (refused) {
    lose(state, message, 'dropped', nowMs);
    return;
  }
  enter(message, 'waiting', nowMs);
  message.joinedMs = nowMs;
  state.line.push(message);
  if (state.line.length >= config.memoryLimit) crash(state, nowMs);
}

/** Out of memory: everything in line is gone and the broker restarts. */
function crash(state: QueueState, nowMs: number): void {
  state.crashes += 1;
  state.downUntilMs = nowMs + state.config.restartMs;
  for (const message of state.line) lose(state, message, 'lost', nowMs);
  state.line = [];
}

function finishWork(state: QueueState, nowMs: number): void {
  state.working.forEach((message, index) => {
    if (!message || nowMs - message.stageStartMs < message.stageMs) return;
    state.working[index] = null;
    state.done += 1;
    enter(message, 'done', nowMs, state.config.fadeMs);
    settleRush(state, message, 'done', nowMs);
  });
}

/** Every idle consumer takes the next message in line. */
function startWork(state: QueueState, nowMs: number): void {
  const { consumers, slow, workMs, slowWorkMs } = state.config;
  for (let index = 0; index < consumers; index += 1) {
    if (state.working[index]) continue;
    const message = state.line.shift();
    if (!message) return;
    state.waits.push({ joinedMs: message.joinedMs, waitMs: nowMs - message.joinedMs });
    enter(message, 'working', nowMs, slow ? slowWorkMs : workMs);
    message.consumer = index;
    state.working[index] = message;
  }
}

/** The work queue as a sim engine model. */
export function queueModel(
  config: QueueConfig,
): SimModel<QueueState, QueueEvent, QueueInput, QueueSnapshot> {
  return {
    tickMs: QUEUE_TICK_MS,

    init(ctx) {
      const state: QueueState = {
        config: { ...config },
        messages: [],
        nextId: 1,
        nextArrival: null,
        outbox: [],
        line: [],
        working: Array.from({ length: MAX_CONSUMERS }, () => null),
        downUntilMs: 0,
        waits: [],
        pausedTicks: [],
        rushId: 0,
        rush: { sent: 0, done: 0, lost: 0, startedMs: null, endedMs: null },
        done: 0,
        lost: 0,
        crashes: 0,
      };
      scheduleNext(state, ctx.nowMs, ctx);
      return state;
    },

    onEvent(state, event, ctx) {
      if (event.type === 'rush') {
        // A newer rush replaces the record, but the older one's messages still get sent.
        produce(state, event.rushId, ctx.nowMs);
        return;
      }
      state.nextArrival = null;
      produce(state, 0, ctx.nowMs);
      scheduleNext(state, event.atMs, ctx);
    },

    onTick(state, ctx) {
      const now = ctx.nowMs;
      // Consumers move first, so a place freed this tick can be filled this tick.
      finishWork(state, now);
      startWork(state, now);
      for (const message of [...state.messages]) {
        if (message.stage === 'sending' && now - message.stageStartMs >= message.stageMs) {
          join(state, message, now);
        }
      }
      startWork(state, now);

      // Held messages go out one per tick, so a freed-up producer streams instead of dumping.
      const held = state.outbox[0];
      if (held !== undefined && maySend(state, now)) {
        state.outbox.shift();
        send(state, held, now);
      }
      scheduleNext(state, now, ctx);
      if (state.config.policy === 'block' && state.outbox.length > 0) state.pausedTicks.push(now);

      state.messages = state.messages.filter(
        (message) =>
          !FADING_STAGES.has(message.stage) || now - message.stageStartMs < message.stageMs,
      );
      const cutoff = now - QUEUE_HISTORY_MS;
      while ((state.pausedTicks[0] ?? Infinity) <= cutoff) state.pausedTicks.shift();
      // `waits` is ordered by when each wait ended.
      state.waits = state.waits.filter((wait) => wait.joinedMs + wait.waitMs > cutoff);
    },

    onInput(state, input, ctx) {
      switch (input.type) {
        case 'policy':
          state.config.policy = input.policy;
          return;
        case 'capacity':
          // Whoever is already in line keeps their place; the door just shuts sooner.
          state.config.capacity = clampWhole(input.size, MAX_CAPACITY);
          return;
        case 'traffic':
          state.config.traffic = Math.max(0, input.messagesPerSecond);
          if (state.nextArrival !== null) ctx.cancel(state.nextArrival);
          state.nextArrival = null;
          scheduleNext(state, ctx.nowMs, ctx);
          return;
        case 'consumers':
          // A consumer that is let go finishes the message it has.
          state.config.consumers = clampWhole(input.count, MAX_CONSUMERS);
          return;
        case 'slow':
          state.config.slow = input.on;
          return;
        case 'send-rush': {
          const { rushSize, rushSpanMs } = state.config;
          state.rushId += 1;
          state.rush = { sent: rushSize, done: 0, lost: 0, startedMs: null, endedMs: null };
          for (let index = 0; index < rushSize; index += 1) {
            ctx.schedule((index * rushSpanMs) / rushSize, { type: 'rush', rushId: state.rushId });
          }
          return;
        }
      }
    },

    snapshot(state, ctx) {
      const now = ctx.nowMs;
      const { config: live } = state;
      const place = new Map(state.line.map((message, index) => [message.id, index]));
      return {
        timeMs: now,
        policy: live.policy,
        capacity: live.capacity,
        memoryLimit: live.memoryLimit,
        traffic: live.traffic,
        consumers: live.consumers,
        slow: live.slow,
        drainRate: (live.consumers * 1000) / (live.slow ? live.slowWorkMs : live.workMs),
        waiting: state.line.length,
        outbox: state.outbox.length,
        blocked: live.policy === 'block' && state.outbox.length > 0,
        pausedShare: state.pausedTicks.length / (QUEUE_HISTORY_MS / QUEUE_TICK_MS),
        restartInMs: Math.max(0, state.downUntilMs - now),
        messages: state.messages.map((message) => ({
          id: message.id,
          stage: message.stage,
          progress:
            message.stageMs === 0 ? 0 : Math.min((now - message.stageStartMs) / message.stageMs, 1),
          place: place.get(message.id) ?? -1,
          consumer: message.consumer,
          waitedMs: message.stage === 'waiting' ? now - message.joinedMs : 0,
          rush: message.rushId > 0,
        })),
        waits: [...state.waits],
        lastRush: { ...state.rush },
        done: state.done,
        lost: state.lost,
        crashes: state.crashes,
      };
    },
  };
}

/**
 * Little's law, turned around: a message joining a line of `waiting` that
 * moves at `drainRate` a second waits about this long, in ms.
 */
export function expectedWaitMs(waiting: number, drainRate: number): number {
  return drainRate > 0 ? (waiting / drainRate) * 1000 : 0;
}

/** The longest wait among `waits`, counting only messages that joined at or after `fromMs`. */
export function longestWaitMs(waits: readonly FinishedWait[], fromMs = -Infinity): number {
  return waits.reduce(
    (longest, wait) => (wait.joinedMs >= fromMs ? Math.max(longest, wait.waitMs) : longest),
    0,
  );
}

/** A running work queue: the simulation plus friendly names for its inputs. */
export interface WorkQueue {
  readonly sim: Simulation<QueueInput, QueueSnapshot>;
  tick(): void;
  snapshot(): QueueSnapshot;
  setPolicy(policy: QueuePolicy): void;
  /** Room in line for the drop and block policies, 1 to {@link MAX_CAPACITY}. */
  setCapacity(size: number): void;
  setTraffic(messagesPerSecond: number): void;
  /** 1 to {@link MAX_CONSUMERS}. */
  setConsumers(count: number): void;
  /** Makes every consumer take longer, as if the database behind them struggled. */
  setSlow(on: boolean): void;
  /** The producer suddenly has a batch of messages to send. */
  sendRush(): void;
}

/** Creates a work queue. Pass only the settings you want to change. */
export function createWorkQueue(overrides: Partial<QueueConfig> = {}): WorkQueue {
  const config: QueueConfig = { ...DEFAULT_QUEUE_CONFIG, ...overrides };
  const sim = createSimulation(queueModel(config), config.seed);
  return {
    sim,
    tick: () => sim.step(),
    snapshot: () => sim.snapshot(),
    setPolicy: (policy) => sim.send({ type: 'policy', policy }),
    setCapacity: (size) => sim.send({ type: 'capacity', size }),
    setTraffic: (messagesPerSecond) => sim.send({ type: 'traffic', messagesPerSecond }),
    setConsumers: (count) => sim.send({ type: 'consumers', count }),
    setSlow: (on) => sim.send({ type: 'slow', on }),
    sendRush: () => sim.send({ type: 'send-rush' }),
  };
}
