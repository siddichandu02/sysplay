/**
 * The picture beside the replication story. Three servers, each a row with
 * its log, lined up by position so that being behind is a gap. The same
 * rows stay with us through every step: copies fall into them, one misses a
 * write somebody is looking for, and in the end they trade places when the
 * leader goes down.
 */
import { AnimatePresence, motion } from 'framer-motion';
import { accentVar } from '../../ui/accent';
import { motionFor, STAGGER_SECONDS } from '../../ui/motion';
import { LoopingDot } from '../LoopingDot';
import type { StoryScene } from '../types';
import { clamp } from '../../sim/math';

const WIDTH = 320;
const HEIGHT = 220;
const MID = WIDTH / 2;

/** Middle of each row, leader first. */
const ROW_Y = [42, 98, 154] as const;
const NODE = { x: 36, radius: 14 };
const TILE = { width: 23, height: 24, pitch: 31 };
const LOG_X = 66;
const POSITIONS = 8;
const NAMES = ['A', 'B', 'C'] as const;

const mint = accentVar('storage');
const violet = accentVar('messaging');
const sun = accentVar('caching');
const sky = accentVar('networking');
const coral = accentVar('consensus');

/** What the three servers look like at one step, in the order A, B, C. */
interface StepState {
  /** Writes in each log; null hides the server. */
  readonly logs: readonly (number | null)[];
  /** Row of each server, the leader on row 0. */
  readonly rows: readonly number[];
  readonly caption: string;
  /** What the picture shows, for screen readers. */
  readonly label: string;
}

const IN_ORDER = [0, 1, 2];

const STEPS: readonly StepState[] = [
  {
    logs: [5, null, null],
    rows: IN_ORDER,
    caption: 'one server, one copy of everything',
    label: 'A single server A with five writes in its log. There is no other copy.',
  },
  {
    logs: [5, 5, 5],
    rows: IN_ORDER,
    caption: 'A takes the writes, B and C copy them',
    label:
      'Three servers with the same five writes. A leads, and writes travel from it to B and C.',
  },
  {
    logs: [7, 6, 4],
    rows: IN_ORDER,
    caption: 'B is one behind, C is three behind',
    label: 'Leader A has seven writes, B has six and C has four. The missing places are empty.',
  },
  {
    logs: [7, 6, 4],
    rows: IN_ORDER,
    caption: 'A has your comment, C does not yet',
    label: 'A read looks for the newest write on server C and finds an empty place.',
  },
  {
    logs: [8, 7, 5],
    rows: IN_ORDER,
    caption: 'not saved until B has it too',
    label:
      'The newest write on leader A is hollow, not saved yet. It is on its way to B, and counts once it arrives.',
  },
  {
    logs: [8, 7, 7],
    rows: [2, 0, 1],
    caption: 'B takes over, and one write is lost',
    label:
      'Server A is down. B had the longest log and now leads, with C following. The last write on A is marked as lost.',
  },
];

/** The position a reader or a copy is after: the newest on A at steps 4 and 5. */
const WANTED = 6;
const NEWEST = 7;

const tileX = (pos: number) => LOG_X + pos * TILE.pitch;
const tileMid = (pos: number) => tileX(pos) + TILE.width / 2;

/** Color and weight of one write on one server. */
function tileLook(server: number, pos: number, step: number) {
  if (step === 0) return { stroke: sun, fill: 0.55 };
  if (server === 0 && pos === NEWEST) {
    return step === 5 ? { stroke: coral, fill: 0.6 } : { stroke: violet, fill: 0.08 };
  }
  // At step 4 the reader's own write stands out.
  if (step === 3 && pos === WANTED) return { stroke: sky, fill: 0.75 };
  return { stroke: mint, fill: 0.65 };
}

