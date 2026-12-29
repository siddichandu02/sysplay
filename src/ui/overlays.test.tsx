/**
 * Toasts, tooltips and the new version notice: how long toasts stay, how many
 * at once, and when a reload is offered.
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_TOAST_MS, dismissToast, getToasts, MAX_TOASTS, showToast } from './toast';
import { Toaster } from './Toaster';
import { Tooltip } from './Tooltip';

afterEach(() => {
  getToasts().forEach((toast) => dismissToast(toast.id));
  vi.useRealTimers();
});

describe('toast store', () => {
  it('drops toasts after their duration, but keeps persistent ones', () => {
    vi.useFakeTimers();
    showToast({ title: 'Saved' });
    showToast({ title: 'Reload', duration: null });
    expect(getToasts()).toHaveLength(2);

    vi.advanceTimersByTime(DEFAULT_TOAST_MS);
    expect(getToasts().map((toast) => toast.title)).toEqual(['Reload']);
  });

  it(`keeps at most ${MAX_TOASTS}, dropping the oldest`, () => {
    for (let i = 1; i <= MAX_TOASTS + 2; i++) showToast({ title: `t${i}` });
    expect(getToasts().map((toast) => toast.title)).toEqual(['t3', 't4', 't5']);
  });
});

describe('Toaster', () => {
  it('shows a toast and runs its action', () => {
    const onClick = vi.fn();
    render(<Toaster />);
    act(() => {
      showToast({ title: 'New version', action: { label: 'Reload', onClick }, duration: null });
    });

    expect(screen.getByRole('status')).toHaveTextContent('New version');
    fireEvent.click(screen.getByRole('button', { name: 'Reload' }));
    expect(onClick).toHaveBeenCalledOnce();
    expect(getToasts()).toHaveLength(0);
  });
});

describe('Tooltip', () => {
  it('describes its trigger and opens on focus', () => {
    render(
      <Tooltip content="Advance one tick">
        <button type="button">Step</button>
      </Tooltip>,
    );
    const button = screen.getByRole('button', { name: 'Step' });
    expect(button).toHaveAccessibleDescription('Advance one tick');

    vi.useFakeTimers();
    act(() => {
      button.focus();
      vi.runAllTimers();
    });
    expect(screen.getAllByText('Advance one tick')).toHaveLength(2);
  });
});

describe('new version notice', () => {
  it('offers a reload once when a chunk fails to load', async () => {
    const { listenForNewVersion } = await import('./newVersion');
    listenForNewVersion();
    const event = new Event('vite:preloadError', { cancelable: true });
    window.dispatchEvent(event);
    window.dispatchEvent(new Event('vite:preloadError', { cancelable: true }));

    expect(event.defaultPrevented).toBe(true);
    expect(getToasts().map((toast) => toast.title)).toEqual(['A new version of SysPlay is out']);
  });
});
