/**
 * The picture beside the Raft log story: five logs lined up by position, as
 * in the sandbox. Writes carry the number and color of their term, and one
 * line through the rows marks what is confirmed. Each step moves on from the
 * last one, and the line tears when the network does.
 */
import { AnimatePresence, motion, type Transition } from 'framer-motion';
import { accentVar } from '../../ui/accent';
import { motionFor } from '../../ui/motion';
import { LoopingDot } from '../LoopingDot';
import type { StoryScene } from '../types';
import { clamp } from '../../sim/math';

const WIDTH = 320;
const HEIGHT = 220;

const coral = accentVar('consensus');
const base = 'var(--sp-base)';
const ink = 'var(--sp-ink)';
const line = 'var(--sp-line-strong)';
/** One color per term, as in the sandbox. Red stays free for trouble. */
const TERM_COLORS = [accentVar('networking'), accentVar('storage'), accentVar('messaging')];
const colorOf = (term: number) => TERM_COLORS[term - 1] ?? TERM_COLORS[0];

const NAMES = ['A', 'B', 'C', 'D', 'E'] as const;
const NODE_X = 24;
const NODE_RADIUS = 12;
const ROWS = { top: 24, pitch: 35 };
const CUT_SPREAD = 8;
const LOG_LEFT = 50;
const TILE = { pitch: 25, width: 21, height: 19 };

interface RowState {
  /** Term of every write in the log, first one on the left. */
  readonly log: readonly number[];
  readonly confirmed: number;
  /** Row from the top. */
  readonly row: number;
  readonly term: number;
  readonly role?: 'leader' | 'candidate';
}

/** What the picture shows at one step. */
interface StepState {
  readonly rows: readonly RowState[];
  readonly cut?: boolean;
  /** Dots that fall from one server to others, at a log position (or beside the servers). */
  readonly sends?: {
    readonly from: number;
    readonly to: readonly number[];
    readonly pos: number;
  };
  /** Servers that say no. */
  readonly refusing?: readonly number[];
  readonly caption: string;
  /** What the picture shows, for screen readers. */
  readonly label: string;
}

const leads = { role: 'leader' } as const;

const STEPS: readonly StepState[] = [
  {
    rows: [
      { log: [1, 1, 1, 1], confirmed: 3, row: 0, term: 1, ...leads },
      { log: [1, 1, 1], confirmed: 3, row: 1, term: 1 },
      { log: [1, 1, 1], confirmed: 3, row: 2, term: 1 },
      { log: [1, 1, 1], confirmed: 3, row: 3, term: 1 },
      { log: [1, 1, 1], confirmed: 3, row: 4, term: 1 },
    ],
    sends: { from: 0, to: [1, 2, 3, 4], pos: 3 },
    caption: 'the leader A sends its newest write to all',
    label:
      'Five logs with three confirmed writes each. The leader A has a fourth one, not confirmed yet, and sends it to the others.',
  },
  {
    rows: [
      { log: [1, 1, 1, 1], confirmed: 4, row: 0, term: 1, ...leads },
      { log: [1, 1, 1, 1], confirmed: 3, row: 1, term: 1 },
      { log: [1, 1, 1, 1], confirmed: 3, row: 2, term: 1 },
      { log: [1, 1, 1], confirmed: 3, row: 3, term: 1 },
      { log: [1, 1, 1], confirmed: 3, row: 4, term: 1 },
    ],
    caption: 'A, B and C have it: confirmed',
    label:
      'A, B and C have the fourth write. That is three of five, so A moves its line and the write is confirmed.',
  },
  {
    rows: [
      { log: [1, 1, 1, 1, 1, 1], confirmed: 4, row: 3, term: 1, ...leads },
      { log: [1, 1, 1, 1], confirmed: 4, row: 0, term: 1 },
      { log: [1, 1, 1, 1], confirmed: 4, row: 1, term: 1 },
      { log: [1, 1, 1, 1], confirmed: 4, row: 2, term: 1 },
      { log: [1, 1, 1, 1, 1], confirmed: 4, row: 4, term: 1 },
    ],
    cut: true,
    sends: { from: 0, to: [4], pos: 5 },
    caption: 'two copies are not enough, so A has to wait',
    label:
      'The network is cut. A and E are on one side, B, C and D on the other. A has two new writes but can’t confirm them.',
  },
  {
    rows: [
      { log: [1, 1, 1, 1, 1, 1, 1], confirmed: 4, row: 3, term: 1, ...leads },
      { log: [1, 1, 1, 1, 2, 2], confirmed: 6, row: 0, term: 2, ...leads },
      { log: [1, 1, 1, 1, 2, 2], confirmed: 5, row: 1, term: 2 },
      { log: [1, 1, 1, 1, 2, 2], confirmed: 5, row: 2, term: 2 },
      { log: [1, 1, 1, 1, 1, 1], confirmed: 4, row: 4, term: 1 },
    ],
    cut: true,
    caption: 'the line moves on above the cut, not below',
    label:
      'B leads the upper side in term 2 and confirms two new writes there. Below the cut, A still leads term 1 with three writes it can’t confirm.',
  },
  {
    rows: [
      { log: [1, 1, 1, 1, 2, 2], confirmed: 6, row: 0, term: 2 },
      { log: [1, 1, 1, 1, 2, 2, 2], confirmed: 7, row: 1, term: 2, ...leads },
      { log: [1, 1, 1, 1, 2, 2, 2], confirmed: 6, row: 2, term: 2 },
      { log: [1, 1, 1, 1, 2, 2, 2], confirmed: 6, row: 3, term: 2 },
      { log: [1, 1, 1, 1, 2], confirmed: 5, row: 4, term: 2 },
    ],
    caption: 'A and E take over what term 2 wrote',
    label:
      'The network is whole again. A and E have thrown away their unconfirmed writes of term 1 and copy those of term 2 from B.',
  },
  {
    rows: [
      { log: [1, 1, 1, 1, 2, 2, 2, 2], confirmed: 8, row: 0, term: 3 },
      { log: [1, 1, 1, 1, 2, 2, 2, 2], confirmed: 8, row: 1, term: 3 },
      { log: [1, 1, 1, 1, 2, 2, 2, 2], confirmed: 8, row: 2, term: 3 },
      { log: [1, 1, 1, 1, 2, 2, 2, 2], confirmed: 8, row: 3, term: 3 },
      { log: [1, 1, 1, 1, 2], confirmed: 5, row: 4, term: 3, role: 'candidate' },
    ],
    refusing: [0, 1, 2, 3],
    caption: 'E asks for votes, but its log is too short',
    label:
      'E has missed three writes and asks for votes in term 3. A, B, C and D all have longer logs and refuse.',
  },
];

