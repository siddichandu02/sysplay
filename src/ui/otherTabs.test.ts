/**
 * Other tabs: only changes to the watched key (or a full clear) reach the
 * callback, and stopping really stops.
 */
import { describe, expect, it, vi } from 'vitest';
import { watchOtherTabs } from './otherTabs';

function fire(key: string | null, newValue: string | null) {
  window.dispatchEvent(
    new StorageEvent('storage', { key, newValue, storageArea: window.localStorage }),
  );
}

describe('watchOtherTabs', () => {
  it('passes on the new value of the watched key', () => {
    const onChange = vi.fn();
    const stop = watchOtherTabs('sysplay.test', onChange);
    fire('sysplay.test', 'two');
    fire('sysplay.other', 'nope');
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith('two');
    stop();
  });

  it('treats a full clear as removed', () => {
    const onChange = vi.fn();
    const stop = watchOtherTabs('sysplay.test', onChange);
    fire(null, null);
    expect(onChange).toHaveBeenCalledWith(null);
    stop();
  });

  it('ignores session storage and stops when asked', () => {
    const onChange = vi.fn();
    const stop = watchOtherTabs('sysplay.test', onChange);
    window.dispatchEvent(
      new StorageEvent('storage', {
        key: 'sysplay.test',
        newValue: 'x',
        storageArea: window.sessionStorage,
      }),
    );
    stop();
    fire('sysplay.test', 'y');
    expect(onChange).not.toHaveBeenCalled();
  });
});
