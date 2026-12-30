/**
 * The picture beside the CDN and DNS story: the night map from the sandbox,
 * standing still. The same cities, edges and arcs stay on screen from step to
 * step; lines swing to where visitors are sent, copies change color, and the
 * origin's trips multiply or shrink.
 */
import { AnimatePresence, motion } from 'framer-motion';
import { accentVar } from '../../ui/accent';
import { motionFor } from '../../ui/motion';
import { LoopingDot } from '../LoopingDot';
import type { StoryScene } from '../types';
import { clamp } from '../../sim/math';

const WIDTH = 320;
const HEIGHT = 220;

const sky = accentVar('networking');
const mint = accentVar('storage');
const violet = accentVar('messaging');
const amber = accentVar('caching');
const coral = accentVar('consensus');
const ink = 'var(--sp-ink)';
const mist = 'var(--sp-mist)';
const line = 'var(--sp-line-strong)';

const ORIGIN = { x: 34, y: 112 };
const DNS = { x: 176, y: 30 };
const EDGES = [
  { x: 104, y: 92 },
  { x: 190, y: 108 },
  { x: 282, y: 84 },
] as const;
const CITIES = [
  { x: 92, y: 152 },
  { x: 204, y: 160 },
  { x: 272, y: 144 },
] as const;

type Point = { readonly x: number; readonly y: number };
/** What the edges hold: nothing, the current version, or an outdated one. */
type Copies = 'none' | 'fresh' | 'old';

/** What the picture shows at one step. */
interface StepState {
  readonly edges: boolean;
  readonly copies: Copies;
  /** Where each city's visitors go: an edge index, or the origin. */
  readonly targets: readonly [number | 'origin', number | 'origin', number | 'origin'];
  readonly broken?: number;
  readonly dns?: boolean;
  /** A purge on its way from the origin to the edges. */
  readonly purge?: boolean;
  /** Trips from each edge to the origin, drawn as dots on the arc. */
  readonly trips?: number;
  readonly version: number;
  readonly caption: string;
  /** What the picture shows, for screen readers. */
  readonly label: string;
}

const STEPS: readonly StepState[] = [
  {
    edges: false,
    copies: 'none',
    targets: ['origin', 'origin', 'origin'],
    version: 1,
    caption: 'the further away, the longer the wait',
    label:
      'A map with one origin server on the left and three cities. Every city is connected straight to the origin. The far city’s line crosses the whole map.',
  },
  {
    edges: true,
    copies: 'fresh',
    targets: [0, 1, 2],
    version: 1,
    caption: 'a copy close to every city',
    label:
      'An edge server now sits next to every city, with a green ring of copies. Each city is connected to its own edge by a short line.',
  },
  {
    edges: true,
    copies: 'old',
    targets: [0, 1, 2],
    version: 2,
    caption: 'the origin has version 2, the edges still hand out 1',
    label:
      'The origin shows version 2, but the rings around the edges have turned amber: they still hold the old version.',
  },
  {
    edges: true,
    copies: 'none',
    targets: [0, 1, 2],
    purge: true,
    version: 2,
    caption: 'a purge empties every edge at once',
    label:
      'Messages travel from the origin along the arcs to all three edges, and their rings are empty.',
  },
  {
    edges: true,
    copies: 'fresh',
    targets: [0, 1, 1],
    broken: 2,
    dns: true,
    version: 2,
    caption: 'DNS sends the far city one edge over',
    label:
      'The far edge is broken. DNS, at the top, now sends the far city to the middle edge, which takes a longer line.',
  },
  {
    edges: true,
    copies: 'none',
    targets: [0, 1, 2],
    trips: 4,
    version: 2,
    caption: 'a new file: every early visitor goes all the way',
    label:
      'A new file that no edge has. Many trips run from every edge to the origin at the same time.',
  },
];

/** An arc between two points, bowed upward like a flight path. */
function arc(from: Point, to: Point, bow = 0.22): string {
  const lift = Math.hypot(to.x - from.x, to.y - from.y) * bow;
  const at = (share: number) =>
    `${from.x + (to.x - from.x) * share} ${from.y + (to.y - from.y) * share - lift}`;
  return `M ${from.x} ${from.y} C ${at(1 / 3)} ${at(2 / 3)} ${to.x} ${to.y}`;
}

/** Points along the same arc, for a dot to travel through. */
function arcPoints(from: Point, to: Point, bow = 0.22): Point[] {
  const lift = Math.hypot(to.x - from.x, to.y - from.y) * bow;
  return Array.from({ length: 9 }, (_, step) => {
    const t = step / 8;
    // The arc's control points are lifted by `lift`, so the curve rises by 3/4 of it in the middle.
    return {
      x: from.x + (to.x - from.x) * t,
      y: from.y + (to.y - from.y) * t - lift * 3 * t * (1 - t),
    };
  });
}

const COPY_COLOR: Record<Copies, string> = { none: line, fresh: mint, old: amber };