const tileX = (pos: number) => LOG_LEFT + pos * TILE.pitch;

const rowY = ({ row }: RowState, cut: boolean) =>
  ROWS.top + row * ROWS.pitch + (cut && row >= 3 ? CUT_SPREAD : 0);

/** The Raft log story picture. */
const RaftLogScene: StoryScene = ({ step, reduceMotion }) => {
  const at = clamp(step, 0, STEPS.length - 1);
  const { rows, cut = false, sends, refusing = [], caption, label } = STEPS[at] as StepState;
  const spring = motionFor('soft', reduceMotion);
  const soft = motionFor('gentle', reduceMotion);
  const yOf = (id: number) => rowY(rows[id] as RowState, cut);

  return (
    <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} className="h-auto w-full" role="img" aria-label={label}>
      <motion.path
        d={tear(ROWS.top + 2.5 * ROWS.pitch + CUT_SPREAD / 2)}
        fill="none"
        stroke={coral}
        strokeWidth={1.3}
        strokeLinejoin="round"
        initial={false}
        animate={{ pathLength: cut ? 1 : 0, opacity: cut ? 0.85 : 0 }}
        transition={spring}
      />

      <AnimatePresence initial={false}>
        {!reduceMotion && sends && (
          <motion.g
            key={at}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={soft}
          >
            {sends.to.map((to) => {
              const x = tileX(sends.pos) + TILE.width / 2;
              return (
                <LoopingDot
                  key={to}
                  color={colorOf((rows[sends.from] as RowState).term) as string}
                  duration={1.2}
                  delay={0}
                  repeatDelay={1.1}
                  radius={3}
                  path={[
                    { x, y: yOf(sends.from) + TILE.height / 2 },
                    { x, y: yOf(to) },
                  ]}
                />
              );
            })}
          </motion.g>
        )}
      </AnimatePresence>

      {rows.map((state, id) => (
        <LogRow
          key={NAMES[id]}
          name={NAMES[id] as string}
          state={state}
          y={yOf(id)}
          refuses={refusing.includes(id)}
          transition={spring}
        />
      ))}

      <AnimatePresence mode="wait" initial={false}>
        <motion.text
          key={at}
          x={WIDTH / 2}
          y={HEIGHT - 8}
          textAnchor="middle"
          className="fill-mist text-[11px]"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={soft}
        >
          {caption}
        </motion.text>
      </AnimatePresence>
    </svg>
  );
};

