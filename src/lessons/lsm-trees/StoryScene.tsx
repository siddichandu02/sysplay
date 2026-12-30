/**
 * The picture beside the LSM trees story. Twelve keys each have a column,
 * and the same fourteen values stay with us from the second step on: they
 * gather in memory, drop to disk as a layer, pile up, get dug through, and
 * fall together into one layer when the pile is merged. Like in the sandbox,
 * a value only ever moves up or down its own column.
 */
import { AnimatePresence, motion } from 'framer-motion';
import type { ReactNode } from 'react';
import { accentVar } from '../../ui/accent';
import { motionFor, STAGGER_SECONDS } from '../../ui/motion';
import { LoopingDot } from '../LoopingDot';
import type { StoryScene } from '../types';
import { clamp } from '../../sim/math';

const WIDTH = 320;
const HEIGHT = 220;
const MID = WIDTH / 2;
const STEP_COUNT = 6;

const COLUMNS = 12;
const PITCH = 18;
const BAR_WIDTH = 10;
const LAYER = { width: COLUMNS * PITCH + 10, height: 32 };
const LAYER_X = MID - LAYER.width / 2;

/** Memory, and the three places a table can lie on disk. */
const MEMORY_Y = 22;
const DEPTHS = [72, 112, 152] as const;
/** Where the pile ends up when it is merged. */
const MERGED_Y = DEPTHS[1];
const LOG_Y = 112;

const mint = accentVar('storage');
const violet = accentVar('messaging');
const sun = accentVar('caching');
const coral = accentVar('consensus');

/** Keys of each table by column, newest first. Columns 3 and 5 have two copies. */
const TABLES = [
  [2, 5, 7, 10],
  [0, 3, 5, 8],
  [1, 3, 4, 6, 9, 11],
] as const;
/** Painting order: merged into one, the oldest table's box has to be at the back. */
const OLDEST_FIRST = [2, 1, 0] as const;
/** The newest table's values in the order they were written. */
const ARRIVED = [7, 2, 10, 5];
/** The column the story looks for; only the oldest table has it. */
const WANTED = 9;

const columnX = (column: number) => LAYER_X + 5 + (column + 0.5) * PITCH;
const barHeight = (column: number) => 6 + (column / (COLUMNS - 1)) * (LAYER.height - 13);

/** Where a table is at each step, or null while it isn't in the picture. */
function tableY(table: number, step: number): number | null {
  if (step === 0) return null;
  if (table === 0 && step === 1) return MEMORY_Y;
  if (step === 4) return MERGED_Y;
  if (table === 0) return DEPTHS[0];
  return step >= 3 ? (DEPTHS[table] as number) : null;
}

/** Whether a newer table has the same key. */
const isOldCopy = (table: number, column: number) =>
  TABLES.slice(0, table).some((keys) => (keys as readonly number[]).includes(column));

