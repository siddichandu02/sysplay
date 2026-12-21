/**
 * Turns the saved progress into the stops of the progress map: all lessons in
 * learning order, then the scenarios.
 */
import { lessonProgress, progressLabel, type ProgressMap } from '../../lessons/progress';
import { LESSONS, lessonPath } from '../../lessons/registry';
import { scenarioPath } from '../../shell/routes';
import { SCENARIO_PROGRESS_ID, SCENARIOS } from '../../sim/scenarios';
import type { Accent } from '../../ui/accent';

/** One lamp on the map. */
export interface MapStop {
  readonly id: string;
  readonly title: string;
  readonly path: string;
  readonly accent: Accent;
  /** Lessons are round, scenarios square. */
  readonly shape: 'round' | 'square';
  /** Far enough to move on: the quiz was taken, or the launch held. */
  readonly finished: boolean;
  /** Nothing left to do here. */
  readonly complete: boolean;
  /** How much of it is done, from 0 to 1. */
  readonly share: number;
  /** The same in words. */
  readonly status: string;
}

/** Every stop with how far the learner got. */
export function mapStops(map: ProgressMap): readonly MapStop[] {
  const lessons = LESSONS.map(({ id, title, accent, size }): MapStop => {
    const progress = lessonProgress(id, map);
    const challenges = Math.min(progress.challenges.length, size.challenges);
    const finished = progress.quizBest !== null;
    const share = (challenges + (finished ? 1 : 0)) / (size.challenges + 1);
    return {
      id,
      title,
      path: lessonPath(id),
      accent,
      shape: 'round',
      finished,
      complete: share === 1,
      share,
      status:
        challenges > 0 ? `${challenges} of ${size.challenges} challenges` : progressLabel(progress),
    };
  });
  const launched = lessonProgress(SCENARIO_PROGRESS_ID, map).challenges;
  const scenarios = SCENARIOS.map(({ id, title }): MapStop => {
    const finished = launched.includes(id);
    return {
      // A scenario may share its id with a lesson.
      id: `scenario-${id}`,
      title,
      path: scenarioPath(id),
      accent: 'storage',
      shape: 'square',
      finished,
      complete: finished,
      share: finished ? 1 : 0,
      status: finished ? 'It held' : 'Scenario',
    };
  });
  return [...lessons, ...scenarios];
}
