/**
 * Undo and redo keys for the design board: Ctrl+Z, Ctrl+Shift+Z and Ctrl+Y
 * (Cmd on a Mac). They work anywhere on the page, except while the visitor is
 * typing (the search field keeps its own undo) or a sheet covers the board,
 * where a change behind the sheet would go unseen.
 */
import { isTypingTarget, type ShortcutKey } from '../../ui/timeShortcuts';

/** What a history key does. */
export type HistoryAction = 'undo' | 'redo';

/**
 * Which history action a key press means, or null if it isn't one.
 * `sheetOpen` says whether the palette or shortcuts sheet is showing.
 */
export function historyActionFor(
  event: ShortcutKey & { shiftKey: boolean },
  sheetOpen: boolean,
): HistoryAction | null {
  if (!event.ctrlKey && !event.metaKey) return null;
  if (event.altKey || sheetOpen || isTypingTarget(event.target)) return null;
  const key = event.key.toLowerCase();
  if (key === 'z') return event.shiftKey ? 'redo' : 'undo';
  if (key === 'y' && !event.shiftKey) return 'redo';
  return null;
}
