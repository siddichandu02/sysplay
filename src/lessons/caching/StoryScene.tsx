/**
 * The picture beside the caching story. A client, a small cache of four keys
 * and a database stay on screen while the learner steps through: a first
 * miss then fast hits, the hit rate, a key thrown out to make room, entries
 * running out of time, a write that is saved later, and finally a hot key
 * expiring and a crowd of requests rushing the database at once.
 */
import { motion } from 'framer-motion';
import { accentVar } from '../../ui/accent';
import { motionFor } from '../../ui/motion';
import type { StoryScene } from '../types';

const WIDTH = 320;
const HEIGHT = 220;
const CLIENT = { x: 34, y: 110 };
const TRAY = { x: 100, y: 62, width: 120, height: 96 };
const TRAY_IN = { x: TRAY.x, y: CLIENT.y };
const TRAY_OUT = { x: TRAY.x + TRAY.width, y: CLIENT.y };
const DATABASE = { x: 280, y: 110 };
const CHIP = { width: 48, height: 34 };
const SLOTS = [
  { x: 132, y: 97 },
  { x: 188, y: 97 },
  { x: 132, y: 139 },
  { x: 188, y: 139 },
];
const STEP_COUNT = 6;
/** Seconds for one trip around the picture. */
const TRIP_SECONDS = 2.4;
/** Requests in the stampede. */
const CROWD = 6;

type Point = { x: number; y: number };

/** One key in the picture. */
interface StoryChip {
  key: string;
  /** 0 to 1: how popular, drawn as warmth. */
  heat: number;
  /** Small second line, e.g. "9 s ago". */
  note?: string;
  /** Next to be thrown out: dashed outline, then it leaves. */
  out?: boolean;
  /** Takes the place of an outgoing key after a moment. */
  incoming?: string;
  /** Expiring: its bar drains, then it fades. */
  expires?: boolean;
  /** TTL bar shown, draining forever. */
  ttl?: boolean;
  /** Changed but not saved yet. */
  dirty?: boolean;
  /** Already gone: an empty slot. */
  empty?: boolean;
}

/** A dot's trip: the points it passes and its color. */
interface Trip {
  path: readonly Point[];
  color: 'request' | 'write' | 'reply';
  delay?: number;
}

const hit = (slot: number): Trip => ({
  path: [CLIENT, TRAY_IN, SLOTS[slot] as Point],
  color: 'request',
});
const miss = (slot: number): Trip => ({
  path: [CLIENT, TRAY_IN, TRAY_OUT, DATABASE, TRAY_OUT, SLOTS[slot] as Point],
  color: 'request',
});

const BASE_CHIPS: readonly StoryChip[] = [
  { key: 'k1', heat: 1 },
  { key: 'k2', heat: 0.6 },
  { key: 'k3', heat: 0.35 },
  { key: 'k4', heat: 0.15 },
];

interface Frame {
  chips: readonly StoryChip[];
  trips: readonly Trip[];
}

