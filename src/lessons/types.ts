/**
 * The lesson format. Every lesson is the same four parts, in order:
 *
 * 1. Story: a few short steps that explain the "why", each with an
 *    illustration the learner moves through at their own pace.
 * 2. Sandbox: the live simulation, with time controls and knobs to break it.
 * 3. Challenges: concrete goals checked against numbers the sandbox reports.
 * 4. Recap and quiz: the takeaways and a handful of questions.
 *
 * A lesson is split in two so the lessons list stays small: `LessonMeta` is
 * always loaded (title, color, length), while `LessonContent` (the sandbox,
 * its simulation and everything else) lives in its own chunk and loads when
 * the lesson opens. Both are plain typed data; the lesson page does the rest.
 */
import type { ComponentType } from 'react';
import type { Accent } from '../ui/accent';

/** What the lessons list and the lesson header show. */
export interface LessonMeta {
  /** URL slug, e.g. `load-balancing`. Also the key for saved progress, so never rename it. */
  readonly id: string;
  readonly title: string;
  /** One sentence on what the learner will see and do. */
  readonly summary: string;
  /** Topic color for the page, the sandbox and the challenge finish. */
  readonly accent: Accent;
  /** Rough time to finish everything, in minutes. */
  readonly minutes: number;
  /**
   * Words a learner might search for that the title doesn't say, like `LRU`
   * for caching. The command palette matches on these too.
   */
  readonly keywords: readonly string[];
  /**
   * How much there is to finish. Repeated here because the content only loads
   * with the lesson, while the progress map needs it for all of them. A test
   * keeps the two in step.
   */
  readonly size: { readonly challenges: number; readonly questions: number };
}

/** One step of the story intro. */
export interface StoryStep {
  readonly title: string;
  /** A short paragraph. Keep it to two or three sentences; the picture does the rest. */
  readonly body: string;
}

/**
 * The illustration beside the story. It gets the step being shown and should
 * animate from one step to the next rather than swap pictures.
 */
export type StoryScene = ComponentType<{ step: number; reduceMotion: boolean }>;

/** How far along a challenge is, as worked out from the sandbox's metrics. */
export interface ChallengeStatus {
  /** 0 to 1, drawn as the progress ring. */
  readonly progress: number;
  /** True once the goal is met. The page then saves it and celebrates. */
  readonly done: boolean;
  /** Short live feedback, e.g. "4 s without a drop. Keep going." */
  readonly note: string;
}

/**
 * A goal for the sandbox. `M` is whatever numbers the lesson's sandbox
 * reports (served, dropped, p99...). `check` is called with every report and
 * must be a pure function of it; anything it needs to remember over time
 * (like "for 10 seconds") belongs in the metrics.
 */
export interface Challenge<M> {
  /** Stable id within the lesson, saved in progress. */
  readonly id: string;
  readonly title: string;
  /** The goal in one sentence, shown before starting. */
  readonly goal: string;
  // Method syntax on purpose: it lets a lesson's concrete metrics type fit
  // the registry's `unknown` without casts.
  check(metrics: M): ChallengeStatus;
}

/** What the lesson page hands to a lesson's sandbox. */
export interface SandboxProps<M> {
  /** The challenge the learner is working on, or null while exploring freely. */
  readonly challenge: Challenge<M> | null;
  /**
   * Sends fresh numbers to the page. Call it a few times a second at most
   * (the hero uses 250 ms); the page checks the active challenge against it.
   */
  report(metrics: M): void;
}

/** One multiple-choice question. */
export interface QuizQuestion {
  readonly prompt: string;
  readonly choices: readonly string[];
  /** Index into `choices`. */
  readonly answer: number;
  /** Shown after answering, right or wrong: why the answer is what it is. */
  readonly explain: string;
}

/** Everything a lesson teaches with, loaded on demand. */
export interface LessonContent<M = unknown> {
  readonly story: readonly StoryStep[];
  readonly StoryScene: StoryScene;
  readonly Sandbox: ComponentType<SandboxProps<M>>;
  readonly challenges: readonly Challenge<M>[];
  /** Key takeaways, one sentence each. */
  readonly recap: readonly string[];
  /** Three to five questions. */
  readonly quiz: readonly QuizQuestion[];
}

/** A lesson as the registry holds it: metadata now, content when asked. */
export interface LessonEntry extends LessonMeta {
  /** Loads the lesson's chunk. Write it as `() => import('./content')` so Vite splits it out. */
  load(): Promise<{ default: LessonContent }>;
}

/**
 * Typed helper for a lesson's content file. It only exists so the sandbox,
 * the challenges and their metrics are checked against each other:
 * `export default defineLesson<MyMetrics>({ ... })`.
 */
export function defineLesson<M>(content: LessonContent<M>): LessonContent<M> {
  return content;
}
