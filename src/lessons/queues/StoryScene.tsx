/**
 * The picture beside the queues story. One shop, one line and one worker
 * stay on screen throughout, and the line itself tells the story: it isn't
 * there yet, it soaks up a rush and empties, it fills from end to end, it is
 * measured, and then it is full and either lets orders fall or makes the
 * shop wait. Places in line are the same eight dots at every step, so moving
 * between steps fills and empties them instead of swapping pictures.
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
const LANE = 98;
const SHOP = { x: 30, y: LANE };
const WORKER = { x: 290, y: LANE };
const LINE = { x: 74, y: LANE - 20, width: 172, height: 40 };
const LINE_IN = { x: LINE.x, y: LANE };
const LINE_OUT = { x: LINE.x + LINE.width, y: LANE };
const MID = LINE.x + LINE.width / 2;
const PLACES = 8;
const PLACE_GAP = 20;
const STEP_COUNT = 6;
/** Seconds for one round of a looping picture. */
const CYCLE = 4;

const sky = accentVar('networking');
const violet = accentVar('messaging');
const coral = accentVar('consensus');
const sun = accentVar('caching');
const mint = accentVar('storage');

/** Places filled at each step. The rush step loops, filling and emptying its five. */
const FILLED = [0, 5, 8, 6, 8, 8] as const;

/** Center of a place in line, 0 being next to the worker. */
const placeX = (index: number) => LINE.x + LINE.width - 16 - index * PLACE_GAP;

/** The queues story picture. */
const QueuesScene: StoryScene = ({ step, reduceMotion }) => {
  const at = clamp(step, 0, STEP_COUNT - 1);
  const spring = motionFor('soft', reduceMotion);
  const noLine = at === 0;
  const growing = at === 2;
  const paused = at === 5;

  return (
    <svg
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      className="h-auto w-full"
      role="img"
      aria-label={LABELS[at]}
    >
      <path
        d={`M${SHOP.x + 14},${LANE} L${LINE_IN.x},${LANE} M${LINE_OUT.x},${LANE} L${WORKER.x - 15},${LANE}`}
        className="stroke-line-strong"
        strokeWidth={2}
        strokeLinecap="round"
      />
      <motion.rect
        x={LINE.x}
        y={LINE.y}
        width={LINE.width}
        height={LINE.height}
        rx={20}
        className="fill-raised"
        stroke={growing ? coral : violet}
        initial={false}
        animate={{ fillOpacity: noLine ? 0.1 : 0.6, strokeOpacity: noLine ? 0.25 : 0.7 }}
        strokeDasharray={noLine ? '4 4' : undefined}
        transition={spring}
      />
      {Array.from({ length: PLACES }, (_, index) => (
        <Place
          key={index}
          index={index}
          filled={index < (FILLED[at] ?? 0)}
          step={at}
          reduceMotion={reduceMotion}
        />
      ))}
      <circle
        cx={SHOP.x}
        cy={SHOP.y}
        r={14}
        fill={paused ? sun : sky}
        fillOpacity={0.9}
        className="transition-[fill] duration-500"
      />
      <circle
        cx={WORKER.x}
        cy={WORKER.y}
        r={15}
        className="fill-raised"
        stroke={mint}
        strokeWidth={1.4}
      />
      <motion.path
        d={`M${LINE.x},${LANE - 13} L${LINE.x},${LANE + 13}`}
        stroke={paused ? sun : coral}
        strokeWidth={4}
        strokeLinecap="round"
        initial={false}
        animate={{ opacity: at >= 4 ? 1 : 0 }}
        transition={spring}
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

      <text x={SHOP.x} y={LANE + 32} textAnchor="middle" className="fill-mist text-[11px]">
        {paused ? 'paused' : 'shop'}
      </text>
      <text x={WORKER.x} y={LANE + 32} textAnchor="middle" className="fill-mist text-[11px]">
        worker
      </text>
    </svg>
  );
};

/** One place in line. In the rush step it fills at once, then the line shortens from the back. */
function Place({
  index,
  filled,
  step,
  reduceMotion,
}: {
  index: number;
  filled: boolean;
  step: number;
  reduceMotion: boolean;
}) {
  const soaking = step === 1 && filled && !reduceMotion;
  const fills = 0.12 + index * 0.02;
  const empties = 0.9 - index * 0.13;
  return (
    <g>
      <motion.circle
        cx={placeX(index)}
        cy={LANE}
        r={6.5}
        fill="none"
        className="stroke-line"
        initial={false}
        animate={{ opacity: step === 0 ? 0 : 1 }}
        transition={motionFor('soft', reduceMotion)}
      />
      <motion.circle
        // A repeating animation can't hand over to a spring, so each kind gets its own element.
        key={soaking ? 'soaking' : 'still'}
        cx={placeX(index)}
        cy={LANE}
        r={5.5}
        fill={step === 2 ? coral : sky}
        className="transition-[fill] duration-500"
        initial={{ opacity: 0 }}
        animate={{ opacity: soaking ? [0, 0, 0.95, 0.95, 0, 0] : filled ? 0.95 : 0 }}
        transition={
          soaking
            ? {
                duration: CYCLE,
                repeat: Infinity,
                times: [0, fills, fills + 0.04, empties, empties + 0.04, 1],
              }
            : { ...motionFor('soft', reduceMotion), delay: reduceMotion ? 0 : index * 0.04 }
        }
      />
    </g>
  );
}

