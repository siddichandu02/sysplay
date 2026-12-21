/**
 * Site-wide keys: Ctrl+K (Cmd+K on a Mac) and "/" open the command palette,
 * "?" opens the shortcuts sheet. Ctrl+K works even while typing, as it does
 * in most apps; the single keys only when focus isn't in a text field, so
 * nobody loses a "?" they meant to type.
 */
import { useEffect } from 'react';
import { isTypingTarget, type ShortcutKey } from '../ui/timeShortcuts';
import { openSheetNow, setSheet, toggleSheet, type Sheet } from './sheets';

/** What a key press does to the sheets, or null if it isn't ours. */
export function sheetKeyFor(
  event: ShortcutKey & { shiftKey?: boolean },
): { sheet: Sheet; toggle: boolean } | null {
  const key = event.key.toLowerCase();
  if ((event.ctrlKey || event.metaKey) && !event.altKey && key === 'k') {
    return { sheet: 'palette', toggle: true };
  }
  if (event.ctrlKey || event.metaKey || event.altKey || isTypingTarget(event.target)) return null;
  if (key === '/') return { sheet: 'palette', toggle: false };
  if (key === '?') return { sheet: 'shortcuts', toggle: false };
  return null;
}

/** Listens for the site-wide keys. Mount once, at the top of the app. */
export function useGlobalKeys(): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat) return;
      const match = sheetKeyFor(event);
      if (!match) return;
      // "/" and "?" inside an open sheet belong to it (the palette's search field).
      if (!match.toggle && openSheetNow() !== null) return;
      event.preventDefault();
      if (match.toggle) toggleSheet(match.sheet);
      else setSheet(match.sheet);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}
