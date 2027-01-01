/**
 * Sandbox keyboard shortcuts: which keys drive the time controls, what they
 * leave alone, and when the page itself listens.
 */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useRef } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { createTimeControls, type TimeControls } from '../sim/timeControls';
import { isPageFocus, timeActionFor, useTimeShortcuts, type ShortcutKey } from './timeShortcuts';

function key(overrides: Partial<ShortcutKey>): ShortcutKey {
  return { key: ' ', ctrlKey: false, metaKey: false, altKey: false, target: null, ...overrides };
}

describe('timeActionFor', () => {
  it('maps the documented keys', () => {
    expect(timeActionFor(key({ key: ' ' }))).toBe('toggle');
    expect(timeActionFor(key({ key: '.' }))).toBe('step');
    expect(timeActionFor(key({ key: '[' }))).toBe('slower');
    expect(timeActionFor(key({ key: ']' }))).toBe('faster');
    expect(timeActionFor(key({ key: 'R' }))).toBe('reset');
    expect(timeActionFor(key({ key: 'x' }))).toBeNull();
  });

  it('leaves browser and system shortcuts alone', () => {
    expect(timeActionFor(key({ key: 'r', ctrlKey: true }))).toBeNull();
    expect(timeActionFor(key({ key: 'r', metaKey: true }))).toBeNull();
  });

  it('ignores typing in fields and Space on buttons', () => {
    const input = document.createElement('input');
    const button = document.createElement('button');
    const range = Object.assign(document.createElement('input'), { type: 'range' });
    expect(timeActionFor(key({ key: 'r', target: input }))).toBeNull();
    expect(timeActionFor(key({ key: ' ', target: button }))).toBeNull();
    expect(timeActionFor(key({ key: '.', target: button }))).toBe('step');
    expect(timeActionFor(key({ key: ' ', target: range }))).toBe('toggle');
  });
});

describe('isPageFocus', () => {
  it('counts the page and a heading focused only to say where you are', () => {
    const heading = document.createElement('h2');
    heading.tabIndex = -1;
    expect(isPageFocus(document.body)).toBe(true);
    expect(isPageFocus(heading)).toBe(true);
    expect(isPageFocus(document.createElement('button'))).toBe(false);
  });

  it('leaves a modal dialog to itself, even its own panel', () => {
    const dialog = document.createElement('div');
    dialog.setAttribute('aria-modal', 'true');
    dialog.tabIndex = -1;
    const title = dialog.appendChild(document.createElement('h2'));
    title.tabIndex = -1;
    expect(isPageFocus(dialog)).toBe(false);
    expect(isPageFocus(title)).toBe(false);
  });
});

function Sandbox({ controls, global }: { controls: TimeControls; global?: boolean }) {
  const scope = useRef<HTMLDivElement>(null);
  useTimeShortcuts(controls, scope, { global });
  return (
    <div ref={scope} tabIndex={0} aria-label="Sandbox">
      <span>inside</span>
    </div>
  );
}

function setup(global?: boolean) {
  const target = { step: vi.fn(), reset: vi.fn() };
  const controls = createTimeControls(target);
  render(<Sandbox controls={controls} global={global} />);
  return { controls, target };
}

describe('useTimeShortcuts', () => {
  it('drives the controls while the sandbox has focus', async () => {
    const { controls, target } = setup();
    screen.getByLabelText('Sandbox').focus();
    await userEvent.keyboard(' ');
    expect(controls.getState().playing).toBe(false);
    await userEvent.keyboard('..]');
    expect(target.step).toHaveBeenCalledTimes(2);
    expect(controls.getState().speed).toBe(2);
    await userEvent.keyboard('r');
    expect(target.reset).toHaveBeenCalledTimes(1);
  });

  it('ignores keys on the page unless it is the main sandbox', async () => {
    const scoped = setup();
    await userEvent.keyboard(' ');
    expect(scoped.controls.getState().playing).toBe(true);
  });

  it('listens on the page for the main sandbox', async () => {
    const main = setup(true);
    await userEvent.keyboard(' ');
    expect(main.controls.getState().playing).toBe(false);
  });
});
