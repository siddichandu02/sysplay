/**
 * The picture beside the first lesson's story. One small system grows as
 * the learner steps through: a client and one server, then a queue that
 * fills, then requests spilling out, then a balancer and two more servers
 * sharing the work. Pieces move into place on springs rather than swapping,
 * so each step reads as a change to the same system.
 */
import { AnimatePresence, motion } from 'framer-motion';
import { accentVar } from '../../ui/accent';
import { motionFor } from '../../ui/motion';
import type { StoryScene } from '../types';
import { clamp } from '../../sim/math';

const WIDTH = 320;
const HEIGHT = 220;
const CLIENT = { x: 44, y: 110 };
const BALANCER = { x: 150, y: 110 };
/** Server positions: alone in the middle, then three in a column. */
const LONE_SERVER = { x: 210, y: 110 };
const SERVER_COLUMN = [
  { x: 250, y: 48 },
  { x: 250, y: 110 },
  { x: 250, y: 172 },
];
const NODE_R = 15;
const QUEUE = { width: 9, height: 34, gap: 24 };

/** Queue fill per step, as a fill of the tube. */
const QUEUE_FILL = [0.2, 0.65, 1, 0.35];
/** Seconds for a request dot to cross a link; faster when traffic is high. */
const TRIP_SECONDS = [2.2, 1.3, 1.1, 1.4];
const STEP_COUNT = 4;

/** The first lesson's story picture. */
const FirstSystemScene: StoryScene = ({ step, reduceMotion }) => {
  const at = clamp(step, 0, STEP_COUNT - 1);
  const spread = at >= 3;
  const servers = spread ? SERVER_COLUMN : [LONE_SERVER];
  const spring = motionFor('soft', reduceMotion);
  const accent = accentVar('networking');
  const fill = QUEUE_FILL[at] ?? 0;
  const trip = TRIP_SECONDS[at] ?? 2;
  const entry = spread ? BALANCER : (servers[0] ?? LONE_SERVER);

  return (
    <svg
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      className="h-auto w-full"
      role="img"
      aria-label={SCENE_LABELS[at]}
    >
      {/* Links */}
      <motion.line
        x1={CLIENT.x}
        y1={CLIENT.y}
        initial={false}
        animate={{ x2: entry.x, y2: entry.y }}
        transition={spring}
        className="stroke-line-strong"
        strokeWidth={2}
        strokeLinecap="round"
      />
      <AnimatePresence>
        {spread &&
          SERVER_COLUMN.map((server, index) => (
            <motion.line
              key={index}
              x1={BALANCER.x}
              y1={BALANCER.y}
              x2={server.x}
              y2={server.y}
              initial={{ pathLength: 0, opacity: 0 }}
              animate={{ pathLength: 1, opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ ...spring, delay: reduceMotion ? 0 : 0.15 + index * 0.06 }}
              className="stroke-line-strong"
              strokeWidth={2}
              strokeLinecap="round"
            />
          ))}
      </AnimatePresence>

      {/* Requests travelling from the client. */}
      {!reduceMotion &&
        [0, 1, 2].map((index) => (
          <motion.circle
            key={`${at}-${index}`}
            r={4}
            fill={accent}
            style={{ filter: `drop-shadow(0 0 6px ${accent})` }}
            initial={{ cx: CLIENT.x, cy: CLIENT.y, opacity: 0 }}
            animate={{
              cx: [CLIENT.x, entry.x],
              cy: [CLIENT.y, entry.y],
              opacity: [0, 1, 1, 0],
            }}
            transition={{
              duration: trip,
              repeat: Infinity,
              delay: (index * trip) / 3,
              ease: 'easeInOut',
            }}
          />
        ))}

      {/* Client */}
      <circle cx={CLIENT.x} cy={CLIENT.y} r={NODE_R} fill={accent} fillOpacity={0.9} />
      <text x={CLIENT.x} y={CLIENT.y + 34} textAnchor="middle" className="fill-mist text-[11px]">
        client
      </text>

      {/* Balancer */}
      <AnimatePresence>
        {spread && (
          <motion.g
            key="balancer"
            initial={{ opacity: 0, scale: 0.4 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.4 }}
            transition={spring}
            style={{ transformBox: 'fill-box', transformOrigin: 'center' }}
          >
            <rect
              x={BALANCER.x - 13}
              y={BALANCER.y - 13}
              width={26}
              height={26}
              rx={8}
              fill={accentVar('messaging')}
            />
            <text
              x={BALANCER.x}
              y={BALANCER.y + 34}
              textAnchor="middle"
              className="fill-mist text-[11px]"
            >
              balancer
            </text>
          </motion.g>
        )}
      </AnimatePresence>

      {/* Servers and their queues. The first one moves; the others grow in. */}
      {SERVER_COLUMN.map((slot, index) => {
        const shown = index === 0 || spread;
        const place = servers[index] ?? (index === 0 ? LONE_SERVER : slot);
        const overflow = at === 2 && index === 0;
        return (
          <motion.g
            key={index}
            initial={false}
            animate={{ x: place.x, y: place.y, opacity: shown ? 1 : 0, scale: shown ? 1 : 0.4 }}
            transition={{ ...spring, delay: shown && index > 0 && !reduceMotion ? 0.2 : 0 }}
          >
            <circle r={NODE_R} fill={accentVar('storage')} fillOpacity={0.9} />
            {index === 0 && (
              <motion.text
                y={34}
                textAnchor="middle"
                className="fill-mist text-[11px]"
                initial={false}
                animate={{ opacity: spread ? 0 : 1 }}
                transition={spring}
              >
                server
              </motion.text>
            )}
            <rect
              x={QUEUE.gap - QUEUE.width / 2}
              y={-QUEUE.height / 2}
              width={QUEUE.width}
              height={QUEUE.height}
              rx={QUEUE.width / 2}
              fill="none"
              className="stroke-line-strong"
              strokeWidth={1.5}
            />
            <motion.rect
              x={QUEUE.gap - QUEUE.width / 2 + 2}
              width={QUEUE.width - 4}
              rx={(QUEUE.width - 4) / 2}
              initial={false}
              animate={{
                height: (QUEUE.height - 4) * fill,
                y: QUEUE.height / 2 - 2 - (QUEUE.height - 4) * fill,
                fill: fill >= 1 ? accentVar('consensus') : accentVar('caching'),
              }}
              transition={spring}
            />
            {overflow && !reduceMotion && (
              <motion.circle
                cx={QUEUE.gap}
                r={3.5}
                fill={accentVar('consensus')}
                animate={{ cy: [-QUEUE.height / 2, QUEUE.height + 6], opacity: [1, 0] }}
                transition={{ duration: 1.1, repeat: Infinity, ease: 'easeIn', repeatDelay: 0.3 }}
              />
            )}
          </motion.g>
        );
      })}
    </svg>
  );
};

/** What the picture shows at each step, for screen readers. */
const SCENE_LABELS = [
  'A client sends requests to one server, which works through them one at a time.',
  'Requests arrive faster, and a queue builds up in front of the server.',
  'The queue is full, so new requests spill out and are dropped.',
  'A balancer spreads requests over three servers, and every queue stays short.',
];

export default FirstSystemScene;
