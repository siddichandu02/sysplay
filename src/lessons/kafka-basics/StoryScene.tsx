/**
 * The picture beside the Kafka story. The same nine messages stay on screen
 * the whole time: first one column, then scattered over three, then sorted
 * by order once there is a key. Under the columns the readers appear, and
 * triangles at the side show how far each team has read.
 */
import { AnimatePresence, motion } from 'framer-motion';
import { accentVar } from '../../ui/accent';
import { motionFor, STAGGER_SECONDS } from '../../ui/motion';
import { LoopingDot, type StoryPoint } from '../LoopingDot';
import type { StoryScene } from '../types';
import { clamp } from '../../sim/math';

const WIDTH = 320;
const HEIGHT = 220;
const MID = WIDTH / 2;

const ORDERS = ['A', 'B', 'C'] as const;
const ORDER_COLORS = [accentVar('networking'), accentVar('storage'), accentVar('caching')] as const;
const violet = accentVar('messaging');
const coral = accentVar('consensus');
const ink = 'var(--sp-ink)';

const TILE = { width: 62, height: 15 };
/** Nine tiles on top of each other need small steps; three columns have room for bigger tiles. */
const LIST = { scale: 1, pitch: 17.5 };
const COLUMNS = { scale: 1.2, pitch: 23.5 };
const COLUMN = { pitch: 98, bottom: 158 };
/** Team bars under the columns. */
const BAR = { y: 171, height: 15 };
const SECOND_Y = 191;
const IDLE = { x: 303, size: 15 };
const RAIL = (TILE.width / 2) * COLUMNS.scale + 6;

/** Every message in the order it was sent: which order it belongs to, and what happened. */
const MESSAGES = [
  { order: 0, text: 'placed' },
  { order: 1, text: 'placed' },
  { order: 0, text: 'paid' },
  { order: 2, text: 'placed' },
  { order: 1, text: 'paid' },
  { order: 0, text: 'sent' },
  { order: 2, text: 'paid' },
  { order: 1, text: 'sent' },
  { order: 2, text: 'sent' },
] as const;
/** The message that is handled too early in the third step. */
const TOO_EARLY = 5;

type Place = readonly [column: number, row: number];

/** Where the messages sit, with row 0 the oldest at the bottom. */
const ONE_LIST: readonly Place[] = MESSAGES.map((_, row) => [1, row] as const);
const SCATTERED: readonly Place[] = [
  [0, 0],
  [0, 1],
  [0, 2],
  [2, 0],
  [2, 1],
  [1, 0],
  [1, 1],
  [1, 2],
  [2, 2],
];
const BY_ORDER: readonly Place[] = MESSAGES.map(({ order }, at) => [
  order,
  MESSAGES.slice(0, at).filter((other) => other.order === order).length,
]);

/** What the picture shows at one step. */
interface StepState {
  readonly places: readonly Place[];
  /** Messages the team has read in each column, or null without a team. */
  readonly read: readonly number[] | null;
  /** The same for the second team. */
  readonly second: readonly number[] | null;
  /** Consumers drawn under the columns, and whether one more is idle. */
  readonly bars: boolean;
  readonly idle: boolean;
  readonly caption: string;
  /** What the picture shows, for screen readers. */
  readonly label: string;
}

