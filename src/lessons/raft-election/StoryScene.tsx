/**
 * The picture beside the Raft election story: the same ring of five servers
 * as in the sandbox, with the ballots and the term in the middle. Each step
 * is one moment of an election, and everything moves on from the last one.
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
const sunshine = accentVar('caching');
const mist = 'var(--sp-mist)';
const base = 'var(--sp-base)';
/** One color per server, as in the sandbox. Red stays free for the crash. */
const COLORS = [
  accentVar('networking'),
  accentVar('storage'),
  accentVar('messaging'),
  accentVar('caching'),
  `color-mix(in oklab, ${accentVar('messaging')} 45%, ${coral})`,
] as const;
const NAMES = ['A', 'B', 'C', 'D', 'E'] as const;
const SERVERS = [0, 1, 2, 3, 4] as const;

const CENTER: StoryPoint = { x: 160, y: 103 };
const ORBIT = 71;
const SERVER_RADIUS = 15;
const BALLOT_RADIUS = 27;
const BALLOT_WIDTH = 6.5;
/** Half of a ballot segment, in radians, with a gap to the next. */
const BALLOT_HALF = Math.PI / 5 - 0.1;
/** Links pass the ballots at this distance from the center. */
const LINK_CLEARANCE = 46;

type Role = 'follower' | 'candidate' | 'leader' | 'down' | 'former';

/** What the picture shows at one step. */
interface StepState {
  readonly term: number;
  readonly roles: readonly [Role, Role, Role, Role, Role];
  /** What is left of each timer, or null for servers without one. */
  readonly timers: readonly (number | null)[];
  /** Who each server voted for in this term. */
  readonly ballots: readonly (number | null)[];
  /** Servers that send something to all the others, and how it looks. */
  readonly senders: readonly { readonly id: number; readonly color: string }[];
  /** Terms written next to servers, where they matter. */
  readonly terms: Partial<Record<number, number>>;
  readonly caption: string;
  /** What the picture shows, for screen readers. */
  readonly label: string;
}

const STEPS: readonly StepState[] = [
  {
    term: 1,
    roles: ['leader', 'follower', 'follower', 'follower', 'follower'],
    timers: [null, 0.95, 0.9, 0.95, 0.9],
    ballots: [0, 0, 0, 0, 0],
    senders: [{ id: 0, color: COLORS[0] }],
    terms: {},
    caption: 'A sends heartbeats: still here',
    label: 'Five servers in a ring. Server A is the leader and sends heartbeats to B, C, D and E.',
  },
  {
    term: 1,
    roles: ['down', 'follower', 'follower', 'follower', 'follower'],
    timers: [null, 0.45, 0.06, 0.6, 0.32],
    ballots: [0, 0, 0, 0, 0],
    senders: [],
    terms: {},
    caption: 'C’s timer is the first to run out',
    label:
      'Server A has crashed. The timers of the other four run down, and the one of server C is almost over.',
  },
  {
    term: 2,
    roles: ['down', 'follower', 'candidate', 'follower', 'follower'],
    timers: [null, 0.4, 0.9, 0.55, 0.28],
    ballots: [null, null, 2, null, null],
    senders: [{ id: 2, color: COLORS[2] }],
    terms: {},
    caption: 'C votes for itself and asks the rest',
    label: 'Term 2 begins. Server C has one vote, its own, and asks the others for theirs.',
  },
  {
    term: 2,
    roles: ['down', 'follower', 'leader', 'follower', 'follower'],
    timers: [null, 0.95, null, 0.95, 0.5],
    ballots: [null, 2, 2, 2, null],
    senders: [{ id: 2, color: COLORS[2] }],
    terms: {},
    caption: 'three of five: C leads, whatever E says',
    label: 'Servers B, C and D voted for C. That is three of five, so C is the new leader.',
  },
  {
    term: 3,
    roles: ['down', 'candidate', 'follower', 'candidate', 'follower'],
    timers: [null, 0.7, 0.8, 0.35, 0.9],
    ballots: [null, 1, 1, 3, 3],
    senders: [],
    terms: {},
    caption: 'two votes each, so nobody wins',
    label:
      'A split vote in term 3. Servers B and D asked at the same time and have two votes each, which is not enough.',
  },
  {
    term: 4,
    roles: ['former', 'follower', 'follower', 'leader', 'follower'],
    timers: [null, 0.95, 0.9, null, 0.95],
    ballots: [null, 3, 3, 3, 3],
    senders: [
      { id: 0, color: mist },
      { id: 3, color: COLORS[3] },
    ],
    terms: { 0: 1, 3: 4 },
    caption: 'term 4 beats term 1, so A steps down',
    label:
      'Server D leads in term 4. Server A is back and still thinks it leads, but its term is 1, so the others ignore it.',
  },
];

