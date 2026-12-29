/**
 * The play, step, speed and reset toolbar of every sandbox, and how it follows
 * changes made by keyboard shortcuts.
 */
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { createTimeControls } from '../sim/timeControls';
import { TimeControlCluster } from './TimeControlCluster';

function setup() {
  const target = { step: vi.fn(), reset: vi.fn() };
  const controls = createTimeControls(target);
  render(<TimeControlCluster controls={controls} />);
  return { controls, target };
}

describe('TimeControlCluster', () => {
  it('is a labelled toolbar', () => {
    setup();
    expect(screen.getByRole('toolbar', { name: 'Simulation time' })).toBeInTheDocument();
  });

  it('pauses and plays from one button', async () => {
    const { controls } = setup();
    await userEvent.click(screen.getByRole('button', { name: 'Pause simulation' }));
    expect(controls.getState().playing).toBe(false);
    await userEvent.click(screen.getByRole('button', { name: 'Play simulation' }));
    expect(controls.getState().playing).toBe(true);
  });

  it('steps one tick and pauses', async () => {
    const { controls, target } = setup();
    await userEvent.click(screen.getByRole('button', { name: 'Step forward one tick' }));
    expect(target.step).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Play simulation' })).toBeInTheDocument();
    expect(controls.getState().playing).toBe(false);
  });

  it('cycles the speed and wraps back to the slowest', async () => {
    const { controls } = setup();
    const speed = () => screen.getByRole('button', { name: /^Speed:/ });
    expect(speed()).toHaveAccessibleName('Speed: normal speed, 1×. Change speed');
    await userEvent.click(speed());
    await userEvent.click(speed());
    expect(controls.getState().speed).toBe(4);
    await userEvent.click(speed());
    expect(controls.getState().speed).toBe(0.25);
    expect(speed()).toHaveAccessibleName('Speed: 0.25 times speed, ¼×. Change speed');
  });

  it('follows changes made elsewhere, like a keyboard shortcut', () => {
    const { controls } = setup();
    act(() => controls.pause());
    expect(screen.getByRole('button', { name: 'Play simulation' })).toBeInTheDocument();
  });
});

describe('TimeControlCluster reset', () => {
  it('only shows reset when asked, and resets the run', async () => {
    const target = { step: vi.fn(), reset: vi.fn() };
    const controls = createTimeControls(target);
    const { rerender } = render(<TimeControlCluster controls={controls} />);
    expect(screen.queryByRole('button', { name: 'Reset simulation' })).toBeNull();

    rerender(<TimeControlCluster controls={controls} withReset />);
    controls.setSpeed(4);
    await userEvent.click(screen.getByRole('button', { name: 'Reset simulation' }));
    expect(target.reset).toHaveBeenCalledTimes(1);
    expect(controls.getState()).toEqual({ playing: true, speed: 1 });
  });
});