/** The replication story picture. */
const ReplicationScene: StoryScene = ({ step, reduceMotion }) => {
  const at = clamp(step, 0, STEPS.length - 1);
  const { logs, rows, caption, label } = STEPS[at] as StepState;
  const spring = motionFor('soft', reduceMotion);

  return (
    <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} className="h-auto w-full" role="img" aria-label={label}>
      {/* Travelling dots go first, so they pass behind the tiles. */}
      <AnimatePresence initial={false}>
        {!reduceMotion && (
          <motion.g
            key={at}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={motionFor('gentle', reduceMotion)}
          >
            <Travellers step={at} />
          </motion.g>
        )}
      </AnimatePresence>

      {NAMES.map((name, server) => {
        const length = logs[server] ?? null;
        const down = at === 5 && server === 0;
        const leads = rows[server] === 0;
        return (
          <motion.g
            key={name}
            initial={false}
            animate={{
              y: ROW_Y[rows[server] ?? 0] ?? 0,
              opacity: length === null ? 0 : down ? 0.6 : 1,
            }}
            transition={spring}
          >
            <line
              x1={LOG_X}
              x2={tileX(POSITIONS - 1) + TILE.width}
              className="stroke-line-strong"
              strokeDasharray="2 4"
            />
            <circle
              cx={NODE.x}
              r={NODE.radius}
              className="fill-raised transition-[stroke] duration-500"
              stroke={down ? coral : leads ? mint : 'var(--sp-line-strong)'}
              strokeWidth={1.5}
            />
            <text
              x={NODE.x}
              y={4.5}
              textAnchor="middle"
              className="fill-ink text-[13px] font-semibold"
            >
              {name}
            </text>
            <motion.path
              d={`M ${NODE.x - 8} -11 l 6 8 l -4 6 l 8 5 l -2 6`}
              fill="none"
              stroke={coral}
              strokeWidth={1.5}
              strokeLinejoin="round"
              initial={false}
              animate={{ pathLength: down ? 1 : 0, opacity: down ? 1 : 0 }}
              transition={spring}
            />
            {Array.from({ length: POSITIONS }, (_, pos) => {
              const here = length !== null && pos < length;
              const look = tileLook(server, pos, at);
              return (
                <motion.rect
                  key={pos}
                  x={tileX(pos)}
                  y={-TILE.height / 2}
                  width={TILE.width}
                  height={TILE.height}
                  rx={6}
                  fill={look.stroke}
                  stroke={look.stroke}
                  strokeWidth={1.2}
                  className="transition-[fill,stroke] duration-500"
                  initial={false}
                  animate={{ opacity: here ? 1 : 0, y: here ? 0 : -14, fillOpacity: look.fill }}
                  transition={{
                    ...spring,
                    delay: reduceMotion || !here ? 0 : server * STAGGER_SECONDS * 2,
                  }}
                />
              );
            })}
          </motion.g>
        );
      })}

      {/* The empty place on C where the reader expected the write. */}
      <motion.rect
        x={tileX(WANTED)}
        y={ROW_Y[2] - TILE.height / 2}
        width={TILE.width}
        height={TILE.height}
        rx={6}
        fill="none"
        stroke={coral}
        strokeWidth={1.6}
        strokeDasharray="3 3"
        initial={false}
        animate={{ opacity: at === 3 ? 1 : 0 }}
        transition={spring}
      />

      <AnimatePresence mode="wait" initial={false}>
        <motion.text
          key={at}
          x={MID}
          y={HEIGHT - 10}
          textAnchor="middle"
          className="fill-mist text-[11px]"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={motionFor('gentle', reduceMotion)}
        >
          {caption}
        </motion.text>
      </AnimatePresence>
    </svg>
  );
};

/** What is moving at each step: copies falling to followers, or a read going up. */
function Travellers({ step }: { step: number }) {
  const fall = (pos: number, row: 1 | 2, delay: number, color: string) => (
    <LoopingDot
      key={`${pos}-${row}`}
      color={color}
      duration={0.7 * row}
      delay={delay}
      repeatDelay={2.4 - 0.7 * row}
      path={[
        { x: tileMid(pos), y: ROW_Y[0] },
        { x: tileMid(pos), y: ROW_Y[0] + 20 },
        { x: tileMid(pos), y: ROW_Y[row] - 10 },
        { x: tileMid(pos), y: ROW_Y[row] },
      ]}
    />
  );
  switch (step) {
    case 1:
      return (
        <g>
          {fall(4, 1, 0.3, mint)}
          {fall(3, 2, 0.9, mint)}
        </g>
      );
    case 2:
      return (
        <g>
          {fall(6, 1, 0.3, mint)}
          {fall(4, 2, 0.6, mint)}
        </g>
      );
    case 3:
      return (
        <LoopingDot
          color={sky}
          duration={1}
          repeatDelay={1.2}
          path={[
            { x: tileMid(WANTED), y: HEIGHT - 28 },
            { x: tileMid(WANTED), y: ROW_Y[2] + 8 },
            { x: tileMid(WANTED), y: ROW_Y[2] },
            { x: tileMid(WANTED), y: ROW_Y[2] },
          ]}
        />
      );
    case 4:
      return fall(NEWEST, 1, 0.3, violet);
    default:
      return null;
  }
}

export default ReplicationScene;