const STEPS: readonly StepState[] = [
  {
    places: ONE_LIST,
    read: null,
    second: null,
    bars: false,
    idle: false,
    caption: 'newest on top, nothing is ever removed',
    label: 'One column of nine messages from the orders A, B and C, the newest on top.',
  },
  {
    places: SCATTERED,
    read: null,
    second: null,
    bars: false,
    idle: false,
    caption: 'one topic, three partitions',
    label: 'The nine messages are spread over three shorter columns without any pattern.',
  },
  {
    places: SCATTERED,
    read: [1, 1, 1],
    second: null,
    bars: false,
    idle: false,
    caption: 'A was sent, but nobody has seen it paid',
    label:
      'The first message of every column has been read. One of them says that A was sent, while the message that A was paid is still waiting in another column.',
  },
  {
    places: BY_ORDER,
    read: null,
    second: null,
    bars: false,
    idle: false,
    caption: 'same key, same partition',
    label: 'Every order has a column to itself: placed at the bottom, then paid, then sent.',
  },
  {
    places: BY_ORDER,
    read: [2, 1, 1],
    second: null,
    bars: true,
    idle: true,
    caption: 'one reader each, the fourth has no work',
    label: 'Under every column is one consumer reading it. A fourth consumer stands aside.',
  },
  {
    places: BY_ORDER,
    read: [2, 3, 2],
    second: [1, 0, 1],
    bars: true,
    idle: false,
    caption: 'two teams, two sets of bookmarks',
    label:
      'Two teams read the same three columns. Each has its own bookmark beside every column, and they are at different places.',
  },
];

const columnX = (column: number) => MID + (column - 1) * COLUMN.pitch;
/** Middle of a row; whole numbers are tiles, so a bookmark after `n` messages sits at n - 0.5. */
const rowY = (row: number, { scale, pitch } = COLUMNS) =>
  COLUMN.bottom - (TILE.height * scale) / 2 - row * pitch;

