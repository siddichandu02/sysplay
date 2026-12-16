/**
 * Time controls for a sandbox: play, pause, step, speed and reset. This is a
 * small store with no React and no DOM. The render loop asks it for `rate()`
 * every frame (0 while paused) and the control bar subscribes to redraw, so
 * one object keeps the buttons, the keyboard shortcuts and the loop in sync.
 *
 * Stepping and resetting are delegated: the owner passes callbacks that move
 * the simulation (and refresh whatever the renderer keeps), so this module
 * never needs to know which model it is driving.
 */

/** Speeds a learner can pick, slowest first. 1 is real time. */
export const SPEEDS = [0.25, 0.5, 1, 2, 4] as const;

/** One of {@link SPEEDS}. */
export type Speed = (typeof SPEEDS)[number];

/** What the controls show. */
export interface TimeState {
  readonly playing: boolean;
  readonly speed: Speed;
}

/** What the controls drive. */
export interface TimeControlTarget {
  /** Advances the simulation by exactly one tick. */
  step(): void;
  /** Puts the simulation back to its starting state. */
  reset(): void;
}

/** Play, pause, step, speed and reset for one simulation. */
export interface TimeControls {
  getState(): TimeState;
  /** Calls `listener` after every change; returns an unsubscribe function. */
  subscribe(listener: () => void): () => void;
  play(): void;
  pause(): void;
  toggle(): void;
  /** Pauses (if needed) and advances one tick, for watching a step at a time. */
  step(): void;
  setSpeed(speed: Speed): void;
  /** Next speed up; stays put at the top. */
  faster(): void;
  /** Next speed down; stays put at the bottom. */
  slower(): void;
  /** Resets the simulation and the controls to how they started. */
  reset(): void;
  /** How fast simulated time should run right now: 0 while paused. */
  rate(): number;
}

/** Creates time controls for `target`. Starts playing at real time unless told otherwise. */
export function createTimeControls(
  target: TimeControlTarget,
  initial: Partial<TimeState> = {},
): TimeControls {
  const start: TimeState = { playing: initial.playing ?? true, speed: initial.speed ?? 1 };
  let state = start;
  const listeners = new Set<() => void>();

  function set(next: Partial<TimeState>): void {
    const merged = { ...state, ...next };
    if (merged.playing === state.playing && merged.speed === state.speed) return;
    // A new object on every change, so useSyncExternalStore sees it.
    state = merged;
    for (const listener of listeners) listener();
  }

  function shiftSpeed(by: number): void {
    const index = SPEEDS.indexOf(state.speed);
    const next = SPEEDS[Math.min(SPEEDS.length - 1, Math.max(0, index + by))];
    if (next !== undefined) set({ speed: next });
  }

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    play: () => set({ playing: true }),
    pause: () => set({ playing: false }),
    toggle: () => set({ playing: !state.playing }),
    step() {
      set({ playing: false });
      target.step();
    },
    setSpeed: (speed) => set({ speed }),
    faster: () => shiftSpeed(1),
    slower: () => shiftSpeed(-1),
    reset() {
      target.reset();
      set(start);
    },
    rate: () => (state.playing ? state.speed : 0),
  };
}
