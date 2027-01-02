/**
 * The theme store: dark by default, saved and announced, junk in storage
 * ignored, and no view transition where the browser has none.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  getTheme,
  readStoredTheme,
  setTheme,
  subscribeTheme,
  switchTheme,
  THEME_STORAGE_KEY,
} from './theme';

afterEach(() => {
  document.documentElement.dataset.theme = 'dark';
  localStorage.clear();
});

describe('theme store', () => {
  it('follows a theme picked in another tab without saving it again', () => {
    const listener = vi.fn();
    const unsubscribe = subscribeTheme(listener);
    const save = vi.spyOn(Storage.prototype, 'setItem');
    window.dispatchEvent(
      new StorageEvent('storage', {
        key: THEME_STORAGE_KEY,
        newValue: 'light',
        storageArea: window.localStorage,
      }),
    );
    expect(getTheme()).toBe('light');
    expect(listener).toHaveBeenCalledTimes(1);
    expect(save).not.toHaveBeenCalled();
    save.mockRestore();
    unsubscribe();
  });

  it('defaults to dark', () => {
    delete document.documentElement.dataset.theme;
    expect(getTheme()).toBe('dark');
    expect(readStoredTheme()).toBeNull();
  });

  it('applies, saves and announces a theme', () => {
    const listener = vi.fn();
    const unsubscribe = subscribeTheme(listener);
    setTheme('light');
    unsubscribe();

    expect(document.documentElement.dataset.theme).toBe('light');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');
    expect(readStoredTheme()).toBe('light');
    expect(listener).toHaveBeenCalledOnce();
  });

  it('ignores junk in storage', () => {
    localStorage.setItem(THEME_STORAGE_KEY, 'sepia');
    expect(readStoredTheme()).toBeNull();
  });

  it('switches without a view transition when the browser has none', () => {
    switchTheme('light', { x: 10, y: 10 });
    expect(getTheme()).toBe('light');
  });
});