/** The Kafka story picture. */
const KafkaScene: StoryScene = ({ step, reduceMotion }) => {
  const at = clamp(step, 0, STEPS.length - 1);
  const state = STEPS[at] as StepState;
  const { places, read, second, bars, idle, caption, label } = state;
  const spring = motionFor('soft', reduceMotion);
  const soft = motionFor('gentle', reduceMotion);
  const size = places === ONE_LIST ? LIST : COLUMNS;
  // Dim what every team has read, as the sandbox does.
  const needed = (column: number) => Math.min(read?.[column] ?? 0, second?.[column] ?? 9);

  return (
    <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} className="h-auto w-full" role="img" aria-label={label}>
      <AnimatePresence initial={false}>
        {!reduceMotion && (
          <motion.g
            key={at}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={soft}
          >
            <Travellers step={at} />
          </motion.g>
        )}
      </AnimatePresence>

      {MESSAGES.map(({ order, text }, message) => {
        const [column, row] = places[message] as Place;
        const early = at === 2 && message === TOO_EARLY;
        const done = !early && row < needed(column);
        return (
          <motion.g
            key={message}
            initial={false}
            animate={{
              x: columnX(column),
              y: rowY(row, size),
              scale: size.scale,
              opacity: done ? 0.45 : 1,
            }}
            transition={{ ...spring, delay: reduceMotion ? 0 : (message * STAGGER_SECONDS) / 2 }}
          >
            <rect
              x={-TILE.width / 2}
              y={-TILE.height / 2}
              width={TILE.width}
              height={TILE.height}
              rx={5}
              className="fill-raised"
            />
            <rect
              x={-TILE.width / 2}
              y={-TILE.height / 2}
              width={TILE.width}
              height={TILE.height}
              rx={5}
              fill={ORDER_COLORS[order]}
              fillOpacity={0.26}
              stroke={early ? coral : ORDER_COLORS[order]}
              strokeWidth={early ? 2 : 1}
              strokeDasharray={early ? '4 2.5' : undefined}
              className="transition-[stroke] duration-500"
            />
            <text y={3.4} textAnchor="middle" className="fill-ink text-[10px] font-semibold">
              {ORDERS[order]} {text}
            </text>
          </motion.g>
        );
      })}

      {ORDERS.map((_, column) => (
        <g key={column}>
          <Bookmark column={column} side={-1} read={read} color={violet} transition={spring} />
          <Bookmark column={column} side={1} read={second} color={ink} transition={spring} />
          <motion.g
            initial={false}
            animate={{ opacity: bars ? 1 : 0, y: bars ? 0 : 8 }}
            transition={{ ...spring, delay: reduceMotion ? 0 : column * STAGGER_SECONDS }}
          >
            <Bar x={columnX(column)} y={BAR.y} width={COLUMN.pitch - 10} color={violet}>
              shipping {column + 1}
            </Bar>
          </motion.g>
        </g>
      ))}

      <motion.g
        initial={false}
        animate={{ opacity: idle ? 1 : 0, x: idle ? 0 : 10 }}
        transition={spring}
      >
        <Bar x={IDLE.x} y={SECOND_Y} width={IDLE.size} color="var(--sp-mist)">
          4
        </Bar>
      </motion.g>
      <motion.g
        initial={false}
        animate={{ opacity: second ? 1 : 0, y: second ? 0 : 8 }}
        transition={spring}
      >
        <Bar x={MID} y={SECOND_Y} width={COLUMN.pitch * 3 - 10} color={ink}>
          reports
        </Bar>
      </motion.g>

      <AnimatePresence mode="wait" initial={false}>
        <motion.text
          key={at}
          x={MID}
          y={HEIGHT - 6}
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

interface BarProps {
  x: number;
  y: number;
  width: number;
  color: string;
  children: React.ReactNode;
}

/** A consumer, as wide as what it reads. */
function Bar({ x, y, width, color, children }: BarProps) {
  return (
    <g>
      <rect
        x={x - width / 2}
        y={y - BAR.height / 2}
        width={width}
        height={BAR.height}
        rx={BAR.height / 2}
        fill={color}
        fillOpacity={0.16}
        stroke={color}
        strokeWidth={1.2}
      />
      <text x={x} y={y + 3.4} textAnchor="middle" className="fill-ink text-[10px] font-semibold">
        {children}
      </text>
    </g>
  );
}

interface BookmarkProps {
  column: number;
  /** -1 is left of the column, 1 right of it. */
  side: -1 | 1;
  /** Messages read per column, or null to hide it. */
  read: readonly number[] | null;
  color: string;
  transition: ReturnType<typeof motionFor>;
}

/** A triangle pointing at the line between what a team has read and what is next. */
function Bookmark({ column, side, read, color, transition }: BookmarkProps) {
  return (
    <motion.path
      d={side === -1 ? 'M -3 -5 L 5 0 L -3 5 Z' : 'M 3 -5 L -5 0 L 3 5 Z'}
      fill={color}
      initial={false}
      animate={{
        x: columnX(column) + side * RAIL,
        y: rowY((read?.[column] ?? 0) - 0.5),
        opacity: read ? 1 : 0,
      }}
      transition={transition}
    />
  );
}

/** What is moving at each step: new messages coming in, or read ones going to a consumer. */
function Travellers({ step }: { step: number }) {
  const start: StoryPoint = { x: MID, y: -4 };
  if (step === 1 || step === 3) {
    return (
      <g>
        {ORDERS.map((_, column) => (
          <LoopingDot
            key={column}
            color={ORDER_COLORS[(column + (step === 1 ? 1 : 0)) % 3] as string}
            duration={1.5}
            delay={column * 0.6}
            repeatDelay={0.9}
            path={[
              start,
              { x: lerpX(start.x, columnX(column), 0.4), y: 18 },
              { x: columnX(column), y: 46 },
              { x: columnX(column), y: 80 },
            ]}
          />
        ))}
      </g>
    );
  }
  if (step < 4) return null;
  return (
    <g>
      {ORDERS.map((_, column) => (
        <LoopingDot
          key={column}
          color={ORDER_COLORS[column] as string}
          duration={1.1}
          delay={column * 0.45}
          repeatDelay={0.8}
          radius={2.6}
          path={[
            { x: columnX(column) - RAIL, y: rowY(1.5) },
            { x: columnX(column) - RAIL, y: rowY(0.5) },
            { x: columnX(column) - RAIL, y: BAR.y - BAR.height / 2 },
          ]}
        />
      ))}
    </g>
  );
}

const lerpX = (from: number, to: number, t: number) => from + (to - from) * t;

export default KafkaScene;
