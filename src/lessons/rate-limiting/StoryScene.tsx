/**
 * The picture beside the rate limiting story. A client, the limiter and a
 * server stay put while the limiter's insides change with each step: nothing
 * at first while one client floods the server, then a fixed window's pips
 * filling and clearing, two bursts either side of a window edge, a sliding
 * window's pips draining one by one, a token bucket spending saved coins on
 * a burst, and a leaky bucket letting a bunched-up crowd out at an even pace.
 *
 * The story uses a limit of five so every pip and coin is easy to count.
 */
import { AnimatePresence, motion } from 'framer-motion';
import type { ReactNode } from 'react';
import { accentVar } from '../../ui/accent';
import { motionFor } from '../../ui/motion';
import { LoopingDot, type StoryPoint } from '../LoopingDot';
import type { StoryScene } from '../types';
import { clamp } from '../../sim/math';

const WIDTH = 320;
const HEIGHT = 220;
const LANE = 96;
const CLIENT = { x: 30, y: LANE };
const SERVER = { x: 290, y: LANE };
const BOX = { x: 82, y: 36, width: 156, height: 120 };
const BOX_IN = { x: BOX.x, y: LANE };
const BOX_OUT = { x: BOX.x + BOX.width, y: LANE };
const MID = BOX.x + BOX.width / 2;
/** Where a turned-away request ends up: just outside the limiter, sinking. */
const BOUNCE = { x: BOX.x - 14, y: LANE + 30 };
const STEP_COUNT = 6;
/** The story's limit, small enough to count at a glance. */
const LIMIT = 5;
/** Seconds for one window in the pictures. */
const CYCLE = 3;
const PIP = { width: 14, height: 22, gap: 6 };
const BUCKET = { top: 58, bottom: 126, topWidth: 92, bottomWidth: 70 };
const HOLE = { x: MID, y: BUCKET.bottom };

const sky = accentVar('networking');
const violet = accentVar('messaging');
const coral = accentVar('consensus');
const sun = accentVar('caching');
const mint = accentVar('storage');

/** The rate limiting story picture. */
const RateLimitingScene: StoryScene = ({ step, reduceMotion }) => {
  const at = clamp(step, 0, STEP_COUNT - 1);
  const spring = motionFor('soft', reduceMotion);
  const flooded = at === 0;

  return (
    <svg
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      className="h-auto w-full"
      role="img"
      aria-label={LABELS[at]}
    >
      <path
        d={`M${CLIENT.x + 13},${LANE} L${BOX_IN.x},${LANE} M${BOX_OUT.x},${LANE} L${SERVER.x - 15},${LANE}`}
        className="stroke-line-strong"
        strokeWidth={2}
        strokeLinecap="round"
      />
      <motion.rect
        x={BOX.x}
        y={BOX.y}
        width={BOX.width}
        height={BOX.height}
        rx={16}
        className="fill-raised"
        stroke={violet}
        initial={false}
        animate={{ fillOpacity: flooded ? 0.15 : 0.6, strokeOpacity: flooded ? 0.25 : 0.55 }}
        strokeDasharray={flooded ? '4 4' : undefined}
        transition={spring}
      />
      <motion.circle
        cx={SERVER.x}
        cy={SERVER.y}
        r={26}
        fill={coral}
        initial={false}
        animate={{ opacity: flooded ? 0.25 : 0 }}
        transition={spring}
      />
      <circle cx={CLIENT.x} cy={CLIENT.y} r={13} fill={sky} fillOpacity={0.9} />
      <circle
        cx={SERVER.x}
        cy={SERVER.y}
        r={15}
        className="fill-raised"
        stroke={mint}
        strokeWidth={1.4}
      />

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

      <text x={CLIENT.x} y={LANE + 30} textAnchor="middle" className="fill-mist text-[11px]">
        clients
      </text>
      <text x={BOX.x + 12} y={BOX.y - 8} className="fill-ink text-[11px] font-medium">
        rate limiter
      </text>
      <text x={SERVER.x} y={LANE + 32} textAnchor="middle" className="fill-mist text-[11px]">
        server
      </text>
    </svg>
  );
};

