/**
 * One component on the design board. It can be picked up and dropped, nudged
 * with the arrow keys, and connected by pulling the dot on its edge, which
 * sits on the side requests leave from. The busier it is, the fuller it gets;
 * a tag appears once that is worth a look.
 */
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { useRef, type KeyboardEvent, type PointerEvent } from 'react';
import type { BoardLayout } from '../../render/boardGeometry';
import { KIND_INFO, partName, type Part } from '../../sim/design';
import {
  formatCount,
  formatShare,
  healthOf,
  HOT_LOAD,
  type PartHealth,
} from '../../sim/trafficReport';
import { motionFor } from '../../ui/motion';
import type { Floating } from './boardMotion';
import { KIND_COLORS } from './kindColors';
import { PartGlyph } from './PartGlyph';
import { useTrafficValue, type BoardTraffic } from './useBoardTraffic';
import type { DesignBoard } from './useDesignBoard';

/** Pointer travel in pixels before a press counts as a drag. */
const DRAG_AFTER_PX = 4;
/** Size of the area around the dot that reacts to the pointer. */
const PORT_HIT_PX = 32;

/** Arrow keys as directions on screen. */
const ARROWS: Readonly<Record<string, readonly [number, number]>> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

/** A press that may turn into a drag. Offsets are from the pointer to the component. */
interface Press {
  readonly startX: number;
  readonly startY: number;
  readonly offsetX: number;
  readonly offsetY: number;
  moved: boolean;
}

/** Whether the pointer has travelled far enough to mean it. */
function hasMoved(press: Press, event: PointerEvent): boolean {
  press.moved ||=
    Math.hypot(event.clientX - press.startX, event.clientY - press.startY) > DRAG_AFTER_PX;
  return press.moved;
}

/** Props for {@link BoardPart}. */
export interface BoardPartProps {
  board: DesignBoard;
  traffic: BoardTraffic;
  layout: BoardLayout;
  part: Part;
  at: Floating;
  /** Whether a client's requests reach it. */
  awake: boolean;
  /** Seconds before it shows that it woke up, or pops in with the rest of the board. */
  delay: number;
}

/** Color of a component's liquid when it is too full; until then it wears its own. */
const HEALTH_COLORS: Readonly<Partial<Record<PartHealth, string>>> = {
  hot: 'color-mix(in oklab, var(--sp-caching) 78%, var(--sp-consensus))',
  over: 'var(--sp-consensus)',
};

/** The tag on a component in trouble: how busy it is, or how many jobs a queue holds. */
function useTag(traffic: BoardTraffic, id: string): string | null {
  return useTrafficValue(traffic, ({ parts }) => {
    const part = parts.get(id);
    const health = part ? healthOf(part) : 'calm';
    if (!part || health === 'calm') return null;
    if (health === 'down') return 'Broken';
    if (part.kind === 'queue') return formatCount(part.waiting);
    // Below that it is only working off a line, which the liquid shows.
    return part.load >= HOT_LOAD ? formatShare(part.load) : null;
  });
}

