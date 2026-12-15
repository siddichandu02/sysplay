/**
 * Card: a frosted glass surface for grouping content. With `tilt`, the card
 * leans softly toward the cursor and a faint light follows the pointer, which
 * makes interactive cards (like lesson tiles) feel like objects you can pick up.
 */
import { motion, useMotionTemplate, type HTMLMotionProps } from 'framer-motion';
import type { ReactNode } from 'react';
import { useTilt } from './usePointerMotion';

/** Props for {@link Card}. */
export interface CardProps extends Omit<HTMLMotionProps<'div'>, 'children'> {
  /** Lean toward the cursor with a moving highlight. Use on interactive cards. */
  tilt?: boolean;
  /** Corner radius; panels holding a sandbox use the larger one. */
  radius?: 'card' | 'panel';
  children: ReactNode;
}

/** Degrees a tilting card leans at most. */
const MAX_TILT_DEGREES = 4;

/** A glass card; optionally tilts toward the pointer. */
export function Card({
  tilt = false,
  radius = 'card',
  children,
  className = '',
  style,
  ...rest
}: CardProps) {
  const { rotateX, rotateY, glareX, glareY, handlers } = useTilt(MAX_TILT_DEGREES);
  const glare = useMotionTemplate`radial-gradient(420px circle at ${glareX}% ${glareY}%, var(--sp-sheen), transparent 60%)`;
  const radiusClass = radius === 'panel' ? 'rounded-panel' : 'rounded-card';

  return (
    <motion.div
      {...(tilt ? handlers : {})}
      style={tilt ? { rotateX, rotateY, transformPerspective: 900, ...style } : style}
      className={`group relative isolate border border-line bg-surface shadow-soft backdrop-blur-xl ${radiusClass} ${className}`}
      {...rest}
    >
      {tilt && (
        <motion.div
          aria-hidden="true"
          style={{ background: glare }}
          className={`pointer-events-none absolute inset-0 -z-10 opacity-0 transition-opacity duration-500 group-hover:opacity-100 ${radiusClass}`}
        />
      )}
      {children}
    </motion.div>
  );
}
