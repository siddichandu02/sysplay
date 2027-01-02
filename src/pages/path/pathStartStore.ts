/**
 * Remembers where the learner said they want to begin the learning path.
 * It only changes what the path page highlights, so it lives in its own key
 * next to the saved progress, and losing it (private windows, cleared
 * storage) just falls back to the beginning.
 */
import { findPathStart, type PathStart } from '../../lessons/path';
import { watchOtherTabs } from '../../ui/otherTabs';

/** localStorage key for the chosen start. */
export const PATH_START_STORAGE_KEY = 'sysplay.pathStart';

/** The saved start, or the first one. */
export function readPathStart(): PathStart {
  try {
    return findPathStart(localStorage.getItem(PATH_START_STORAGE_KEY));
  } catch {
    return findPathStart(null);
  }
}

/** Saves the chosen start; quietly does nothing where storage is blocked. */
export function savePathStart(start: PathStart): void {
  try {
    localStorage.setItem(PATH_START_STORAGE_KEY, start.id);
  } catch {
    // Nothing to do: the choice just won't survive a reload.
  }
}

/**
 * Calls `onChange` when the start is changed in another open tab, so the path
 * page there follows. Returns the function that stops listening.
 */
export function watchPathStart(onChange: (start: PathStart) => void): () => void {
  return watchOtherTabs(PATH_START_STORAGE_KEY, (id) => onChange(findPathStart(id)));
}
