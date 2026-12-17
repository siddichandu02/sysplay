/**
 * A simulation ready to draw: the running model, its time controls and the
 * last two snapshots the renderer blends between. Every live scene (the home
 * hero, each lesson's sandbox) starts from one of these, so stepping and
 * resetting behave the same everywhere.
 *
 * It lives outside React on purpose: the render loop owns it and mutates it
 * every tick, and components only hold on to it (`useState(() => createSimRun(...))`).
 */
import { createTimeControls, type TimeControls } from '../sim/timeControls';

/** The little a model wrapper needs to offer to be run and drawn. */
export interface Steppable<V> {
  /** Advances one sim tick. */
  tick(): void;
  /** Current state, safe to keep. */
  snapshot(): V;
  readonly sim: { reset(): void };
}

/** A running model plus what the renderer needs to interpolate it. */
export interface SimRun<M extends Steppable<V>, V> {
  readonly model: M;
  readonly controls: TimeControls;
  /**
   * The previous and current snapshots. Before the first tick both are the
   * starting state, so a canvas scrolled into view draws the system at once.
   */
  frames: { previous: V; current: V };
  /** One sim tick, keeping the previous snapshot for interpolation. */
  advance(): void;
}

/** Hooks a scene can hang off the run. */
export interface SimRunHooks<V> {
  /** Runs after every tick with the new snapshot, e.g. to sample a chart. */
  onTick?(snapshot: V): void;
  /** Runs after a reset has cleared the sim and the frames. */
  onReset?(): void;
}

/** Wraps `model` with time controls and interpolation frames. */
export function createSimRun<M extends Steppable<V>, V>(
  model: M,
  hooks: SimRunHooks<V> = {},
): SimRun<M, V> {
  const still = () => {
    const snapshot = model.snapshot();
    return { previous: snapshot, current: snapshot };
  };
  const run: SimRun<M, V> = {
    model,
    frames: still(),
    advance() {
      const { current } = run.frames;
      model.tick();
      run.frames = { previous: current, current: model.snapshot() };
      hooks.onTick?.(run.frames.current);
    },
    controls: createTimeControls({
      step: () => run.advance(),
      reset: () => {
        model.sim.reset();
        run.frames = still();
        hooks.onReset?.();
      },
    }),
  };
  return run;
}
