/**
 * The picture beside the CAP story: the theatre from the sandbox with fewer
 * seats. Each half is one office's plan, mirrored in the middle. The halves
 * tear apart with the line and close again when it is back.
 */
import { AnimatePresence, motion, type Transition } from 'framer-motion';
import { accentVar } from '../../ui/accent';
import { motionFor } from '../../ui/motion';
import { LoopingDot, type StoryPoint } from '../LoopingDot';
import type { StoryScene } from '../types';
import { clamp } from '../../sim/math';

const WIDTH = 320;
const HEIGHT = 220;

const coral = accentVar('consensus');
const ink = 'var(--sp-ink)';
const mist = 'var(--sp-mist)';
const line = 'var(--sp-line-strong)';
/** West and East, as in the sandbox. */
const COLORS = [accentVar('networking'), accentVar('messaging')] as const;
const NAMES = ['West', 'East'] as const;

const CENTER = { x: WIDTH / 2, y: 100 };
const PLATE_RADIUS = 80;
const GAP = { whole: 1, torn: 13 };
const OFFICE = { x: 30, radius: 14 };
const SEAT_RADIUS = 6;
/** Rings from the stage outward. Even, so the line fits through the aisle. */
const RINGS = [
  { seats: 4, radius: 27 },
  { seats: 6, radius: 46 },
  { seats: 8, radius: 66 },
];
/** Outline of the tear. Both halves share it. */
const TEAR = [0, 3, -2, 2, -4, 1, -2, 4, -1, 3, -3, 1, 0];

type Side = 0 | 1;
const SIDES: readonly Side[] = [0, 1];
const sign = (side: Side) => (side === 0 ? -1 : 1);
const officeX = (side: Side) => (side === 0 ? OFFICE.x : WIDTH - OFFICE.x);

/** Seats measured from the middle of the straight edge, away from it and down. */
const SEATS: readonly StoryPoint[] = RINGS.flatMap(({ seats, radius }) =>
  Array.from({ length: seats }, (_, at) => {
    const angle = ((at + 0.5) / seats - 0.5) * Math.PI;
    // A little further out, so the outermost seats of both halves don't touch.
    return { x: 2 + radius * Math.cos(angle), y: radius * Math.sin(angle) };
  }),
);

type Plan = Readonly<Record<number, Side>>;

/** What the picture shows at one step. */
interface StepState {
  /** Who sold which seat, on the West plan and on the East one. */
  readonly plans: readonly [Plan, Plan];
  readonly torn?: boolean;
  /** A seat the customer in the West asks for. */
  readonly wanted?: number;
  readonly question?: 'answered' | 'lost';
  readonly refused?: boolean;
  /** Seat with two owners. */
  readonly twice?: number;
  /** Each office keeps to its own half. */
  readonly shares?: boolean;
  readonly caption: string;
  /** What the picture shows, for screen readers. */
  readonly label: string;
}

const START: Plan = { 1: 0, 5: 1, 6: 0, 12: 1, 14: 0 };
const ALONE_WEST: Plan = { ...START, 2: 0, 8: 0, 10: 0 };
const ALONE_EAST: Plan = { ...START, 2: 1, 7: 1, 15: 1 };
const HEALED: Plan = { ...ALONE_EAST, ...ALONE_WEST };

const STEPS: readonly StepState[] = [
  {
    plans: [START, START],
    question: 'answered',
    caption: 'both plans agree, so the halves match',
    label:
      'A round theatre. The left half is the seat plan of the West office, the right half that of the East office. They mirror each other, and a line connects the offices.',
  },
  {
    plans: [START, START],
    torn: true,
    wanted: 2,
    question: 'lost',
    caption: 'is this seat still free over there?',
    label:
      'The theatre is torn down the middle. The West office asks about a seat, and the question gets lost at the tear.',
  },
  {
    plans: [START, START],
    torn: true,
    refused: true,
    caption: 'the plans still match, but people go home',
    label: 'Both plans are still the same. Customers at both offices are sent home.',
  },
  {
    plans: [ALONE_WEST, ALONE_EAST],
    torn: true,
    twice: 2,
    caption: 'both keep selling, and one seat is sold twice',
    label:
      'Each office has sold three more seats on its own. The plans no longer mirror each other, and one seat has been sold by both.',
  },
  {
    plans: [HEALED, HEALED],
    twice: 2,
    caption: 'West was first, so its customer keeps the seat',
    label:
      'The halves are together again and mirror each other. The seat that was sold twice now belongs to the customer of the West office.',
  },
  {
    plans: [
      { ...START, 4: 0, 10: 0, 0: 0 },
      { ...START, 2: 1, 8: 1, 16: 1 },
    ],
    torn: true,
    shares: true,
    caption: 'West sells the upper half, East the lower one',
    label:
      'The theatre is torn again. The West office sold new seats only in the upper half, the East office only in the lower one, so no seat was sold twice.',
  },
];

