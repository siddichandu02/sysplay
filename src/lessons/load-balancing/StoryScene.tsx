/**
 * The picture beside the load balancing story. The same small system stays
 * on screen while the learner steps through: requests fanning out, taking
 * turns, one server stuck behind a heavy request, the big server getting
 * its fair share, and finally the servers dimming behind a latency
 * histogram whose long tail is where p99 lives.
 */
import { motion } from 'framer-motion';
import { accentVar } from '../../ui/accent';
import { motionFor } from '../../ui/motion';
import type { StoryScene } from '../types';
import { clamp } from '../../sim/math';

const WIDTH = 320;
const HEIGHT = 220;
const CLIENT = { x: 36, y: 110 };
const BALANCER = { x: 128, y: 110 };
const SERVERS = [
  { x: 238, y: 34, r: 12 },
  { x: 238, y: 80, r: 12 },
  { x: 238, y: 126, r: 12 },
  { x: 238, y: 184, r: 18 },
];
const STEP_COUNT = 5;
/** The server stuck behind a heavy request in step 3. */
const STUCK = 1;
const BIG = 3;

/** Which server each looping dot heads for, per step. */
const ROUTES: readonly (readonly number[])[] = [
  [0, 1, 2, 3],
  [0, 1, 2, 3],
  [0, 2, 3, 0, 3],
  [0, 3, 1, 3, 2, 3],
  [],
];
/** Seconds for a dot to go client, balancer, server. */
const TRIP_SECONDS = 2;

/** Queue fill per server, per step. */
const QUEUES: readonly (readonly number[])[] = [
  [0.25, 0.25, 0.25, 0.25],
  [0.3, 0.3, 0.3, 0.3],
  [0.3, 1, 0.3, 0.2],
  [0.3, 0.3, 0.3, 0.3],
  [0.3, 0.3, 0.3, 0.3],
];

/** Latency histogram for the last step: many fast requests, a thin slow tail. */
const HISTOGRAM = [0.35, 0.8, 1, 0.75, 0.48, 0.3, 0.18, 0.11, 0.07, 0.05, 0.04, 0.03];
const CHART = { x: 70, y: 50, width: 190, height: 120 };
/** Bar index where p99 sits. */
const P99_BAR = 10;

/** The load balancing story picture. */
const LoadBalancingScene: StoryScene = ({ step, reduceMotion }) => {
  const at = clamp(step, 0, STEP_COUNT - 1);
  const spring = motionFor('soft', reduceMotion);
  const request = accentVar('networking');
  const served = accentVar('storage');
  const showChart = at === 4;
  const routes = ROUTES[at] ?? [];
  const queues = QUEUES[at] ?? [];

  return (
    <svg
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      className="h-auto w-full"
      role="img"
      aria-label={LABELS[at]}
    >
      <motion.g initial={false} animate={{ opacity: showChart ? 0 : 1 }} transition={spring}>
        <line
          x1={CLIENT.x}
          y1={CLIENT.y}
          x2={BALANCER.x}
          y2={BALANCER.y}
          className="stroke-line-strong"
          strokeWidth={2}
          strokeLinecap="round"
        />
        {SERVERS.map((server, index) => (
          <path
            key={index}
            d={`M${BALANCER.x},${BALANCER.y} C${(BALANCER.x + server.x) / 2},${BALANCER.y} ${(BALANCER.x + server.x) / 2},${server.y} ${server.x},${server.y}`}
            fill="none"
            className="stroke-line-strong"
            strokeWidth={2}
          />
        ))}

        <circle cx={CLIENT.x} cy={CLIENT.y} r={13} fill={request} fillOpacity={0.9} />
        <rect
          x={BALANCER.x - 12}
          y={BALANCER.y - 12}
          width={24}
          height={24}
          rx={7}
          fill={accentVar('messaging')}
        />

        {SERVERS.map((server, index) => {
          const fill = queues[index] ?? 0;
          const stuck = at === 2 && index === STUCK;
          const big = at === 3 && index === BIG;
          const queueHeight = server.r * 2.4;
          return (
            <g key={index}>
              <motion.circle
                cx={server.x}
                cy={server.y}
                r={server.r}
                fill={served}
                initial={false}
                animate={{ fillOpacity: stuck ? 0.55 : 0.9, scale: big ? 1.12 : 1 }}
                transition={spring}
                style={{ transformBox: 'fill-box', transformOrigin: 'center' }}
              />
              {stuck && (
                <motion.circle
                  cx={server.x}
                  cy={server.y}
                  r={6}
                  fill={accentVar('consensus')}
                  initial={{ scale: 0 }}
                  animate={{ scale: 1 }}
                  transition={spring}
                  style={{ transformBox: 'fill-box', transformOrigin: 'center' }}
                />
              )}
              <rect
                x={server.x + server.r + 8}
                y={server.y - queueHeight / 2}
                width={7}
                height={queueHeight}
                rx={3.5}
                fill="none"
                className="stroke-line-strong"
                strokeWidth={1.2}
              />
              <motion.rect
                x={server.x + server.r + 9.5}
                width={4}
                rx={2}
                initial={false}
                animate={{
                  height: (queueHeight - 3) * fill,
                  y: server.y + queueHeight / 2 - 1.5 - (queueHeight - 3) * fill,
                  fill: fill >= 1 ? accentVar('consensus') : accentVar('caching'),
                }}
                transition={spring}
              />
              <motion.text
                x={server.x + server.r + 24}
                y={server.y + 4}
                className="fill-mist text-[10px]"
                initial={false}
                animate={{ opacity: at === 1 || at === 3 ? 1 : 0 }}
                transition={spring}
              >
                {at === 3 ? `weight ${index === BIG ? 3 : 1}` : `turn ${index + 1}`}
              </motion.text>
            </g>
          );
        })}

        {!reduceMotion &&
          routes.map((target, index) => {
            const server = SERVERS[target];
            if (!server) return null;
            const heavy = at === 2 && index === 0;
            return (
              <motion.circle
                key={`${at}-${index}`}
                r={heavy ? 5.5 : 3.5}
                fill={request}
                style={{ filter: `drop-shadow(0 0 5px ${request})` }}
                initial={{ cx: CLIENT.x, cy: CLIENT.y, opacity: 0 }}
                animate={{
                  cx: [CLIENT.x, BALANCER.x, server.x],
                  cy: [CLIENT.y, BALANCER.y, server.y],
                  opacity: [0, 1, 1, 0],
                }}
                transition={{
                  duration: TRIP_SECONDS,
                  repeat: Infinity,
                  delay: (index * TRIP_SECONDS) / routes.length,
                  ease: 'easeInOut',
                }}
              />
            );
          })}
      </motion.g>

      <motion.g initial={false} animate={{ opacity: showChart ? 0 : 1 }} transition={spring}>
        <text x={CLIENT.x} y={CLIENT.y + 30} textAnchor="middle" className="fill-mist text-[11px]">
          client
        </text>
        <text
          x={BALANCER.x}
          y={BALANCER.y + 30}
          textAnchor="middle"
          className="fill-mist text-[11px]"
        >
          balancer
        </text>
      </motion.g>

      {showChart && <Histogram reduceMotion={reduceMotion} />}
    </svg>
  );
};

