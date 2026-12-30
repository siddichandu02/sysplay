/**
 * The picture beside the Kafka delivery story. First one tape of numbered
 * payments under a fixed read head, as in the sandbox: a consumer crashes,
 * the next one starts at the bookmark, and the cards show who paid twice,
 * never, or exactly once. Then the view steps back to a whole team sharing
 * four partitions.
 */
import { AnimatePresence, motion, type Transition } from 'framer-motion';
import { accentVar } from '../../ui/accent';
import { motionFor, STAGGER_SECONDS } from '../../ui/motion';
import { LoopingDot, type StoryPoint } from '../LoopingDot';
import type { StoryScene } from '../types';
import { clamp } from '../../sim/math';

const WIDTH = 320;
const HEIGHT = 220;

const mint = accentVar('storage');
const coral = accentVar('consensus');
const sunshine = accentVar('caching');
const ink = 'var(--sp-ink)';
const mist = 'var(--sp-mist)';
const CONSUMER_COLORS = [
  accentVar('networking'),
  accentVar('messaging'),
  accentVar('caching'),
] as const;

/** The big tape of the first four steps. */
const TAPE = { y: 78, headX: 168, pitch: 31, count: 11 };
const CARD = { width: 23, height: 30 };
/** Cards further left than this have run off the picture. */
const TAPE_LEFT = 22;

const NODE_RADIUS = 14;
/** The four partitions of the last two steps. */
const PILL = { y: 72, width: 62, height: 30, xs: [46, 122, 198, 274] };

type Card = 'waiting' | 'charged' | 'twice' | 'missed' | 'repeat';

/** One consumer: where it stands and how it is doing. */
interface Person {
  readonly x: number;
  readonly state: 'up' | 'down' | 'silent' | 'away';
}

/** What the picture shows at one step. */
interface StepState {
  /** The tape, or null once the whole team is in view. */
  readonly tape: {
    readonly position: number;
    readonly saved: number;
    readonly cards: Partial<Record<number, Card>>;
  } | null;
  readonly list: boolean;
  readonly people: readonly [Person, Person, Person];
  /** Consumer under the head, or per partition. */
  readonly owners: readonly number[];
  /** The partition that stands still. */
  readonly still: number | null;
  /** Payments waiting in each partition. */
  readonly waiting: readonly number[];
  readonly caption: string;
  /** What the picture shows, for screen readers. */
  readonly label: string;
}

const PEOPLE_Y = 152;
const gone: Person = { x: 290, state: 'away' };
const replaced: StepState['people'] = [{ x: 112, state: 'down' }, { x: 206, state: 'up' }, gone];

const STEPS: readonly StepState[] = [
  {
    tape: { position: 4, saved: 2, cards: {} },
    list: false,
    people: [{ x: 168, state: 'up' }, { x: 290, state: 'away' }, gone],
    owners: [0],
    still: null,
    waiting: [0, 0, 0, 0],
    caption: 'the pin is the saved place',
    label:
      'A tape of numbered payments. Consumer 1 is at payment 5. Payments 1 to 4 are charged, but the saved place is after payment 2.',
  },
  {
    tape: { position: 4, saved: 2, cards: { 2: 'twice', 3: 'twice' } },
    list: false,
    people: replaced,
    owners: [1],
    still: null,
    waiting: [0, 0, 0, 0],
    caption: '3 and 4 were charged twice',
    label:
      'Consumer 1 has crashed. Consumer 2 started at the saved place and charged payments 3 and 4 a second time.',
  },
  {
    tape: { position: 6, saved: 6, cards: { 4: 'missed', 5: 'missed' } },
    list: false,
    people: replaced,
    owners: [1],
    still: null,
    waiting: [0, 0, 0, 0],
    caption: '5 and 6 were never charged',
    label:
      'The saved place was ahead of the work this time. Consumer 2 started after it, so payments 5 and 6 were never charged.',
  },
  {
    tape: { position: 4, saved: 2, cards: { 2: 'repeat', 3: 'repeat' } },
    list: true,
    people: replaced,
    owners: [1],
    still: null,
    waiting: [0, 0, 0, 0],
    caption: '3 and 4 are on the list, so they are left alone',
    label:
      'Consumer 2 reads payments 3 and 4 again, finds them on a list of charged payments and does not charge them a second time.',
  },
  {
    tape: null,
    list: false,
    people: [
      { x: 84, state: 'up' },
      { x: 198, state: 'up' },
      { x: 274, state: 'up' },
    ],
    owners: [0, 0, 1, 2],
    still: 3,
    waiting: [2, 1, 2, 3],
    caption: 'consumer 3 joins, only P3 has to stop',
    label:
      'Four partitions. Consumers 1 and 2 keep reading while partition 3 moves to the new consumer 3.',
  },
  {
    tape: null,
    list: false,
    people: [
      { x: 84, state: 'up' },
      { x: 198, state: 'silent' },
      { x: 274, state: 'up' },
    ],
    owners: [0, 0, 1, 2],
    still: 2,
    waiting: [1, 2, 5, 1],
    caption: 'how long would you wait for consumer 2?',
    label:
      'Consumer 2 has gone silent and a ring around it counts down. Payments pile up in its partition.',
  },
];

