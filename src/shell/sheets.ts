/**
 * Which site-wide sheet is open: the command palette, the shortcuts sheet or
 * neither. A tiny store instead of React state, because the header button,
 * the global keys and the palette's own actions all open them, and only one
 * may be open at a time.
 */
import { useSyncExternalStore } from 'react';

/** The sheets that can be open. */
export type Sheet = 'palette' | 'shortcuts';

let open: Sheet | null = null;
const listeners = new Set<() => void>();

/** The open sheet, or null. */
export function openSheetNow(): Sheet | null {
  return open;
}

/** Opens `sheet` (closing any other), or closes everything with null. */
export function setSheet(sheet: Sheet | null): void {
  if (sheet === open) return;
  open = sheet;
  listeners.forEach((listener) => listener());
}

/** Opens `sheet`, or closes it if it is already open. */
export function toggleSheet(sheet: Sheet): void {
  setSheet(open === sheet ? null : sheet);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The open sheet, re-rendering when it changes. */
export function useOpenSheet(): Sheet | null {
  return useSyncExternalStore(subscribe, openSheetNow, openSheetNow);
}
