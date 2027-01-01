/**
 * Keyboard shortcuts for a sandbox's time controls:
 *
 * - Space: play or pause
 * - Period: step one tick
 * - [ and ]: slower and faster
 * - R: reset
 *
 * A sandbox listens while focus is inside it. The one main sandbox on a
 * lesson page also listens while nothing in particular has focus (the page
 * itself, or a heading focus was moved to), so a learner can press Space
 * straight after the page loads. Keys typed into a
 * field, or Space on a button or link (which the browser uses to press it),
 * are left alone.
 */
import { useEffect, type RefObject } from 'react';
import type { TimeControls } from '../sim/timeControls';

/** What a shortcut does. */
export type TimeAction = 'toggle' | 'step' | 'slower' | 'faster' | 'reset';

/** Keys (as `KeyboardEvent.key`) and what they do. */
export const TIME_SHORTCUTS: Readonly<Record<string, TimeAction>> = {
  ' ': 'toggle',
  '.': 'step',
  '[': 'slower',
  ']': 'faster',
  r: 'reset',
  R: 'reset',
};

/** The shortcuts as the help sheet lists them, in reading order. */
export const SHORTCUT_HELP: readonly { keys: string; label: string }[] = [
  { keys: 'Space', label: 'Play or pause' },
  { keys: '.', label: 'Step one tick' },
  { keys: '[ ]', label: 'Slower, faster' },
  { keys: 'R', label: 'Reset' },
];

/** Elements where typing means typing, not a shortcut. */
const TYPING_SELECTOR = 'input:not([type="range"]), textarea, select, [contenteditable="true"]';
/** Elements the browser activates with Space. */
const PRESSABLE_SELECTOR = 'button, a[href], [role="button"], [role="switch"], [role="radio"]';

/** Whether a key press on `target` is someone typing text, not a shortcut. */
export function isTypingTarget(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest(TYPING_SELECTOR) !== null;
}

/** The part of a key event the shortcut logic looks at. */
export interface ShortcutKey {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  target: EventTarget | null;
}

/** Which action a key press means, or null if it should be left to the page. */
export function timeActionFor(event: ShortcutKey): TimeAction | null {
  if (event.ctrlKey || event.metaKey || event.altKey) return null;
  const action = TIME_SHORTCUTS[event.key];
  if (!action) return null;
  const target = event.target instanceof Element ? event.target : null;
  if (isTypingTarget(target)) return null;
  if (action === 'toggle' && target?.closest(PRESSABLE_SELECTOR)) return null;
  return action;
}

/** A sheet or other modal dialog: keys pressed in it belong to it, not the page behind. */
const MODAL_SELECTOR = '[aria-modal="true"]';

/**
 * Whether focus is on nothing the learner can operate: the page itself, or a
 * heading or section that was only focused to say where they are. A modal
 * dialog's own panel (focused by a click on its text) doesn't count.
 */
export function isPageFocus(target: EventTarget | null): boolean {
  if (target === document.body || target === document.documentElement) return true;
  return (
    target instanceof HTMLElement &&
    target.getAttribute('tabindex') === '-1' &&
    target.closest(MODAL_SELECTOR) === null &&
    !target.matches(`${PRESSABLE_SELECTOR}, input, textarea, select`)
  );
}

/** Runs `action` on `controls`. */
export function runTimeAction(controls: TimeControls, action: TimeAction): void {
  const run: Record<TimeAction, () => void> = {
    toggle: controls.toggle,
    step: controls.step,
    slower: controls.slower,
    faster: controls.faster,
    reset: controls.reset,
  };
  run[action]();
}

/** Options for {@link useTimeShortcuts}. */
export interface TimeShortcutOptions {
  /** Also react when focus is on the page itself, not inside `scope`. One per page. */
  global?: boolean;
}

/** Wires the time shortcuts to `controls` while focus is inside `scope`. */
export function useTimeShortcuts(
  controls: TimeControls,
  scope: RefObject<HTMLElement | null>,
  { global = false }: TimeShortcutOptions = {},
): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      const target = event.target instanceof Node ? event.target : null;
      const inside = target !== null && (scope.current?.contains(target) ?? false);
      if (!inside && !(global && isPageFocus(target))) return;
      const action = timeActionFor(event);
      // Holding a key repeats step and speed changes, but not play/pause or reset.
      if (!action || (event.repeat && (action === 'toggle' || action === 'reset'))) return;
      // Space would otherwise scroll the page.
      event.preventDefault();
      runTimeAction(controls, action);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [controls, scope, global]);
}
