/**
 * Design board undo and redo keys: the three combinations, and the places
 * they stay out of (text fields, open sheets, other shortcuts).
 */
import { describe, expect, it } from 'vitest';
import type { ShortcutKey } from '../../ui/timeShortcuts';
import { historyActionFor } from './historyKeys';

function key(overrides: Partial<ShortcutKey & { shiftKey: boolean }>) {
  return {
    key: 'z',
    ctrlKey: true,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    target: null,
    ...overrides,
  };
}

describe('historyActionFor', () => {
  it('maps Ctrl or Cmd with Z, Shift+Z and Y', () => {
    expect(historyActionFor(key({}), false)).toBe('undo');
    expect(historyActionFor(key({ ctrlKey: false, metaKey: true }), false)).toBe('undo');
    expect(historyActionFor(key({ key: 'Z', shiftKey: true }), false)).toBe('redo');
    expect(historyActionFor(key({ key: 'y' }), false)).toBe('redo');
  });

  it('needs Ctrl or Cmd, and leaves other combinations alone', () => {
    expect(historyActionFor(key({ ctrlKey: false }), false)).toBeNull();
    expect(historyActionFor(key({ altKey: true }), false)).toBeNull();
    expect(historyActionFor(key({ key: 'k' }), false)).toBeNull();
  });

  it('leaves undo to a text field being typed in', () => {
    const search = document.createElement('input');
    const slider = Object.assign(document.createElement('input'), { type: 'range' });
    expect(historyActionFor(key({ target: search }), false)).toBeNull();
    expect(historyActionFor(key({ target: slider }), false)).toBe('undo');
  });

  it('does nothing to the board while a sheet covers it', () => {
    expect(historyActionFor(key({}), true)).toBeNull();
    expect(historyActionFor(key({ key: 'y' }), true)).toBeNull();
  });
});
