/**
 * TimeControlCluster: the small frosted pill that drives a simulation's
 * clock. Play and pause share one button whose icon morphs between the two
 * bars and a triangle; step moves exactly one tick (and pauses); the speed
 * chip cycles through the speeds, its number rolling to the next one. With
 * `withReset`, a reset button whose arrow winds back a full turn ends the row.
 *
 * It only talks to a `TimeControls` store, so any sandbox can drop it in.
 * Every part is a native button with a spoken label, and the cluster is a
 * labelled toolbar so screen readers announce it as one group.
 */
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { useState, type ReactNode } from 'react';
import { useTimeState } from '../render/useTimeControls';
import { SPEEDS, type Speed, type TimeControls } from '../sim/timeControls';
import { motionFor, PRESS_SCALE } from './motion';
import { Tooltip } from './Tooltip';

/** Props for {@link TimeControlCluster}. */
export interface TimeControlClusterProps {
  controls: TimeControls;
  /** Names the toolbar for screen readers, e.g. "Simulation time". */
  label?: string;
  /** Adds a reset button. Sandboxes want it; small demos can leave it out. */
  withReset?: boolean;
  className?: string;
}

/*
 * The play/pause icon is two four-point shapes that morph into each other:
 * the two pause bars, or the left and right halves of the play triangle.
 * Same point count on both sides is what lets the paths interpolate.
 */
const PAUSE_PATHS = ['M6.5 5 L10 5 L10 19 L6.5 19 Z', 'M14 5 L17.5 5 L17.5 19 L14 19 Z'] as const;
const PLAY_PATHS = ['M7.5 4.5 L13 8 L13 16 L7.5 19.5 Z', 'M13 8 L19 12 L19 12 L13 16 Z'] as const;

/** Speeds read better as fractions than decimals. */
const SPEED_LABELS: Record<Speed, string> = {
  0.25: '¼×',
  0.5: '½×',
  1: '1×',
  2: '2×',
  4: '4×',
};

/** Spoken speed, since "¼×" reads badly aloud. */
function speakSpeed(speed: Speed): string {
  return speed === 1 ? 'normal speed' : `${speed} times speed`;
}

/** The speed after `speed`, wrapping back to the slowest after the fastest. */
function nextSpeed(speed: Speed): Speed {
  const index = SPEEDS.indexOf(speed);
  return SPEEDS[(index + 1) % SPEEDS.length] ?? 1;
}

/** Play/pause, step and speed for one simulation. */
export function TimeControlCluster({
  controls,
  label = 'Simulation time',
  withReset = false,
  className = '',
}: TimeControlClusterProps) {
  const { playing, speed } = useTimeState(controls);
  // Counts resets so the arrow winds back one more full turn each time.
  const [resets, setResets] = useState(0);
  const reduceMotion = useReducedMotion();
  const morph = motionFor('snappy', reduceMotion);
  const paths = playing ? PAUSE_PATHS : PLAY_PATHS;

  return (
    <div
      role="toolbar"
      aria-label={label}
      className={`inline-flex items-center gap-0.5 rounded-full border border-line bg-surface p-1 shadow-soft backdrop-blur-xl ${className}`}
    >
      <Tooltip content={playing ? 'Pause' : 'Play'}>
        <RoundButton
          label={playing ? 'Pause simulation' : 'Play simulation'}
          onClick={controls.toggle}
        >
          <svg viewBox="0 0 24 24" className="size-[1.125rem]" aria-hidden="true">
            {paths.map((d, index) => (
              <motion.path
                key={index}
                initial={false}
                animate={{ d }}
                transition={morph}
                fill="currentColor"
                stroke="currentColor"
                strokeWidth={1.5}
                strokeLinejoin="round"
              />
            ))}
          </svg>
        </RoundButton>
      </Tooltip>

      <Tooltip content="Step one tick">
        <RoundButton label="Step forward one tick" onClick={controls.step}>
          <svg viewBox="0 0 24 24" className="size-[1.125rem]" aria-hidden="true">
            <path
              d="M6.5 6 L14.5 12 L6.5 18 Z"
              fill="currentColor"
              stroke="currentColor"
              strokeWidth={1.5}
              strokeLinejoin="round"
            />
            <rect x="16" y="5.5" width="2.5" height="13" rx="1.25" fill="currentColor" />
          </svg>
        </RoundButton>
      </Tooltip>

      <Tooltip content="Change speed">
        <motion.button
          type="button"
          onClick={() => controls.setSpeed(nextSpeed(speed))}
          // The visible label is part of the name, so voice control can say what it sees.
          aria-label={`Speed: ${speakSpeed(speed)}, ${SPEED_LABELS[speed]}. Change speed`}
          whileTap={{ scale: PRESS_SCALE }}
          transition={morph}
          className="relative ml-0.5 grid h-8 min-w-12 cursor-pointer place-items-center overflow-hidden rounded-full px-3 font-display text-sm font-semibold text-ink transition-colors duration-200 hover:bg-surface-hover"
        >
          <AnimatePresence mode="popLayout" initial={false}>
            <motion.span
              key={speed}
              aria-hidden="true"
              className="tabular"
              initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: -12 }}
              transition={morph}
            >
              {SPEED_LABELS[speed]}
            </motion.span>
          </AnimatePresence>
        </motion.button>
      </Tooltip>

      {withReset && (
        <Tooltip content="Reset">
          <RoundButton
            label="Reset simulation"
            onClick={() => {
              setResets((count) => count + 1);
              controls.reset();
            }}
          >
            <motion.svg
              viewBox="0 0 24 24"
              className="size-[1.125rem]"
              aria-hidden="true"
              initial={false}
              animate={{ rotate: reduceMotion ? 0 : resets * -360 }}
              transition={motionFor('soft', reduceMotion)}
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M5.5 9.5 A7 7 0 1 1 5 13.5" />
              <path d="M4.5 5 L5.5 9.5 L10 8.5" />
            </motion.svg>
          </RoundButton>
        </Tooltip>
      )}
    </div>
  );
}

interface RoundButtonProps {
  label: string;
  onClick: () => void;
  children: ReactNode;
}

/** A round icon button sized for the cluster. */
function RoundButton({ label, onClick, children }: RoundButtonProps) {
  const reduceMotion = useReducedMotion();
  return (
    <motion.button
      type="button"
      onClick={onClick}
      aria-label={label}
      whileTap={{ scale: PRESS_SCALE }}
      transition={motionFor('snappy', reduceMotion)}
      className="grid size-8 cursor-pointer place-items-center rounded-full text-ink transition-colors duration-200 hover:bg-surface-hover"
    >
      {children}
    </motion.button>
  );
}
