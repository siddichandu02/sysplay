/**
 * The picture beside the database indexes story. Twelve rows stay with us
 * throughout, each a bar as tall as its value. They start as a jagged pile in
 * the table, copies of them rise and sort themselves into a staircase, a page
 * of signposts opens on top, and one page gets too full and splits. Bars keep
 * their identity from step to step, so every change is a movement.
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

/** Values in the order the rows arrived, and the one that arrives in step 4. */
const ARRIVED = [52, 18, 84, 33, 95, 10, 70, 40, 61, 26, 90, 46];
const NEWCOMER = 65;
/** The value the story looks for. */
const WANTED = 40;

const PAGE_HEIGHT = 34;
const BAR = { pitch: 8, width: 5 };
const PAGE_GAP = 8;
const PAGE_PAD = 4;
const TABLE_Y = 150;
const LEAF_Y = 80;
const ROOT = { y: 22, height: 26 };

const mint = accentVar('storage');
const sky = accentVar('networking');
const sun = accentVar('caching');
const violet = accentVar('messaging');

/** The leaves before and after one of them splits. */
const LEAVES = [
  [10, 18, 26],
  [33, 40, 46],
  [52, 61, 70],
  [84, 90, 95],
];
const SPLIT_LEAVES = [
  [10, 18, 26],
  [33, 40, 46],
  [52, 61],
  [65, 70],
  [84, 90, 95],
];

interface PageBox {
  x: number;
  width: number;
  /** Center of each bar. */
  bars: { key: number; x: number }[];
}

/** Lays pages out in a centered row. */
function layoutRow(pages: readonly (readonly number[])[], slots?: number): PageBox[] {
  const widths = pages.map((page) => (slots ?? page.length) * BAR.pitch + PAGE_PAD * 2);
  const total = widths.reduce((sum, width) => sum + width, 0) + (pages.length - 1) * PAGE_GAP;
  let x = MID - total / 2;
  return pages.map((keys, index) => {
    const width = widths[index] as number;
    const box = {
      x,
      width,
      bars: keys.map((key, bar) => ({ key, x: x + PAGE_PAD + (bar + 0.5) * BAR.pitch })),
    };
    x += width + PAGE_GAP;
    return box;
  });
}

const TABLE = layoutRow([0, 3, 6, 9].map((start) => ARRIVED.slice(start, start + 3)));
const TABLE_GROWN = layoutRow(
  [...[0, 3, 6, 9].map((start) => ARRIVED.slice(start, start + 3)), [NEWCOMER]],
  3,
);
const INDEX = layoutRow(LEAVES);
const INDEX_SPLIT = layoutRow(SPLIT_LEAVES);

const centerOf = (box: PageBox) => box.x + box.width / 2;
const barHeight = (key: number, room: number) => 4 + (key / 100) * (room - 10);
const boxWith = (boxes: readonly PageBox[], key: number) =>
  boxes.find((box) => box.bars.some((bar) => bar.key === key)) as PageBox;
const barIn = (boxes: readonly PageBox[], key: number) =>
  boxes.flatMap((box) => box.bars).find((bar) => bar.key === key)?.x ?? MID;