/** The Kafka delivery story picture. */
const DeliveryScene: StoryScene = ({ step, reduceMotion }) => {
  const at = clamp(step, 0, STEPS.length - 1);
  const state = STEPS[at] as StepState;
  const { tape, people, owners, still, caption, label } = state;
  const spring = motionFor('soft', reduceMotion);
  const soft = motionFor('gentle', reduceMotion);
  // Keeps the tape's last place while it fades out.
  const shown = tape ?? (STEPS[3] as StepState).tape;
  const top = tape ? TAPE.y + CARD.height / 2 + 8 : PILL.y + PILL.height / 2;

  return (
    <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} className="h-auto w-full" role="img" aria-label={label}>
      {[0, 1, 2, 3].map((partition) => {
        // On the tape only the first link is used, and the others wait behind it.
        const owner = owners[partition] ?? (owners[0] as number);
        const from = people[owner] as Person;
        const to = tape ? TAPE.headX : (PILL.xs[partition] as number);
        const loose = partition === still;
        return (
          <motion.path
            key={partition}
            fill="none"
            strokeWidth={1.5}
            strokeDasharray={loose ? '2 4' : '0 0'}
            stroke={CONSUMER_COLORS[owner]}
            className="transition-[stroke] duration-500"
            initial={false}
            animate={{
              d: linkPath(from.x, PEOPLE_Y - NODE_RADIUS - 1, to, top),
              opacity: tape && partition > 0 ? 0 : 0.6,
            }}
            transition={spring}
          />
        );
      })}

      <motion.g
        initial={false}
        animate={{ opacity: tape ? 1 : 0, y: tape ? 0 : -14 }}
        transition={spring}
      >
        {shown && <Tape tape={shown} transition={spring} reduceMotion={reduceMotion} />}
      </motion.g>
      <motion.g
        initial={false}
        animate={{ opacity: tape ? 0 : 1, y: tape ? 14 : 0 }}
        transition={spring}
      >
        {PILL.xs.map((x, partition) => (
          <Pill
            key={partition}
            x={x}
            name={`P${partition}`}
            waiting={state.waiting[partition] as number}
            still={partition === still}
            transition={soft}
          />
        ))}
      </motion.g>

      <AnimatePresence initial={false}>
        {!reduceMotion && (
          <motion.g
            key={at}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={soft}
          >
            <Travellers state={state} top={top} />
          </motion.g>
        )}
      </AnimatePresence>

      {people.map((person, id) => (
        <Consumer key={id} id={id} person={person} spring={spring} reduceMotion={reduceMotion} />
      ))}
      <List shown={state.list} transition={spring} />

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

/** A calm S-bend from a consumer up to what it reads. */
function linkPath(fromX: number, fromY: number, toX: number, toY: number): string {
  const midY = (fromY + toY) / 2;
  return `M ${fromX} ${fromY} C ${fromX} ${midY} ${toX} ${midY} ${toX} ${toY}`;
}

interface TapeProps {
  tape: NonNullable<StepState['tape']>;
  transition: Transition;
  reduceMotion: boolean;
}

/** Numbered payments under the read head, and the pin at the saved place. */
function Tape({ tape: { position, saved, cards }, transition, reduceMotion }: TapeProps) {
  const x = (offset: number) => TAPE.headX + (offset - position) * TAPE.pitch;
  return (
    <g>
      {Array.from({ length: TAPE.count }, (_, offset) => {
        const card = cards[offset] ?? (offset < position ? 'charged' : 'waiting');
        const wrong = card === 'twice' || card === 'missed';
        const color = wrong ? coral : card === 'waiting' ? mist : mint;
        const place = x(offset);
        const visible = place > TAPE_LEFT && place < WIDTH - TAPE_LEFT;
        return (
          <motion.g
            key={offset}
            initial={false}
            animate={{ x: place, y: TAPE.y, opacity: visible ? 1 : 0 }}
            transition={transition}
          >
            <rect
              x={-CARD.width / 2}
              y={-CARD.height / 2}
              width={CARD.width}
              height={CARD.height}
              rx={7}
              fill={color}
              fillOpacity={card === 'waiting' || card === 'missed' ? 0.05 : 0.3}
              stroke={color}
              strokeWidth={wrong ? 1.8 : 1.1}
              strokeDasharray={card === 'missed' ? '4 2.5' : undefined}
              className="transition-[fill,stroke,fill-opacity] duration-500"
            />
            <text y={4} textAnchor="middle" className="fill-ink text-[11px] font-semibold">
              {offset + 1}
            </text>
            <AnimatePresence initial={false}>
              {cards[offset] && (
                <motion.text
                  key={card}
                  y={-CARD.height / 2 - 6}
                  textAnchor="middle"
                  fill={color}
                  className="text-[11px] font-semibold"
                  initial={{ opacity: 0, y: reduceMotion ? undefined : -CARD.height / 2 }}
                  animate={{ opacity: 1, y: -CARD.height / 2 - 6 }}
                  exit={{ opacity: 0 }}
                  transition={{ ...transition, delay: reduceMotion ? 0 : 3 * STAGGER_SECONDS }}
                >
                  {card === 'twice' ? '2×' : card === 'missed' ? '0×' : '1×'}
                </motion.text>
              )}
            </AnimatePresence>
          </motion.g>
        );
      })}
      <rect
        x={TAPE.headX - CARD.width / 2 - 4}
        y={TAPE.y - CARD.height / 2 - 4}
        width={CARD.width + 8}
        height={CARD.height + 8}
        rx={10}
        fill="none"
        stroke={ink}
        strokeOpacity={0.7}
        strokeWidth={1.6}
      />
      <motion.path
        d={`M 0 -24 L 0 22 M -5 -30 L 5 -30 L 0 -21 Z`}
        fill={ink}
        stroke={ink}
        strokeWidth={1.4}
        initial={false}
        animate={{ x: x(saved - 0.5), y: TAPE.y }}
        transition={transition}
      />
    </g>
  );
}

interface PillProps {
  x: number;
  name: string;
  waiting: number;
  still: boolean;
  transition: Transition;
}

/** Most payments a partition shows waiting. */
const MAX_WAITING = 5;

/** A partition seen from further away: its name and what is waiting in it. */
function Pill({ x, name, waiting, still, transition }: PillProps) {
  return (
    <g>
      <rect
        x={x - PILL.width / 2}
        y={PILL.y - PILL.height / 2}
        width={PILL.width}
        height={PILL.height}
        rx={10}
        className="fill-raised transition-[stroke] duration-500"
        stroke={still ? sunshine : 'var(--sp-line-strong)'}
        strokeWidth={still ? 1.6 : 1}
      />
      <text
        x={x}
        y={PILL.y - PILL.height / 2 - 7}
        textAnchor="middle"
        className="fill-mist text-[10px]"
      >
        {name}
      </text>
      {Array.from({ length: MAX_WAITING }, (_, card) => (
        <motion.rect
          key={card}
          x={x - PILL.width / 2 + 7 + card * 10}
          y={PILL.y - 6}
          width={7.5}
          height={12}
          rx={2.5}
          fill={still ? sunshine : mist}
          fillOpacity={0.3}
          stroke={still ? sunshine : mist}
          className="transition-[fill,stroke] duration-500"
          initial={false}
          animate={{ opacity: card < waiting ? 1 : 0 }}
          transition={transition}
        />
      ))}
    </g>
  );
}

interface ConsumerProps {
  id: number;
  person: Person;
  spring: Transition;
  reduceMotion: boolean;
}

/** A consumer. A crashed one dims and cracks, a silent one wears a countdown. */
function Consumer({ id, person: { x, state }, spring, reduceMotion }: ConsumerProps) {
  const color = CONSUMER_COLORS[id] as string;
  const opacity = { up: 1, silent: 0.75, down: 0.45, away: 0 }[state];
  return (
    <motion.g
      initial={false}
      animate={{ x, y: PEOPLE_Y, opacity, scale: state === 'away' ? 0.6 : 1 }}
      transition={spring}
    >
      <circle r={NODE_RADIUS} className="fill-raised" stroke={color} strokeWidth={1.5} />
      <text y={4} textAnchor="middle" className="fill-ink text-[12px] font-semibold">
        {id + 1}
      </text>
      <motion.path
        d="M -8 -11 L -2 -4 L -6 2 L 3 6 L 1 12"
        fill="none"
        stroke={coral}
        strokeWidth={1.6}
        strokeLinejoin="round"
        initial={false}
        animate={{ pathLength: state === 'down' ? 1 : 0, opacity: state === 'down' ? 1 : 0 }}
        transition={spring}
      />
      {state === 'silent' && (
        <motion.circle
          r={NODE_RADIUS + 5}
          fill="none"
          stroke={sunshine}
          strokeWidth={2}
          strokeLinecap="round"
          transform="rotate(-90)"
          initial={{ pathLength: reduceMotion ? 0.65 : 0 }}
          animate={{ pathLength: reduceMotion ? 0.65 : 1 }}
          transition={{ duration: 3.2, ease: 'easeInOut', repeat: Infinity, repeatDelay: 0.6 }}
        />
      )}
      <text y={NODE_RADIUS + 15} textAnchor="middle" className="fill-mist text-[10px]">
        {state === 'down' ? 'crashed' : state === 'silent' ? 'silent' : ''}
      </text>
    </motion.g>
  );
}

const LIST = { x: 266, y: 124, width: 46, height: 60 };

/** The list of what was charged already. */
function List({ shown, transition }: { shown: boolean; transition: Transition }) {
  return (
    <motion.g
      initial={false}
      animate={{ opacity: shown ? 1 : 0, x: shown ? 0 : 12 }}
      transition={transition}
    >
      <rect {...LIST} rx={9} className="fill-raised" stroke={mint} strokeWidth={1.2} />
      {[1, 2, 3, 4].map((number, row) => (
        <g key={number} transform={`translate(${LIST.x + 10} ${LIST.y + 16 + row * 12.5})`}>
          <text className="fill-ink text-[10px] font-semibold">{number}</text>
          <path d="M 14 -4 L 17 -1 L 23 -8" fill="none" stroke={mint} strokeWidth={1.6} />
        </g>
      ))}
    </motion.g>
  );
}

/** Payments going down to the consumers that are at work. */
function Travellers({ state, top }: { state: StepState; top: number }) {
  const { tape, people, owners, still } = state;
  return (
    <g>
      {owners.map((owner, partition) => {
        if (partition === still) return null;
        const to = (people[owner] as Person).x;
        const from = tape ? TAPE.headX : (PILL.xs[partition] as number);
        const end = PEOPLE_Y - NODE_RADIUS;
        const path: StoryPoint[] = [0, 0.25, 0.5, 0.75, 1].map((t) => ({
          // Follows the link's S-bend closely enough for a small dot.
          x: from + (to - from) * t * t * (3 - 2 * t),
          y: top + (end - top) * t,
        }));
        return (
          <LoopingDot
            key={partition}
            color={CONSUMER_COLORS[owner] as string}
            duration={1.2}
            delay={partition * 0.4}
            repeatDelay={0.9}
            radius={2.8}
            path={path}
          />
        );
      })}
    </g>
  );
}

export default DeliveryScene;
