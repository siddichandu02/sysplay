/**
 * A glowing dot that loops along a path of points in a story picture. Story
 * scenes use it for requests travelling between clients, caches, limiters
 * and servers; reduced-motion scenes simply leave it out.
 */
import { motion } from 'framer-motion';

/** A point in a story picture's SVG space. */
export interface StoryPoint {
  readonly x: number;
  readonly y: number;
}

/** How one dot travels. */
export interface LoopingDotProps {
  /** Points it passes through; it fades in at the first and out at the last. */
  path: readonly StoryPoint[];
  /** Any CSS color, usually an accent variable. */
  color: string;
  /** Seconds for the whole path. */
  duration: number;
  /** Seconds before the first trip. */
  delay?: number;
  /** Seconds between trips. */
  repeatDelay?: number;
  radius?: number;
}

/** One request looping along a path, with a soft glow. */
export function LoopingDot({
  path,
  color,
  duration,
  delay = 0,
  repeatDelay = 0.6,
  radius = 3.5,
}: LoopingDotProps) {
  const first = path[0] ?? { x: 0, y: 0 };
  return (
    <motion.circle
      r={radius}
      fill={color}
      style={{ filter: `drop-shadow(0 0 5px ${color})` }}
      initial={{ cx: first.x, cy: first.y, opacity: 0 }}
      animate={{
        cx: path.map((point) => point.x),
        cy: path.map((point) => point.y),
        opacity: [0, ...path.slice(1, -1).map(() => 1), 0],
      }}
      transition={{ duration, repeat: Infinity, repeatDelay, delay, ease: 'easeInOut' }}
    />
  );
}
