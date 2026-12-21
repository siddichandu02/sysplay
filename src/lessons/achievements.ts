/**
 * Achievements, worked out from the saved progress. Nothing about them is
 * stored: they are questions asked of what the learner has done, so a new one
 * added here is earned right away by everyone who already did it.
 */
import { SCENARIO_PROGRESS_ID, SCENARIOS } from '../sim/scenarios';
import type { Accent } from '../ui/accent';
import { lessonProgress, type ProgressMap } from './progress';
import { LESSONS } from './registry';

/** How much of something is done. */
export interface Count {
  readonly have: number;
  readonly need: number;
}

/** The saved progress, counted. */
export interface ProgressTally {
  /** Lessons finished, which means the quiz was taken. */
  readonly lessons: Count;
  readonly challenges: Count;
  readonly scenarios: Count;
  /** Quizzes with every answer right. */
  readonly fullMarks: number;
  /** Lessons finished per topic. */
  readonly topics: Readonly<Record<Accent, Count>>;
}

/** Counts everything a learner has done. Only what still exists counts. */
export function tallyProgress(map: ProgressMap): ProgressTally {
  const none: Count = { have: 0, need: 0 };
  const topics: Record<Accent, Count> = {
    networking: none,
    storage: none,
    messaging: none,
    consensus: none,
    caching: none,
  };
  let finished = 0;
  let challenges = 0;
  let challengeTotal = 0;
  let fullMarks = 0;
  for (const { id, accent, size } of LESSONS) {
    const { quizBest, challenges: done } = lessonProgress(id, map);
    const isFinished = quizBest !== null;
    if (isFinished) finished += 1;
    if (isFinished && quizBest >= size.questions) fullMarks += 1;
    challenges += Math.min(done.length, size.challenges);
    challengeTotal += size.challenges;
    const { have, need } = topics[accent];
    topics[accent] = { have: have + (isFinished ? 1 : 0), need: need + 1 };
  }
  const launched = lessonProgress(SCENARIO_PROGRESS_ID, map).challenges;
  return {
    lessons: { have: finished, need: LESSONS.length },
    challenges: { have: challenges, need: challengeTotal },
    scenarios: {
      have: SCENARIOS.filter(({ id }) => launched.includes(id)).length,
      need: SCENARIOS.length,
    },
    fullMarks,
    topics,
  };
}

/** The picture in the middle of a badge. */
export type AchievementIcon = 'light' | 'star' | 'crack' | 'topic' | 'rocket' | 'map';

/** Something to be proud of. */
export interface Achievement {
  readonly id: string;
  readonly title: string;
  /** What it takes, as an instruction. */
  readonly task: string;
  readonly icon: AchievementIcon;
  readonly accent: Accent;
  count(tally: ProgressTally): Count;
}

/** `have` out of a fixed number, never more than that. */
const upTo = (need: number, have: number): Count => ({ have: Math.min(have, need), need });

/** Every achievement, in the order they are shown. */
export const ACHIEVEMENTS: readonly Achievement[] = [
  {
    id: 'first-light',
    title: 'First light',
    task: 'Finish a lesson, quiz included.',
    icon: 'light',
    accent: 'networking',
    count: ({ lessons }) => upTo(1, lessons.have),
  },
  {
    id: 'full-marks',
    title: 'Full marks',
    task: 'Get every answer of a quiz right.',
    icon: 'star',
    accent: 'caching',
    count: ({ fullMarks }) => upTo(1, fullMarks),
  },
  {
    id: 'it-held',
    title: 'It held',
    task: 'Get a design through its launch.',
    icon: 'rocket',
    accent: 'storage',
    count: ({ scenarios }) => upTo(1, scenarios.have),
  },
  {
    id: 'ten-challenges',
    title: 'Getting the hang of it',
    task: 'Finish 10 challenges.',
    icon: 'crack',
    accent: 'consensus',
    count: ({ challenges }) => upTo(10, challenges.have),
  },
  {
    id: 'networking',
    title: 'Traffic controller',
    task: 'Finish every networking lesson.',
    icon: 'topic',
    accent: 'networking',
    count: ({ topics }) => topics.networking,
  },
  {
    id: 'storage',
    title: 'Librarian',
    task: 'Finish every storage lesson.',
    icon: 'topic',
    accent: 'storage',
    count: ({ topics }) => topics.storage,
  },
  {
    id: 'messaging',
    title: 'Postmaster',
    task: 'Finish every messaging lesson.',
    icon: 'topic',
    accent: 'messaging',
    count: ({ topics }) => topics.messaging,
  },
  {
    id: 'consensus',
    title: 'Peacemaker',
    task: 'Finish every consensus lesson.',
    icon: 'topic',
    accent: 'consensus',
    count: ({ topics }) => topics.consensus,
  },
  {
    id: 'half-challenges',
    title: 'Hard to break',
    task: 'Finish 25 challenges.',
    icon: 'crack',
    accent: 'messaging',
    count: ({ challenges }) => upTo(25, challenges.have),
  },
  {
    id: 'architect',
    title: 'Architect',
    task: 'Get through the launch of every scenario.',
    icon: 'rocket',
    accent: 'networking',
    count: ({ scenarios }) => scenarios,
  },
  {
    id: 'all-lessons',
    title: 'Every light on',
    task: 'Finish all lessons.',
    icon: 'map',
    accent: 'caching',
    count: ({ lessons }) => lessons,
  },
  {
    id: 'all-challenges',
    title: 'Nothing left to break',
    task: 'Finish every challenge in every lesson.',
    icon: 'crack',
    accent: 'storage',
    count: ({ challenges }) => challenges,
  },
];

/** The achievements someone with this progress has earned. */
export function earnedAchievements(map: ProgressMap): readonly Achievement[] {
  const tally = tallyProgress(map);
  return ACHIEVEMENTS.filter((achievement) => {
    const { have, need } = achievement.count(tally);
    return have >= need;
  });
}
