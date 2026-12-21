/**
 * React binding for saved lesson progress: re-renders when any lesson's
 * progress changes, so the lessons list and the lesson page stay in step.
 */
import { useSyncExternalStore } from 'react';
import {
  getProgress,
  lessonProgress,
  subscribeProgress,
  type LessonProgress,
  type ProgressMap,
} from './progress';

/** Everything that is saved, kept up to date. */
export function useProgressMap(): ProgressMap {
  return useSyncExternalStore(subscribeProgress, getProgress, getProgress);
}

/** Saved progress for lesson `id`, kept up to date. */
export function useLessonProgress(id: string): LessonProgress {
  return lessonProgress(id, useProgressMap());
}