/** The LSM trees story picture. */
const LsmScene: StoryScene = ({ step, reduceMotion }) => {
  const at = clamp(step, 0, STEP_COUNT - 1);
  const spring = motionFor('soft', reduceMotion);
  const digging = at === 3 || at === 5;

  return (
    <svg
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      className="h-auto w-full"
      role="img"
      aria-label={LABELS[at]}
    >
      {/* Memory floats above the line that a crash can't reach. */}
      <motion.g initial={false} animate={{ opacity: at === 0 ? 0 : 1 }} transition={spring}>
        <rect
          x={LAYER_X}
          y={MEMORY_Y}
          width={LAYER.width}
          height={LAYER.height}
          rx={8}
          fill="none"
          stroke={violet}
          strokeOpacity={0.6}
          strokeWidth={1.3}
          strokeDasharray="4 4"
        />
        <text x={LAYER_X} y={MEMORY_Y - 7} className="fill-mist text-[10px]">
          memory
        </text>
        <text x={LAYER_X} y={DEPTHS[0] - 6} className="fill-mist text-[10px]">
          disk
        </text>
      </motion.g>

      {OLDEST_FIRST.map((table) => {
        const columns: readonly number[] = TABLES[table] ?? [];
        const y = tableY(table, at);
        const shown = y !== null;
        // A table that isn't here yet waits a little above its place.
        const top = y ?? (DEPTHS[table] as number) - 14;
        const inMemory = table === 0 && at === 1;
        const skipped = at === 5 && table < 2;
        return (
          <motion.g
            key={table}
            initial={false}
            animate={{ y: top, opacity: shown ? (skipped ? 0.45 : 1) : 0 }}
            transition={{
              ...spring,
              delay: reduceMotion || !shown ? 0 : (TABLES.length - 1 - table) * STAGGER_SECONDS,
            }}
          >
            <motion.rect
              x={LAYER_X}
              width={LAYER.width}
              height={LAYER.height}
              rx={8}
              className="fill-raised stroke-line-strong"
              initial={false}
              // Merged, the three boxes would stack up; one is enough.
              animate={{ opacity: inMemory || (at === 4 && table < 2) ? 0 : 1 }}
              transition={spring}
            />
            {columns.map((column) => (
              <motion.rect
                key={column}
                x={columnX(column) - BAR_WIDTH / 2}
                y={LAYER.height - 4 - barHeight(column)}
                width={BAR_WIDTH}
                height={barHeight(column)}
                rx={3}
                fill={inMemory ? violet : digging && column === WANTED ? sun : mint}
                className="transition-[fill] duration-500"
                initial={false}
                animate={{
                  opacity: isOldCopy(table, column) ? (at === 4 ? 0 : 0.3) : 0.85,
                }}
                transition={spring}
              />
            ))}
          </motion.g>
        );
      })}

      <AnimatePresence mode="wait" initial={false}>
        <motion.g
          key={at}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={motionFor('gentle', reduceMotion)}
        >
          <StepPicture step={at} reduceMotion={reduceMotion} />
        </motion.g>
      </AnimatePresence>
    </svg>
  );
};

function Caption({ children }: { children: ReactNode }) {
  return (
    <text x={MID} y={HEIGHT - 10} textAnchor="middle" className="fill-mist text-[11px]">
      {children}
    </text>
  );
}

/** What is special to each step, and the line under it. */
function StepPicture({ step, reduceMotion }: { step: number; reduceMotion: boolean }) {
  switch (step) {
    case 0:
      return (
        <g>
          <ScatteredPages reduceMotion={reduceMotion} />
          <Caption>four writes, four different pages</Caption>
        </g>
      );
    case 1:
      return (
        <g>
          <Log reduceMotion={reduceMotion} />
          <Caption>sorted in memory, safe in the log</Caption>
        </g>
      );
    case 2:
      return <Caption>one write for the whole batch</Caption>;
    case 3:
      return (
        <g>
          <Dig stops={DEPTHS} reduceMotion={reduceMotion} />
          <Caption>three tables, three reads</Caption>
        </g>
      );
    case 4:
      return <Caption>fourteen values in, twelve out: two were old copies</Caption>;
    default:
      return (
        <g>
          <Dig stops={[DEPTHS[2]]} reduceMotion={reduceMotion} />
          {[DEPTHS[0], DEPTHS[1]].map((y) => (
            <text
              key={y}
              x={LAYER_X + LAYER.width + 8}
              y={y + LAYER.height / 2 + 4}
              className="fill-ink text-[11px] font-medium"
            >
              no
            </text>
          ))}
          <text
            x={LAYER_X + LAYER.width + 8}
            y={DEPTHS[2] + LAYER.height / 2 + 4}
            className="fill-ink text-[11px] font-medium"
          >
            maybe
          </text>
          <Caption>two tables skipped, one read</Caption>
        </g>
      );
  }
}

/** Pages of a B-tree on disk, with writes landing on one after another. */
const PAGES = Array.from({ length: 15 }, (_, index) => ({
  x: 48 + (index % 5) * 46,
  y: 62 + Math.floor(index / 5) * 42,
}));
const PAGE_SIZE = { width: 38, height: 30 };
/** Pages the four writes belong on: nowhere near each other. */
const HIT_PAGES = [8, 1, 14, 5];

