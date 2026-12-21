/**
 * The learner's design, kept outside React with its undo history and saved
 * to localStorage after every edit. Edits hand in a whole new design (see
 * src/sim/design.ts); handing back the same object means nothing happened and
 * leaves no undo step.
 */
import { parseDesign, STARTER_DESIGN, type Design } from '../../sim/design';

/** localStorage key for the design. */
export const DESIGN_STORAGE_KEY = 'sysplay.design';

/** Undo steps kept; older ones are forgotten. */
export const MAX_UNDO = 100;

/** The design and what can be undone or redone. */
export interface DesignHistory {
  readonly design: Design;
  readonly past: readonly Design[];
  readonly future: readonly Design[];
}

const listeners = new Set<() => void>();
let history: DesignHistory | null = null;

function readSaved(): Design | null {
  try {
    return parseDesign(localStorage.getItem(DESIGN_STORAGE_KEY));
  } catch {
    return null;
  }
}

function publish(next: DesignHistory): void {
  history = next;
  try {
    localStorage.setItem(DESIGN_STORAGE_KEY, JSON.stringify(next.design));
  } catch {
    // Private mode or full storage: the design still holds for this visit.
  }
  listeners.forEach((listener) => listener());
}

/** The current state. First visits start from the small example app. */
export function getDesignHistory(): DesignHistory {
  history ??= { design: readSaved() ?? STARTER_DESIGN, past: [], future: [] };
  return history;
}

/** Replaces the design, adding an undo step. */
export function setDesign(design: Design): void {
  const { design: old, past } = getDesignHistory();
  if (design === old) return;
  publish({ design, past: [...past, old].slice(-MAX_UNDO), future: [] });
}

/** Goes back one edit. Returns false when there is nothing to undo. */
export function undoDesign(): boolean {
  const { design, past, future } = getDesignHistory();
  const previous = past.at(-1);
  if (!previous) return false;
  publish({ design: previous, past: past.slice(0, -1), future: [design, ...future] });
  return true;
}

/** Repeats the edit that was undone last. Returns false when there is none. */
export function redoDesign(): boolean {
  const { design, past, future } = getDesignHistory();
  const [next, ...rest] = future;
  if (!next) return false;
  publish({ design: next, past: [...past, design], future: rest });
  return true;
}

/** Calls `listener` after every change; returns the unsubscribe function. */
export function subscribeDesign(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Forgets what is in memory, so the next read comes from storage. For tests. */
export function reloadDesign(): void {
  history = null;
}