const FRAMES: readonly Frame[] = [
  {
    chips: [...BASE_CHIPS.slice(0, 3), { key: '', heat: 0, empty: true }],
    trips: [miss(3), hit(0), hit(1)],
  },
  { chips: BASE_CHIPS, trips: [hit(0), hit(1), hit(0), hit(2), miss(3)] },
  {
    chips: [
      { key: 'k1', heat: 1, note: '1 s ago' },
      { key: 'k2', heat: 0.6, note: '3 s ago' },
      { key: 'k3', heat: 0.35, note: '2 s ago' },
      { key: 'k4', heat: 0.15, note: '9 s ago', out: true, incoming: 'k7' },
    ],
    trips: [miss(3), hit(0)],
  },
  {
    chips: [
      { key: 'k1', heat: 1, ttl: true },
      { key: 'k2', heat: 0.6, ttl: true },
      { key: 'k3', heat: 0.35, expires: true },
      { key: 'k4', heat: 0.15, ttl: true },
    ],
    trips: [hit(0), hit(1)],
  },
  {
    chips: [
      { key: 'k1', heat: 1 },
      { key: 'k2', heat: 0.6, dirty: true },
      { key: 'k3', heat: 0.35 },
      { key: 'k4', heat: 0.15 },
    ],
    trips: [
      { path: [CLIENT, TRAY_IN, SLOTS[1] as Point], color: 'write' },
      { path: [SLOTS[1] as Point, TRAY_OUT, DATABASE], color: 'write', delay: 1.2 },
    ],
  },
  {
    chips: [
      { key: 'k1', heat: 1, expires: true },
      { key: 'k2', heat: 0.6 },
      { key: 'k3', heat: 0.35 },
      { key: 'k4', heat: 0.15 },
    ],
    trips: Array.from({ length: CROWD }, (_, index) => ({
      path: [CLIENT, TRAY_IN, TRAY_OUT, DATABASE],
      color: 'request' as const,
      delay: 0.6 + index * 0.12,
    })),
  },
];

/** The caching story picture. */
const CachingScene: StoryScene = ({ step, reduceMotion }) => {
  const at = Math.min(Math.max(step, 0), STEP_COUNT - 1);
  const spring = motionFor('soft', reduceMotion);
  const frame = FRAMES[at] as Frame;
  const stampede = at === STEP_COUNT - 1;

  return (
    <svg
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      className="h-auto w-full"
      role="img"
      aria-label={LABELS[at]}
    >
      <path
        d={`M${CLIENT.x},${CLIENT.y} L${TRAY_IN.x},${TRAY_IN.y} M${TRAY_OUT.x},${TRAY_OUT.y} L${DATABASE.x - 18},${DATABASE.y}`}
        className="stroke-line-strong"
        strokeWidth={2}
        strokeLinecap="round"
      />
      <rect
        x={TRAY.x}
        y={TRAY.y}
        width={TRAY.width}
        height={TRAY.height}
        rx={16}
        className="fill-raised"
        fillOpacity={0.6}
        stroke={accentVar('caching')}
        strokeOpacity={0.5}
      />
      <circle cx={CLIENT.x} cy={CLIENT.y} r={13} fill={accentVar('networking')} fillOpacity={0.9} />
      <Database alarmed={stampede} reduceMotion={reduceMotion} />

      {frame.chips.map((chip, index) => (
        <Chip
          // Keyed by step so each step's changes play from the start.
          key={`${at}-${index}`}
          chip={chip}
          at={SLOTS[index] as Point}
          reduceMotion={reduceMotion}
        />
      ))}

      {!reduceMotion &&
        frame.trips.map((trip, index) => (
          <TripDot key={`${at}-${index}`} trip={trip} index={index} count={frame.trips.length} />
        ))}

      <text x={CLIENT.x} y={CLIENT.y + 30} textAnchor="middle" className="fill-mist text-[11px]">
        clients
      </text>
      <text x={TRAY.x + 12} y={TRAY.y - 8} className="fill-ink text-[11px] font-medium">
        cache
      </text>
      <text
        x={DATABASE.x}
        y={DATABASE.y + 36}
        textAnchor="middle"
        className="fill-mist text-[11px]"
      >
        database
      </text>

      <motion.g initial={false} animate={{ opacity: at === 1 ? 1 : 0 }} transition={spring}>
        <HitRateBar show={at === 1} reduceMotion={reduceMotion} />
      </motion.g>
      <motion.text
        x={DATABASE.x}
        y={DATABASE.y - 30}
        textAnchor="middle"
        className="text-[10px]"
        fill={stampede ? accentVar('consensus') : accentVar('messaging')}
        initial={false}
        animate={{ opacity: at === 4 || stampede ? 1 : 0 }}
        transition={spring}
      >
        {stampede ? `${CROWD} asks for k1` : 'saved later'}
      </motion.text>
    </svg>
  );
};

