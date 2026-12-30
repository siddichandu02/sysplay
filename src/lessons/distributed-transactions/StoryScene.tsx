/**
 * The picture beside the distributed transactions story: the paper from the
 * sandbox, standing still. Every service has a line, and a bar is as long as
 * the service was taken. The same bars grow, shrink and move from one step to
 * the next, from a chord to a staircase and back down again.
 */
import { AnimatePresence, motion, type Transition } from 'framer-motion';
import { useId } from 'react';
import { accentVar } from '../../ui/accent';
import { motionFor } from '../../ui/motion';
import { LoopingDot } from '../LoopingDot';
import type { StoryScene } from '../types';
import { clamp } from '../../sim/math';

const WIDTH = 320;
const HEIGHT = 220;

const coral = accentVar('consensus');
const ink = 'var(--sp-ink)';
const mist = 'var(--sp-mist)';
const line = 'var(--sp-line-strong)';
const tripColor = accentVar('networking');

const LANES = [
  { name: 'Flight', y: 42 },
  { name: 'Hotel', y: 96 },
  { name: 'Car', y: 150 },
] as const;
/** Where the paper starts and where it meets the present. */
const PAPER = { left: 62, now: 248 };
const DESK = { x: 290, y: 96, radius: 17 };
const BAR_HEIGHT = 24;

/** `held` is striped, `gone` only an outline, `no` a refusal. */
type Look = 'held' | 'booked' | 'gone' | 'no' | 'undo';

interface Bar {
  readonly x: number;
  readonly width: number;
  readonly look: Look;
}

/** What the picture shows at one step. */
interface StepState {
  /** The booking in each lane, if there is one. */
  readonly bars: readonly [Bar | null, Bar | null, Bar | null];
  /** The undo step in the first two lanes. */
  readonly undos?: readonly [Bar, Bar];
  /** Order in which a saga visits the lanes, as points of its thread. */
  readonly thread?: readonly (readonly [number, number])[];
  readonly deskDown?: boolean;
  /** Messages from the desk to all three. */
  readonly asking?: boolean;
  /** Walk-ins waiting at every service. */
  readonly waiting?: number;
  readonly caption: string;
  /** What the picture shows, for screen readers. */
  readonly label: string;
}

const bar = (x: number, width: number, look: Look): Bar => ({ x, width, look });

const STEPS: readonly StepState[] = [
  {
    bars: [bar(118, 60, 'booked'), bar(118, 60, 'booked'), bar(118, 60, 'booked')],
    caption: 'all three together, or none of them',
    label:
      'Three lines, one for the flight, one for the hotel and one for the car. Each has a booked bar, and all three start and end together.',
  },
  {
    bars: [bar(150, 98, 'held'), bar(150, 98, 'held'), bar(150, 98, 'held')],
    asking: true,
    caption: 'three places are held until the desk decides',
    label:
      'The desk on the right sends messages to all three services. Each one holds a place, shown as a striped bar that is still growing.',
  },
  {
    bars: [bar(70, 178, 'held'), bar(70, 178, 'held'), bar(70, 178, 'held')],
    deskDown: true,
    waiting: 3,
    caption: 'nobody may book, and nobody may let go',
    label:
      'The desk has crashed. The three striped bars have become very long, and customers wait at every service.',
  },
  {
    bars: [bar(74, 34, 'booked'), bar(134, 34, 'booked'), bar(194, 34, 'booked')],
    thread: [
      [0, 1],
      [1, 2],
    ],
    caption: 'every step is short and counts right away',
    label:
      'A staircase. First a short booked bar for the flight, then one for the hotel, then one for the car.',
  },
  {
    bars: [bar(66, 28, 'gone'), bar(102, 28, 'gone'), bar(138, 28, 'no')],
    undos: [bar(212, 28, 'undo'), bar(175, 28, 'undo')],
    thread: [
      [0, 1],
      [1, 2],
      [2, 4],
      [4, 3],
    ],
    caption: 'no car, so cancel the hotel, then the flight',
    label:
      'A staircase down to the car, which says no, and up again: first the hotel is cancelled, then the flight.',
  },
  {
    bars: [null, null, bar(74, 34, 'no')],
    caption: 'a no at the start costs nothing',
    label: 'Only one bar: the car says no, and nothing was booked at the flight and the hotel.',
  },
];