/** What happens inside the limiter at each step. */
function StepPicture({ step, reduceMotion }: { step: number; reduceMotion: boolean }) {
  switch (step) {
    case 0:
      return <Flood reduceMotion={reduceMotion} />;
    case 1:
      return <WindowPips sliding={false} reduceMotion={reduceMotion} />;
    case 2:
      return <EdgeBurst reduceMotion={reduceMotion} />;
    case 3:
      return <WindowPips sliding reduceMotion={reduceMotion} />;
    case 4:
      return <TokenBucket reduceMotion={reduceMotion} />;
    default:
      return <LeakyBucket reduceMotion={reduceMotion} />;
  }
}

const THROUGH: readonly StoryPoint[] = [CLIENT, BOX_IN, BOX_OUT, SERVER];
const TURNED_AWAY: readonly StoryPoint[] = [CLIENT, BOX_IN, BOUNCE];

/** Dots looping along `path`, spread evenly over a cycle unless delays are given. */
function Dots({
  count,
  path,
  color,
  reduceMotion,
  delays,
  duration = 1.6,
}: {
  count: number;
  path: readonly StoryPoint[];
  color: string;
  reduceMotion: boolean;
  delays?: readonly number[];
  duration?: number;
}): ReactNode {
  if (reduceMotion) return null;
  return Array.from({ length: count }, (_, index) => (
    <LoopingDot
      key={index}
      path={path}
      color={color}
      duration={duration}
      delay={delays?.[index] ?? (index * CYCLE) / count}
      repeatDelay={CYCLE - duration}
    />
  ));
}

function Caption({ children, color }: { children: ReactNode; color?: string }) {
  return (
    <text
      x={MID}
      y={BOX.y + BOX.height - 12}
      textAnchor="middle"
      className="text-[10px]"
      fill={color ?? 'var(--sp-mist)'}
    >
      {children}
    </text>
  );
}

function Flood({ reduceMotion }: { reduceMotion: boolean }) {
  return (
    <g>
      <Dots count={10} path={THROUGH} color={sky} reduceMotion={reduceMotion} duration={1.4} />
      <Caption color={coral}>nothing stops one greedy client</Caption>
    </g>
  );
}

function pipX(index: number) {
  const row = LIMIT * PIP.width + (LIMIT - 1) * PIP.gap;
  return MID - row / 2 + index * (PIP.width + PIP.gap);
}

/**
 * Five pips. A fixed window lights them one per request and clears them all
 * at the end of the window; a sliding window lets each drain on its own,
 * one window after it lit.
 */
function WindowPips({ sliding, reduceMotion }: { sliding: boolean; reduceMotion: boolean }) {
  // Above the lane, so requests pass underneath.
  const top = LANE - PIP.height - 16;
  // Requests arrive evenly through the first two thirds of each window.
  const arrive = (index: number) => (index * CYCLE * 0.66) / LIMIT;
  const travel = 0.55;
  return (
    <g>
      {Array.from({ length: LIMIT }, (_, index) => {
        const lit = (arrive(index) + travel) / CYCLE;
        return (
          <g key={index}>
            <rect
              x={pipX(index)}
              y={top}
              width={PIP.width}
              height={PIP.height}
              rx={4}
              fill="none"
              className="stroke-line-strong"
            />
            <motion.rect
              x={pipX(index)}
              width={PIP.width}
              rx={4}
              fill={violet}
              fillOpacity={0.85}
              initial={false}
              animate={
                reduceMotion
                  ? { y: top, height: PIP.height }
                  : sliding
                    ? {
                        // Fill on arrival, then drain over one window.
                        y: [top + PIP.height, top + PIP.height, top, top + PIP.height],
                        height: [0, 0, PIP.height, 0],
                      }
                    : {
                        y: [top + PIP.height, top + PIP.height, top, top, top + PIP.height],
                        height: [0, 0, PIP.height, PIP.height, 0],
                      }
              }
              transition={
                reduceMotion
                  ? { duration: 0 }
                  : {
                      duration: CYCLE,
                      repeat: Infinity,
                      ease: 'easeOut',
                      times: sliding
                        ? [0, lit, Math.min(lit + 0.04, 1), 1]
                        : [0, lit, Math.min(lit + 0.04, 0.97), 0.97, 1],
                    }
              }
            />
          </g>
        );
      })}
      {!sliding && (
        <g>
          <rect x={pipX(0)} y={LANE + 20} width={100} height={3} rx={1.5} className="fill-line" />
          <motion.rect
            x={pipX(0)}
            y={LANE + 20}
            height={3}
            rx={1.5}
            fill={violet}
            initial={{ width: 0 }}
            animate={{ width: reduceMotion ? 50 : [0, 100] }}
            transition={
              reduceMotion ? { duration: 0 } : { duration: CYCLE, repeat: Infinity, ease: 'linear' }
            }
          />
        </g>
      )}
      <Dots
        count={LIMIT}
        path={THROUGH}
        color={sky}
        reduceMotion={reduceMotion}
        delays={Array.from({ length: LIMIT }, (_, index) => arrive(index))}
        duration={1.4}
      />
      <Dots
        count={1}
        path={TURNED_AWAY}
        color={coral}
        reduceMotion={reduceMotion}
        delays={[CYCLE * 0.72]}
        duration={0.9}
      />
      <Caption>{sliding ? 'each one counts for a second' : '5 per window, then wait'}</Caption>
    </g>
  );
}