/** A database drawn as a short cylinder; it glows warm when rushed. */
function Database({ alarmed, reduceMotion }: { alarmed: boolean; reduceMotion: boolean }) {
  const { x, y } = DATABASE;
  const spring = motionFor('gentle', reduceMotion);
  return (
    <g>
      <motion.circle
        cx={x}
        cy={y}
        r={30}
        fill={accentVar('consensus')}
        initial={false}
        animate={{ opacity: alarmed ? 0.22 : 0 }}
        transition={spring}
      />
      <path
        d={`M${x - 18},${y - 14} v28 a18,6 0 0 0 36,0 v-28`}
        className="fill-raised"
        stroke={accentVar('storage')}
        strokeOpacity={0.7}
        strokeWidth={1.4}
      />
      <ellipse
        cx={x}
        cy={y - 14}
        rx={18}
        ry={6}
        className="fill-raised"
        stroke={accentVar('storage')}
        strokeOpacity={0.7}
        strokeWidth={1.4}
      />
    </g>
  );
}

function chipFill(heat: number) {
  return { fill: accentVar('caching'), fillOpacity: 0.1 + 0.3 * heat };
}

/** One key in the tray, with whatever this step does to it. */
function Chip({ chip, at, reduceMotion }: { chip: StoryChip; at: Point; reduceMotion: boolean }) {
  const spring = motionFor('gentle', reduceMotion);
  const left = at.x - CHIP.width / 2;
  const top = at.y - CHIP.height / 2;
  const outline = (
    <rect
      x={left}
      y={top}
      width={CHIP.width}
      height={CHIP.height}
      rx={9}
      fill="none"
      className="stroke-line-strong"
      strokeDasharray="3 3"
    />
  );
  if (chip.empty) return outline;

  const leaves = chip.out || chip.expires;
  const leaveDelay = reduceMotion ? 0 : chip.out ? 1.2 : 1.6;
  return (
    <g>
      {outline}
      <motion.g
        initial={{ opacity: 1, y: 0, scale: 1 }}
        animate={leaves ? { opacity: 0, y: 5, scale: 0.85 } : { opacity: 1 }}
        transition={{ ...spring, delay: leaves ? leaveDelay : 0 }}
        style={{ transformBox: 'fill-box', transformOrigin: 'center' }}
      >
        <rect
          x={left}
          y={top}
          width={CHIP.width}
          height={CHIP.height}
          rx={9}
          {...chipFill(chip.heat)}
          stroke={accentVar('caching')}
          strokeOpacity={0.55}
        />
        <text
          x={at.x}
          y={at.y + (chip.note ? 0 : 4)}
          textAnchor="middle"
          className="fill-ink text-[11px] font-semibold"
        >
          {chip.key}
        </text>
        {chip.note && (
          <text x={at.x} y={at.y + 11} textAnchor="middle" className="fill-mist text-[9px]">
            {chip.note}
          </text>
        )}
        {(chip.ttl || chip.expires) && (
          <motion.rect
            x={left + 8}
            y={top + CHIP.height - 6}
            height={2}
            rx={1}
            fill={accentVar('caching')}
            initial={{ width: chip.expires ? 14 : CHIP.width - 16 }}
            animate={{ width: reduceMotion ? CHIP.width - 16 : 0 }}
            transition={{
              duration: chip.expires ? leaveDelay : 6,
              ease: 'linear',
              repeat: chip.expires ? 0 : Infinity,
            }}
          />
        )}
        {chip.dirty && (
          <motion.circle
            cx={left + CHIP.width - 7}
            cy={top + 7}
            r={3}
            fill={accentVar('messaging')}
            initial={{ scale: 0 }}
            animate={{ scale: 1 }}
            transition={{ ...spring, delay: reduceMotion ? 0 : 0.9 }}
            style={{ transformBox: 'fill-box', transformOrigin: 'center' }}
          />
        )}
      </motion.g>
      {chip.out && (
        <motion.rect
          x={left - 3}
          y={top - 3}
          width={CHIP.width + 6}
          height={CHIP.height + 6}
          rx={11}
          fill="none"
          stroke={accentVar('consensus')}
          strokeDasharray="3 3"
          initial={{ opacity: 1 }}
          animate={{ opacity: 0 }}
          transition={{ ...spring, delay: leaveDelay }}
        />
      )}
      {chip.incoming && (
        <motion.g
          initial={{ opacity: 0, scale: 0.6 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ ...motionFor('snappy', reduceMotion), delay: leaveDelay + 0.3 }}
          style={{ transformBox: 'fill-box', transformOrigin: 'center' }}
        >
          <rect
            x={left}
            y={top}
            width={CHIP.width}
            height={CHIP.height}
            rx={9}
            {...chipFill(0.8)}
            stroke={accentVar('caching')}
            strokeOpacity={0.55}
          />
          <text
            x={at.x}
            y={at.y}
            textAnchor="middle"
            className="fill-ink text-[11px] font-semibold"
          >
            {chip.incoming}
          </text>
          <text x={at.x} y={at.y + 11} textAnchor="middle" className="fill-mist text-[9px]">
            just now
          </text>
        </motion.g>
      )}
    </g>
  );
}