const angleOf = (id: number) => -Math.PI / 2 + (id * Math.PI * 2) / SERVERS.length;
const onCircle = (angle: number, radius: number): StoryPoint => ({
  x: CENTER.x + Math.cos(angle) * radius,
  y: CENTER.y + Math.sin(angle) * radius,
});
const serverAt = (id: number) => onCircle(angleOf(id), ORBIT);

/** Where a curve between two servers has to aim to pass around the ballots. */
function aimOf(a: StoryPoint, b: StoryPoint): StoryPoint {
  const middle = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  const dx = middle.x - CENTER.x;
  const dy = middle.y - CENTER.y;
  const depth = Math.hypot(dx, dy);
  const stretch = (2 * Math.max(depth, LINK_CLEARANCE)) / depth - 1;
  return { x: CENTER.x + dx * stretch, y: CENTER.y + dy * stretch };
}

/** Points along the way from one server to another, for a dot to follow. */
function wayBetween(from: number, to: number): StoryPoint[] {
  const a = serverAt(from);
  const b = serverAt(to);
  const aim = aimOf(a, b);
  return [0.16, 0.33, 0.5, 0.67, 0.84].map((t) => {
    const at = (p: 'x' | 'y') => (1 - t) * (1 - t) * a[p] + 2 * t * (1 - t) * aim[p] + t * t * b[p];
    return { x: at('x'), y: at('y') };
  });
}

function linkPath(from: number, to: number): string {
  const a = serverAt(from);
  const b = serverAt(to);
  const aim = aimOf(a, b);
  return `M ${a.x} ${a.y} Q ${aim.x} ${aim.y} ${b.x} ${b.y}`;
}

const PAIRS = SERVERS.flatMap((from) =>
  SERVERS.filter((to) => to > from).map((to) => [from, to] as const),
);

