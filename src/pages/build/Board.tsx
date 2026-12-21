/**
 * The design board: pegs at the back, then cables, the requests running along
 * them, and components on top.
 * It draws what `useDesignBoard` says and keeps every component gliding to its
 * cell; see that hook for what the gestures do.
 */
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import {
  cableBow,
  cableCurve,
  cellPoint,
  curveMiddle,
  type BoardLayout,
} from '../../render/boardGeometry';
import { partById, partName } from '../../sim/design';
import { Button } from '../../ui/Button';
import { motionFor } from '../../ui/motion';
import { BoardPart } from './BoardPart';
import { Cable, LooseCable } from './Cable';
import { Pegs } from './Pegs';
import { TrafficCanvas } from './TrafficCanvas';
import type { BoardTraffic } from './useBoardTraffic';
import type { DesignBoard } from './useDesignBoard';

/** Seconds between one component waking up and the next one down the line. */
const WAKE_STEP_SECONDS = 0.12;

/** What the board and everything on it is drawn from. */
interface BoardProps {
  board: DesignBoard;
  traffic: BoardTraffic;
}

/** The board. Its height follows from its width, so it never scrolls or zooms. */
export function Board({ board, traffic }: BoardProps) {
  const { boardRef, layout, design, linking } = board;
  const isPicking = linking?.mode === 'pick';
  return (
    <div
      ref={boardRef}
      role="group"
      aria-label="Design board"
      className={`relative isolate aspect-[5/9.12] w-full min-[640px]:aspect-[8/5] ${isPicking ? 'cursor-crosshair' : ''}`}
      style={layout ? { height: layout.height, aspectRatio: 'auto' } : undefined}
      onClick={() => {
        if (linking) board.cancelLink();
        else board.select(null);
      }}
      onPointerMove={(event) => {
        if (isPicking && event.pointerType === 'mouse') {
          board.aimAt(board.toBoard(event.clientX, event.clientY));
        }
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        if (linking) board.cancelLink();
        else board.select(null);
      }}
    >
      <p id="board-keys" className="sr-only">
        Arrow keys move it, C connects it to another component, B breaks or repairs it, Delete
        removes it.
      </p>
      {layout && <BoardContents board={board} traffic={traffic} layout={layout} />}
      <AnimatePresence>
        {design.parts.length === 0 && <EmptyBoard onExample={board.loadExample} />}
      </AnimatePresence>
    </div>
  );
}

