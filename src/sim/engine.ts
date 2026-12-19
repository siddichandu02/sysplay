/**
 * The simulation engine. A model (load balancer, cache, Raft...) describes
 * its state and how it reacts to time, events and learner input; the engine
 * owns everything around that: the simulated clock, the event queue, the
 * seeded random generator, and a log of inputs so a run can be replayed.
 *
 * Time moves in fixed ticks. Each tick the clock jumps forward by `tickMs`,
 * every event due by the new time fires (in time order, ties in the order
 * they were scheduled), then the model's `onTick` runs. Inputs from the
 * learner are applied between ticks and recorded with the tick they landed
 * on. Same seed + same inputs on the same ticks = the same run, every time.
 *
 * Nothing here touches React or the DOM; the render loop decides how often
 * to call `step()`.
 */
import { createEventQueue, type EventId } from './eventQueue';
import { createRng, type Rng } from './random';

/**
 * Most events handled in one tick. A model that keeps scheduling events for
 * "right now" would otherwise freeze the page; hitting this is always a bug.
 */
export const MAX_EVENTS_PER_TICK = 10_000;

/** What a model sees while it runs: the clock, randomness and scheduling. */
export interface SimContext<E> {
  /** Simulated time in ms. */
  readonly nowMs: number;
  /** Ticks completed so far. */
  readonly tick: number;
  /** Length of one tick in ms. */
  readonly tickMs: number;
  /** The run's only source of randomness. */
  readonly rng: Rng;
  /** Schedules `event` to fire `delayMs` from now (0 = later this tick). */
  schedule(delayMs: number, event: E): EventId;
  /**
   * Schedules `event` at an absolute time. A time already passed fires later
   * this tick, which lets a model chain events at their exact times (say,
   * Poisson arrivals) instead of rounding each one up to a tick.
   */
  scheduleAt(atMs: number, event: E): EventId;
  /** Cancels a scheduled event that has not fired yet. */
  cancel(id: EventId): void;
}

/**
 * A simulation model. `S` is its private state, `E` its event type, `I` the
 * inputs a learner can send and `V` the snapshot the renderer reads.
 * State may be mutated in place; snapshots must not share mutable parts with
 * it, because the renderer keeps the previous one around for interpolation.
 */
export interface SimModel<S, E, I, V> {
  /** Length of one tick in ms. */
  readonly tickMs: number;
  /** Builds the starting state and schedules any first events. */
  init(ctx: SimContext<E>): S;
  /** Handles one scheduled event. */
  onEvent?(state: S, event: E, ctx: SimContext<E>): void;
  /** Runs once per tick, after that tick's events. */
  onTick?(state: S, ctx: SimContext<E>): void;
  /** Applies one learner input (kill a node, change traffic...). */
  onInput?(state: S, input: I, ctx: SimContext<E>): void;
  /** A read-only view of the state for drawing and tests. */
  snapshot(state: S, ctx: SimContext<E>): V;
}

/** An input as it was applied: before tick number `tick + 1` ran. */
export interface RecordedInput<I> {
  readonly tick: number;
  readonly input: I;
}

/** A running simulation. */
export interface Simulation<I, V> {
  /** Simulated time in ms. */
  readonly nowMs: number;
  /** Ticks completed so far. */
  readonly tick: number;
  readonly tickMs: number;
  readonly seed: number;
  /** Advances one tick. */
  step(): void;
  /** Advances `ticks` ticks. */
  run(ticks: number): void;
  /** Advances as many whole ticks as fit in `ms` of simulated time. */
  runFor(ms: number): void;
  /** Applies an input now and records it for replay. */
  send(input: I): void;
  /** The current snapshot. */
  snapshot(): V;
  /**
   * Calls `listener` right after each input is applied, e.g. to redraw a
   * paused sandbox. Returns an unsubscribe function.
   */
  onInput(listener: () => void): () => void;
  /** Every input applied since the start (or the last reset), oldest first. */
  inputs(): readonly RecordedInput<I>[];
  /** Starts over from the seed, optionally with a new one. Clears the input log. */
  reset(seed?: number): void;
}

/** Creates a simulation of `model`, starting from `seed`. */
export function createSimulation<S, E, I, V>(
  model: SimModel<S, E, I, V>,
  seed: number,
): Simulation<I, V> {
  const { tickMs } = model;
  if (!(tickMs > 0)) throw new RangeError(`tickMs must be positive, got ${tickMs}`);

  const queue = createEventQueue<E>();
  let currentSeed = seed;
  let rng = createRng(seed);
  let tick = 0;
  let log: RecordedInput<I>[] = [];
  const inputListeners = new Set<() => void>();

  const ctx: SimContext<E> = {
    get nowMs() {
      return tick * tickMs;
    },
    get tick() {
      return tick;
    },
    tickMs,
    get rng() {
      return rng;
    },
    schedule(delayMs, event) {
      return queue.push(tick * tickMs + Math.max(0, delayMs), event);
    },
    scheduleAt(atMs, event) {
      return queue.push(atMs, event);
    },
    cancel(id) {
      queue.cancel(id);
    },
  };

  let state = model.init(ctx);

  function step(): void {
    tick += 1;
    const nowMs = tick * tickMs;
    let handled = 0;
    for (let due = queue.popDue(nowMs); due; due = queue.popDue(nowMs)) {
      handled += 1;
      if (handled > MAX_EVENTS_PER_TICK) {
        throw new Error(`More than ${MAX_EVENTS_PER_TICK} events in one tick at ${nowMs} ms`);
      }
      model.onEvent?.(state, due.event, ctx);
    }
    model.onTick?.(state, ctx);
  }

  return {
    get nowMs() {
      return tick * tickMs;
    },
    get tick() {
      return tick;
    },
    tickMs,
    get seed() {
      return currentSeed;
    },
    step,
    run(ticks) {
      for (let i = 0; i < ticks; i += 1) step();
    },
    runFor(ms) {
      this.run(Math.floor(ms / tickMs));
    },
    send(input) {
      log.push({ tick, input });
      model.onInput?.(state, input, ctx);
      for (const listener of inputListeners) listener();
    },
    onInput(listener) {
      inputListeners.add(listener);
      return () => inputListeners.delete(listener);
    },
    snapshot() {
      return model.snapshot(state, ctx);
    },
    inputs() {
      return log.slice();
    },
    reset(nextSeed = currentSeed) {
      currentSeed = nextSeed;
      rng = createRng(nextSeed);
      tick = 0;
      log = [];
      queue.clear();
      state = model.init(ctx);
    },
  };
}

/**
 * Rebuilds a run from its seed and input log, stopping after `untilTick`
 * ticks. Inputs land on the same ticks as before, so the result matches the
 * original run exactly. Useful for "rewind", shareable scenarios and tests.
 */
export function replay<S, E, I, V>(
  model: SimModel<S, E, I, V>,
  seed: number,
  inputs: readonly RecordedInput<I>[],
  untilTick: number,
): Simulation<I, V> {
  const sim = createSimulation(model, seed);
  let next = 0;
  for (;;) {
    while (next < inputs.length && (inputs[next] as RecordedInput<I>).tick === sim.tick) {
      sim.send((inputs[next] as RecordedInput<I>).input);
      next += 1;
    }
    if (sim.tick >= untilTick) break;
    sim.step();
  }
  return sim;
}
