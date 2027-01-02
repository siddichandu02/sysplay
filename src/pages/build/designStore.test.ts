/**
 * The design board's store: first visit, saved and broken saves, undo and redo
 * limits, a separate design per scenario and edits made in another tab.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { addPart, EMPTY_DESIGN, STARTER_DESIGN, type Design } from '../../sim/design';
import { SCENARIOS } from '../../sim/scenarios';
import {
  createDesignStore,
  DESIGN_STORAGE_KEY,
  designStoreFor,
  MAX_UNDO,
  type DesignStore,
} from './designStore';

const withServer = (design: Design): Design => addPart(design, 'server')?.design ?? design;

let store: DesignStore;
/** A page reload: the memory is gone, the storage stays. */
const reload = () => {
  store = createDesignStore(DESIGN_STORAGE_KEY, STARTER_DESIGN);
};

beforeEach(() => {
  localStorage.clear();
  reload();
});

describe('design store', () => {
  it('starts from the example on a first visit', () => {
    expect(store.get().design).toBe(STARTER_DESIGN);
  });

  it('comes back with the saved design, even an empty one', () => {
    store.set(EMPTY_DESIGN);
    reload();
    expect(store.get().design).toEqual(EMPTY_DESIGN);
  });

  it('falls back to the example when the save is broken', () => {
    localStorage.setItem(DESIGN_STORAGE_KEY, '{oops');
    expect(store.get().design).toBe(STARTER_DESIGN);
  });

  it('undoes and redoes edits', () => {
    const next = withServer(STARTER_DESIGN);
    store.set(next);
    expect(store.undo()).toBe(true);
    expect(store.get().design).toBe(STARTER_DESIGN);
    expect(store.undo()).toBe(false);
    expect(store.redo()).toBe(true);
    expect(store.get().design).toBe(next);
    expect(store.redo()).toBe(false);
  });

  it('drops the redo steps after a new edit', () => {
    store.set(EMPTY_DESIGN);
    store.undo();
    store.set(withServer(STARTER_DESIGN));
    expect(store.redo()).toBe(false);
  });

  it('ignores edits that change nothing', () => {
    const listener = vi.fn();
    const stop = store.subscribe(listener);
    store.set(store.get().design);
    expect(listener).not.toHaveBeenCalled();
    store.set(EMPTY_DESIGN);
    expect(listener).toHaveBeenCalledOnce();
    stop();
  });

  it('keeps a limited number of undo steps', () => {
    for (let i = 0; i < MAX_UNDO + 20; i++) store.set({ ...EMPTY_DESIGN });
    expect(store.get().past).toHaveLength(MAX_UNDO);
  });

  it('keeps the design of every scenario apart from the free one', () => {
    const [first, second] = SCENARIOS;
    if (!first || !second) throw new Error('Too few scenarios');
    const own = designStoreFor(null);
    const before = own.get().design;
    expect(designStoreFor(first).get().design).toBe(first.start);
    designStoreFor(first).set(EMPTY_DESIGN);
    expect(own.get().design).toBe(before);
    expect(designStoreFor(second).get().design).toBe(second.start);
    expect(designStoreFor(first)).toBe(designStoreFor(first));
  });

  it('shows an edit from another tab as one undo step, without saving it again', () => {
    const mine = withServer(STARTER_DESIGN);
    store.set(mine);
    const listener = vi.fn();
    const stop = store.subscribe(listener);
    const save = vi.spyOn(Storage.prototype, 'setItem');
    window.dispatchEvent(
      new StorageEvent('storage', {
        key: DESIGN_STORAGE_KEY,
        newValue: JSON.stringify(EMPTY_DESIGN),
        storageArea: window.localStorage,
      }),
    );
    expect(store.get().design).toEqual(EMPTY_DESIGN);
    expect(listener).toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
    save.mockRestore();
    expect(store.undo()).toBe(true);
    expect(store.get().design).toBe(mine);
    stop();
  });
});
