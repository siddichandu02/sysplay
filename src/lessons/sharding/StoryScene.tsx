/**
 * The picture beside the sharding story. Twelve numbered keys stay on
 * screen the whole time: first sorted into servers by remainder, then
 * gliding onto a ring where the next server clockwise takes them. Keys that
 * had to move since the last step wear a red outline, so the difference
 * between the two rules can be counted.
 */
import { AnimatePresence, motion } from 'framer-motion';
import { accentVar } from '../../ui/accent';
import { motionFor, STAGGER_SECONDS } from '../../ui/motion';
import { LoopingDot, type StoryPoint } from '../LoopingDot';
import type { StoryScene } from '../types';
import { clamp } from '../../sim/math';

const WIDTH = 320;
const HEIGHT = 220;
const MID = WIDTH / 2;

const NAMES = ['A', 'B', 'C', 'D'] as const;
const COLORS = [
  accentVar('networking'),
  accentVar('storage'),
  accentVar('messaging'),
  accentVar('caching'),
] as const;
const coral = accentVar('consensus');

const KEY_COUNT = 12;
const KEY_RADIUS = 8.5;
/** Servers as boxes, for the remainder steps. */
const BOX = { top: 40, height: 118, width: 62, pitch: 76 };
const BOX_KEYS = { top: 92, rowGap: 30, columnGap: 25 };
const NAME_Y = 62;
const RING = { x: MID, y: 100, radius: 78 };
const MARK = { size: 19, small: 15 };

/**
 * The ring is cut into 12 slots with one key in the middle of each, and
 * servers sit on the lines between them, so nothing ever overlaps.
 */
const SLOT_OF_KEY = [7, 2, 10, 5, 0, 8, 3, 11, 6, 1, 9, 4] as const;
/** The key that goes viral in the last step, and the places of the servers that share it. */
const VIRAL_KEY = 3;
const VIRAL_PLACES = [6, 7, 8] as const;

/** What the picture shows at one step. */
interface StepState {
  /** Servers in boxes, or null once there is a ring. */
  readonly boxes: number | null;
  /** Lines on the ring where each server sits. */
  readonly places: readonly (readonly number[])[];
  readonly caption: string;
  /** What the picture shows, for screen readers. */
  readonly label: string;
}

const MANY_PLACES = [
  [3, 6, 10],
  [5, 9, 0],
  [11, 2, 7],
  [8, 1, 4],
];

const STEPS: readonly StepState[] = [
  {
    boxes: 3,
    places: [],
    caption: 'divide by 3, the remainder picks the server',
    label: 'Twelve numbered keys in three servers, four each, sorted by their remainder.',
  },
  {
    boxes: 4,
    places: [],
    caption: 'divide by 4, and 9 of 12 keys have to move',
    label: 'A fourth server joined. Nine of the twelve keys are marked because they had to move.',
  },
  {
    boxes: null,
    places: [[3], [5], [11], []],
    caption: 'every key goes to the next server clockwise',
    label:
      'The keys now sit on a ring with servers A, B and C. Each has the colour of the next server clockwise. C has six keys, B only two.',
  },
  {
    boxes: null,
    places: [[3], [5], [11], [8]],
    caption: 'D joins, and only 3 of 12 keys move',
    label: 'Server D joined the ring. Three keys just before it are marked as moved, all from C.',
  },
  {
    boxes: null,
    places: MANY_PLACES,
    caption: 'three places each, three keys each',
    label: 'Every server has three places on the ring, and every server ends up with three keys.',
  },
  {
    boxes: null,
    places: MANY_PLACES,
    caption: 'three servers share the popular key',
    label: 'One key stands out. Requests for it are shared by the next three servers on the ring.',
  },
];

/** Steps that mark the keys that moved. */
const MARKS_MOVES: readonly number[] = [1, 3];

function onRing(slot: number, radius = RING.radius): StoryPoint {
  const angle = (slot / KEY_COUNT - 0.25) * Math.PI * 2;
  return { x: RING.x + Math.cos(angle) * radius, y: RING.y + Math.sin(angle) * radius };
}

/** The server that owns a slot: whoever sits on the next line clockwise. */
function ownerOfSlot({ places }: StepState, slot: number): number {
  for (let step = 1; step <= KEY_COUNT; step += 1) {
    const owner = places.findIndex((lines) => lines.includes((slot + step) % KEY_COUNT));
    if (owner !== -1) return owner;
  }
  return 0;
}

const slotOf = (key: number) => SLOT_OF_KEY[key] as number;
const ownerOf = (state: StepState, key: number) =>
  state.boxes ? key % state.boxes : ownerOfSlot(state, slotOf(key));

const boxX = (server: number, boxes: number) => MID + (server - (boxes - 1) / 2) * BOX.pitch;

function keyPlace({ boxes }: StepState, key: number): StoryPoint {
  if (!boxes) return onRing(slotOf(key) + 0.5);
  const nth = Math.floor(key / boxes);
  return {
    x: boxX(key % boxes, boxes) + (nth % 2 ? 0.5 : -0.5) * BOX_KEYS.columnGap,
    y: BOX_KEYS.top + Math.floor(nth / 2) * BOX_KEYS.rowGap,
  };
}