/** A glowing dot looping along a trip. */
function TripDot({ trip, index, count }: { trip: Trip; index: number; count: number }) {
  const color =
    trip.color === 'write'
      ? accentVar('messaging')
      : trip.color === 'reply'
        ? accentVar('caching')
        : accentVar('networking');
  const { path } = trip;
  const first = path[0] as Point;
  return (
    <motion.circle
      r={3.5}
      fill={color}
      style={{ filter: `drop-shadow(0 0 5px ${color})` }}
      initial={{ cx: first.x, cy: first.y, opacity: 0 }}
      animate={{
        cx: path.map((point) => point.x),
        cy: path.map((point) => point.y),
        opacity: [0, ...path.slice(1, -1).map(() => 1), 0],
      }}
      transition={{
        duration: (TRIP_SECONDS * (path.length - 1)) / 3,
        repeat: Infinity,
        repeatDelay: 0.6,
        delay: trip.delay ?? (index * TRIP_SECONDS) / count,
        ease: 'easeInOut',
      }}
    />
  );
}

/** "9 hits in 10" as a bar that fills. */
function HitRateBar({ show, reduceMotion }: { show: boolean; reduceMotion: boolean }) {
  const width = TRAY.width;
  const y = TRAY.y + TRAY.height + 18;
  return (
    <g>
      <rect x={TRAY.x} y={y} width={width} height={6} rx={3} className="fill-line" />
      <motion.rect
        x={TRAY.x}
        y={y}
        height={6}
        rx={3}
        fill={accentVar('storage')}
        initial={{ width: 0 }}
        animate={{ width: show ? width * 0.9 : 0 }}
        transition={{ ...motionFor('soft', reduceMotion), delay: reduceMotion ? 0 : 0.3 }}
      />
      <text x={TRAY.x} y={y + 20} className="fill-mist text-[10px]">
        hit rate 90%: 9 reads in 10 never reach the database
      </text>
    </g>
  );
}

/** What the picture shows at each step, for screen readers. */
const LABELS = [
  'A client asks a cache for keys. The first ask for a key goes on to the database; later asks are answered by the cache.',
  'Most reads are hits. A bar shows a 90% hit rate: nine reads in ten never reach the database.',
  'The cache is full. The key used longest ago is marked and thrown out, and a new key takes its slot.',
  'Each key has a time to live. Its bar drains, and one key expires and leaves the cache.',
  'A write lands in the cache and is marked unsaved; a moment later it is saved to the database.',
  'The hottest key expires and six requests for it rush past the cache to the database at once.',
];

export default CachingScene;