/** A small timeline under the limiter: five just before an edge, five just after. */
function EdgeBurst({ reduceMotion }: { reduceMotion: boolean }) {
  const y = LANE + 4;
  const edge = MID;
  const spring = motionFor('snappy', reduceMotion);
  const dots = [
    ...Array.from({ length: LIMIT }, (_, index) => edge - 34 + index * 6),
    ...Array.from({ length: LIMIT }, (_, index) => edge + 10 + index * 6),
  ];
  return (
    <g>
      <line x1={BOX.x + 16} x2={BOX.x + BOX.width - 16} y1={y} y2={y} className="stroke-line" />
      {[edge - 60, edge, edge + 60].map((x) => (
        <line
          key={x}
          x1={x}
          x2={x}
          y1={y - 22}
          y2={y + 14}
          className="stroke-line-strong"
          strokeDasharray="2 3"
        />
      ))}
      {dots.map((x, index) => (
        <motion.circle
          key={x}
          cx={x}
          cy={y}
          r={2.8}
          fill={mint}
          initial={{ scale: 0, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ ...spring, delay: reduceMotion ? 0 : 0.2 + index * 0.07 }}
          style={{ transformBox: 'fill-box', transformOrigin: 'center' }}
        />
      ))}
      <motion.rect
        x={edge - 40}
        y={y - 10}
        height={20}
        rx={6}
        fill={coral}
        initial={{ width: 0, opacity: 0 }}
        animate={{ width: 80, opacity: 0.2 }}
        transition={{ ...motionFor('soft', reduceMotion), delay: reduceMotion ? 0 : 1 }}
      />
      <text x={edge - 30} y={y + 26} textAnchor="middle" className="fill-mist text-[10px]">
        window 1
      </text>
      <text x={edge + 30} y={y + 26} textAnchor="middle" className="fill-mist text-[10px]">
        window 2
      </text>
      <motion.text
        x={MID}
        y={y - 28}
        textAnchor="middle"
        className="text-[10px]"
        fill={coral}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ ...motionFor('soft', reduceMotion), delay: reduceMotion ? 0 : 1.2 }}
      >
        10 in a moment, limit 5
      </motion.text>
    </g>
  );
}

function bucketPath(hole: boolean) {
  const { top, bottom, topWidth, bottomWidth } = BUCKET;
  const left = MID - topWidth / 2;
  const right = MID + topWidth / 2;
  const bottomLeft = MID - bottomWidth / 2;
  const bottomRight = MID + bottomWidth / 2;
  return hole
    ? `M${left},${top} L${bottomLeft},${bottom} L${MID - 5},${bottom} M${MID + 5},${bottom} L${bottomRight},${bottom} L${right},${top}`
    : `M${left},${top} L${bottomLeft},${bottom} L${bottomRight},${bottom} L${right},${top}`;
}

