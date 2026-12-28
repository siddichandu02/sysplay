/**
 * Fixed-step loop: one tick per tick length at any speed, the leftover as
 * alpha, and no burst of catch-up ticks after a stall or a pause.
 */
import { describe, expect, it } from 'vitest';
import { createFixedStepLoop, MAX_TICKS_PER_FRAME, type FrameScheduler } from './fixedStepLoop';

/** A scheduler driven by hand: `advance(ms)` runs the pending frame. */
function manualScheduler() {
  let pending: ((timeMs: number) => void) | null = null;
  let now = 0;
  const scheduler: FrameScheduler = {
    request(callback) {
      pending = callback;
      return 1;
    },
    cancel() {
      pending = null;
    },
  };
  return {
    scheduler,
    advance(ms: number) {
      now += ms;
      const callback = pending;
      pending = null;
      callback?.(now);
    },
  };
}

describe('createFixedStepLoop', () => {
  it('ticks once per tick length and passes the leftover as alpha', () => {
    const clock = manualScheduler();
    let ticks = 0;
    const alphas: number[] = [];
    const loop = createFixedStepLoop({
      tickMs: 50,
      tick: () => (ticks += 1),
      draw: (alpha) => alphas.push(alpha),
      scheduler: clock.scheduler,
    });
    loop.start();
    clock.advance(16); // first frame only sets the clock
    clock.advance(60);
    clock.advance(65);
    expect(ticks).toBe(2);
    expect(alphas.at(-1)).toBeCloseTo(0.5);
  });

  it('runs faster with a higher speed', () => {
    const clock = manualScheduler();
    let ticks = 0;
    const loop = createFixedStepLoop({
      tickMs: 50,
      tick: () => (ticks += 1),
      draw: () => undefined,
      speed: () => 2,
      scheduler: clock.scheduler,
    });
    loop.start();
    clock.advance(0);
    clock.advance(100);
    expect(ticks).toBe(4);
  });

  it('skips ahead after a long stall instead of bursting', () => {
    const clock = manualScheduler();
    let ticks = 0;
    const loop = createFixedStepLoop({
      tickMs: 50,
      tick: () => (ticks += 1),
      draw: () => undefined,
      scheduler: clock.scheduler,
    });
    loop.start();
    clock.advance(0);
    clock.advance(5000);
    expect(ticks).toBe(MAX_TICKS_PER_FRAME);
    clock.advance(50);
    expect(ticks).toBe(MAX_TICKS_PER_FRAME + 1);
  });

  it('does not count paused time when restarted', () => {
    const clock = manualScheduler();
    let ticks = 0;
    const loop = createFixedStepLoop({
      tickMs: 50,
      tick: () => (ticks += 1),
      draw: () => undefined,
      scheduler: clock.scheduler,
    });
    loop.start();
    clock.advance(0);
    loop.stop();
    expect(loop.running).toBe(false);
    clock.advance(10_000);
    loop.start();
    clock.advance(0);
    clock.advance(50);
    expect(ticks).toBe(1);
  });
});
