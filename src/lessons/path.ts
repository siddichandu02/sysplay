/**
 * The learning path: the lessons grouped into chapters, in registry order,
 * plus where someone who already knows a part should begin.
 *
 * Only the grouping lives here. Titles, colors and progress all come from the
 * registry and the saved progress, so a new lesson only has to be added to
 * one chapter. A test checks that the chapters cover every lesson exactly
 * once and in the registry's order.
 */
import type { Accent } from '../ui/accent';
import { lessonProgress, type ProgressMap } from './progress';
import { LESSONS } from './registry';
import type { LessonEntry } from './types';

/** A group of lessons that belong together. */
export interface Chapter {
  readonly id: string;
  readonly title: string;
  /** What the learner can do after it, in one sentence. */
  readonly outcome: string;
  readonly accent: Accent;
  /** Lesson ids, in learning order. */
  readonly lessons: readonly string[];
}

/** Every chapter, in order. */
export const CHAPTERS: readonly Chapter[] = [
  {
    id: 'busy',
    title: 'One service, many visitors',
    outcome: 'Keep a busy service fast and standing when traffic grows and machines fail.',
    accent: 'networking',
    lessons: ['first-system', 'load-balancing', 'caching', 'rate-limiting', 'queues'],
  },
  {
    id: 'data',
    title: 'Where the data lives',
    outcome: 'Know how a database finds, writes, copies and splits what it stores.',
    accent: 'storage',
    lessons: ['database-indexes', 'lsm-trees', 'replication', 'sharding'],
  },
  {
    id: 'messages',
    title: 'Messages in motion',
    outcome: 'Move work between services through a log without losing or doubling it.',
    accent: 'messaging',
    lessons: ['kafka-basics', 'kafka-delivery'],
  },
  {
    id: 'agreement',
    title: 'Agreeing across machines',
    outcome: 'Reason about what stays true when the network splits and servers crash.',
    accent: 'consensus',
    lessons: ['raft-election', 'raft-log', 'cap-partitions', 'distributed-transactions'],
  },
  {
    id: 'world',
    title: 'Out in the world',
    outcome: 'Serve visitors on every continent from one origin without making them wait.',
    accent: 'caching',
    lessons: ['cdn-dns'],
  },
];

/** An answer to "what do you know already?" and the chapter it leads to. */
export interface PathStart {
  readonly id: string;
  readonly label: string;
  readonly description: string;
  /** Chapter to begin with. */
  readonly chapter: string;
}

/** The start used when the learner hasn't picked one. */
export const DEFAULT_START: PathStart = {
  id: 'new',
  label: 'I’m new to this',
  description: 'Start at the very beginning.',
  chapter: 'busy',
};

/** The choices on the path page, from knowing nothing to knowing a lot. */
export const PATH_STARTS: readonly PathStart[] = [
  DEFAULT_START,
  {
    id: 'web',
    label: 'I know servers and caches',
    description: 'Load balancers, caches and queues are familiar.',
    chapter: 'data',
  },
  {
    id: 'data',
    label: 'I know databases too',
    description: 'Indexes, replicas and shards are familiar.',
    chapter: 'messages',
  },
  {
    id: 'distributed',
    label: 'I want the hard parts',
    description: 'Go straight to consensus and transactions.',
    chapter: 'agreement',
  },
];

/** A lesson on the path with where the learner stands. */
export interface PathLesson {
  readonly lesson: LessonEntry;
  /** 1-based number in the whole course, as on the lessons page. */
  readonly number: number;
  /** The quiz was taken. */
  readonly finished: boolean;
  /** Something was done: a story step, a challenge or the quiz. */
  readonly begun: boolean;
  /** Before the chosen start, so it may be skipped. */
  readonly skippable: boolean;
}

/** A chapter with its lessons resolved. */
export interface PathChapter extends Chapter {
  readonly number: number;
  readonly entries: readonly PathLesson[];
  readonly minutes: number;
  readonly skippable: boolean;
}

/** The whole path for a learner. */
export interface LearningPath {
  readonly chapters: readonly PathChapter[];
  /** The lesson to do next: the first unfinished one from the chosen start on. */
  readonly next: PathLesson | null;
  /** Share of lessons finished, from 0 to 1. */
  readonly share: number;
}

/** Works out the path for saved progress and a chosen start. */
export function learningPath(
  map: ProgressMap,
  start: PathStart = DEFAULT_START,
  lessons: readonly LessonEntry[] = LESSONS,
): LearningPath {
  const startIndex = Math.max(
    0,
    CHAPTERS.findIndex((chapter) => chapter.id === start.chapter),
  );
  const chapters = CHAPTERS.map((chapter, index): PathChapter => {
    const skippable = index < startIndex;
    const entries = chapter.lessons.flatMap((id): PathLesson[] => {
      const at = lessons.findIndex((lesson) => lesson.id === id);
      const lesson = lessons[at];
      if (!lesson) return [];
      const progress = lessonProgress(id, map);
      return [
        {
          lesson,
          number: at + 1,
          finished: progress.quizBest !== null,
          begun:
            progress.storyStep > 0 || progress.challenges.length > 0 || progress.quizBest !== null,
          skippable,
        },
      ];
    });
    return {
      ...chapter,
      number: index + 1,
      entries,
      minutes: entries.reduce((sum, entry) => sum + entry.lesson.minutes, 0),
      skippable,
    };
  });
  const all = chapters.flatMap((chapter) => chapter.entries);
  return {
    chapters,
    next: all.find((entry) => !entry.skippable && !entry.finished) ?? null,
    share: all.length === 0 ? 0 : all.filter((entry) => entry.finished).length / all.length,
  };
}

/** The start with this id, or the default. */
export function findPathStart(id: string | null): PathStart {
  return PATH_STARTS.find((start) => start.id === id) ?? DEFAULT_START;
}
