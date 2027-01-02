/**
 * Saved progress: safe parsing of stored data, story steps that only move
 * forward, challenges counted once and the best quiz score kept.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearProgress,
  EMPTY_PROGRESS,
  getProgress,
  lessonProgress,
  markChallengeDone,
  markStoryStep,
  parseProgress,
  progressLabel,
  PROGRESS_STORAGE_KEY,
  recordQuizScore,
  subscribeProgress,
} from './progress';

beforeEach(() => {
  clearProgress();
});

describe('parseProgress', () => {
  it('reads nothing from empty or broken storage', () => {
    expect(parseProgress(null)).toEqual({});
    expect(parseProgress('not json')).toEqual({});
    expect(parseProgress('[1,2]')).toEqual({});
  });

  it('keeps valid fields and defaults the rest', () => {
    const stored = JSON.stringify({
      a: { storyStep: 2, challenges: ['x', 'x', 3, 'y'], quizBest: 4 },
      b: { storyStep: -1, challenges: 'nope', quizBest: 1.5 },
      c: 'junk',
    });
    expect(parseProgress(stored)).toEqual({
      a: { storyStep: 2, challenges: ['x', 'y'], quizBest: 4 },
      b: EMPTY_PROGRESS,
      c: EMPTY_PROGRESS,
    });
  });
});

describe('progress store', () => {
  it('starts empty for an unseen lesson', () => {
    expect(lessonProgress('new')).toEqual(EMPTY_PROGRESS);
  });

  it('only moves the story forward', () => {
    markStoryStep('a', 2);
    markStoryStep('a', 1);
    expect(lessonProgress('a').storyStep).toBe(2);
  });

  it('records each challenge once', () => {
    markChallengeDone('a', 'calm');
    markChallengeDone('a', 'calm');
    markChallengeDone('a', 'storm');
    expect(lessonProgress('a').challenges).toEqual(['calm', 'storm']);
  });

  it('keeps the best quiz score', () => {
    recordQuizScore('a', 3);
    recordQuizScore('a', 1);
    expect(lessonProgress('a').quizBest).toBe(3);
  });

  it('saves to localStorage and notifies only on real changes', () => {
    const listener = vi.fn();
    const unsubscribe = subscribeProgress(listener);
    markStoryStep('a', 1);
    markStoryStep('a', 1);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(parseProgress(localStorage.getItem(PROGRESS_STORAGE_KEY))).toEqual(getProgress());
    unsubscribe();
  });

  it('replaces the map on change so React sees a new value', () => {
    const before = getProgress();
    recordQuizScore('a', 2);
    expect(getProgress()).not.toBe(before);
  });

  it('keeps working when storage refuses writes', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });
    markChallengeDone('a', 'calm');
    expect(lessonProgress('a').challenges).toEqual(['calm']);
  });
});

describe('progressLabel', () => {
  it('reads not started, in progress and finished', () => {
    expect(progressLabel(EMPTY_PROGRESS)).toBe('Not started');
    expect(progressLabel({ ...EMPTY_PROGRESS, storyStep: 1 })).toBe('In progress');
    expect(progressLabel({ ...EMPTY_PROGRESS, challenges: ['x'] })).toBe('In progress');
    expect(progressLabel({ ...EMPTY_PROGRESS, quizBest: 0 })).toBe('Finished');
  });
});

describe('progress from another tab', () => {
  it('is picked up at once and kept by the next save here', () => {
    markChallengeDone('queues', 'mine');
    const listener = vi.fn();
    const stop = subscribeProgress(listener);
    // The other tab finished a challenge in a different lesson.
    const theirs = JSON.stringify({
      ...getProgress(),
      caching: { storyStep: 3, challenges: ['theirs'], quizBest: null },
    });
    window.dispatchEvent(
      new StorageEvent('storage', {
        key: PROGRESS_STORAGE_KEY,
        newValue: theirs,
        storageArea: window.localStorage,
      }),
    );
    expect(listener).toHaveBeenCalled();
    expect(lessonProgress('caching').challenges).toEqual(['theirs']);

    markStoryStep('queues', 2);
    const saved = parseProgress(localStorage.getItem(PROGRESS_STORAGE_KEY));
    expect(saved.caching?.challenges).toEqual(['theirs']);
    expect(saved.queues?.challenges).toEqual(['mine']);
    stop();
  });
});
