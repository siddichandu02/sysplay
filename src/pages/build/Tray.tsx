/**
 * The tray of components next to the board. Drag one out to place it, or
 * press it to have it put in its usual spot. While it is dragged, a copy
 * follows the pointer; the real component takes over right where the copy was
 * let go.
 */
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { onBoard } from '../../render/boardGeometry';
import { KIND_INFO, PART_KINDS, type PartKind } from '../../sim/design';
import { motionFor, PRESS_SCALE } from '../../ui/motion';
import { createBoardMotion } from './boardMotion';
import { PartGlyph } from './PartGlyph';
import type { DesignBoard } from './useDesignBoard';

/** Pointer travel in pixels before a press counts as a drag. */
const DRAG_AFTER_PX = 5;

/** All kinds of component, ready to be dragged out. */
export function Tray({ board }: { board: DesignBoard }) {
  const reduceMotion = useReducedMotion();
  const press = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  /** Set when a drag ends, so the click that follows it doesn't add a second one. */
  const wasDragged = useRef(false);
  const [dragged, setDragged] = useState<PartKind | null>(null);
  const [ghost] = useState(() => createBoardMotion().cableEnd);
  const size = board.layout?.partSize ?? 0;

  const endDrag = () => {
    press.current = null;
    setDragged(null);
  };

  return (
    <>
      <ul
        aria-label="Components"
        className="grid grid-cols-6 gap-1 lg:grid-cols-1 lg:content-start lg:gap-1.5"
      >
        {PART_KINDS.map((kind) => (
          <li key={kind}>
            <motion.button
              type="button"
              aria-label={`Add a ${KIND_INFO[kind].label.toLowerCase()}`}
              whileTap={{ scale: PRESS_SCALE }}
              transition={motionFor('snappy', reduceMotion)}
              className="group flex w-full cursor-grab touch-none flex-col items-center gap-1.5 rounded-soft border border-transparent px-0.5 py-2 text-[0.6875rem] font-medium transition-colors duration-200 select-none hover:border-line hover:bg-surface-hover sm:text-[0.8125rem] lg:flex-row lg:gap-3 lg:whitespace-nowrap lg:px-2.5 lg:text-sm"
              onClick={() => {
                if (!wasDragged.current) board.add(kind);
                wasDragged.current = false;
              }}
              onPointerDown={(event) => {
                wasDragged.current = false;
                if (event.button !== 0) return;
                event.currentTarget.setPointerCapture(event.pointerId);
                press.current = { x: event.clientX, y: event.clientY, moved: false };
              }}
              onPointerMove={(event) => {
                const held = press.current;
                if (!held) return;
                const { clientX, clientY } = event;
                if (!held.moved) {
                  held.moved = Math.hypot(clientX - held.x, clientY - held.y) > DRAG_AFTER_PX;
                  if (!held.moved) return;
                  setDragged(kind);
                }
                ghost.x.set(clientX);
                ghost.y.set(clientY);
                board.hold(board.toBoard(clientX, clientY), null);
              }}
              onPointerUp={(event) => {
                const held = press.current;
                endDrag();
                if (!held?.moved) return;
                wasDragged.current = true;
                const point = board.toBoard(event.clientX, event.clientY);
                if (board.layout && onBoard(board.layout, point)) board.add(kind, point);
                else board.release(null);
              }}
              onPointerCancel={() => {
                endDrag();
                board.release(null);
              }}
            >
              <PartGlyph
                kind={kind}
                className="size-9 shrink-0 transition-transform duration-300 group-hover:scale-110 lg:size-10"
              />
              <span className="lg:hidden">{KIND_INFO[kind].shortLabel}</span>
              <span className="hidden lg:inline">{KIND_INFO[kind].label}</span>
            </motion.button>
          </li>
        ))}
      </ul>
      {createPortal(
        <AnimatePresence>
          {dragged && (
            <motion.div
              key={dragged}
              aria-hidden="true"
              className="pointer-events-none fixed top-0 left-0 z-50"
              style={{ x: ghost.x, y: ghost.y }}
            >
              <motion.div
                style={{ width: size, height: size, marginLeft: -size / 2, marginTop: -size / 2 }}
                initial={{ scale: 0.6, opacity: 0 }}
                animate={{ scale: 1.06, opacity: 1 }}
                exit={{ opacity: 0, transition: { duration: 0.12 } }}
                transition={motionFor('snappy', reduceMotion)}
              >
                <PartGlyph kind={dragged} className="size-full" />
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>,
        document.body,
      )}
    </>
  );
}
