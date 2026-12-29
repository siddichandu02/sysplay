/**
 * Achievements are worked out from saved progress: none at first, all
 * earnable, quiz finished vs perfect, and old ids ignored.
 */
import { describe, expect, it } from 'vitest';
import { SCENARIO_PROGRESS_ID, SCENARIOS } from '../sim/scenarios';
import { ACHIEVEMENTS, earnedAchievements, tallyProgress } from './achievements';
import type { LessonProgress, ProgressMap } from './progress';
import { findLesson, LESSONS } from './registry';

const progress = (part: Partial<LessonProgress>): LessonProgress => ({
  storyStep: 0,
  challenges: [],
  quizBest: null,
  ...part,
});
const idsOf = (map: ProgressMap) => earnedAchievements(map).map(({ id }) => id);

/** Everything there is to do, done. */
const EVERYTHING: ProgressMap = {
  ...Object.fromEntries(
    LESSONS.map(({ id, size }) => [
      id,
      progress({
        quizBest: size.questions,
        challenges: Array.from({ length: size.challenges }, (_, at) => `c${at}`),
      }),
    ]),
  ),
  [SCENARIO_PROGRESS_ID]: progress({ challenges: SCENARIOS.map(({ id }) => id) }),
};

describe('achievements', () => {
  it('start with none, and all of them can be earned', () => {
    expect(idsOf({})).toEqual([]);
    expect(idsOf(EVERYTHING)).toEqual(ACHIEVEMENTS.map(({ id }) => id));
  });

  it('tell a finished quiz from a perfect one', () => {
    const questions = findLesson('caching')?.size.questions ?? 0;
    expect(idsOf({ caching: progress({ quizBest: 0 }) })).toEqual(['first-light']);
    expect(idsOf({ caching: progress({ quizBest: questions }) })).toEqual([
      'first-light',
      'full-marks',
    ]);
  });

  it('ignore lessons and scenarios that no longer exist', () => {
    const tally = tallyProgress({
      gone: progress({ quizBest: 4, challenges: ['a'] }),
      [SCENARIO_PROGRESS_ID]: progress({ challenges: ['gone', 'blog'] }),
    });
    expect(tally.lessons.have).toBe(0);
    expect(tally.challenges.have).toBe(0);
    expect(tally.scenarios.have).toBe(1);
  });

  it('keep scenarios and lessons apart in the saved progress', () => {
    expect(findLesson(SCENARIO_PROGRESS_ID)).toBeUndefined();
    for (const { lesson } of SCENARIOS) expect(findLesson(lesson)).toBeDefined();
  });

  it('count every lesson under its topic', () => {
    const { topics, lessons } = tallyProgress(EVERYTHING);
    const total = Object.values(topics).reduce((sum, { have }) => sum + have, 0);
    expect(total).toBe(lessons.need);
  });
});
