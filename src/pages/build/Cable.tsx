/**
 * Cables: the links between components. A cable reads the live positions of
 * its two ends, so it follows a dragged component every frame, and its middle
 * hangs back on a loose spring, so it swings and settles like something with
 * a little weight.
 */
import { motion, useReducedMotion, useSpring, useTransform, type MotionValue } from 'framer-motion';
import { useEffect } from 'react';
import { cableCurve, curveMiddle, curvePath } from '../../render/boardGeometry';
import type { Curve } from '../../render/geometry';
import { clamp } from '../../sim/math';
import { durations, easings, motionFor, springs } from '../../ui/motion';
import type { BoardMotion, Floating } from './boardMotion';

/** Loose enough to swing past and come back once or twice. */
const SWING_SPRING = { stiffness: 130, damping: 9, mass: 1 };
/** Share of the lag that shows, and the most it may show, in pixels. */
const SWING_SHARE = 0.5;
const MAX_SWING_PX = 34;

/** Limits a swing, so a fast throw doesn't fling the cable off the board. */
function swing(lag: number): number {
  return clamp(lag * SWING_SHARE, -MAX_SWING_PX, MAX_SWING_PX);
}

/** The live curve between two moving points. */
function useCableCurve(
  from: Floating,
  to: Floating,
  portrait: boolean,
  bowPx: number,
): MotionValue<Curve> {
  const reduceMotion = useReducedMotion();
  const midX = useTransform(() => (from.x.get() + to.x.get()) / 2);
  const midY = useTransform(() => (from.y.get() + to.y.get()) / 2);
  const lagX = useSpring(midX, SWING_SPRING);
  const lagY = useSpring(midY, SWING_SPRING);
  const bow = useSpring(bowPx, springs.gentle as { stiffness: number; damping: number });
  useEffect(() => bow.set(bowPx), [bow, bowPx]);

  return useTransform(() => {
    // Read everything first: only values read here are followed.
    const lag = { x: lagX.get() - midX.get(), y: lagY.get() - midY.get() };
    return cableCurve(
      { x: from.x.get(), y: from.y.get() },
      { x: to.x.get(), y: to.y.get() },
      portrait,
      {
        bow: bow.get(),
        sway: reduceMotion ? { x: 0, y: 0 } : { x: swing(lag.x), y: swing(lag.y) },
      },
    );
  });
}

/** Props for {@link Cable}. */
export interface CableProps {
  linkId: string;
  /** Where the cable leaves its shape for others to read. */
  moving: BoardMotion;
  from: Floating;
  to: Floating;
  portrait: boolean;
  /** Sideways bend, to pass around a component in the way. */
  bowPx: number;
  /** Whether requests get here. */
  awake: boolean;
  selected: boolean;
  /** Draws itself in when it appears; off for a cable that was pulled by hand. */
  drawIn: boolean;
  /** Seconds to wait before drawing in. */
  delay: number;
  onSelect: () => void;
}

/** One link between two components, inside the board's `<svg>`. */
export function Cable(props: CableProps) {
  const { linkId, moving, from, to, portrait, bowPx, awake, selected, drawIn, delay, onSelect } =
    props;
  const reduceMotion = useReducedMotion();
  const curve = useCableCurve(from, to, portrait, bowPx);
  useEffect(() => {
    moving.cables.set(linkId, curve);
    return () => {
      moving.cables.delete(linkId);
    };
  }, [moving, linkId, curve]);
  const path = useTransform(curve, curvePath);
  const middle = useTransform(curve, curveMiddle);
  const arrow = {
    x: useTransform(middle, (at) => at.x),
    y: useTransform(middle, (at) => at.y),
    rotate: useTransform(middle, (at) => at.angle),
  };
  const color = selected ? 'var(--sp-ink)' : awake ? 'var(--sp-networking)' : 'var(--sp-mist)';
  const fade = { duration: durations.quick, ease: easings.out };

  return (
    <motion.g
      initial={{ opacity: drawIn ? 0 : 1 }}
      animate={{ opacity: 1, transition: { ...fade, delay } }}
      exit={{ opacity: 0, transition: fade }}
      style={{ color, transition: 'color 500ms' }}
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <motion.path
        d={path}
        strokeWidth={selected ? 3 : 2}
        strokeOpacity={selected ? 0.9 : 0.42}
        className="transition-[stroke-width,stroke-opacity] duration-300"
        initial={drawIn && !reduceMotion ? { pathLength: 0 } : false}
        animate={{ pathLength: 1 }}
        transition={{ ...springs.soft, delay }}
      />
      <motion.g style={arrow}>
        <path d="M-3 -5 3 0l-6 5" strokeWidth="2.2" />
      </motion.g>
      {/* A wide invisible copy, so a thin cable is easy to click or tap. */}
      <motion.path
        d={path}
        stroke="transparent"
        strokeWidth="22"
        data-link=""
        className="cursor-pointer"
        style={{ pointerEvents: 'stroke' }}
        onClick={(event) => {
          event.stopPropagation();
          onSelect();
        }}
      />
    </motion.g>
  );
}

/** Props for {@link LooseCable}. */
export interface LooseCableProps {
  from: Floating;
  end: Floating;
  portrait: boolean;
  /** How it goes with the component under the loose end. */
  state: 'open' | 'fits' | 'refused';
}

const LOOSE_COLORS: Readonly<Record<LooseCableProps['state'], string>> = {
  open: 'var(--sp-networking)',
  fits: 'var(--sp-storage)',
  refused: 'var(--sp-consensus)',
};

/** The cable on its way from a component to wherever the learner takes it. */
export function LooseCable({ from, end, portrait, state }: LooseCableProps) {
  const reduceMotion = useReducedMotion();
  const curve = useCableCurve(from, end, portrait, 0);
  const path = useTransform(curve, curvePath);
  return (
    <motion.g
      initial={false}
      exit={{ opacity: 0, transition: { duration: durations.base, ease: easings.out } }}
      style={{ color: LOOSE_COLORS[state], transition: 'color 200ms' }}
      className="pointer-events-none"
    >
      <motion.path
        d={path}
        fill="none"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeDasharray={state === 'refused' ? '2 9' : undefined}
      />
      <motion.circle
        cx={end.x}
        cy={end.y}
        fill="currentColor"
        initial={{ r: 0 }}
        animate={{ r: state === 'fits' ? 0 : 6 }}
        transition={motionFor('snappy', reduceMotion)}
      />
    </motion.g>
  );
}
