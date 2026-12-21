/**
 * ProgressRing: a small ring that fills clockwise from the top as progress
 * goes from 0 to 1, on a spring so live updates glide. When `done`, the
 * track lights up and a check mark draws itself in the middle.
 */
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import type { CSSProperties } from 'react';
import { accentVar, type Accent } from './accent';
import { motionFor } from './motion';

/** Props for {@link ProgressRing}. */
export interface ProgressRingProps {
  /** 0 to 1. Values outside are clamped. */
  progress: number;
  done?: boolean;
  accent?: Accent;
  /** Diameter in pixels. */
  size?: number;
  className?: string;
}

const STROKE = 3;

/** A progress ring with a check mark when done. Decorative: pair it with text. */
export function ProgressRing({
  progress,
  done = false,
  accent = 'networking',
  size = 36,
  className = '',
}: ProgressRingProps) {
  const reduceMotion = useReducedMotion();
  const spring = motionFor('gentle', reduceMotion);
  const clamped = Math.min(1, Math.max(0, progress));
  const radius = (size - STROKE) / 2;

  return (
    <svg
      viewBox={`0 0 ${size} ${size}`}
      width={size}
      height={size}
      aria-hidden="true"
      className={`shrink-0 -rotate-90 ${className}`}
      style={{ '--ring-accent': accentVar(accent) } as CSSProperties}
    >
      <circle
        cx={size / 2}
        cy={size / 2}
        r={radius}
        fill="none"
        strokeWidth={STROKE}
        className="stroke-line-strong"
      />
      <motion.circle
        cx={size / 2}
        cy={size / 2}
        r={radius}
        fill={done ? 'var(--ring-accent)' : 'transparent'}
        fillOpacity={0.16}
        stroke="var(--ring-accent)"
        strokeWidth={STROKE}
        strokeLinecap="round"
        initial={false}
        // An empty line still has round ends, which would show as a dot.
        animate={{ pathLength: done ? 1 : clamped, opacity: done || clamped > 0 ? 1 : 0 }}
        transition={spring}
      />
      <AnimatePresence>
        {done && (
          <motion.path
            key="check"
            d={`M${size * 0.32} ${size * 0.52} L${size * 0.45} ${size * 0.64} L${size * 0.69} ${size * 0.38}`}
            // Drawn in the ring's rotated frame, so turn it back upright.
            transform={`rotate(90 ${size / 2} ${size / 2})`}
            fill="none"
            stroke="var(--ring-accent)"
            strokeWidth={STROKE}
            strokeLinecap="round"
            strokeLinejoin="round"
            initial={{ pathLength: 0 }}
            animate={{ pathLength: 1 }}
            exit={{ opacity: 0 }}
            transition={{ ...spring, delay: reduceMotion ? 0 : 0.15 }}
          />
        )}
      </AnimatePresence>
    </svg>
  );
}
