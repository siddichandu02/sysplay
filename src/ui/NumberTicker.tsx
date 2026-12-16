/**
 * NumberTicker: a number that rolls smoothly to each new value on a spring
 * instead of jumping, for counters and scores. Screen readers get the real
 * value straight away through a visually hidden copy.
 */
import { motion, useReducedMotion, useSpring, useTransform } from 'framer-motion';
import { useEffect } from 'react';

/** Props for {@link NumberTicker}. */
export interface NumberTickerProps {
  value: number;
  /** Turns the in-between number into text; rounds to a whole number by default. */
  format?: (value: number) => string;
  className?: string;
}

/** Spring for counting: settles in about half a second without overshooting. */
const COUNT_SPRING = { stiffness: 140, damping: 26, mass: 1 };

const round = (value: number) => String(Math.round(value));

/** A number that glides to its new value. */
export function NumberTicker({ value, format = round, className = '' }: NumberTickerProps) {
  const reduceMotion = useReducedMotion();
  const spring = useSpring(value, COUNT_SPRING);
  const text = useTransform(spring, format);

  useEffect(() => {
    if (reduceMotion) spring.jump(value);
    else spring.set(value);
  }, [spring, value, reduceMotion]);

  return (
    <span className={`tabular ${className}`}>
      <motion.span aria-hidden="true">{text}</motion.span>
      <span className="sr-only">{format(value)}</span>
    </span>
  );
}
