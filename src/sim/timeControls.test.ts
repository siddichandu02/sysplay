/**
 * Play, pause, step and speed: the state machine behind every sandbox's time
 * controls and its change notifications.
 */
import { describe, expect, it, vi } from 'vitest';
import { createTimeControls, SPEEDS } from './timeControls';

function setup(initial?: Parameters<typeof createTimeControls>[1]) {
  const target = { step: vi.fn(), reset: vi.fn() };
  const controls = createTimeControls(target, initial);
  const listener = vi.fn();
  controls.subscribe(listener);
  return { target, controls, listener };
}

describe('createTimeControls', () => {
  it('starts playing at real time', () => {
    const { controls } = setup();
    expect(controls.getState()).toEqual({ playing: true, speed: 1 });
    expect(controls.rate()).toBe(1);
  });

  it('runs at zero rate while paused and keeps the speed', () => {
    const { controls } = setup({ speed: 2 });
    controls.pause();
    expect(controls.rate()).toBe(0);
    controls.toggle();
    expect(controls.rate()).toBe(2);
  });

  it('pauses and moves exactly one tick on step', () => {
    const { controls, target } = setup();
    controls.step();
    controls.step();
    expect(controls.getState().playing).toBe(false);
    expect(target.step).toHaveBeenCalledTimes(2);
  });

  it('walks through the speeds and stops at both ends', () => {
    const { controls } = setup({ speed: SPEEDS[0] });
    controls.slower();
    expect(controls.getState().speed).toBe(SPEEDS[0]);
    for (let i = 0; i < SPEEDS.length + 2; i += 1) controls.faster();
    expect(controls.getState().speed).toBe(SPEEDS[SPEEDS.length - 1]);
  });

  it('notifies only on real changes, with a new state object', () => {
    const { controls, listener } = setup();
    const before = controls.getState();
    controls.play();
    controls.setSpeed(1);
    expect(listener).not.toHaveBeenCalled();
    controls.setSpeed(4);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(controls.getState()).not.toBe(before);
  });

  it('resets the target and its own state', () => {
    const { controls, target } = setup({ playing: false, speed: 0.5 });
    controls.play();
    controls.setSpeed(4);
    controls.reset();
    expect(target.reset).toHaveBeenCalledTimes(1);
    expect(controls.getState()).toEqual({ playing: false, speed: 0.5 });
  });

  it('stops notifying after unsubscribe', () => {
    const { controls } = setup();
    const listener = vi.fn();
    const unsubscribe = controls.subscribe(listener);
    unsubscribe();
    controls.pause();
    expect(listener).not.toHaveBeenCalled();
  });
});