/** The sharding story picture. */
const ShardingScene: StoryScene = ({ step, reduceMotion }) => {
  const at = clamp(step, 0, STEPS.length - 1);
  const state = STEPS[at] as StepState;
  const before = STEPS[at - 1];
  const { boxes, places, caption, label } = state;
  const spring = motionFor('soft', reduceMotion);

  return (
    <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} className="h-auto w-full" role="img" aria-label={label}>
      {NAMES.map((name, server) => (
        <motion.rect
          key={name}
          y={BOX.top}
          width={BOX.width}
          height={BOX.height}
          rx={14}
          className="fill-raised"
          stroke={COLORS[server]}
          strokeOpacity={0.5}
          strokeWidth={1.2}
          initial={false}
          animate={{
            x: boxX(server, boxes ?? NAMES.length) - BOX.width / 2,
            opacity: boxes && server < boxes ? 1 : 0,
          }}
          transition={spring}
        />
      ))}

      {/* One arc per slot, in the color of whoever owns it. */}
      {Array.from({ length: KEY_COUNT }, (_, slot) => {
        const a = onRing(slot);
        const b = onRing(slot + 1);
        return (
          <motion.path
            key={slot}
            d={`M ${a.x} ${a.y} A ${RING.radius} ${RING.radius} 0 0 1 ${b.x} ${b.y}`}
            fill="none"
            stroke={COLORS[ownerOfSlot(state, slot)]}
            strokeWidth={5}
            className="transition-[stroke] duration-500"
            initial={false}
            animate={{ opacity: boxes ? 0 : 0.5 }}
            transition={{
              ...spring,
              delay: reduceMotion || boxes ? 0 : (slot * STAGGER_SECONDS) / 2,
            }}
          />
        );
      })}

      <AnimatePresence initial={false}>
        {!reduceMotion && (
          <motion.g
            key={at}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={motionFor('gentle', reduceMotion)}
          >
            <Travellers step={at} />
          </motion.g>
        )}
      </AnimatePresence>

      {Array.from({ length: KEY_COUNT }, (_, key) => {
        const place = keyPlace(state, key);
        const owner = ownerOf(state, key);
        const moved =
          MARKS_MOVES.includes(at) && before !== undefined && ownerOf(before, key) !== owner;
        const viral = at === 5 && key === VIRAL_KEY;
        return (
          <motion.g
            key={key}
            initial={false}
            animate={{ x: place.x, y: place.y, scale: viral ? 1.2 : 1 }}
            transition={{ ...spring, delay: reduceMotion ? 0 : (key * STAGGER_SECONDS) / 2 }}
          >
            {/* Opaque underneath, so the ring doesn't show through. */}
            <circle r={KEY_RADIUS} className="fill-raised" />
            <circle
              r={KEY_RADIUS}
              fill={COLORS[owner]}
              fillOpacity={0.3}
              stroke={moved || viral ? coral : COLORS[owner]}
              strokeWidth={moved || viral ? 2.2 : 1.1}
              className="transition-[fill,stroke] duration-500"
            />
            <text y={3.4} textAnchor="middle" className="fill-ink text-[10px] font-semibold">
              {key}
            </text>
          </motion.g>
        );
      })}

      {NAMES.map((name, server) =>
        [0, 1, 2].map((index) => {
          const own = places[server] ?? [];
          const boxed = boxes !== null && server < boxes;
          // Extra places wait on top of the first one and slide out from it.
          const line = own[index] ?? own[0];
          let place: StoryPoint = { x: RING.x, y: RING.y };
          if (boxed) place = { x: boxX(server, boxes), y: NAME_Y };
          else if (line !== undefined) place = onRing(line);
          const visible = boxed ? index === 0 : own[index] !== undefined;
          const size = own.length > 1 ? MARK.small : MARK.size;
          return (
            <motion.g
              key={`${name}${index}`}
              initial={false}
              animate={{ x: place.x, y: place.y, opacity: visible ? 1 : 0 }}
              transition={spring}
            >
              <motion.rect
                initial={false}
                animate={{ x: -size / 2, y: -size / 2, width: size, height: size }}
                transition={spring}
                rx={5}
                className="fill-raised"
                stroke={COLORS[server]}
                strokeWidth={2}
              />
              <text y={3.8} textAnchor="middle" className="fill-ink text-[10.5px] font-semibold">
                {name}
              </text>
            </motion.g>
          );
        }),
      )}

      <AnimatePresence mode="wait" initial={false}>
        <motion.text
          key={at}
          x={MID}
          y={HEIGHT - 10}
          textAnchor="middle"
          className="fill-mist text-[11px]"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={motionFor('gentle', reduceMotion)}
        >
          {caption}
        </motion.text>
      </AnimatePresence>
    </svg>
  );
};

/** Inside the ring, clear of the keys and the servers. */
const WALK_RADIUS = RING.radius - 17;

/** What is moving at each step: a key looking for its server, or requests for the popular one. */
function Travellers({ step }: { step: number }) {
  const start = slotOf(VIRAL_KEY) + 0.5;
  if (step === 2 || step === 3) {
    // The same key both times: it walks on to C until D joins and stops it earlier.
    const end = step === 2 ? 11 : 8;
    const slots = Array.from({ length: (end - start) * 2 + 1 }, (_, i) => start + i / 2);
    return (
      <LoopingDot
        key={step}
        color={step === 2 ? COLORS[2] : COLORS[3]}
        duration={step === 2 ? 2 : 1.2}
        repeatDelay={0.9}
        path={slots.map((slot) => onRing(slot, WALK_RADIUS))}
      />
    );
  }
  if (step !== 5) return null;
  return (
    <g>
      {VIRAL_PLACES.map((line, index) => (
        <LoopingDot
          key={line}
          color={coral}
          duration={1.3}
          delay={index * 0.5}
          repeatDelay={0.2}
          path={[
            { x: RING.x, y: RING.y },
            onRing(start, WALK_RADIUS),
            onRing((start + line) / 2, WALK_RADIUS),
            onRing(line, WALK_RADIUS + 4),
          ]}
        />
      ))}
    </g>
  );
}

export default ShardingScene;
