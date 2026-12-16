/**
 * Burst: a one-off spray of soft accent sparks, for finishing something
 * (a challenge, a perfect quiz). It fires whenever `trigger` changes to a new
 * non-zero value and cleans itself up. With reduced motion it shows a single
 * soft glow that fades instead of flying sparks.
 */
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { accentVar, type Accent } from './accent';
import { durations, easings } from './motion';

/** Props for {@link Burst}. */
export interface BurstProps {
  /** Change this to fire again; 0 means nothing has happened yet. */
  trigger: number;
  accent?: Accent;
  /** How far sparks travel, in pixels. */
  reach?: number;
}

const SPARKS = 14;
/** Seconds a spark lives. */
const SPARK_SECONDS = 0.9;

/**
 * Spark directions and sizes. Fixed rather than random so every burst looks
 * as considered as the first, with a little variety from the index.
 */
const SPARK_SHAPES = Array.from({ length: SPARKS }, (_, index) => {
  const angle = (index / SPARKS) * Math.PI * 2 + (index % 3) * 0.18;
  const distance = 0.65 + ((index * 7) % 5) * 0.09;
  return { dx: Math.cos(angle) * distance, dy: Math.sin(angle) * distance, size: 4 + (index % 3) };
});

/** Fills its (relatively positioned) parent and bursts from the center. */
export function Burst({ trigger, accent = 'networking', reach = 70 }: BurstProps) {
  const reduceMotion = useReducedMotion();
  const color = accentVar(accent);

  return (
    <span
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 grid place-items-center"
    >
      <AnimatePresence>
        {trigger > 0 && (
          <motion.span
            key={trigger}
            className="relative block size-0"
            initial={{ opacity: 1 }}
            animate={{ opacity: 0 }}
            transition={{ delay: SPARK_SECONDS, duration: durations.quick }}
          >
            <motion.span
              className="absolute -left-10 -top-10 block size-20 rounded-full blur-xl"
              style={{ background: color }}
              initial={{ opacity: 0.55, scale: 0.3 }}
              animate={{ opacity: 0, scale: reduceMotion ? 1 : 1.8 }}
              transition={{ duration: SPARK_SECONDS, ease: easings.out }}
            />
            {!reduceMotion &&
              SPARK_SHAPES.map((spark, index) => (
                <motion.span
                  key={index}
                  className="absolute block rounded-full"
                  style={{
                    width: spark.size,
                    height: spark.size,
                    left: -spark.size / 2,
                    top: -spark.size / 2,
                    background: color,
                    boxShadow: `0 0 10px ${color}`,
                  }}
                  initial={{ x: 0, y: 0, opacity: 1, scale: 1 }}
                  animate={{
                    x: spark.dx * reach,
                    y: spark.dy * reach,
                    opacity: 0,
                    scale: 0.4,
                  }}
                  transition={{ duration: SPARK_SECONDS, ease: easings.out }}
                />
              ))}
          </motion.span>
        )}
      </AnimatePresence>
    </span>
  );
}