/** A jagged line across the picture. */
function tear(y: number): string {
  const points = Array.from({ length: 51 }, (_, i) => `${10 + i * 6} ${y + (i % 2 ? 2 : -2)}`);
  return `M ${points.join(' L ')}`;
}

interface LogRowProps {
  name: string;
  state: RowState;
  y: number;
  refuses: boolean;
  transition: Transition;
}

/** A server with its log. The bar behind the last confirmed write is its part of the line. */
function LogRow({ name, state, y, refuses, transition }: LogRowProps) {
  const { log, confirmed, term, role } = state;
  const color = colorOf(term);
  const leading = role === 'leader';
  return (
    <motion.g initial={false} animate={{ y }} transition={transition}>
      <line
        x1={LOG_LEFT}
        x2={WIDTH - 14}
        y1={0}
        y2={0}
        stroke={line}
        strokeDasharray="2 4"
        strokeOpacity={0.8}
      />
      <circle
        cx={NODE_X}
        r={NODE_RADIUS}
        className="fill-raised transition-[stroke] duration-500"
        stroke={color}
        strokeWidth={1.5}
      />
      <motion.circle
        cx={NODE_X}
        r={NODE_RADIUS - 2}
        fill={color}
        className="transition-[fill] duration-500"
        initial={false}
        animate={{ scale: leading ? 1 : 0.3, opacity: leading ? 1 : 0 }}
        transition={transition}
      />
      <circle
        cx={NODE_X}
        r={NODE_RADIUS + 4}
        fill="none"
        stroke={color}
        strokeWidth={1.5}
        strokeDasharray="3 4"
        className="transition-opacity duration-500"
        opacity={role === 'candidate' ? 1 : 0}
      />
      <text
        x={NODE_X}
        y={4}
        textAnchor="middle"
        fill={leading ? base : ink}
        className="font-display text-[11px] font-semibold transition-[fill] duration-500"
      >
        {name}
      </text>
      <AnimatePresence initial={false}>
        {log.map((entryTerm, pos) => (
          <Tile
            key={`${pos}:${entryTerm}`}
            pos={pos}
            term={entryTerm}
            solid={pos < confirmed}
            transition={transition}
          />
        ))}
      </AnimatePresence>
      <motion.line
        y1={-TILE.height / 2 - 4}
        y2={TILE.height / 2 + 4}
        stroke={ink}
        strokeWidth={2}
        strokeLinecap="round"
        initial={false}
        animate={{ x: tileX(confirmed) - (TILE.pitch - TILE.width) / 2 }}
        transition={transition}
      />
      <motion.path
        d="M -4 -4 L 4 4 M 4 -4 L -4 4"
        stroke={coral}
        strokeWidth={2}
        strokeLinecap="round"
        initial={false}
        animate={{ x: WIDTH - 36, opacity: refuses ? 1 : 0, scale: refuses ? 1 : 0.4 }}
        transition={transition}
      />
    </motion.g>
  );
}

interface TileProps {
  pos: number;
  term: number;
  solid: boolean;
  transition: Transition;
}

/** One write: hollow while it waits, solid once it is confirmed. Sinks when thrown away. */
function Tile({ pos, term, solid, transition }: TileProps) {
  const color = colorOf(term);
  return (
    <motion.g
      initial={{ opacity: 0, y: -12 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 14 }}
      transition={transition}
    >
      <rect
        x={tileX(pos)}
        y={-TILE.height / 2}
        width={TILE.width}
        height={TILE.height}
        rx={5}
        className="fill-raised"
      />
      <rect
        x={tileX(pos)}
        y={-TILE.height / 2}
        width={TILE.width}
        height={TILE.height}
        rx={5}
        fill={color}
        fillOpacity={solid ? 0.85 : 0.08}
        stroke={color}
        strokeWidth={1.2}
        className="transition-[fill-opacity] duration-500"
      />
      <text
        x={tileX(pos) + TILE.width / 2}
        y={3.5}
        textAnchor="middle"
        fill={solid ? base : ink}
        className="text-[10px] font-semibold transition-[fill] duration-500"
      >
        {term}
      </text>
    </motion.g>
  );
}

export default RaftLogScene;