const TO_LINE: readonly StoryPoint[] = [SHOP, LINE_IN, { x: LINE.x + 10, y: LANE }];
const TO_WORKER: readonly StoryPoint[] = [LINE_OUT, { x: LINE_OUT.x + 14, y: LANE }, WORKER];
const STRAIGHT_THROUGH: readonly StoryPoint[] = [SHOP, LINE_IN, LINE_OUT, WORKER];
/** Where orders end up with no line to wait in. */
const NOWHERE: readonly StoryPoint[] = [SHOP, { x: MID, y: LANE }, { x: MID + 50, y: LANE + 40 }];
/** Where an order that finds the line full ends up: below the way in. */
const TURNED_AWAY: readonly StoryPoint[] = [
  SHOP,
  { x: LINE.x - 10, y: LANE },
  { x: LINE.x - 12, y: LANE + 46 },
];

/** Dots looping along `path`, spread over the cycle unless delays are given. */
function Dots({
  count,
  path,
  color = sky,
  duration = 0.9,
  delays,
}: {
  count: number;
  path: readonly StoryPoint[];
  color?: string;
  duration?: number;
  delays?: (index: number) => number;
}): ReactNode {
  return Array.from({ length: count }, (_, index) => (
    <LoopingDot
      key={index}
      path={path}
      color={color}
      duration={duration}
      delay={delays?.(index) ?? (index * CYCLE) / count}
      repeatDelay={CYCLE - duration}
    />
  ));
}

function Caption({ children, color = 'var(--sp-mist)' }: { children: ReactNode; color?: string }) {
  return (
    <text x={MID} y={LANE + 66} textAnchor="middle" className="text-[11px]" fill={color}>
      {children}
    </text>
  );
}

/** What moves around the line at each step, and the sentence under it. */
function StepPicture({ step, reduceMotion }: { step: number; reduceMotion: boolean }) {
  const moving = !reduceMotion;
  switch (step) {
    case 0:
      return (
        <g>
          {moving && (
            <>
              <Dots count={1} path={STRAIGHT_THROUGH} duration={1.5} />
              <Dots
                count={5}
                path={NOWHERE}
                color={coral}
                duration={1.3}
                delays={(index) => 0.12 + index * 0.1}
              />
            </>
          )}
          <Caption color={coral}>one gets through, the rest have nowhere to go</Caption>
        </g>
      );
    case 1:
      return (
        <g>
          {moving && (
            <>
              <Dots count={5} path={TO_LINE} duration={0.6} delays={(index) => index * 0.09} />
              <Dots
                count={5}
                path={TO_WORKER}
                duration={0.6}
                // One leaves each time the line shortens (see `empties` in Place).
                delays={(index) => (0.38 + index * 0.13) * CYCLE}
              />
            </>
          )}
          <Caption>in all at once, out one by one</Caption>
        </g>
      );
    case 2:
      return (
        <g>
          {moving && (
            <>
              <Dots count={6} path={TO_LINE} />
              <Dots count={2} path={TO_WORKER} />
            </>
          )}
          <Caption color={coral}>3 in for every 1 out, so it never catches up</Caption>
        </g>
      );
    case 3:
      return <LittlesLaw reduceMotion={reduceMotion} />;
    case 4:
      return (
        <g>
          {moving && (
            <>
              <Dots count={4} path={TURNED_AWAY} color={coral} duration={1.2} />
              <Dots count={2} path={TO_WORKER} />
            </>
          )}
          <Caption>no room, so new orders are lost</Caption>
        </g>
      );
    default:
      return (
        <g>
          {moving && <Dots count={2} path={TO_WORKER} />}
          {[0, 1, 2].map((index) => (
            <motion.circle
              key={index}
              cx={SHOP.x + (index - 1) * 11}
              cy={LANE - 26}
              r={3.8}
              fill={sky}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{
                ...motionFor('soft', reduceMotion),
                delay: reduceMotion ? 0 : 0.2 + index * 0.1,
              }}
            />
          ))}
          <Caption>the shop holds on until there is room</Caption>
        </g>
      );
  }
}

/** A bracket over the line, and the sum that turns its length into a wait. */
function LittlesLaw({ reduceMotion }: { reduceMotion: boolean }) {
  const left = placeX(FILLED[3] - 1) - 8;
  const right = placeX(0) + 8;
  const top = LINE.y - 12;
  return (
    <g>
      <motion.path
        d={`M${left},${top + 5} V${top} H${right} V${top + 5}`}
        fill="none"
        stroke={violet}
        strokeWidth={1.6}
        strokeLinecap="round"
        strokeLinejoin="round"
        initial={{ pathLength: reduceMotion ? 1 : 0 }}
        animate={{ pathLength: 1 }}
        transition={motionFor('soft', reduceMotion)}
      />
      <text
        x={(left + right) / 2}
        y={top - 8}
        textAnchor="middle"
        className="fill-ink text-[12px] font-medium"
      >
        6 in line
      </text>
      <text x={WORKER.x} y={LANE - 24} textAnchor="middle" className="text-[11px]" fill={mint}>
        2 a second
      </text>
      {!reduceMotion && <Dots count={CYCLE * 2} path={TO_WORKER} duration={0.5} />}
      <text
        x={MID}
        y={LANE + 68}
        textAnchor="middle"
        className="fill-ink font-display text-[17px] font-semibold"
      >
        6 ÷ 2 = 3 seconds to wait
      </text>
    </g>
  );
}

/** What the picture shows at each step, for screen readers. */
const LABELS = [
  'A shop sends six orders at once straight to a worker. One gets through and the others fall away.',
  'A queue between the shop and the worker: five orders arrive together, wait in line and go to the worker one at a time until the line is empty.',
  'Three orders join the line for every one the worker takes. The line is full from end to end and has turned red.',
  'Six orders in line and a worker that finishes two a second: six divided by two is a three second wait.',
  'The line is full and its door is shut. New orders fall away outside while the worker carries on.',
  'The line is full and the shop is paused, holding three orders until there is room.',
];

export default QueuesScene;
