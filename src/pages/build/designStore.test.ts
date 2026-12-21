import { beforeEach, describe, expect, it, vi } from 'vitest';
import { addPart, EMPTY_DESIGN, STARTER_DESIGN, type Design } from '../../sim/design';
import {
  DESIGN_STORAGE_KEY,
  getDesignHistory,
  MAX_UNDO,
  redoDesign,
  reloadDesign,
  setDesign,
  subscribeDesign,
  undoDesign,
} from './designStore';

const withServer = (design: Design): Design => addPart(design, 'server')?.design ?? design;

beforeEach(() => {
  localStorage.clear();
  reloadDesign();
});

describe('design store', () => {
  it('starts from the example on a first visit', () => {
    expect(getDesignHistory().design).toBe(STARTER_DESIGN);
  });

  it('comes back with the saved design, even an empty one', () => {
    setDesign(EMPTY_DESIGN);
    reloadDesign();
    expect(getDesignHistory().design).toEqual(EMPTY_DESIGN);
  });

  it('falls back to the example when the save is broken', () => {
    localStorage.setItem(DESIGN_STORAGE_KEY, '{oops');
    expect(getDesignHistory().design).toBe(STARTER_DESIGN);
  });

  it('undoes and redoes edits', () => {
    const next = withServer(STARTER_DESIGN);
    setDesign(next);
    expect(undoDesign()).toBe(true);
    expect(getDesignHistory().design).toBe(STARTER_DESIGN);
    expect(undoDesign()).toBe(false);
    expect(redoDesign()).toBe(true);
    expect(getDesignHistory().design).toBe(next);
    expect(redoDesign()).toBe(false);
  });

  it('drops the redo steps after a new edit', () => {
    setDesign(EMPTY_DESIGN);
    undoDesign();
    setDesign(withServer(STARTER_DESIGN));
    expect(redoDesign()).toBe(false);
  });

  it('ignores edits that change nothing', () => {
    const listener = vi.fn();
    const stop = subscribeDesign(listener);
    setDesign(getDesignHistory().design);
    expect(listener).not.toHaveBeenCalled();
    setDesign(EMPTY_DESIGN);
    expect(listener).toHaveBeenCalledOnce();
    stop();
  });

  it('keeps a limited number of undo steps', () => {
    for (let i = 0; i < MAX_UNDO + 20; i++) setDesign({ ...EMPTY_DESIGN });
    expect(getDesignHistory().past).toHaveLength(MAX_UNDO);
  });
});