/** Bucket places, bottom row first: three, then two. */
const PLACES: readonly StoryPoint[] = [
  { x: MID - 18, y: BUCKET.bottom - 11 },
  { x: MID, y: BUCKET.bottom - 11 },
  { x: MID + 18, y: BUCKET.bottom - 11 },
  { x: MID - 9, y: BUCKET.bottom - 29 },
  { x: MID + 9, y: BUCKET.bottom - 29 },
];

/** Five saved coins; a burst of three spends the top three, and the tap drips them back. */
function TokenBucket({ reduceMotion }: { reduceMotion: boolean }) {
  const spent = 0.2;
  return (
    <g>
      <path
        d={bucketPath(false)}
        fill="none"
        className="stroke-ink"
        strokeOpacity={0.5}
        strokeWidth={1.5}
      />
      <rect x={MID - 7} y={BUCKET.top - 14} width={14} height={5} rx={2} fill={sun} />
      {PLACES.map((place, index) => {
        // The top three are spent at once, then refill one by one.
        const spends = index >= 2;
        const back = spent + 0.2 + (4 - index) * 0.18;
        return (
          <motion.circle
            key={index}
            cx={place.x}
            cy={place.y}
            r={7}
            fill={sun}
            initial={false}
            animate={
              reduceMotion || !spends ? { opacity: 0.9 } : { opacity: [0.9, 0.9, 0, 0, 0.9] }
            }
            transition={
              reduceMotion || !spends
                ? { duration: 0 }
                : {
                    duration: CYCLE * 1.5,
                    repeat: Infinity,
                    times: [0, spent, spent + 0.03, back, back + 0.05],
                  }
            }
          />
        );
      })}
      <Dots
        count={3}
        path={THROUGH}
        color={sky}
        reduceMotion={reduceMotion}
        delays={[0, 0.08, 0.16]}
        duration={1.2}
      />
      <Caption>saved tokens pay for a burst</Caption>
    </g>
  );
}

/** Requests bunch up in the bucket and drip out of the hole one at a time. */
function LeakyBucket({ reduceMotion }: { reduceMotion: boolean }) {
  const out: readonly StoryPoint[] = [HOLE, { x: HOLE.x + 30, y: HOLE.y + 6 }, BOX_OUT, SERVER];
  return (
    <g>
      {PLACES.slice(0, 4).map((place, index) => (
        <motion.circle
          key={index}
          cx={place.x}
          cy={place.y}
          r={4}
          fill={sky}
          initial={false}
          animate={reduceMotion ? { opacity: 0.9 } : { opacity: [0.9, 0.5, 0.9] }}
          transition={
            reduceMotion
              ? { duration: 0 }
              : { duration: 2, repeat: Infinity, delay: index * 0.3, ease: 'easeInOut' }
          }
        />
      ))}
      <path
        d={bucketPath(true)}
        fill="none"
        className="stroke-ink"
        strokeOpacity={0.5}
        strokeWidth={1.5}
      />
      <Dots
        count={4}
        path={[CLIENT, BOX_IN, { x: MID, y: BUCKET.top }]}
        color={sky}
        reduceMotion={reduceMotion}
        delays={[0, 0.1, 0.2, 1.6]}
        duration={1}
      />
      <Dots count={4} path={out} color={sky} reduceMotion={reduceMotion} duration={1.2} />
      <Caption>bunched in, evenly out</Caption>
    </g>
  );
}

/** What the picture shows at each step, for screen readers. */
const LABELS = [
  'One client sends far more requests than anyone else, straight through to the server, which glows under the load.',
  'A fixed window with a limit of five: each request lights a pip, a sixth is turned away, and all the pips clear when the window ends.',
  'A timeline with two window edges: five requests just before an edge and five just after, ten in a moment against a limit of five.',
  'A sliding window: each pip lights when a request passes and drains on its own one window later.',
  'A token bucket with five saved coins: a burst of three spends three coins at once, and the tap drips them back one by one.',
  'A leaky bucket holds four waiting requests and lets them out of a hole at the bottom at an even pace.',
];

export default RateLimitingScene;