function ScatteredPages({ reduceMotion }: { reduceMotion: boolean }) {
  return (
    <g>
      {PAGES.map(({ x, y }, index) => {
        const hit = HIT_PAGES.indexOf(index);
        return (
          <g key={index}>
            <rect x={x} y={y} {...PAGE_SIZE} rx={7} className="fill-raised stroke-line-strong" />
            {[0, 1, 2].map((bar) => {
              const height = 6 + index + bar * 1.4;
              return (
                <rect
                  key={bar}
                  x={x + 8 + bar * 8}
                  y={y + PAGE_SIZE.height - 4 - height}
                  width={5.5}
                  height={height}
                  rx={2}
                  fill={mint}
                  fillOpacity={0.5}
                />
              );
            })}
            {hit >= 0 && (
              <motion.rect
                x={x}
                y={y}
                {...PAGE_SIZE}
                rx={7}
                fill="none"
                stroke={coral}
                strokeWidth={1.6}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{
                  ...motionFor('soft', reduceMotion),
                  delay: reduceMotion ? 0 : 0.7 + hit * 0.5,
                }}
              />
            )}
          </g>
        );
      })}
      {!reduceMotion &&
        HIT_PAGES.map((page, index) => {
          const { x, y } = PAGES[page] as { x: number; y: number };
          const to = { x: x + PAGE_SIZE.width / 2, y: y + PAGE_SIZE.height / 2 };
          return (
            <LoopingDot
              key={page}
              color={violet}
              duration={0.9}
              delay={index * 0.5}
              repeatDelay={2.1}
              path={[{ x: MID, y: 16 }, { x: (MID + to.x) / 2, y: 36 }, to, to]}
            />
          );
        })}
    </g>
  );
}

/** The same values as in memory, one after another as they came. */
function Log({ reduceMotion }: { reduceMotion: boolean }) {
  return (
    <g>
      <rect
        x={LAYER_X}
        y={LOG_Y}
        width={LAYER.width}
        height={LAYER.height}
        rx={8}
        className="fill-raised stroke-line-strong"
      />
      <text x={LAYER_X} y={LOG_Y - 6} className="fill-mist text-[10px]">
        log, in the order they came
      </text>
      {ARRIVED.map((column, index) => {
        const height = barHeight(column);
        return (
          <motion.rect
            key={column}
            width={BAR_WIDTH}
            height={height}
            rx={3}
            className="fill-mist"
            x={columnX(index) - BAR_WIDTH / 2}
            initial={{ y: LOG_Y + 8 - height, opacity: 0 }}
            animate={{ y: LOG_Y + LAYER.height - 4 - height, opacity: 0.75 }}
            transition={{
              ...motionFor('soft', reduceMotion),
              delay: reduceMotion ? 0 : 0.2 + index * STAGGER_SECONDS * 2,
            }}
          />
        );
      })}
    </g>
  );
}

/** A lookup going down one column, resting on every table it reads. */
function Dig({ stops, reduceMotion }: { stops: readonly number[]; reduceMotion: boolean }) {
  const x = columnX(WANTED);
  const bottom = DEPTHS[2] + LAYER.height / 2;
  const middles = [MEMORY_Y, ...stops].map((y) => y + LAYER.height / 2);
  return (
    <g>
      <motion.line
        x1={x}
        x2={x}
        y1={8}
        y2={bottom}
        stroke={sun}
        strokeWidth={1.4}
        strokeOpacity={0.55}
        initial={{ pathLength: reduceMotion ? 1 : 0 }}
        animate={{ pathLength: 1 }}
        transition={motionFor('soft', reduceMotion)}
      />
      {!reduceMotion && (
        <LoopingDot
          color={sun}
          duration={0.6 + stops.length * 0.6}
          repeatDelay={1}
          // Listing each stop twice makes the dot pause there: that is the read.
          path={[
            { x, y: 8 },
            ...middles.flatMap((y) => [
              { x, y },
              { x, y },
            ]),
          ]}
        />
      )}
    </g>
  );
}

/** What the picture shows at each step, for screen readers. */
const LABELS = [
  'Fifteen sorted pages on disk. Four writes land on four pages that are far apart.',
  'Four values sit in memory, sorted. Below, a log on disk holds the same four in the order they came.',
  'The four values have moved from memory to disk together, as one sorted table. Memory is empty.',
  'Three tables lie on top of each other, newest first. A lookup goes down through all three and finds its key in the oldest.',
  'The three tables have fallen together into one, with one value for each key. Two older copies are gone.',
  'The three tables again. The top two say no and are skipped. The third says maybe, and the lookup reads it and finds the key.',
];

export default LsmScene;
