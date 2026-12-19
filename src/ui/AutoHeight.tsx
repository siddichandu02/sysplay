/**
 * AutoHeight: a wrapper whose height follows its content on a spring. Use it
 * where something appears, leaves or rewraps above other content, so what
 * sits below glides to its new place instead of jumping.
 *
 * The height is a plain motion value on purpose. Letting the library animate
 * from `auto` makes it measure the page and put the scroll position back,
 * which cuts off a smooth scroll that is under way.
 */
import { animate, motion, useMotionValue, useReducedMotion } from 'framer-motion';
import { useEffect, useRef, type ReactNode } from 'react';
import { springs } from './motion';

/** Props for {@link AutoHeight}. */
export interface AutoHeightProps {
  children: ReactNode;
  className?: string;
}

/** Animates its own height to fit `children`. Overflow stays visible for glows and shadows. */
export function AutoHeight({ children, className = '' }: AutoHeightProps) {
  const reduceMotion = useReducedMotion();
  const content = useRef<HTMLDivElement>(null);
  const height = useMotionValue<number | 'auto'>('auto');

  useEffect(() => {
    const element = content.current;
    if (!element) return undefined;
    let glide: { stop(): void } | null = null;
    const observer = new ResizeObserver(() => {
      const next = element.offsetHeight;
      const from = height.get();
      glide?.stop();
      // The first layout is already right, and moving the page around is
      // exactly what reduced motion asks to avoid.
      if (from === 'auto' || reduceMotion) height.set(next);
      else glide = animate(from, next, { ...springs.gentle, onUpdate: (px) => height.set(px) });
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
      glide?.stop();
    };
  }, [height, reduceMotion]);

  return (
    <motion.div className={className} style={{ height }}>
      {/* flow-root keeps the content's margins inside the measured box. */}
      <div ref={content} className="flow-root">
        {children}
      </div>
    </motion.div>
  );
}
