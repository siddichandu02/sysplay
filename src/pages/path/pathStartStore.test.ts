/**
 * The learning path start: saved and read back, and a change made in another
 * tab reaches the page.
 */
import { describe, expect, it, vi } from 'vitest';
import { PATH_STARTS } from '../../lessons/path';
import {
  PATH_START_STORAGE_KEY,
  readPathStart,
  savePathStart,
  watchPathStart,
} from './pathStartStore';

describe('path start store', () => {
  it('reads back what was saved', () => {
    const last = PATH_STARTS.at(-1);
    if (!last) throw new Error('no path starts');
    savePathStart(last);
    expect(readPathStart()).toBe(last);
    localStorage.clear();
    expect(readPathStart()).toBe(PATH_STARTS[0]);
  });

  it('passes on a start chosen in another tab', () => {
    const onChange = vi.fn();
    const stop = watchPathStart(onChange);
    const other = PATH_STARTS[1];
    if (!other) throw new Error('needs two path starts');
    window.dispatchEvent(
      new StorageEvent('storage', {
        key: PATH_START_STORAGE_KEY,
        newValue: other.id,
        storageArea: window.localStorage,
      }),
    );
    expect(onChange).toHaveBeenCalledWith(other);
    stop();
  });
});
