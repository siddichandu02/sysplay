/**
 * Theme toggle: a sun that morphs into a moon. The sun's core swells while a
 * masking circle slides over it to carve the crescent, and the rays spin away.
 * Clicking switches theme with a circular reveal grown from the button.
 */
import { motion, useReducedMotion } from 'framer-motion';
import { useId } from 'react';
import { motionFor } from './motion';
import { switchTheme } from './theme';
import { useTheme } from './useTheme';

/** Angles of the sun's eight rays, in degrees. */
const RAY_ANGLES = [0, 45, 90, 135, 180, 225, 270, 315];

/** Round button that flips between dark and light theme. */
export function ThemeToggle() {
  const theme = useTheme();
  const reduceMotion = useReducedMotion();
  const maskId = useId();
  const isDark = theme === 'dark';
  const spring = motionFor('gentle', reduceMotion);

  return (
    <button
      type="button"
      onClick={(event) => {
        const rect = event.currentTarget.getBoundingClientRect();
        switchTheme(isDark ? 'light' : 'dark', {
          x: rect.left + rect.width / 2,
          y: rect.top + rect.height / 2,
        });
      }}
      aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
      className="group grid size-10 place-items-center rounded-full border border-line bg-surface text-ink shadow-soft backdrop-blur-xl transition-colors hover:bg-surface-hover"
    >
      <motion.svg
        viewBox="0 0 24 24"
        className="size-5"
        aria-hidden="true"
        initial={false}
        animate={{ rotate: isDark ? -30 : 0 }}
        transition={spring}
      >
        <mask id={maskId}>
          <rect width="24" height="24" fill="white" />
          <motion.circle
            r="7"
            fill="black"
            initial={false}
            animate={isDark ? { cx: 16.5, cy: 7.5 } : { cx: 30, cy: -6 }}
            transition={spring}
          />
        </mask>
        <motion.circle
          cx="12"
          cy="12"
          fill="currentColor"
          mask={`url(#${maskId})`}
          initial={false}
          animate={{ r: isDark ? 8.5 : 4.5 }}
          transition={spring}
        />
        <motion.g
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          style={{ originX: '12px', originY: '12px' }}
          initial={false}
          animate={
            isDark ? { opacity: 0, scale: 0.4, rotate: -90 } : { opacity: 1, scale: 1, rotate: 0 }
          }
          transition={spring}
        >
          {RAY_ANGLES.map((angle) => (
            <line
              key={angle}
              x1="12"
              y1="2.5"
              x2="12"
              y2="4.5"
              transform={`rotate(${angle} 12 12)`}
            />
          ))}
        </motion.g>
      </motion.svg>
    </button>
  );
}