/** The Raft election story picture. */
const RaftScene: StoryScene = ({ step, reduceMotion }) => {
  const at = clamp(step, 0, STEPS.length - 1);
  const { term, roles, timers, ballots, senders, terms, caption, label } = STEPS[at] as StepState;
  const spring = motionFor('soft', reduceMotion);
  const soft = motionFor('gentle', reduceMotion);

  return (
    <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} className="h-auto w-full" role="img" aria-label={label}>
      {PAIRS.map(([from, to]) => (
        <path
          key={`${from}${to}`}
          d={linkPath(from, to)}
          fill="none"
          stroke="var(--sp-line-strong)"
          strokeOpacity={0.5}
        />
      ))}

      <AnimatePresence initial={false}>
        {!reduceMotion && (
          <motion.g
            key={at}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={soft}
          >
            {senders.flatMap(({ id, color }, turn) =>
              SERVERS.filter((to) => to !== id).map((to) => (
                <LoopingDot
                  key={`${id}${to}`}
                  color={color}
                  duration={1.3}
                  delay={turn * 0.9}
                  repeatDelay={1}
                  radius={3}
                  path={wayBetween(id, to)}
                />
              )),
            )}
          </motion.g>
        )}
      </AnimatePresence>

      {SERVERS.map((id) => (
        <Ballot key={id} id={id} choice={ballots[id] ?? null} transition={spring} />
      ))}
      <text x={CENTER.x} y={CENTER.y - 6} textAnchor="middle" className="fill-mist text-[10px]">
        term
      </text>
      <AnimatePresence initial={false}>
        <motion.text
          key={term}
          x={CENTER.x}
          y={CENTER.y + 12}
          textAnchor="middle"
          className="fill-ink font-display text-[19px] font-semibold"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={soft}
        >
          {term}
        </motion.text>
      </AnimatePresence>

      {SERVERS.map((id) => (
        <Server
          key={id}
          id={id}
          role={roles[id] as Role}
          timer={timers[id] ?? null}
          term={terms[id]}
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

interface BallotProps {
  id: number;
  choice: number | null;
  transition: Transition;
}

/** A server's segment of the ballot ring, in the color of whoever it voted for. */
function Ballot({ id, choice, transition }: BallotProps) {
  const from = onCircle(angleOf(id) - BALLOT_HALF, BALLOT_RADIUS);
  const to = onCircle(angleOf(id) + BALLOT_HALF, BALLOT_RADIUS);
  const d = `M ${from.x} ${from.y} A ${BALLOT_RADIUS} ${BALLOT_RADIUS} 0 0 1 ${to.x} ${to.y}`;
  return (
    <g fill="none" strokeWidth={BALLOT_WIDTH}>
      <path d={d} stroke="var(--sp-line-strong)" strokeOpacity={0.6} />
      <motion.path
        d={d}
        stroke={choice === null ? mist : COLORS[choice]}
        className="transition-[stroke] duration-500"
        initial={false}
        animate={{ opacity: choice === null ? 0 : 1 }}
        transition={transition}
      />
    </g>
  );
}

const ROLE_LABELS: Record<Role, string> = {
  follower: '',
  candidate: 'candidate',
  leader: 'leader',
  down: 'crashed',
  former: 'back again',
};

interface ServerProps {
  id: number;
  role: Role;
  timer: number | null;
  term: number | undefined;
  transition: Transition;
}

/** A server: filled while it leads, cracked when it crashed, ringed by its timer. */
function Server({ id, role, timer, term, transition }: ServerProps) {
  const { x, y } = serverAt(id);
  const color = COLORS[id] as string;
  const down = role === 'down';
  const leads = role === 'leader';
  const side = x < CENTER.x - 1 ? -1 : 1;
  const ring = SERVER_RADIUS + 5;
  return (
    <g transform={`translate(${x} ${y})`}>
      <motion.g initial={false} animate={{ opacity: down ? 0.45 : 1 }} transition={transition}>
        <circle r={SERVER_RADIUS} className="fill-raised" stroke={color} strokeWidth={1.5} />
        <motion.circle
          r={SERVER_RADIUS - 2.5}
          fill={color}
          initial={false}
          animate={{ scale: leads ? 1 : 0.3, opacity: leads ? 1 : 0 }}
          transition={transition}
        />
        <circle
          r={SERVER_RADIUS - 3.5}
          fill="none"
          stroke={color}
          strokeDasharray="2 3"
          className="transition-opacity duration-500"
          opacity={role === 'former' ? 1 : 0}
        />
        <text
          y={4.5}
          textAnchor="middle"
          fill={leads ? base : 'var(--sp-ink)'}
          className="font-display text-[12px] font-semibold transition-[fill] duration-500"
        >
          {NAMES[id]}
        </text>
        <motion.path
          d="M -8 -11 L -2 -4 L -6 2 L 3 6 L 1 12"
          fill="none"
          stroke={coral}
          strokeWidth={1.6}
          strokeLinejoin="round"
          initial={false}
          animate={{ pathLength: down ? 1 : 0, opacity: down ? 1 : 0 }}
          transition={transition}
        />
      </motion.g>
      <motion.circle
        r={ring}
        fill="none"
        stroke={timer !== null && timer < 0.15 ? sunshine : mist}
        strokeWidth={2}
        strokeLinecap="round"
        transform="rotate(-90)"
        className="transition-[stroke] duration-500"
        initial={false}
        animate={{ pathLength: timer ?? 0, opacity: timer === null ? 0 : 0.8 }}
        transition={transition}
      />
      <text
        x={side * (ring + 6)}
        y={term === undefined ? 3 : -2}
        textAnchor={side < 0 ? 'end' : 'start'}
        className="fill-mist text-[10px]"
      >
        {ROLE_LABELS[role]}
        {term !== undefined && (
          <tspan x={side * (ring + 6)} dy={12} className="fill-ink font-semibold">
            {`term ${term}`}
          </tspan>
        )}
      </text>
    </g>
  );
}

export default RaftScene;
