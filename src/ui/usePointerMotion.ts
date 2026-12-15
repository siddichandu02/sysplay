/**
 * Pointer-driven motion shared by components: a magnetic pull toward the
 * cursor (buttons) and a soft 3D tilt (cards). Both run on spring-smoothed
 * motion values, so they never re-render React while the pointer moves, and
 * both switch off under reduced motion or on touch screens.
 */
import { useMotionValue, useReducedMotion, useSpring, type MotionValue } from 'framer-motion';
import type { PointerEvent } from 'react';
import { springs } from './motion';

/** Handlers to spread on the element that should react to the pointer. */
interface PointerHandlers {
  onPointerMove: (event: PointerEvent<HTMLElement>) => void;
  onPointerLeave: () => void;
}

/** Where the pointer sits inside an element, from -0.5 to 0.5 on each axis. */
function relativePointer(event: PointerEvent<HTMLElement>): { x: number; y: number } {
  const rect = event.currentTarget.getBoundingClientRect();
  return {
    x: (event.clientX - rect.left) / rect.width - 0.5,
    y: (event.clientY - rect.top) / rect.height - 0.5,
  };
}

function useSmoothedPair() {
  const x = useMotionValue(0);
  const y = useMotionValue(0);
  const spring = springs.gentle as { stiffness: number; damping: number };
  return {
    raw: { x, y },
    smooth: { x: useSpring(x, spring), y: useSpring(y, spring) },
  };
}

/**
 * Magnetic hover: the element drifts up to `strength` pixels toward the cursor.
 * Returns motion values for `style={{ x, y }}` and the pointer handlers.
 */
export function useMagnetic(strength = 6): {
  x: MotionValue<number>;
  y: MotionValue<number>;
  handlers: PointerHandlers;
} {
  const reduceMotion = useReducedMotion();
  const { raw, smooth } = useSmoothedPair();

  const handlers: PointerHandlers = {
    onPointerMove: (event) => {
      if (reduceMotion || event.pointerType !== 'mouse') return;
      const pointer = relativePointer(event);
      raw.x.set(pointer.x * strength * 2);
      raw.y.set(pointer.y * strength * 2);
    },
    onPointerLeave: () => {
      raw.x.set(0);
      raw.y.set(0);
    },
  };
  return { x: smooth.x, y: smooth.y, handlers };
}

/**
 * Soft tilt: the element leans up to `maxDegrees` toward the cursor. Also
 * returns the pointer position (0-100%) so a highlight can follow it.
 */
export function useTilt(maxDegrees = 5): {
  rotateX: MotionValue<number>;
  rotateY: MotionValue<number>;
  glareX: MotionValue<number>;
  glareY: MotionValue<number>;
  handlers: PointerHandlers;
} {
  const reduceMotion = useReducedMotion();
  const { raw, smooth } = useSmoothedPair();
  const glareX = useMotionValue(50);
  const glareY = useMotionValue(0);

  const handlers: PointerHandlers = {
    onPointerMove: (event) => {
      if (reduceMotion || event.pointerType !== 'mouse') return;
      const pointer = relativePointer(event);
      // Pointer low on the card tips its top edge away, as if pressed there.
      raw.x.set(-pointer.y * maxDegrees * 2);
      raw.y.set(pointer.x * maxDegrees * 2);
      glareX.set((pointer.x + 0.5) * 100);
      glareY.set((pointer.y + 0.5) * 100);
    },
    onPointerLeave: () => {
      raw.x.set(0);
      raw.y.set(0);
    },
  };
  return { rotateX: smooth.x, rotateY: smooth.y, glareX, glareY, handlers };
}