/** Bars growing up from the axis, then the p99 marker sliding in over the tail. */
function Histogram({ reduceMotion }: { reduceMotion: boolean }) {
  const spring = motionFor('gentle', reduceMotion);
  const barWidth = CHART.width / HISTOGRAM.length;
  const base = CHART.y + CHART.height;
  const markerX = CHART.x + barWidth * (P99_BAR + 0.5);
  return (
    <g>
      <line
        x1={CHART.x}
        x2={CHART.x + CHART.width}
        y1={base + 0.5}
        y2={base + 0.5}
        className="stroke-line-strong"
      />
      {HISTOGRAM.map((share, index) => {
        const height = share * CHART.height;
        const tail = index >= P99_BAR;
        return (
          <motion.rect
            key={index}
            x={CHART.x + index * barWidth + 1}
            width={barWidth - 2}
            rx={2}
            fill={tail ? accentVar('consensus') : accentVar('messaging')}
            fillOpacity={0.85}
            initial={{ height: 0, y: base }}
            animate={{ height, y: base - height }}
            transition={{ ...spring, delay: reduceMotion ? 0 : index * 0.035 }}
          />
        );
      })}
      <motion.g
        initial={{ opacity: 0, y: -8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ ...spring, delay: reduceMotion ? 0 : 0.5 }}
      >
        <line
          x1={markerX}
          x2={markerX}
          y1={CHART.y + 8}
          y2={base}
          stroke={accentVar('consensus')}
          strokeDasharray="3 3"
        />
        <text
          x={markerX}
          y={CHART.y}
          textAnchor="middle"
          className="fill-ink text-[11px] font-medium"
        >
          p99
        </text>
      </motion.g>
      <text x={CHART.x} y={base + 16} className="fill-mist text-[10px]">
        fast
      </text>
      <text
        x={CHART.x + CHART.width}
        y={base + 16}
        textAnchor="end"
        className="fill-mist text-[10px]"
      >
        slow
      </text>
    </g>
  );
}

/** What the picture shows at each step, for screen readers. */
const LABELS = [
  'A client sends requests to a load balancer, which fans them out to four servers.',
  'The balancer hands requests to the servers in turn: one, two, three, four.',
  'One server is stuck on a heavy request and its queue is full, so new requests go to the others.',
  'The big server has weight three, so it gets three requests for every one the small servers get.',
  'A histogram of latencies: most requests are fast, and a thin tail of slow ones is marked p99.',
];

export default LoadBalancingScene;
