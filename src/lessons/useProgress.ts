/**
 * React binding for saved lesson progress: re-renders when any lesson's
 * progress changes, so the lessons list and the lesson page stay in step.
 */
import { useSyncExternalStore } from 'react';
import { getProgress, lessonProgress, subscribeProgress, type LessonProgress } from './progress';

/** Saved progress for lesson `id`, kept up to date. */
export function useLessonProgress(id: string): LessonProgress {
  const map = useSyncExternalStore(subscribeProgress, getProgress, getProgress);
  return lessonProgress(id, map);
}