/** A draggable, connectable component. */
export function BoardPart({ board, traffic, layout, part, at, awake, delay }: BoardPartProps) {
  const reduceMotion = useReducedMotion();
  const press = useRef<Press | null>(null);
  const { linking, selection, design } = board;
  const { partSize: size, portrait } = layout;
  const color = KIND_COLORS[part.kind];
  const tag = useTag(traffic, part.id);
  const health = useTrafficValue(traffic, ({ parts }) => {
    const now = parts.get(part.id);
    return now ? healthOf(now) : 'calm';
  });
  const isDown = health === 'down';
  const liquidColor = HEALTH_COLORS[health] ?? color;

  const isSelected = selection?.type === 'part' && selection.id === part.id;
  const isAimed = linking?.aim === part.id;
  const isPicking = linking?.mode === 'pick';
  const name = partName(design, part);
  const canSend = KIND_INFO[part.kind].sendsTo.length > 0;

  const pressAt = (event: PointerEvent): Press => {
    const pointer = board.toBoard(event.clientX, event.clientY);
    return {
      startX: event.clientX,
      startY: event.clientY,
      offsetX: at.x.get() - pointer.x,
      offsetY: at.y.get() - pointer.y,
      moved: false,
    };
  };
  const heldPoint = (event: PointerEvent, { offsetX, offsetY }: Press) => {
    const pointer = board.toBoard(event.clientX, event.clientY);
    return { x: pointer.x + offsetX, y: pointer.y + offsetY };
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const arrow = ARROWS[event.key];
    if (arrow) {
      const [x, y] = arrow;
      if (isPicking) board.aimNext(x + y > 0 ? 1 : -1);
      else board.nudge(part.id, x, y);
    } else if (event.key === 'c' || event.key === 'C') board.startLink(part.id, 'pick');
    else if (event.key === 'b' || event.key === 'B') traffic.run.model.setDown(part.id, !isDown);
    else if (event.key === 'Delete' || event.key === 'Backspace') {
      board.remove({ type: 'part', id: part.id });
    } else return;
    event.preventDefault();
  };

  const onClick = () => {
    if (!isPicking) board.select({ type: 'part', id: part.id });
    // Enter on the component being connected confirms what the arrow keys chose.
    else board.finishLink(part.id === linking.from ? undefined : part.id);
  };

  return (
    <motion.div
      style={{ x: at.x, y: at.y, left: -size / 2, top: -size / 2, width: size }}
      className="absolute"
    >
      <motion.div
        initial={{ opacity: 0, scale: reduceMotion ? 1 : 0.6 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0, scale: reduceMotion ? 1 : 0.8 }}
        transition={{ ...motionFor('gentle', reduceMotion), delay }}
        whileHover={
          reduceMotion ? undefined : { scale: 1.04, transition: motionFor('snappy', false) }
        }
      >
        <button
          type="button"
          data-part={part.id}
          aria-label={`${name}, column ${part.cell.col + 1}, row ${part.cell.row + 1}${isDown ? ', broken' : ''}`}
          aria-pressed={isSelected}
          aria-describedby="board-keys"
          className="relative block w-full cursor-grab touch-none rounded-[30%] select-none active:cursor-grabbing"
          style={{ height: size }}
          onKeyDown={onKeyDown}
          onFocus={() => {
            if (isPicking) board.aimAtPart(part.id);
            else board.select({ type: 'part', id: part.id });
          }}
          onClick={(event) => {
            event.stopPropagation();
            onClick();
          }}
          onPointerDown={(event) => {
            if (isPicking || event.button !== 0) return;
            event.currentTarget.setPointerCapture(event.pointerId);
            press.current = pressAt(event);
          }}
          onPointerMove={(event) => {
            const held = press.current;
            if (!held || !hasMoved(held, event)) return;
            board.hold(heldPoint(event, held), part.id);
          }}
          onPointerUp={(event) => {
            const held = press.current;
            press.current = null;
            if (held?.moved) board.drop(part.id, heldPoint(event, held));
          }}
          onPointerCancel={() => {
            press.current = null;
            board.release(part.id);
          }}
        >
          <motion.span
            aria-hidden="true"
            className="absolute -inset-[7px] rounded-[30%] border-[1.5px]"
            style={{
              borderColor: !isAimed
                ? color
                : linking.fits
                  ? 'var(--sp-storage)'
                  : 'var(--sp-consensus)',
            }}
            initial={false}
            animate={isSelected || isAimed ? { opacity: 1, scale: 1 } : { opacity: 0, scale: 0.86 }}
            transition={motionFor('snappy', reduceMotion)}
          />
          <span
            aria-hidden="true"
            className="breathe absolute -inset-3 rounded-full transition-opacity duration-700"
            style={{
              background: `radial-gradient(closest-side, color-mix(in srgb, ${liquidColor} ${health === 'over' ? 60 : 34}%, transparent), color-mix(in srgb, ${liquidColor} 1%, transparent))`,
              opacity: awake && !isDown ? 1 : 0,
              transitionDelay: `${delay}s`,
            }}
          />
          <PartGlyph
            kind={part.kind}
            awake={awake && !isDown}
            delay={isDown ? 0 : delay}
            liquid={{ level: traffic.levelOf(part.id), color: liquidColor }}
            className="relative size-full"
          />
          <Crack show={isDown} />
        </button>
        <Tag text={tag} isAlarm={health !== 'hot'} />
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute top-full left-1/2 mt-2.5 -translate-x-1/2 rounded-full bg-raised/85 px-1.5 text-center leading-[1.35] font-medium whitespace-nowrap transition-colors duration-500 ${
            portrait ? 'text-[0.6875rem]' : 'text-[0.8125rem]'
          } ${awake || isSelected ? 'text-ink' : 'text-mist'}`}
        >
          {partName(design, part, portrait)}
        </span>
        {canSend && (
          // Pointer only: on the keyboard, C does the same from the component itself.
          <span
            aria-hidden="true"
            data-port={part.id}
            className="group/port absolute grid cursor-crosshair touch-none place-items-center"
            style={{
              width: PORT_HIT_PX,
              height: PORT_HIT_PX,
              left: (portrait ? size / 2 : size + 3) - PORT_HIT_PX / 2,
              top: (portrait ? size + 1 : size / 2) - PORT_HIT_PX / 2,
            }}
            onClick={(event) => event.stopPropagation()}
            onPointerDown={(event) => {
              if (event.button !== 0 || isPicking) return;
              event.preventDefault();
              event.currentTarget.setPointerCapture(event.pointerId);
              press.current = pressAt(event);
              board.startLink(part.id, 'pull');
            }}
            onPointerMove={(event) => {
              const held = press.current;
              if (!held || !hasMoved(held, event)) return;
              board.aimAt(board.toBoard(event.clientX, event.clientY));
            }}
            onPointerUp={() => {
              const held = press.current;
              press.current = null;
              if (!held) return;
              // A tap on the dot is the start of a connection too, finished by a second tap.
              if (held.moved) board.finishLink();
              else board.keepLinkOpen();
            }}
            onPointerCancel={() => {
              press.current = null;
              board.cancelLink();
            }}
          >
            <span
              className={`block size-3 rounded-full border-2 transition-[transform,background-color] duration-300 group-hover/port:scale-150 ${isSelected ? 'scale-125' : ''}`}
              style={{
                borderColor: awake ? color : 'var(--sp-mist)',
                background: isSelected ? color : 'var(--sp-base-raised)',
              }}
            />
          </span>
        )}
      </motion.div>
    </motion.div>
  );
}

/** A crack that runs through a broken component. */
function Crack({ show }: { show: boolean }) {
  const reduceMotion = useReducedMotion();
  return (
    <AnimatePresence>
      {show && (
        <motion.svg
          viewBox="0 0 64 64"
          aria-hidden="true"
          className="absolute inset-0 size-full text-consensus"
          exit={{ opacity: 0 }}
          transition={motionFor('soft', reduceMotion)}
        >
          <motion.path
            d="M40 7 29 22l8 9-13 11 6 14"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            initial={{ pathLength: reduceMotion ? 1 : 0 }}
            animate={{ pathLength: 1 }}
            transition={motionFor('gentle', reduceMotion)}
          />
        </motion.svg>
      )}
    </AnimatePresence>
  );
}

/** A small tag on the corner of a component that needs attention. */
function Tag({ text, isAlarm }: { text: string | null; isAlarm: boolean }) {
  const reduceMotion = useReducedMotion();
  return (
    <AnimatePresence>
      {text !== null && (
        <motion.span
          aria-hidden="true"
          data-tag=""
          className="tabular pointer-events-none absolute -top-2.5 left-[62%] rounded-full px-1.5 text-[0.75rem] leading-5 font-semibold whitespace-nowrap text-on-accent transition-colors duration-500"
          style={{ background: isAlarm ? HEALTH_COLORS.over : HEALTH_COLORS.hot }}
          initial={{ opacity: 0, scale: reduceMotion ? 1 : 0.5 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: reduceMotion ? 1 : 0.7 }}
          transition={motionFor('snappy', reduceMotion)}
        >
          {text}
        </motion.span>
      )}
    </AnimatePresence>
  );
}
