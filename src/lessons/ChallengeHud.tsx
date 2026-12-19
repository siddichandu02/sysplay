/**
 * The running challenge, on a card above the sandbox's scene: a progress
 * ring, the challenge name and its live note. It slides in when a challenge
 * starts, and when the goal is met the ring closes, a check draws in and a
 * burst of sparks goes off in the lesson's color.
 */
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Burst } from '../ui/Burst';
import { motionFor } from '../ui/motion';
import { ProgressRing } from '../ui/ProgressRing';
import { useActiveChallenge } from './challengeContext';
import { wordsOf } from './useCalmText';

/** Props for {@link ChallengeHud}. */
export interface ChallengeHudProps {
  /** Runs after the learner stops the challenge, e.g. to give focus a new home. */
  onClose?: () => void;
}

/** Shows the active challenge, if any. Renders nothing during free play. */
export function ChallengeHud({ onClose }: ChallengeHudProps) {
  const challenge = useActiveChallenge();
  const reduceMotion = useReducedMotion();
  const spring = motionFor('gentle', reduceMotion);

  return (
    <AnimatePresence>
      {challenge && (
        <motion.div
          key={challenge.title}
          role="group"
          aria-label="Running challenge"
          initial={{ opacity: 0, y: reduceMotion ? 0 : -12, scale: 0.97 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: reduceMotion ? 0 : -8, scale: 0.98 }}
          transition={spring}
          className="mt-3 flex w-fit max-w-[min(100%,30rem)] items-center gap-3 rounded-[1.6rem] border border-line bg-raised/85 py-1.5 pr-2 pl-1.5 shadow-soft backdrop-blur-xl sm:mt-4"
        >
          <span className="relative grid place-items-center">
            <ProgressRing
              progress={challenge.status.progress}
              done={challenge.status.done}
              accent={challenge.accent}
            />
            <Burst trigger={challenge.status.done ? 1 : 0} accent={challenge.accent} />
          </span>
          <span className="min-w-0 flex-1 leading-tight">
            <span className="block truncate text-sm font-semibold text-ink">{challenge.title}</span>
            <AnimatePresence mode="popLayout" initial={false}>
              <motion.span
                // Keyed by its words: a number counting up changes in place, only a new
                // sentence crossfades. Otherwise a running count would flicker.
                key={wordsOf(challenge.status.note)}
                initial={{ opacity: 0, y: reduceMotion ? 0 : 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: reduceMotion ? 0 : -6 }}
                transition={spring}
                // Notes carry the hints, so long ones wrap rather than being cut short.
                className="mt-0.5 block text-xs text-pretty text-mist tabular"
              >
                {challenge.status.note}
              </motion.span>
            </AnimatePresence>
          </span>
          <button
            type="button"
            onClick={() => {
              challenge.stop();
              onClose?.();
            }}
            aria-label={challenge.status.done ? 'Close challenge' : 'Stop challenge'}
            className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-full text-mist transition-colors duration-200 hover:bg-surface-hover hover:text-ink"
          >
            <svg viewBox="0 0 16 16" className="size-3.5" aria-hidden="true">
              <path
                d="M4 4l8 8M12 4l-8 8"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
              />
            </svg>
          </button>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
