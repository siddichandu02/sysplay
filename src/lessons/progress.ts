/**
 * Saved progress: which lessons a learner has started, how far they got in
 * the story, which challenges they finished and their best quiz score. It
 * lives in localStorage under one key, with no account, and is a small store
 * outside React (like the theme) so any component can read or subscribe.
 *
 * Storage can be full, blocked or hold something old or hand-edited, so
 * reads are defensive: anything that doesn't look right is dropped rather
 * than crashing the page. Writes that fail are kept in memory for the visit.
 * Progress saved in another open tab is picked up at once, so two tabs never
 * write over each other's finished challenges.
 */
import { watchOtherTabs } from '../ui/otherTabs';

/** localStorage key for all lesson progress. */
export const PROGRESS_STORAGE_KEY = 'sysplay.progress';

/** One lesson's progress. */
export interface LessonProgress {
  /** Furthest story step reached (0-based). */
  readonly storyStep: number;
  /** Ids of finished challenges. */
  readonly challenges: readonly string[];
  /** Best quiz result as correct answers, or null before the first try. */
  readonly quizBest: number | null;
}

/** Progress for every lesson, keyed by lesson id. */
export type ProgressMap = Readonly<Record<string, LessonProgress>>;

/** Progress of a lesson nobody has opened. */
export const EMPTY_PROGRESS: LessonProgress = { storyStep: 0, challenges: [], quizBest: null };

const listeners = new Set<() => void>();
let cache: ProgressMap | null = null;

watchOtherTabs(PROGRESS_STORAGE_KEY, (text) => {
  cache = parseProgress(text);
  listeners.forEach((listener) => listener());
});

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

/** Keeps the parts of a stored entry that are valid, defaulting the rest. */
function cleanEntry(raw: unknown): LessonProgress {
  if (typeof raw !== 'object' || raw === null) return EMPTY_PROGRESS;
  const entry = raw as Record<string, unknown>;
  const challenges = Array.isArray(entry.challenges)
    ? entry.challenges.filter((id): id is string => typeof id === 'string')
    : [];
  return {
    storyStep: isCount(entry.storyStep) ? entry.storyStep : 0,
    challenges: [...new Set(challenges)],
    quizBest: isCount(entry.quizBest) ? entry.quizBest : null,
  };
}

/** Parses stored JSON into a progress map, ignoring anything malformed. */
export function parseProgress(text: string | null): ProgressMap {
  if (!text) return {};
  try {
    const raw: unknown = JSON.parse(text);
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return {};
    return Object.fromEntries(
      Object.entries(raw as Record<string, unknown>).map(([id, entry]) => [id, cleanEntry(entry)]),
    );
  } catch {
    return {};
  }
}

/** All saved progress. The object is replaced on every change, never mutated. */
export function getProgress(): ProgressMap {
  if (cache === null) {
    try {
      cache = parseProgress(localStorage.getItem(PROGRESS_STORAGE_KEY));
    } catch {
      cache = {};
    }
  }
  return cache;
}

/** One lesson's saved progress, or {@link EMPTY_PROGRESS}. */
export function lessonProgress(id: string, map: ProgressMap = getProgress()): LessonProgress {
  return map[id] ?? EMPTY_PROGRESS;
}

function save(id: string, update: (old: LessonProgress) => LessonProgress): void {
  const old = lessonProgress(id);
  const next = update(old);
  if (
    next.storyStep === old.storyStep &&
    next.quizBest === old.quizBest &&
    next.challenges.length === old.challenges.length
  ) {
    return;
  }
  cache = { ...getProgress(), [id]: next };
  try {
    localStorage.setItem(PROGRESS_STORAGE_KEY, JSON.stringify(cache));
  } catch {
    // Private mode or full storage: progress still holds for this visit.
  }
  listeners.forEach((listener) => listener());
}

/** Records that the learner reached story step `step`. Never moves backwards. */
export function markStoryStep(id: string, step: number): void {
  save(id, (old) => ({ ...old, storyStep: Math.max(old.storyStep, step) }));
}

/** Records a finished challenge. Finishing it again changes nothing. */
export function markChallengeDone(id: string, challengeId: string): void {
  save(id, (old) =>
    old.challenges.includes(challengeId)
      ? old
      : { ...old, challenges: [...old.challenges, challengeId] },
  );
}

/** Records a quiz result, keeping the best one. */
export function recordQuizScore(id: string, correct: number): void {
  save(id, (old) => ({ ...old, quizBest: Math.max(old.quizBest ?? 0, correct) }));
}

/** Forgets everything. Used by tests and by a future "start over" setting. */
export function clearProgress(): void {
  cache = {};
  try {
    localStorage.removeItem(PROGRESS_STORAGE_KEY);
  } catch {
    // Nothing stored to remove.
  }
  listeners.forEach((listener) => listener());
}

/** Calls `listener` after every change; returns the unsubscribe function. */
export function subscribeProgress(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Short status for a lesson's card: not started, in progress, or finished (quiz taken). */
export function progressLabel(
  progress: LessonProgress,
): 'Not started' | 'In progress' | 'Finished' {
  if (progress.quizBest !== null) return 'Finished';
  if (progress.storyStep > 0 || progress.challenges.length > 0) return 'In progress';
  return 'Not started';
}