const gapFor = (torn: boolean) => (torn ? GAP.torn : GAP.whole);

/** The CAP story picture. */
const TicketStoryScene: StoryScene = ({ step, reduceMotion }) => {
  const at = clamp(step, 0, STEPS.length - 1);
  const state = STEPS[at] as StepState;
  const { question, refused = false, caption, label } = state;
  const soft = motionFor('gentle', reduceMotion);
  const spring = motionFor('soft', reduceMotion);

  return (
    <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} className="h-auto w-full" role="img" aria-label={label}>
      {SIDES.map((side) => (
        <Half key={side} side={side} state={state} transition={spring} />
      ))}

      <AnimatePresence initial={false}>
        {!reduceMotion && question && (
          <motion.g
            key={at}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={soft}
          >
            <Question lost={question === 'lost'} />
          </motion.g>
        )}
      </AnimatePresence>

      {SIDES.map((side) => (
        <TicketOffice key={side} side={side} refused={refused} transition={spring} />
      ))}

      <AnimatePresence mode="wait" initial={false}>
        <motion.text
          key={at}
          x={CENTER.x}
          y={HEIGHT - 10}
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

/** West asks along the line. East says yes, or the question ends at the tear. */
function Question({ lost }: { lost: boolean }) {
  const y = CENTER.y;
  const west = { x: OFFICE.x + OFFICE.radius, y };
  const middle = { x: CENTER.x - (lost ? GAP.torn * 3 : 0), y };
  const east = { x: WIDTH - OFFICE.x - OFFICE.radius, y };
  if (lost) {
    const tear = { x: CENTER.x - GAP.torn, y };
    return (
      <LoopingDot color={COLORS[0]} duration={1} repeatDelay={1.2} path={[west, middle, tear]} />
    );
  }
  return (
    <>
      <LoopingDot color={COLORS[0]} duration={1.1} repeatDelay={1.9} path={[west, middle, east]} />
      <LoopingDot
        color={accentVar('storage')}
        duration={1.1}
        delay={1.2}
        repeatDelay={1.9}
        path={[east, middle, west]}
      />
    </>
  );
}

/** Outline of one half. Its straight edge turns into a torn one. */
function halfPath(side: Side, torn: boolean): string {
  const edge = TEAR.map((offset, at) => {
    const y = PLATE_RADIUS * (1 - (2 * at) / (TEAR.length - 1));
    return `L ${torn ? offset : 0} ${y}`;
  });
  const arc = `A ${PLATE_RADIUS} ${PLATE_RADIUS} 0 0 ${side} 0 ${PLATE_RADIUS}`;
  return `M 0 ${-PLATE_RADIUS} ${arc} ${edge.join(' ')} Z`;
}

interface HalfProps {
  side: Side;
  state: StepState;
  transition: Transition;
}

/** An office's seat plan, moving as one piece. */
function Half({ side, state, transition }: HalfProps) {
  const { plans, torn = false, wanted, twice, shares = false } = state;
  const plan = plans[side];
  const facing = sign(side);
  return (
    <motion.g
      initial={false}
      animate={{ x: CENTER.x + facing * gapFor(torn), y: CENTER.y }}
      transition={transition}
    >
      <motion.path
        className="fill-raised"
        stroke={line}
        strokeLinejoin="round"
        initial={false}
        animate={{ d: halfPath(side, torn) }}
        transition={transition}
      />
      <path
        d={`M 0 -10 A 10 10 0 0 ${side} 0 10 Z`}
        fill={accentVar('caching')}
        fillOpacity={0.3}
      />
      <line
        x1={0}
        x2={facing * (CENTER.x - OFFICE.x)}
        y1={0}
        y2={0}
        stroke={mist}
        strokeOpacity={0.5}
        strokeWidth={1.2}
      />
      <motion.circle
        r={2.4}
        fill={coral}
        initial={false}
        animate={{ opacity: torn ? 1 : 0 }}
        transition={transition}
      />
      {SEATS.map(({ x, y }, seat) => (
        <Seat
          key={seat}
          x={facing * x}
          y={y}
          seller={plan[seat]}
          wanted={seat === wanted}
          asked={side === 1}
          twice={seat === twice}
          closed={shares && (side === 0 ? y > 0 : y < 0)}
          transition={transition}
        />
      ))}
    </motion.g>
  );
}

interface SeatProps {
  x: number;
  y: number;
  seller: Side | undefined;
  /** Somebody in the West would like it. */
  wanted: boolean;
  /** This is the East's copy, about which nothing is known. */
  asked: boolean;
  twice: boolean;
  /** Not this office's to sell. */
  closed: boolean;
  transition: Transition;
}

/** One seat: an outline while free, round when West sold it, square when East did. */
function Seat({ x, y, seller, wanted, asked, twice, closed, transition }: SeatProps) {
  const free = closed ? 0.25 : 0.75;
  const marked = wanted && asked;
  return (
    <g transform={`translate(${x} ${y})`}>
      <motion.circle
        r={4}
        fill="none"
        stroke={wanted ? COLORS[0] : mist}
        strokeWidth={wanted ? 2 : 1}
        initial={false}
        animate={{ opacity: seller !== undefined || marked ? 0 : free, scale: wanted ? 1.35 : 1 }}
        transition={transition}
      />
      <motion.text
        y={5}
        textAnchor="middle"
        fill={ink}
        className="font-display text-[14px] font-bold"
        initial={false}
        animate={{ opacity: marked ? 1 : 0 }}
        transition={transition}
      >
        ?
      </motion.text>
      {SIDES.map((who) => {
        const size = who === 0 ? SEAT_RADIUS : SEAT_RADIUS * 0.9;
        const shown = seller === who;
        return (
          <motion.rect
            key={who}
            x={-size}
            y={-size}
            width={size * 2}
            height={size * 2}
            rx={who === 0 ? size : 2.4}
            fill={COLORS[who]}
            initial={false}
            animate={{ scale: shown ? 1 : 0.4, opacity: shown ? (closed ? 0.5 : 1) : 0 }}
            transition={transition}
          />
        );
      })}
      <motion.circle
        r={SEAT_RADIUS + 2.5}
        fill="none"
        stroke={coral}
        strokeWidth={1.8}
        initial={false}
        animate={{ opacity: twice ? 1 : 0, scale: twice ? 1 : 1.6 }}
        transition={transition}
      />
    </g>
  );
}

interface TicketOfficeProps {
  side: Side;
  refused: boolean;
  transition: Transition;
}

/** An office and the customer in front of it, who walks off in red when sent home. */
function TicketOffice({ side, refused, transition }: TicketOfficeProps) {
  const x = officeX(side);
  const name = NAMES[side];
  return (
    <g>
      <circle
        cx={x}
        cy={CENTER.y}
        r={OFFICE.radius}
        className="fill-raised"
        stroke={COLORS[side]}
        strokeWidth={1.5}
      />
      <text
        x={x}
        y={CENTER.y + 4}
        textAnchor="middle"
        fill={ink}
        className="font-display text-[12px] font-semibold"
      >
        {name.charAt(0)}
      </text>
      <text x={x} y={CENTER.y - 22} textAnchor="middle" className="fill-mist text-[11px]">
        {name}
      </text>
      <motion.g
        initial={false}
        animate={{ x: x + (refused ? sign(side) * 9 : 0), y: CENTER.y + (refused ? 54 : 28) }}
        transition={transition}
      >
        <rect
          x={-4.5}
          y={-4.5}
          width={9}
          height={9}
          rx={side === 0 ? 4.5 : 2}
          fill={refused ? coral : COLORS[side]}
          className="transition-[fill] duration-500"
        />
      </motion.g>
    </g>
  );
}

export default TicketStoryScene;
