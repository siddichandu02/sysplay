/**
 * The learning path: chapters cover every lesson once, and the next lesson
 * moves past finished ones and honours a chosen start.
 */
import { describe, expect, it } from 'vitest';
import { CHAPTERS, findPathStart, learningPath, PATH_STARTS } from './path';
import type { LessonProgress } from './progress';
import { LESSONS } from './registry';

const done: LessonProgress = { storyStep: 3, challenges: ['a'], quizBest: 3 };

describe('chapters', () => {
  it('cover every lesson once, in registry order', () => {
    expect(CHAPTERS.flatMap((chapter) => chapter.lessons)).toEqual(LESSONS.map(({ id }) => id));
  });

  it('every start leads to a chapter', () => {
    const ids = CHAPTERS.map((chapter) => chapter.id);
    for (const start of PATH_STARTS) expect(ids).toContain(start.chapter);
  });
});

describe('learningPath', () => {
  it('begins with the first lesson for a new learner', () => {
    const path = learningPath({});
    expect(path.next?.lesson.id).toBe(LESSONS[0]?.id);
    expect(path.next?.number).toBe(1);
    expect(path.share).toBe(0);
    expect(path.chapters.some((chapter) => chapter.skippable)).toBe(false);
  });

  it('moves past finished lessons only', () => {
    const path = learningPath({
      'first-system': done,
      'load-balancing': { storyStep: 2, challenges: [], quizBest: null },
    });
    expect(path.next?.lesson.id).toBe('load-balancing');
    const first = path.chapters[0]?.entries ?? [];
    expect(first[0]).toMatchObject({ finished: true, begun: true });
    expect(first[1]).toMatchObject({ finished: false, begun: true });
    expect(path.share).toBeCloseTo(1 / LESSONS.length);
  });

  it('lets a learner who knows the basics skip ahead', () => {
    const path = learningPath({}, findPathStart('data'));
    expect(path.next?.lesson.id).toBe('kafka-basics');
    expect(path.chapters.map((chapter) => chapter.skippable)).toEqual([
      true,
      true,
      false,
      false,
      false,
    ]);
  });

  it('adds up the minutes of each chapter', () => {
    for (const chapter of learningPath({}).chapters) {
      const ids = new Set(chapter.lessons);
      const minutes = LESSONS.filter(({ id }) => ids.has(id)).reduce(
        (sum, l) => sum + l.minutes,
        0,
      );
      expect(chapter.minutes).toBe(minutes);
    }
  });

  it('has nothing next once everything is finished', () => {
    const all = Object.fromEntries(LESSONS.map(({ id }) => [id, done]));
    const path = learningPath(all);
    expect(path.next).toBeNull();
    expect(path.share).toBe(1);
  });

  it('falls back to the first start for unknown ids', () => {
    expect(findPathStart(null)).toBe(PATH_STARTS[0]);
    expect(findPathStart('nope')).toBe(PATH_STARTS[0]);
  });
});