/** The database indexes story picture. */
const IndexesScene: StoryScene = ({ step, reduceMotion }) => {
  const at = clamp(step, 0, STEP_COUNT - 1);
  const spring = motionFor('soft', reduceMotion);
  const zoomedOut = at === 4;
  const split = at >= 3;
  const table = split ? TABLE_GROWN : TABLE;
  const leaves = split ? INDEX_SPLIT : INDEX;

  return (
    <svg
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      className="h-auto w-full"
      role="img"
      aria-label={LABELS[at]}
    >
      {/* Alone at first, the table sits in the middle, then makes room for its index. */}
      <motion.g
        initial={false}
        animate={{ y: at === 0 ? -58 : 0, opacity: zoomedOut ? 0 : 1 }}
        transition={spring}
      >
        <Row boxes={table} y={TABLE_Y} color={sky} wanted={at === 2} reduceMotion={reduceMotion} />
      </motion.g>

      <motion.g
        initial={false}
        animate={{ opacity: at === 0 || zoomedOut ? 0 : 1 }}
        transition={spring}
      >
        <Tree leaves={leaves} visible={at >= 2} wanted={at === 2} reduceMotion={reduceMotion} />
        <Row
          boxes={leaves}
          y={LEAF_Y}
          color={mint}
          wanted={at === 2}
          // Until the index exists its bars wait, unseen, on the rows they copy.
          from={at === 0 ? TABLE : undefined}
          reduceMotion={reduceMotion}
        />
      </motion.g>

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

/** A row of pages with their bars, all springing to where they belong. */
function Row({
  boxes,
  y,
  color,
  wanted,
  from,
  reduceMotion,
}: {
  boxes: readonly PageBox[];
  y: number;
  color: string;
  /** Light up the value being looked for. */
  wanted: boolean;
  /** Put the bars on these pages of the table instead. */
  from?: readonly PageBox[];
  reduceMotion: boolean;
}) {
  const spring = motionFor('soft', reduceMotion);
  const floor = (from ? TABLE_Y - 58 : y) + PAGE_HEIGHT - 4;
  return (
    <g>
      {boxes.map((box, index) => (
        <motion.rect
          key={index}
          height={PAGE_HEIGHT}
          rx={7}
          className="fill-raised stroke-line-strong"
          initial={{ x: box.x, y, width: box.width, opacity: 0 }}
          animate={{ x: box.x, y, width: box.width, opacity: 1 }}
          transition={spring}
        />
      ))}
      {boxes
        .flatMap((box) => box.bars)
        .map(({ key, x }, index) => {
          const height = barHeight(key, PAGE_HEIGHT);
          const left = (from ? barIn(from, key) : x) - BAR.width / 2;
          const fill = key === NEWCOMER ? violet : wanted && key === WANTED ? sun : color;
          return (
            <motion.rect
              key={key}
              width={BAR.width}
              height={height}
              rx={2}
              fill={fill}
              className="transition-[fill] duration-500"
              initial={{ x: left, y: floor - height - 10, opacity: 0 }}
              animate={{ x: left, y: floor - height, opacity: 0.85 }}
              transition={{
                ...spring,
                delay: reduceMotion ? 0 : index * STAGGER_SECONDS * 0.4,
              }}
            />
          );
        })}
    </g>
  );
}

/** The page of signposts over the leaves, and the branches down to them. */
function Tree({
  leaves,
  visible,
  wanted,
  reduceMotion,
}: {
  leaves: readonly PageBox[];
  visible: boolean;
  wanted: boolean;
  reduceMotion: boolean;
}) {
  const spring = motionFor('soft', reduceMotion);
  // A signpost is the first value of every leaf but the leftmost.
  const signs = leaves.slice(1).map((leaf) => leaf.bars[0]?.key ?? 0);
  const width = signs.length * BAR.pitch + PAGE_PAD * 2;
  const signX = (index: number) => MID + (index - (signs.length - 1) / 2) * BAR.pitch;
  const target = boxWith(leaves, WANTED);
  return (
    <motion.g initial={false} animate={{ opacity: visible ? 1 : 0 }} transition={spring}>
      {leaves.map((leaf, index) => {
        const x = signX(index - 0.5);
        const bottom = ROOT.y + ROOT.height;
        const middle = (bottom + LEAF_Y) / 2;
        const path = `M${x},${bottom} C${x},${middle} ${centerOf(leaf)},${middle} ${centerOf(leaf)},${LEAF_Y}`;
        return (
          <motion.path
            key={index}
            fill="none"
            strokeWidth={1.5}
            className="transition-[stroke] duration-500"
            stroke={wanted && leaf === target ? mint : 'var(--sp-line-strong)'}
            initial={{ d: path, opacity: 0 }}
            animate={{ d: path, opacity: 1 }}
            transition={spring}
          />
        );
      })}
      <motion.rect
        y={ROOT.y}
        height={ROOT.height}
        rx={7}
        className="fill-raised stroke-line-strong"
        initial={false}
        animate={{ x: MID - width / 2, width }}
        transition={spring}
      />
      {signs.map((key, index) => {
        const height = barHeight(key, ROOT.height);
        const x = signX(index) - BAR.width / 2;
        const y = ROOT.y + ROOT.height - 4 - height;
        return (
          <motion.rect
            key={key}
            width={BAR.width}
            height={height}
            rx={2}
            fill={key === NEWCOMER ? violet : 'var(--sp-mist)'}
            // A new signpost rises out of the leaf it is a copy from.
            initial={{ x: barIn(leaves, key) - BAR.width / 2, y: LEAF_Y, opacity: 0 }}
            animate={{ x, y, opacity: 0.85 }}
            transition={{ ...spring, delay: reduceMotion || key !== NEWCOMER ? 0 : 0.35 }}
          />
        );
      })}
    </motion.g>
  );
}

function Caption({ children }: { children: ReactNode }) {
  return (
    <text x={MID} y={HEIGHT - 12} textAnchor="middle" className="fill-mist text-[11px]">
      {children}
    </text>
  );
}

/** What moves around the pages at each step, and the line under them. */
function StepPicture({ step, reduceMotion }: { step: number; reduceMotion: boolean }) {
  const moving = !reduceMotion;
  const home = boxWith(TABLE, WANTED);
  switch (step) {
    case 0:
      return (
        <g>
          {moving && <Sweep />}
          <Caption>four pages, and all four get read</Caption>
        </g>
      );
    case 1:
      return <Caption>the same twelve values, in order</Caption>;
    case 2:
      return (
        <g>
          {moving && (
            <LoopingDot
              color={mint}
              duration={2.4}
              repeatDelay={0.9}
              path={[
                { x: MID, y: 4 },
                { x: MID, y: ROOT.y },
                { x: centerOf(boxWith(INDEX, WANTED)), y: LEAF_Y },
                { x: centerOf(home), y: TABLE_Y },
                { x: centerOf(home), y: TABLE_Y + 6 },
              ]}
            />
          )}
          <Caption>sign, value, row: three reads</Caption>
        </g>
      );
    case 3:
      return <Caption>one page became two, and got its own sign</Caption>;
    case 4:
      return <Reach reduceMotion={reduceMotion} />;
    default:
      return (
        <g>
          {[33, 40, 46, 52, 61, 65, 70].map((key, index) => {
            const from = { x: barIn(INDEX_SPLIT, key), y: LEAF_Y + PAGE_HEIGHT };
            const to = { x: barIn(TABLE_GROWN, key), y: TABLE_Y };
            return (
              <g key={key}>
                <motion.path
                  d={`M${from.x},${from.y} C${from.x},${from.y + 18} ${to.x},${to.y - 18} ${to.x},${to.y}`}
                  fill="none"
                  stroke={sun}
                  strokeWidth={1.3}
                  strokeOpacity={0.6}
                  initial={{ pathLength: reduceMotion ? 1 : 0 }}
                  animate={{ pathLength: 1 }}
                  transition={{
                    ...motionFor('soft', reduceMotion),
                    delay: reduceMotion ? 0 : index * STAGGER_SECONDS * 2,
                  }}
                />
                {moving && (
                  <LoopingDot
                    color={sun}
                    radius={2.6}
                    duration={0.8}
                    delay={0.6 + index * 0.4}
                    repeatDelay={2.6}
                    path={[from, { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 }, to]}
                  />
                )}
              </g>
            );
          })}
          <Caption>seven rows, seven trips to a table of five pages</Caption>
        </g>
      );
  }
}

/** A window that glides over the table, page after page. */
function Sweep() {
  const stops = TABLE.map((box) => box.x - 3);
  return (
    <motion.rect
      y={TABLE_Y - 58 - 4}
      width={(TABLE[0]?.width ?? 0) + 6}
      height={PAGE_HEIGHT + 8}
      rx={10}
      fill={sky}
      fillOpacity={0.16}
      stroke={sky}
      strokeWidth={1.6}
      initial={{ x: stops[0], opacity: 0 }}
      // Each page is listed twice so the window rests on it before moving on.
      animate={{ x: stops.flatMap((x) => [x, x]), opacity: [0, 1, 1, 1, 1, 1, 1, 0] }}
      transition={{ duration: 3.6, repeat: Infinity, repeatDelay: 0.5, ease: 'easeInOut' }}
    />
  );
}

/** Three levels of a real index and how much each one reaches. */
const REACH = [
  { width: 22, label: '1 page' },
  { width: 92, label: '100 pages' },
  { width: 276, label: '10,000 pages' },
];

function Reach({ reduceMotion }: { reduceMotion: boolean }) {
  const top = 26;
  const gap = 52;
  return (
    <g>
      {REACH.map(({ width, label }, index) => {
        const y = top + index * gap;
        const next = REACH[index + 1];
        const transition = {
          ...motionFor('soft', reduceMotion),
          delay: reduceMotion ? 0 : 0.1 + index * 0.16,
        };
        return (
          <g key={label}>
            {next && (
              <motion.path
                d={`M${MID - width / 2 + 4},${y + 18} L${MID - next.width / 2 + 4},${y + gap} H${MID + next.width / 2 - 4} L${MID + width / 2 - 4},${y + 18} Z`}
                fill={mint}
                initial={{ opacity: 0 }}
                animate={{ opacity: 0.1 }}
                transition={transition}
              />
            )}
            <motion.rect
              y={y}
              height={18}
              rx={6}
              className="fill-raised"
              stroke={mint}
              strokeWidth={1.4}
              initial={{ x: MID - 11, width: 22, opacity: 0 }}
              animate={{ x: MID - width / 2, width, opacity: 1 }}
              transition={transition}
            />
            <text
              x={index === 2 ? MID : MID + width / 2 + 10}
              y={y + 13}
              textAnchor={index === 2 ? 'middle' : 'start'}
              className="fill-ink text-[11px] font-medium"
            >
              {label}
            </text>
          </g>
        );
      })}
      <text
        x={MID}
        y={top + gap * 2 + 46}
        textAnchor="middle"
        className="fill-ink font-display text-[17px] font-semibold"
      >
        1,000,000 rows, 3 levels down
      </text>
    </g>
  );
}

/** What the picture shows at each step, for screen readers. */
const LABELS = [
  'Twelve rows of different heights in four table pages, in no order. A window reads the pages one after another.',
  'Copies of the twelve values rise out of the table and line up from smallest to largest, like a staircase.',
  'A page of signposts sits above the sorted pages. A lookup goes from the signposts to one sorted page, then to one row in the table.',
  'A new value made one sorted page too full, so it split into two, and a new signpost moved up to the page above.',
  'An index with one page at the top, a hundred under it and ten thousand under those, reaching a million rows in three levels.',
  'Seven neighbouring values in the index lead to rows scattered all over the table, one trip for each.',
];

export default IndexesScene;