/** A bar that isn't there waits here, so it grows out of its own line. */
const ABSENT: Bar = { x: 130, width: 0, look: 'gone' };

/** The distributed transactions story picture. */
const TripStoryScene: StoryScene = ({ step, reduceMotion }) => {
  const at = clamp(step, 0, STEPS.length - 1);
  const state = STEPS[at] as StepState;
  const { bars, undos, thread = [], deskDown = false, asking = false, waiting = 0 } = state;
  const stripes = useId();
  const soft = motionFor('gentle', reduceMotion);
  const spring = motionFor('soft', reduceMotion);
  // Bookings first, then the two undo steps: the numbers threads refer to.
  const placed = [...bars, ...(undos ?? [null, null])].map((one, index) => ({
    bar: one,
    y: LANES[index % LANES.length]?.y ?? 0,
  }));

  return (
    <svg
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      className="h-auto w-full"
      role="img"
      aria-label={state.label}
    >
      <defs>
        <pattern
          id={stripes}
          width={7}
          height={7}
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(35)"
        >
          <rect width={2.4} height={7} fill={tripColor} />
        </pattern>
      </defs>

      {LANES.map(({ name, y }) => (
        <g key={name}>
          <line x1={PAPER.left} x2={PAPER.now} y1={y} y2={y} stroke={line} />
          <text x={12} y={y + 4.5} fill={ink} className="font-display text-[13px] font-semibold">
            {name}
          </text>
          <motion.path
            d={`M ${DESK.x - DESK.radius} ${DESK.y} C ${DESK.x - 30} ${DESK.y} ${DESK.x - 28} ${y} ${PAPER.now} ${y}`}
            fill="none"
            stroke={line}
            strokeWidth={1.4}
            initial={false}
            animate={{ opacity: deskDown ? 0.3 : 1 }}
            transition={spring}
          />
          {[0, 1, 2].map((person) => (
            <motion.circle
              key={person}
              r={4}
              cy={y + 23}
              fill={mist}
              initial={false}
              animate={{
                cx: PAPER.now - 6 - person * 12 - (person < waiting ? 0 : 14),
                opacity: person < waiting ? 1 : 0,
              }}
              transition={spring}
            />
          ))}
        </g>
      ))}

      <AnimatePresence initial={false}>
        <motion.g
          key={at}
          initial={{ opacity: 0 }}
          animate={{ opacity: 0.6 }}
          exit={{ opacity: 0 }}
          transition={soft}
        >
          {thread.map(([from, to]) => {
            const start = placed[from];
            const end = placed[to];
            if (!start?.bar || !end?.bar) return null;
            const x1 = start.bar.x + start.bar.width;
            const middle = (x1 + end.bar.x) / 2;
            return (
              <path
                key={`${from}-${to}`}
                d={`M ${x1} ${start.y} C ${middle} ${start.y} ${middle} ${end.y} ${end.bar.x} ${end.y}`}
                fill="none"
                stroke={tripColor}
                strokeWidth={1.8}
                strokeLinecap="round"
              />
            );
          })}
        </motion.g>
      </AnimatePresence>

      {placed.map(({ bar: one, y }, index) => (
        <StoryBar key={index} bar={one ?? ABSENT} y={y} stripes={stripes} transition={spring} />
      ))}

      <AnimatePresence initial={false}>
        {asking && !reduceMotion && (
          <motion.g
            key="asking"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={soft}
          >
            {LANES.map(({ name, y }) => (
              <LoopingDot
                key={name}
                color={accentVar('storage')}
                duration={1.1}
                repeatDelay={1.2}
                path={[
                  { x: PAPER.now, y },
                  { x: DESK.x - 28, y: (y + DESK.y) / 2 },
                  { x: DESK.x - DESK.radius, y: DESK.y },
                ]}
              />
            ))}
          </motion.g>
        )}
      </AnimatePresence>

      <Desk down={deskDown} transition={spring} />

      <AnimatePresence mode="wait" initial={false}>
        <motion.text
          key={at}
          x={WIDTH / 2}
          y={HEIGHT - 10}
          textAnchor="middle"
          className="fill-mist text-[11px]"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={soft}
        >
          {state.caption}
        </motion.text>
      </AnimatePresence>
    </svg>
  );
};

