/**
 * The challenge list under the sandbox. Each challenge shows its goal and a
 * ring: empty, filling while it runs, or closed with a check once finished
 * (saved, so it stays checked on the next visit). Starting one scrolls back
 * up to the sandbox, where the running challenge floats over the scene.
 */
import { motion, useReducedMotion } from 'framer-motion';
import { Button } from '../../ui/Button';
import { motionFor, STAGGER_SECONDS } from '../../ui/motion';
import { ProgressRing } from '../../ui/ProgressRing';
import type { Challenge, ChallengeStatus, LessonMeta } from '../types';

/** Props for {@link ChallengeSection}. */
export interface ChallengeSectionProps {
  lesson: LessonMeta;
  challenges: readonly Challenge<unknown>[];
  /** Ids of challenges finished on this or an earlier visit. */
  finished: readonly string[];
  /** The running challenge and how it is going, or null. */
  active: { id: string; status: ChallengeStatus } | null;
  onStart: (id: string) => void;
  onStop: () => void;
}

/** Cards for the lesson's challenges. */
export function ChallengeSection({
  lesson,
  challenges,
  finished,
  active,
  onStart,
  onStop,
}: ChallengeSectionProps) {
  const reduceMotion = useReducedMotion();

  return (
    <ul className="grid gap-4 md:grid-cols-2">
      {challenges.map((challenge, index) => {
        const running = active?.id === challenge.id;
        const done = finished.includes(challenge.id);
        const status = running ? active?.status : null;
        return (
          <motion.li
            key={challenge.id}
            initial={{ opacity: 0, y: reduceMotion ? 0 : 12 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, margin: '-40px' }}
            transition={{ ...motionFor('gentle', reduceMotion), delay: index * STAGGER_SECONDS }}
            className={`flex flex-col gap-4 rounded-card border bg-surface p-6 shadow-soft backdrop-blur-xl transition-colors duration-500 ${running ? 'border-line-strong' : 'border-line'}`}
          >
            <div className="flex items-start gap-4">
              <ProgressRing
                progress={status?.progress ?? (done ? 1 : 0)}
                done={done || (status?.done ?? false)}
                accent={lesson.accent}
                size={40}
              />
              <div className="min-w-0">
                <h3 className="text-lg font-semibold">{challenge.title}</h3>
                <p className="mt-1 text-[0.9375rem] text-mist">{challenge.goal}</p>
              </div>
            </div>
            <div className="mt-auto flex items-center gap-3 pl-14">
              {running ? (
                <Button size="sm" variant="secondary" onClick={onStop}>
                  Stop
                </Button>
              ) : (
                <Button
                  size="sm"
                  variant={done ? 'secondary' : 'primary'}
                  accent={lesson.accent}
                  onClick={() => onStart(challenge.id)}
                  aria-label={`${done ? 'Play again' : 'Start'}: ${challenge.title}`}
                >
                  {done ? 'Play again' : 'Start'}
                </Button>
              )}
              {done && !running && <span className="text-sm text-mist">Finished</span>}
            </div>
          </motion.li>
        );
      })}
    </ul>
  );
}