/** Everything on the board, once its size is known. */
function BoardContents({ board, traffic, layout }: BoardProps & { layout: BoardLayout }) {
  const { design, motion: moving, live, linking, selection } = board;
  const measuredAt = useRef(layout);

  // A resized board is a new picture, not a move, so everything jumps along with it.
  useLayoutEffect(() => {
    const isResized = measuredAt.current !== layout;
    measuredAt.current = layout;
    for (const part of design.parts) {
      const spot = cellPoint(layout, part.cell);
      if (isResized) moving.jump(moving.of(part.id, spot), spot);
    }
  }, [design.parts, layout, moving]);

  useEffect(() => {
    for (const part of design.parts) {
      const spot = cellPoint(layout, part.cell);
      if (!moving.isHeld(part.id)) moving.glide(moving.of(part.id, spot), spot, 'gentle');
    }
  }, [design.parts, layout, moving]);

  const delayOf = (id: string) => (live.get(id) ?? 0) * WAKE_STEP_SECONDS;
  const bows = useMemo(
    () => new Map(design.links.map((link) => [link.id, cableBow(design, link)])),
    [design],
  );
  const positionOf = (id: string) => {
    const part = partById(design, id);
    return moving.of(id, part ? cellPoint(layout, part.cell) : { x: 0, y: 0 });
  };
  const looseFrom = linking && positionOf(linking.from);

  return (
    <>
      <svg
        aria-hidden="true"
        className="absolute inset-0 -z-10 size-full overflow-visible"
        viewBox={`0 0 ${layout.width} ${layout.height}`}
      >
        <Pegs layout={layout} glow={moving.glow} landing={board.landing} />
        <AnimatePresence>
          {design.links.map((link) => (
            <Cable
              key={link.id}
              linkId={link.id}
              moving={moving}
              from={positionOf(link.from)}
              to={positionOf(link.to)}
              portrait={layout.portrait}
              bowPx={(bows.get(link.id) ?? 0) * layout.cellWidth}
              awake={live.has(link.from)}
              selected={selection?.type === 'link' && selection.id === link.id}
              drawIn={board.pulledLink !== link.id}
              delay={delayOf(link.from)}
              onSelect={() => {
                if (linking) board.cancelLink();
                else board.select({ type: 'link', id: link.id });
              }}
            />
          ))}
          {linking && looseFrom && (
            <LooseCable
              key="loose"
              from={looseFrom}
              end={moving.cableEnd}
              portrait={layout.portrait}
              state={!linking.aim ? 'open' : linking.fits ? 'fits' : 'refused'}
            />
          )}
        </AnimatePresence>
      </svg>
      <TrafficCanvas traffic={traffic} moving={moving} layout={layout} />
      <AnimatePresence>
        {design.parts.map((part) => (
          <BoardPart
            key={part.id}
            board={board}
            traffic={traffic}
            layout={layout}
            part={part}
            at={positionOf(part.id)}
            awake={live.has(part.id)}
            delay={delayOf(part.id)}
          />
        ))}
      </AnimatePresence>
      <AnimatePresence>
        {selection?.type === 'link' && (
          <CutButton
            key={selection.id}
            board={board}
            layout={layout}
            linkId={selection.id}
            bows={bows}
          />
        )}
      </AnimatePresence>
    </>
  );
}

/** The button in the middle of a selected cable that removes it. */
function CutButton({
  board,
  layout,
  linkId,
  bows,
}: {
  board: DesignBoard;
  layout: BoardLayout;
  linkId: string;
  bows: ReadonlyMap<string, number>;
}) {
  const reduceMotion = useReducedMotion();
  const { design } = board;
  const link = design.links.find(({ id }) => id === linkId);
  const from = link && partById(design, link.from);
  const to = link && partById(design, link.to);
  if (!from || !to) return null;
  const middle = curveMiddle(
    cableCurve(cellPoint(layout, from.cell), cellPoint(layout, to.cell), layout.portrait, {
      bow: (bows.get(linkId) ?? 0) * layout.cellWidth,
    }),
  );
  return (
    <motion.button
      type="button"
      aria-label={`Remove the connection from ${partName(design, from)} to ${partName(design, to)}`}
      className="absolute -mt-4 -ml-4 grid size-8 cursor-pointer place-items-center rounded-full border border-line-strong bg-raised text-ink shadow-soft hover:text-consensus"
      style={{ left: middle.x, top: middle.y }}
      initial={{ opacity: 0, scale: reduceMotion ? 1 : 0.5 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: reduceMotion ? 1 : 0.7 }}
      transition={motionFor('snappy', reduceMotion)}
      onClick={(event) => {
        event.stopPropagation();
        board.remove({ type: 'link', id: linkId });
      }}
    >
      <svg viewBox="0 0 16 16" className="size-3.5" aria-hidden="true">
        <path
          d="M3 3l10 10M13 3 3 13"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        />
      </svg>
    </motion.button>
  );
}

/** What an empty board says: how to begin. */
function EmptyBoard({ onExample }: { onExample: () => void }) {
  const reduceMotion = useReducedMotion();
  return (
    <motion.div
      className="absolute inset-0 grid place-content-center justify-items-center gap-5 px-6 text-center"
      initial={{ opacity: 0, y: reduceMotion ? 0 : 10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0 }}
      transition={motionFor('soft', reduceMotion)}
    >
      <p className="max-w-[28ch] font-display text-title font-semibold text-balance">
        Drag a client here to begin
      </p>
      <Button
        onClick={(event) => {
          event.stopPropagation();
          onExample();
        }}
      >
        Load the example
      </Button>
    </motion.div>
  );
}
