/**
 * Where everything on the design board is right now. Components, the loose end
 * of a cable and the glow under the pointer are motion values, so dragging
 * never re-renders React: parts and cables read the same values and stay
 * joined through every spring.
 */
import { animate, motionValue, type MotionValue } from 'framer-motion';
import type { Curve, Point } from '../../render/geometry';
import { springs, type SpringName } from '../../ui/motion';

/** A point that moves on springs. */
export interface Floating {
  readonly x: MotionValue<number>;
  readonly y: MotionValue<number>;
}

/** The moving state of one board. */
export interface BoardMotion {
  /** Position of a component, created at `start` when it is new. */
  of(id: string, start: Point): Floating;
  /** Whether a component is under the pointer, which it follows instead of its cell. */
  isHeld(id: string): boolean;
  setHeld(id: string | null): void;
  /** The loose end of the cable being pulled. */
  readonly cableEnd: Floating;
  /** The spot that lights up the pegs around it, and how strongly (0 to 1). */
  readonly glow: Floating & { readonly strength: MotionValue<number> };
  /** The live shape of every cable by link id, for the requests that run along them. */
  readonly cables: Map<string, MotionValue<Curve>>;
  /** Puts something in place without moving there. */
  jump(what: Floating, point: Point): void;
  /** Moves something there on a spring, keeping the speed it already has. */
  glide(what: Floating, point: Point, spring: SpringName): void;
  /** Fades the pegs' glow in or out. */
  setGlow(strength: 0 | 1): void;
  /** With reduced motion, everything jumps instead of gliding. */
  setCalm(calm: boolean): void;
}

/** Creates the moving state for one board. */
export function createBoardMotion(): BoardMotion {
  const parts = new Map<string, Floating>();
  let calm = false;
  let held: string | null = null;
  let glowTarget = 0;
  const floating = ({ x, y }: Point): Floating => ({ x: motionValue(x), y: motionValue(y) });
  const jump = (what: Floating, { x, y }: Point) => {
    what.x.jump(x);
    what.y.jump(y);
  };
  const glow = { ...floating({ x: 0, y: 0 }), strength: motionValue(0) };

  return {
    of(id, start) {
      let found = parts.get(id);
      if (!found) {
        found = floating(start);
        parts.set(id, found);
      }
      return found;
    },
    isHeld: (id) => id === held,
    setHeld(id) {
      held = id;
    },
    cableEnd: floating({ x: 0, y: 0 }),
    glow,
    cables: new Map(),
    jump,
    glide(what, point, spring) {
      if (calm) {
        jump(what, point);
        return;
      }
      animate(what.x, point.x, springs[spring]);
      animate(what.y, point.y, springs[spring]);
    },
    setGlow(strength) {
      // Called on every pointer move; restarting the spring each time would hold it back.
      if (strength === glowTarget) return;
      glowTarget = strength;
      animate(glow.strength, strength, springs.gentle);
    },
    setCalm(next) {
      calm = next;
    },
  };
}