interface StoryBarProps {
  bar: Bar;
  y: number;
  /** Id of the stripe pattern. */
  stripes: string;
  transition: Transition;
}

/** One bar. Its looks lie on top of each other and crossfade. */
function StoryBar({ bar: { x, width, look }, y, stripes, transition }: StoryBarProps) {
  const top = y - BAR_HEIGHT / 2;
  const shape = { y: top, height: BAR_HEIGHT, rx: 7 };
  const opacity = (shown: boolean, value = 1) => (shown && width > 0 ? value : 0);
  const outline = look === 'gone' || look === 'undo';
  const layers = [
    { key: 'base', fill: 'var(--sp-base-raised)', shown: opacity(true) },
    { key: 'tint', fill: tripColor, shown: opacity(look === 'held', 0.22) },
    { key: 'held', fill: `url(#${stripes})`, shown: opacity(look === 'held', 0.6) },
    { key: 'booked', fill: tripColor, shown: opacity(look === 'booked') },
    { key: 'no', fill: coral, shown: opacity(look === 'no') },
  ];
  return (
    <g>
      {layers.map(({ key, fill, shown }) => (
        <motion.rect
          key={key}
          {...shape}
          fill={fill}
          initial={false}
          animate={{ x, width, opacity: shown }}
          transition={transition}
        />
      ))}
      <motion.rect
        {...shape}
        fill="none"
        stroke={tripColor}
        strokeWidth={1.3}
        strokeDasharray="3 3.5"
        initial={false}
        animate={{ x, width, opacity: opacity(outline, look === 'undo' ? 1 : 0.6) }}
        transition={transition}
      />
      <motion.path
        d="M -4 -2 H 1.5 a 2.6 2.6 0 0 1 0 5.2 H -2 M -1.6 -4.4 L -4 -2 L -1.6 0.4"
        fill="none"
        stroke={ink}
        strokeWidth={1.5}
        strokeLinecap="round"
        strokeLinejoin="round"
        initial={false}
        animate={{ x: x + width / 2, y, opacity: opacity(look === 'undo') }}
        transition={transition}
      />
      <motion.path
        d="M -3.5 -3.5 L 3.5 3.5 M 3.5 -3.5 L -3.5 3.5"
        stroke="var(--sp-base)"
        strokeWidth={2}
        strokeLinecap="round"
        initial={false}
        animate={{ x: x + width / 2, y, opacity: opacity(look === 'no') }}
        transition={transition}
      />
    </g>
  );
}

/** The travel desk. It dims and cracks when it goes down. */
function Desk({ down, transition }: { down: boolean; transition: Transition }) {
  return (
    <g>
      <motion.circle
        cx={DESK.x}
        cy={DESK.y}
        r={DESK.radius}
        className="fill-raised"
        stroke={down ? coral : mist}
        strokeWidth={1.5}
        initial={false}
        animate={{ opacity: down ? 0.5 : 1 }}
        transition={transition}
      />
      <motion.text
        x={DESK.x}
        y={DESK.y + 4}
        textAnchor="middle"
        fill={ink}
        className="font-display text-[11px] font-semibold"
        initial={false}
        animate={{ opacity: down ? 0.45 : 1 }}
        transition={transition}
      >
        Desk
      </motion.text>
      <motion.path
        d={`M ${DESK.x - 8} ${DESK.y - 12} l 7 8 l -4 6 l 9 5 l -2 6`}
        fill="none"
        stroke={coral}
        strokeWidth={1.6}
        strokeLinecap="round"
        strokeLinejoin="round"
        initial={false}
        animate={{ pathLength: down ? 1 : 0, opacity: down ? 1 : 0 }}
        transition={transition}
      />
    </g>
  );
}

export default TripStoryScene;
