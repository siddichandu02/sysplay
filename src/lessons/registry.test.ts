/**
 * The lesson registry: unique url-safe ids, the next lesson, known accents and
 * sensible lengths.
 */
import { describe, expect, it } from 'vitest';
import { ACCENTS } from '../ui/accent';
import { findLesson, LESSONS, lessonPath, nextLesson } from './registry';

/** Generous, since a cold lesson import can be slow under a full parallel run. */
const LOAD_TIMEOUT_MS = 30_000;

describe('lesson registry', () => {
  it('has unique, url-safe ids', () => {
    const ids = LESSONS.map((lesson) => lesson.id);
    expect(new Set(ids).size).toBe(ids.length);
    ids.forEach((id) => expect(id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/));
  });

  it('finds lessons and the one after', () => {
    const [first] = LESSONS;
    expect(first && findLesson(first.id)).toBe(first);
    expect(findLesson('nope')).toBeUndefined();
    expect(nextLesson(LESSONS[LESSONS.length - 1]?.id ?? '')).toBeUndefined();
    expect(lessonPath('caching')).toBe('/learn/caching');
  });

  it('gives every lesson a known accent and a sensible length', () => {
    LESSONS.forEach((lesson) => {
      expect(ACCENTS).toContain(lesson.accent);
      expect(lesson.minutes).toBeGreaterThan(0);
    });
  });

  // Loads every lesson's content and checks it follows the format. The first
  // import transforms the lesson's whole chunk, which can take a while when
  // the rest of the suite is running alongside.
  it.each(LESSONS.map((lesson) => [lesson.id, lesson] as const))(
    '%s follows the lesson format',
    async (_, lesson) => {
      const { default: content } = await lesson.load();
      expect(content.story.length).toBeGreaterThanOrEqual(2);
      expect(content.challenges.length).toBeGreaterThanOrEqual(1);
      expect(new Set(content.challenges.map((each) => each.id)).size).toBe(
        content.challenges.length,
      );
      expect(content.recap.length).toBeGreaterThanOrEqual(2);
      expect(content.quiz.length).toBeGreaterThanOrEqual(3);
      expect(content.quiz.length).toBeLessThanOrEqual(5);
      expect(lesson.size).toEqual({
        challenges: content.challenges.length,
        questions: content.quiz.length,
      });
      content.quiz.forEach((question) => {
        expect(question.answer).toBeGreaterThanOrEqual(0);
        expect(question.answer).toBeLessThan(question.choices.length);
      });
    },
    LOAD_TIMEOUT_MS,
  );
});