/** The CDN and DNS story picture. */
const EdgeStoryScene: StoryScene = ({ step, reduceMotion }) => {
  const at = clamp(step, 0, STEPS.length - 1);
  const state = STEPS[at] as StepState;
  const { edges, copies, targets, broken, dns = false, purge = false, trips = 0 } = state;
  const soft = motionFor('gentle', reduceMotion);
  const spring = motionFor('soft', reduceMotion);

  return (
    <svg
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      className="h-auto w-full"
      role="img"
      aria-label={state.label}
    >
      {/* The long ways to the origin, quiet until something travels on them. */}
      {EDGES.map((edge, index) => (
        <motion.path
          key={`route-${index}`}
          d={arc(edge, ORIGIN)}
          fill="none"
          stroke={line}
          strokeWidth={1.2}
          strokeDasharray="1 4"
          initial={false}
          animate={{ opacity: edges ? 0.9 : 0 }}
          transition={spring}
        />
      ))}

      {CITIES.map((city, index) => {
        const target = targets[index];
        const to = target === 'origin' ? ORIGIN : (EDGES[target ?? 0] as Point);
        return (
          <motion.path
            key={`visit-${index}`}
            fill="none"
            stroke={sky}
            strokeWidth={1.5}
            initial={false}
            animate={{ d: arc(city, to, target === 'origin' ? 0.22 : 0.18), opacity: 0.8 }}
            transition={spring}
          />
        );
      })}

      <motion.g initial={false} animate={{ opacity: dns ? 1 : 0 }} transition={soft}>
        <circle cx={DNS.x} cy={DNS.y} r={8} fill="var(--sp-base-raised)" stroke={mist} />
        <text
          x={DNS.x + 13}
          y={DNS.y + 4}
          fill={ink}
          className="font-display text-[11px] font-semibold"
        >
          DNS
        </text>
        <path d={arc(CITIES[2], DNS, 0.1)} fill="none" stroke={mist} strokeDasharray="2 4" />
      </motion.g>

      {CITIES.map((city, index) => (
        <g key={`city-${index}`}>
          {[0, 1, 2, 3, 4, 5].map((light) => {
            const angle = light * 2.4 + index;
            const reach = 2.4 * Math.sqrt(light + 0.5);
            return (
              <circle
                key={light}
                cx={city.x + Math.cos(angle) * reach * 1.4}
                cy={city.y + Math.sin(angle) * reach * 0.8}
                r={light < 2 ? 1.5 : 1.1}
                fill={amber}
                opacity={0.8}
              />
            );
          })}
          <text
            x={city.x}
            y={city.y + 22}
            textAnchor="middle"
            fill={ink}
            className="font-display text-[11px] font-semibold"
          >
            {['Near', 'Middle', 'Far'][index]}
          </text>
        </g>
      ))}

      {EDGES.map((edge, index) => {
        const down = broken === index;
        return (
          <motion.g
            key={`edge-${index}`}
            initial={false}
            animate={{ opacity: edges ? (down ? 0.35 : 1) : 0, scale: edges ? 1 : 0.6 }}
            style={{ transformOrigin: `${edge.x}px ${edge.y}px` }}
            transition={spring}
          >
            <motion.circle
              cx={edge.x}
              cy={edge.y}
              r={13}
              fill="none"
              strokeWidth={3}
              strokeDasharray="7 3.2"
              initial={false}
              animate={{ stroke: down ? line : COPY_COLOR[copies] }}
              transition={soft}
            />
            <circle
              cx={edge.x}
              cy={edge.y}
              r={8}
              fill="var(--sp-base-raised)"
              stroke={down ? coral : sky}
            />
            {down && (
              <path
                d={`M ${edge.x - 5} ${edge.y - 6} L ${edge.x - 1} ${edge.y - 1} L ${edge.x - 3} ${edge.y + 2} L ${edge.x + 2} ${edge.y + 6}`}
                fill="none"
                stroke={coral}
                strokeWidth={1.3}
              />
            )}
          </motion.g>
        );
      })}

      <circle cx={ORIGIN.x} cy={ORIGIN.y} r={14} fill="var(--sp-base-raised)" stroke={violet} />
      <AnimatePresence initial={false} mode="popLayout">
        <motion.text
          key={state.version}
          x={ORIGIN.x}
          y={ORIGIN.y + 4}
          textAnchor="middle"
          fill={ink}
          className="font-display text-[11px] font-semibold"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={soft}
        >
          v{state.version}
        </motion.text>
      </AnimatePresence>
      <text
        x={ORIGIN.x}
        y={ORIGIN.y + 30}
        textAnchor="middle"
        fill={ink}
        className="font-display text-[11px] font-semibold"
      >
        Origin
      </text>

      {!reduceMotion && (
        <g key={at}>
          {purge &&
            EDGES.map((edge, index) => (
              <LoopingDot
                key={`purge-${index}`}
                path={arcPoints(ORIGIN, edge)}
                color={coral}
                duration={1.3}
                repeatDelay={1}
              />
            ))}
          {EDGES.flatMap((edge, index) =>
            Array.from({ length: trips }, (_, trip) => (
              <LoopingDot
                key={`trip-${index}-${trip}`}
                path={arcPoints(edge, ORIGIN)}
                color={violet}
                duration={1.4}
                delay={trip * 0.3}
                repeatDelay={0.4}
              />
            )),
          )}
        </g>
      )}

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

export default EdgeStoryScene;
