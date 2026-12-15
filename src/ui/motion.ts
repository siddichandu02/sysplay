/**
 * Motion tokens: the one place where SysPlay's movement is defined.
 *
 * UI motion uses physics springs, never linear tweens, so things settle the
 * way real objects do. Three presets cover almost everything:
 * - `soft`: large, calm movement (pages, panels, hero pieces).
 * - `gentle`: the everyday default (cards, toasts, tooltips).
 * - `snappy`: small, direct feedback (toggles, slider thumbs, presses).
 *
 * Components import these instead of writing their own numbers, so tuning the
 * feel of the whole site happens here.
 */
import type { Transition } from 'framer-motion';

/** Names of the spring presets. */
export type SpringName = 'soft' | 'gentle' | 'snappy';

/** Spring presets keyed by name. Mass stays at 1 so stiffness/damping read directly. */
export const springs: Record<SpringName, Transition> = {
  soft: { type: 'spring', stiffness: 120, damping: 22, mass: 1 },
  gentle: { type: 'spring', stiffness: 220, damping: 26, mass: 1 },
  snappy: { type: 'spring', stiffness: 520, damping: 34, mass: 1 },
};

/** Durations in seconds, for the few cases a spring doesn't fit (fades, color). */
export const durations = {
  instant: 0.08,
  quick: 0.18,
  base: 0.32,
  slow: 0.6,
} as const;

/**
 * Cubic-bezier easings for non-spring transitions. `out` decelerates softly,
 * `inOut` is for things that loop, like breathing nodes.
 */
export const easings = {
  out: [0.22, 1, 0.36, 1],
  inOut: [0.65, 0, 0.35, 1],
} as const satisfies Record<string, readonly [number, number, number, number]>;

/** Delay between items in a staggered reveal. */
export const STAGGER_SECONDS = 0.06;

/** A plain crossfade used in place of movement when reduced motion is on. */
export const reducedTransition: Transition = { duration: durations.quick, ease: 'linear' };

/**
 * Picks the spring for a motion, or a calm crossfade when the visitor prefers
 * reduced motion.
 */
export function motionFor(name: SpringName, reduceMotion: boolean | null): Transition {
  return reduceMotion ? reducedTransition : springs[name];
}

/** Scale applied while a pressable element is held down. */
export const PRESS_SCALE = 0.97;
