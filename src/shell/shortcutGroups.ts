/**
 * Every key SysPlay listens to, grouped by where it works, for the shortcuts
 * sheet. The sandbox keys come straight from the time controls, so the sheet
 * and the little hint card next to the controls can't disagree. The other
 * groups mirror code elsewhere; the comment on each says where.
 */
import { SHORTCUT_HELP } from '../ui/timeShortcuts';

/** One key or key combination and what it does. */
export interface ShortcutLine {
  /** The keys, each one drawn as its own key cap. */
  readonly keys: readonly string[];
  readonly label: string;
}

/** Shortcuts that work in one place. */
export interface ShortcutGroup {
  readonly title: string;
  readonly lines: readonly ShortcutLine[];
}

/** Whether the visitor is on a Mac, where Cmd takes the place of Ctrl. */
export function isMac(): boolean {
  return typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
}

/** The name of the key that goes with K, Z and Y. */
export function modKey(): string {
  return isMac() ? '⌘' : 'Ctrl';
}

/** All groups, most general first. */
export function shortcutGroups(): readonly ShortcutGroup[] {
  const mod = modKey();
  return [
    {
      // useGlobalKeys
      title: 'Anywhere',
      lines: [
        { keys: [mod, 'K'], label: 'Search lessons and pages' },
        { keys: ['/'], label: 'Search, too' },
        { keys: ['?'], label: 'Show these shortcuts' },
        { keys: ['Esc'], label: 'Close this sheet' },
      ],
    },
    {
      // timeShortcuts.ts, used by every sandbox and the design board.
      title: 'Lesson sandboxes',
      lines: SHORTCUT_HELP.map(({ keys, label }) => ({ keys: keys.split(' '), label })),
    },
    {
      // StorySection.tsx
      title: 'Lesson stories',
      lines: [{ keys: ['←', '→'], label: 'Previous or next step' }],
    },
    {
      // BoardPart.tsx and Board.tsx.
      title: 'Design board, on a component',
      lines: [
        { keys: ['←', '↑', '→', '↓'], label: 'Move it' },
        { keys: ['C'], label: 'Connect it to another component' },
        { keys: ['B'], label: 'Break or repair it' },
        { keys: ['Delete'], label: 'Remove it' },
        { keys: ['Esc'], label: 'Let go of it' },
      ],
    },
    {
      // historyKeys.ts: anywhere on the board page, except in a text field.
      title: 'Design board, anywhere',
      lines: [
        { keys: [mod, 'Z'], label: 'Undo' },
        { keys: [mod, 'Shift', 'Z'], label: 'Redo' },
        { keys: [mod, 'Y'], label: 'Redo, too' },
      ],
    },
  ];
}
