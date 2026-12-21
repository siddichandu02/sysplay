/**
 * The pegs of the design board, one per cell. They are barely there until
 * something is held over the board; then the ones nearby swell and light up,
 * and a ring glides to the peg the component would land on.
 */
import { AnimatePresence, motion, useReducedMotion, useTransform } from 'framer-motion';
import { cellPoint, type BoardLayout } from '../../render/boardGeometry';
import type { Point } from '../../render/geometry';
import { GRID_COLS, GRID_ROWS, type Cell } from '../../sim/design';
import { motionFor } from '../../ui/motion';
import type { BoardMotion } from './boardMotion';

const CELLS: readonly Cell[] = Array.from({ length: GRID_COLS * GRID_ROWS }, (_, i) => ({
  col: i % GRID_COLS,
  row: Math.floor(i / GRID_COLS),
}));

/** Distance, in cells, over which pegs feel what is held above them. */
const GLOW_REACH = 1.9;
const IDLE_RADIUS = 1.6;
/** How much a peg grows right under the held component. */
const GLOW_GROWTH = 3.4;
const IDLE_OPACITY = 0.34;
/** Gap between a component and the ring around its landing place. */
const RING_GAP = 7;

/** One peg, driven by how close the held thing is. */
function Peg({ at, reach, glow }: { at: Point; reach: number; glow: BoardMotion['glow'] }) {
  const near = useTransform(() => {
    const distance = Math.hypot(glow.x.get() - at.x, glow.y.get() - at.y);
    return glow.strength.get() * Math.max(0, 1 - distance / reach);
  });
  const radius = useTransform(near, (value) => IDLE_RADIUS + GLOW_GROWTH * value);
  return (
    <>
      <motion.circle cx={at.x} cy={at.y} r={radius} fill="var(--sp-mist)" opacity={IDLE_OPACITY} />
      <motion.circle cx={at.x} cy={at.y} r={radius} fill="var(--sp-networking)" opacity={near} />
    </>
  );
}

/** Props for {@link Pegs}. */
export interface PegsProps {
  layout: BoardLayout;
  glow: BoardMotion['glow'];
  /** The cell a held component would land in, if one is held. */
  landing: Cell | null;
}

/** All pegs, plus the ring that shows where a held component will land. */
export function Pegs({ layout, glow, landing }: PegsProps) {
  const reduceMotion = useReducedMotion();
  const size = layout.partSize + RING_GAP * 2;
  const spot = landing && cellPoint(layout, landing);
  const corner = spot && { x: spot.x - size / 2, y: spot.y - size / 2 };
  return (
    <g>
      {CELLS.map((cell) => (
        <Peg
          key={`${cell.col}-${cell.row}`}
          at={cellPoint(layout, cell)}
          reach={layout.cellWidth * GLOW_REACH}
          glow={glow}
        />
      ))}
      <AnimatePresence>
        {corner && (
          <motion.rect
            key="landing"
            width={size}
            height={size}
            rx={size * 0.3}
            fill="var(--sp-networking)"
            fillOpacity="0.08"
            stroke="var(--sp-networking)"
            strokeOpacity="0.7"
            strokeWidth="1.5"
            strokeDasharray="5 6"
            initial={{ ...corner, opacity: 0 }}
            animate={{ ...corner, opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={motionFor('gentle', reduceMotion)}
          />
        )}
      </AnimatePresence>
    </g>
  );
}
