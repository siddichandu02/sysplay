/**
 * The learner's designs, kept outside React with their undo history and saved
 * to localStorage after every edit. Edits hand in a whole new design (see
 * src/sim/design.ts); handing back the same object means nothing happened and
 * leaves no undo step.
 *
 * There is one store for designing freely and one per scenario, so working on
 * a scenario never touches the learner's own design.
 *
 * An edit made in another open tab shows up here as one more undo step, so
 * the last edit wins in every tab and none of them quietly saves an older copy
 * over it.
 */
import { watchOtherTabs } from '../../ui/otherTabs';
import { parseDesign, STARTER_DESIGN, type Design } from '../../sim/design';
import type { Scenario } from '../../sim/scenarios';

/** localStorage key for the free design. Scenarios add their id to it. */
export const DESIGN_STORAGE_KEY = 'sysplay.design';

/** Undo steps kept; older ones are forgotten. */
export const MAX_UNDO = 100;

/** A design and what can be undone or redone. */
export interface DesignHistory {
  readonly design: Design;
  readonly past: readonly Design[];
  readonly future: readonly Design[];
}

/** One saved design with its history. */
export interface DesignStore {
  /** What a first visit starts from, and what "Load the example" brings back. */
  readonly start: Design;
  get(): DesignHistory;
  /** Replaces the design, adding an undo step. */
  set(design: Design): void;
  /** Goes back one edit. Returns false when there is nothing to undo. */
  undo(): boolean;
  /** Repeats the edit that was undone last. Returns false when there is none. */
  redo(): boolean;
  /** Calls `listener` after every change; returns the unsubscribe function. */
  subscribe(listener: () => void): () => void;
}

/** Creates the store for the design saved under `key`. */
export function createDesignStore(key: string, start: Design): DesignStore {
  const listeners = new Set<() => void>();
  let history: DesignHistory | null = null;

  const readSaved = (): Design | null => {
    try {
      return parseDesign(localStorage.getItem(key));
    } catch {
      return null;
    }
  };
  const publish = (next: DesignHistory) => {
    history = next;
    try {
      localStorage.setItem(key, JSON.stringify(next.design));
    } catch {
      // Private mode or full storage: the design still holds for this visit.
    }
    listeners.forEach((listener) => listener());
  };
  const get = () => (history ??= { design: readSaved() ?? start, past: [], future: [] });

  watchOtherTabs(key, (text) => {
    // Not read yet: the first get() will read the new copy anyway.
    if (history === null) return;
    const theirs = text === null ? start : parseDesign(text);
    if (!theirs) return;
    const { design: old, past } = history;
    // Not saved again here: the other tab already did.
    history = { design: theirs, past: [...past, old].slice(-MAX_UNDO), future: [] };
    listeners.forEach((listener) => listener());
  });

  return {
    start,
    get,
    set(design) {
      const { design: old, past } = get();
      if (design === old) return;
      publish({ design, past: [...past, old].slice(-MAX_UNDO), future: [] });
    },
    undo() {
      const { design, past, future } = get();
      const previous = past.at(-1);
      if (!previous) return false;
      publish({ design: previous, past: past.slice(0, -1), future: [design, ...future] });
      return true;
    },
    redo() {
      const { design, past, future } = get();
      const [next, ...rest] = future;
      if (!next) return false;
      publish({ design: next, past: [...past, design], future: rest });
      return true;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

const stores = new Map<string, DesignStore>();

/** The store for a scenario, or for the free design. The same one every time, so undo survives leaving the page. */
export function designStoreFor(scenario: Scenario | null): DesignStore {
  const key = scenario ? `${DESIGN_STORAGE_KEY}.${scenario.id}` : DESIGN_STORAGE_KEY;
  let store = stores.get(key);
  if (!store) {
    store = createDesignStore(key, scenario?.start ?? STARTER_DESIGN);
    stores.set(key, store);
  }
  return store;
}
