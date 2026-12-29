/**
 * The simulation engine: whole fixed ticks, events fired in time order, inputs
 * applied between ticks, exact replays from a seed and an input log, and a
 * stop for models that never settle.
 */
import { describe, expect, it } from 'vitest';
import { createSimulation, MAX_EVENTS_PER_TICK, replay, type SimModel } from './engine';

/**
 * A tiny model for exercising the engine: "pings" arrive at random gaps,
 * each one is logged with the time it fired, and an input changes the rate.
 */
interface PingState {
  rate: number;
  fired: number[];
  ticks: number;
  nextPing: number | null;
}
type PingEvent = { type: 'ping' };
type PingInput = { type: 'rate'; value: number } | { type: 'stop' };

const pingModel: SimModel<PingState, PingEvent, PingInput, PingState> = {
  tickMs: 50,
  init(ctx) {
    const rate = 4;
    return {
      rate,
      fired: [],
      ticks: 0,
      nextPing: ctx.schedule(ctx.rng.exponentialMs(rate), { type: 'ping' }),
    };
  },
  onEvent(state, _event, ctx) {
    state.fired.push(ctx.nowMs);
    state.nextPing = ctx.schedule(ctx.rng.exponentialMs(state.rate), { type: 'ping' });
  },
  onTick(state) {
    state.ticks += 1;
  },
  onInput(state, input, ctx) {
    if (state.nextPing !== null) ctx.cancel(state.nextPing);
    state.nextPing = null;
    if (input.type === 'stop') return;
    state.rate = input.value;
    state.nextPing = ctx.schedule(ctx.rng.exponentialMs(state.rate), { type: 'ping' });
  },
  snapshot: (state) => structuredClone(state),
};

describe('createSimulation', () => {
  it('advances the clock in whole ticks', () => {
    const sim = createSimulation(pingModel, 1);
    expect(sim.nowMs).toBe(0);
    sim.run(3);
    expect(sim.tick).toBe(3);
    expect(sim.nowMs).toBe(150);
    sim.runFor(120); // two whole ticks fit
    expect(sim.tick).toBe(5);
    expect(sim.snapshot().ticks).toBe(5);
  });

  it('fires events on the first tick at or after their time', () => {
    const sim = createSimulation(pingModel, 2);
    sim.runFor(10_000);
    const { fired } = sim.snapshot();
    expect(fired.length).toBeGreaterThan(20);
    for (const time of fired) expect(time % 50).toBe(0);
    expect(fired).toEqual([...fired].sort((a, b) => a - b));
  });

  it('replays exactly for the same seed', () => {
    const a = createSimulation(pingModel, 9);
    const b = createSimulation(pingModel, 9);
    a.runFor(5000);
    b.runFor(5000);
    expect(a.snapshot()).toEqual(b.snapshot());
    const c = createSimulation(pingModel, 10);
    c.runFor(5000);
    expect(c.snapshot()).not.toEqual(a.snapshot());
  });

  it('applies inputs between ticks and records when they landed', () => {
    const sim = createSimulation(pingModel, 3);
    sim.run(10);
    sim.send({ type: 'stop' });
    const firedBefore = sim.snapshot().fired.length;
    sim.run(100);
    expect(sim.snapshot().fired).toHaveLength(firedBefore);
    expect(sim.inputs()).toEqual([{ tick: 10, input: { type: 'stop' } }]);
  });

  it('lets an event scheduled with no delay fire later in the same tick', () => {
    const model: SimModel<{ log: string[] }, string, never, string[]> = {
      tickMs: 10,
      init: (ctx) => {
        ctx.schedule(5, 'first');
        return { log: [] };
      },
      onEvent(state, event, ctx) {
        state.log.push(`${event}@${ctx.nowMs}`);
        if (event === 'first') ctx.schedule(0, 'chained');
      },
      onTick: (state) => void state.log.push('tick'),
      snapshot: (state) => [...state.log],
    };
    const sim = createSimulation(model, 1);
    sim.step();
    expect(sim.snapshot()).toEqual(['first@10', 'chained@10', 'tick']);
  });

  it('fires an absolute time that already passed later in the same tick', () => {
    const model: SimModel<{ log: string[] }, string, never, string[]> = {
      tickMs: 10,
      init: (ctx) => {
        ctx.scheduleAt(3, 'a');
        return { log: [] };
      },
      onEvent(state, event, ctx) {
        state.log.push(`${event}@${ctx.nowMs}`);
        if (event === 'a') ctx.scheduleAt(7, 'b');
      },
      snapshot: (state) => [...state.log],
    };
    const sim = createSimulation(model, 1);
    sim.step();
    expect(sim.snapshot()).toEqual(['a@10', 'b@10']);
  });

  it('stops a model that schedules events forever within one tick', () => {
    const model: SimModel<null, 'again', never, null> = {
      tickMs: 10,
      init: (ctx) => {
        ctx.schedule(0, 'again');
        return null;
      },
      onEvent: (_state, _event, ctx) => void ctx.schedule(0, 'again'),
      snapshot: () => null,
    };
    const sim = createSimulation(model, 1);
    expect(() => sim.step()).toThrow(String(MAX_EVENTS_PER_TICK));
  });

  it('resets to the seed and forgets inputs', () => {
    const sim = createSimulation(pingModel, 4);
    const fresh = sim.snapshot();
    sim.run(40);
    sim.send({ type: 'rate', value: 10 });
    sim.run(40);
    sim.reset();
    expect(sim.tick).toBe(0);
    expect(sim.inputs()).toEqual([]);
    expect(sim.snapshot()).toEqual(fresh);
  });

  it('can reset onto a different seed', () => {
    const sim = createSimulation(pingModel, 4);
    sim.reset(5);
    sim.run(100);
    const other = createSimulation(pingModel, 5);
    other.run(100);
    expect(sim.seed).toBe(5);
    expect(sim.snapshot()).toEqual(other.snapshot());
  });

  it('rejects a model without a positive tick length', () => {
    expect(() => createSimulation({ ...pingModel, tickMs: 0 }, 1)).toThrow(RangeError);
  });
});

describe('replay', () => {
  it('rebuilds a run with inputs from its log', () => {
    const live = createSimulation(pingModel, 21);
    live.run(30);
    live.send({ type: 'rate', value: 12 });
    live.run(25);
    live.send({ type: 'stop' });
    live.send({ type: 'rate', value: 2 });
    live.run(60);

    const copy = replay(pingModel, 21, live.inputs(), live.tick);
    expect(copy.tick).toBe(live.tick);
    expect(copy.snapshot()).toEqual(live.snapshot());
    expect(copy.inputs()).toEqual(live.inputs());
  });

  it('can stop part way, before later inputs', () => {
    const live = createSimulation(pingModel, 8);
    live.run(20);
    const atTwenty = live.snapshot();
    live.send({ type: 'stop' });
    live.run(20);

    const rewound = replay(pingModel, 8, live.inputs(), 19);
    rewound.step();
    expect(rewound.snapshot()).toEqual(atTwenty);
  });
});
