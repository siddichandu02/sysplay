/**
 * The soft light behind every page: two large pools of topic color that
 * drift very slowly. When the page changes, the new colors crossfade in, so
 * each section of the site has its own mood without a hard switch.
 *
 * The pools are radial gradients rather than blurred shapes; they look the
 * same and cost nothing to composite.
 */
import { AnimatePresence, motion } from 'framer-motion';
import { accentVar, type Accent } from '../ui/accent';
import { durations, easings } from '../ui/motion';

/** Props for {@link AmbientLight}. */
export interface AmbientLightProps {
  /** Main pool color, then the fill color. */
  colors: readonly [Accent, Accent];
}

/** Gradient for one pool: the accent fading out from the middle. */
function pool(accent: Accent, strength: number): string {
  return `radial-gradient(closest-side, color-mix(in srgb, ${accentVar(accent)} ${strength}%, transparent), transparent)`;
}

/** Strength of each pool, as a percentage of the accent mixed in. */
const MAIN_STRENGTH = 22;
const FILL_STRENGTH = 14;

/** Fixed, decorative background light that follows the current page. */
export function AmbientLight({ colors }: AmbientLightProps) {
  const [main, fill] = colors;
  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 -z-10 overflow-hidden">
      <AnimatePresence initial={false}>
        <motion.div
          key={`${main}-${fill}`}
          className="absolute inset-0"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: durations.slow * 2, ease: easings.out }}
        >
          <div
            className="ambient-drift absolute -top-[30vh] left-1/2 h-[80vh] w-[110vw] -translate-x-1/2 md:w-[70vw]"
            style={{ background: pool(main, MAIN_STRENGTH) }}
          />
          <div
            className="ambient-drift-slow absolute -right-[20vw] -bottom-[30vh] h-[70vh] w-[80vw] md:w-[50vw]"
            style={{ background: pool(fill, FILL_STRENGTH) }}
          />
        </motion.div>
      </AnimatePresence>
    </div>
  );
}
