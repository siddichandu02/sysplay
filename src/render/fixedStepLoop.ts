/**
 * Fixed-step render loop. The simulation advances in fixed ticks while
 * drawing happens every display frame; each draw gets `alpha`, how far we
 * are between the last tick and the next, so the renderer can interpolate.
 * The result: motion is smooth at 60 or 120 Hz even when the sim ticks at 20.
 *
 * Frame scheduling is injectable so the loop can be tested without a browser.
 */

/** Frame scheduler; defaults to requestAnimationFrame. */
export interface FrameScheduler {
  request(callback: (timeMs: number) => void): number;
  cancel(handle: number): void;
}

/** Options for {@link createFixedStepLoop}. */
export interface FixedStepLoopOptions {
  /** Simulated milliseconds per tick. */
  tickMs: number;
  /** Advances the simulation by one tick. */
  tick: () => void;
  /**
   * Draws a frame. `alpha` is in [0, 1): 0 is exactly on the last tick.
   * `frameMs` is real time since the previous frame, for visual easing.
   */
  draw: (alpha: number, frameMs: number) => void;
  /** Multiplies simulated time; 2 runs twice as fast. Default 1. */
  speed?: () => number;
  scheduler?: FrameScheduler;
}

/** A loop that can be started and stopped any number of times. */
export interface FixedStepLoop {
  start(): void;
  stop(): void;
  readonly running: boolean;
}

/**
 * Most ticks run in one frame. After a long stall (a slow device, a
 * debugger) the sim skips ahead instead of fast-forwarding in a burst.
 */
export const MAX_TICKS_PER_FRAME = 5;

const browserScheduler: FrameScheduler = {
  request: (callback) => requestAnimationFrame(callback),
  cancel: (handle) => cancelAnimationFrame(handle),
};

/** Creates a fixed-step loop. It does nothing until `start()`. */
export function createFixedStepLoop(options: FixedStepLoopOptions): FixedStepLoop {
  const { tickMs, tick, draw, speed = () => 1, scheduler = browserScheduler } = options;
  let handle: number | null = null;
  let lastTimeMs: number | null = null;
  let accumulatorMs = 0;

  function frame(timeMs: number): void {
    const frameMs = lastTimeMs === null ? 0 : timeMs - lastTimeMs;
    lastTimeMs = timeMs;
    accumulatorMs += frameMs * speed();

    let ticks = 0;
    while (accumulatorMs >= tickMs && ticks < MAX_TICKS_PER_FRAME) {
      tick();
      accumulatorMs -= tickMs;
      ticks += 1;
    }
    if (ticks === MAX_TICKS_PER_FRAME) accumulatorMs %= tickMs;

    draw(accumulatorMs / tickMs, frameMs);
    handle = scheduler.request(frame);
  }

  return {
    start() {
      if (handle !== null) return;
      // Resuming after a pause must not count the paused time.
      lastTimeMs = null;
      handle = scheduler.request(frame);
    },
    stop() {
      if (handle === null) return;
      scheduler.cancel(handle);
      handle = null;
    },
    get running() {
      return handle !== null;
    },
  };
}
