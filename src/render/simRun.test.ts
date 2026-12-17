import { describe, expect, it, vi } from 'vitest';
import { createSimRun, type Steppable } from './simRun';

/** A counter that pretends to be a model. */
function counter(): Steppable<number> & { value: number } {
  const model = {
    value: 0,
    tick: () => {
      model.value += 1;
    },
    snapshot: () => model.value,
    sim: {
      reset: () => {
        model.value = 0;
      },
    },
  };
  return model;
}

describe('sim run', () => {
  it('starts with both frames at the starting state', () => {
    const run = createSimRun(counter());
    expect(run.frames).toEqual({ previous: 0, current: 0 });
  });

  it('keeps the previous frame and reports each tick', () => {
    const onTick = vi.fn();
    const run = createSimRun(counter(), { onTick });
    run.advance();
    run.advance();
    expect(run.frames).toEqual({ previous: 1, current: 2 });
    expect(onTick).toHaveBeenLastCalledWith(2);
  });

  it('steps and resets through its time controls', () => {
    const onReset = vi.fn();
    const run = createSimRun(counter(), { onReset });
    run.controls.step();
    expect(run.frames.current).toBe(1);
    run.controls.reset();
    expect(run.frames).toEqual({ previous: 0, current: 0 });
    expect(onReset).toHaveBeenCalledOnce();
  });
});
