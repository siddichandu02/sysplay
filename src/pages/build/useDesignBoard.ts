/**
 * The brain of the "Design a system" page: turns what the learner does (with a
 * pointer, by touch or on the keyboard) into edits of the design, and says
 * what happened. The components around it only draw and pass events along.
 */
import { useReducedMotion } from 'framer-motion';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type RefObject } from 'react';
import {
  cellPoint,
  layoutBoard,
  magnetPoint,
  onBoard,
  pointCell,
  screenStep,
  type BoardLayout,
} from '../../render/boardGeometry';
import type { Point } from '../../render/geometry';
import { clamp } from '../../sim/math';
import {
  addLink,
  addPart,
  describeDesign,
  describeEdit,
  EMPTY_DESIGN,
  linkProblem,
  linkTargets,
  liveParts,
  MAX_PARTS,
  movePart,
  nearestFreeCell,
  nextFreeCell,
  partById,
  partName,
  removeLink,
  removePart,
  sameCell,
  type Cell,
  type Design,
  type Part,
  type PartKind,
} from '../../sim/design';
import { createBoardMotion, type BoardMotion } from './boardMotion';
import type { DesignStore } from './designStore';

/** What is selected on the board. */
export interface Selection {
  readonly type: 'part' | 'link';
  readonly id: string;
}

/** A cable being connected. */
export interface Linking {
  readonly from: string;
  /** `pull`: held by the pointer. `pick`: waiting for the learner to choose the other end. */
  readonly mode: 'pull' | 'pick';
  /** The component the loose end is at, if any. */
  readonly aim: string | null;
  /** Whether that component would accept the cable. */
  readonly fits: boolean;
}

/** Everything the page needs from {@link useDesignBoard}. */
export interface DesignBoard {
  readonly boardRef: RefObject<HTMLDivElement>;
  /** Null until the board has been measured. */
  readonly layout: BoardLayout | null;
  readonly motion: BoardMotion;
  readonly design: Design;
  /** Components a client's requests can reach, with how many links away they are. */
  readonly live: ReadonlyMap<string, number>;
  readonly selection: Selection | null;
  readonly linking: Linking | null;
  /** The cell a held component would land in. */
  readonly landing: Cell | null;
  /** The link that was just pulled by hand; it is already on screen, so it doesn't draw in. */
  readonly pulledLink: string | null;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  /** Why the last thing didn't work, or null. */
  readonly problem: string | null;
  /** The latest news for screen readers. */
  readonly spoken: string;

  /** Turns a position in the window into one on the board. */
  toBoard(clientX: number, clientY: number): Point;
  select(selection: Selection | null): void;
  /** Adds a component, dropped at `at` or in its usual place. */
  add(kind: PartKind, at?: Point): void;
  /** Shows where a component held at `point` would land. `id` is null for a new one. */
  hold(point: Point, id: string | null): void;
  /** Lets go of a held component, which lands in the closest free cell. */
  drop(id: string, point: Point): void;
  /** Puts a held component back, or clears the preview of a new one. */
  release(id: string | null): void;
  /** Moves a component one step in a direction on screen. */
  nudge(id: string, x: number, y: number): void;
  remove(selection: Selection): void;
  startLink(from: string, mode: Linking['mode']): void;
  /** Takes the loose end to a point, snapping to a component close by. */
  aimAt(point: Point): void;
  /** Aims at the next component that accepts the cable, for the keyboard. */
  aimNext(step: 1 | -1): void;
  aimAtPart(id: string): void;
  /** Connects to `to`, or to whatever the loose end is at. */
  finishLink(to?: string): void;
  /** Turns a pulled cable into one that waits for a choice. */
  keepLinkOpen(): void;
  cancelLink(): void;
  undo(): void;
  redo(): void;
  clear(): void;
  loadExample(): void;
}

/** How close the loose end has to be to a component to snap to it, in cells. */
const SNAP_REACH = 0.55;
/** How long a refusal stays on screen. */
const PROBLEM_MS = 5000;

/** The current name of a component, by id. */
function nameOf(design: Design, id: string): string {
  const part = partById(design, id);
  return part ? partName(design, part) : 'That component';
}

/** State and actions for the design kept in `store`. */
export function useDesignBoard(store: DesignStore): DesignBoard {
  const { design, past, future } = useSyncExternalStore(store.subscribe, store.get, store.get);
  const reduceMotion = useReducedMotion();
  const boardRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [motion] = useState(createBoardMotion);
  const [chosen, setChosen] = useState<Selection | null>(null);
  const [linking, setLinking] = useState<Linking | null>(null);
  const [landing, setLanding] = useState<Cell | null>(null);
  const [pulledLink, setPulledLink] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [spoken, setSpoken] = useState('');

  const layout = useMemo(() => (width > 0 ? layoutBoard(width) : null), [width]);
  const live = useMemo(() => liveParts(design), [design]);

  useEffect(() => {
    const board = boardRef.current;
    if (!board) return undefined;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setWidth(Math.floor(entry.contentRect.width));
    });
    observer.observe(board);
    return () => observer.disconnect();
  }, []);

  useEffect(() => motion.setCalm(Boolean(reduceMotion)), [motion, reduceMotion]);

  useEffect(() => {
    if (!problem) return undefined;
    const timer = setTimeout(() => setProblem(null), PROBLEM_MS);
    return () => clearTimeout(timer);
  }, [problem]);

  // Something can vanish while selected, by undo for example.
  const isThere =
    chosen !== null &&
    (chosen.type === 'part' ? design.parts : design.links).some(({ id }) => id === chosen.id);
  const selection = isThere ? chosen : null;

  const refuse = (reason: string) => {
    setProblem(reason);
    setSpoken(reason);
  };
  /** Makes an edit and says what it did, followed by where the design stands now. */
  const commit = (next: Design, news: string) => {
    if (next === design) return;
    store.set(next);
    setProblem(null);
    setSpoken(`${news} ${describeDesign(next)}`);
  };

  /** After undo or redo: what came back or went away, then where the design stands. */
  const sayHistory = (what: 'Undone' | 'Redone', before: Design) => {
    const next = store.get().design;
    setSpoken(`${what}: ${describeEdit(before, next)} ${describeDesign(next)}`);
  };

  const pointOf = (part: Part): Point => (layout ? cellPoint(layout, part.cell) : { x: 0, y: 0 });
  const settle = (part: Part) => {
    motion.glide(motion.of(part.id, pointOf(part)), pointOf(part), 'gentle');
  };
  const showLanding = (cell: Cell | null) => {
    setLanding((old) => (old && cell && sameCell(old, cell) ? old : cell));
    motion.setGlow(cell ? 1 : 0);
  };

  const aim = (id: string | null) => {
    if (!linking || linking.aim === id) return;
    setLinking({
      ...linking,
      aim: id,
      fits: id !== null && linkProblem(design, linking.from, id) === null,
    });
    const part = id === null ? undefined : partById(design, id);
    if (part) motion.glide(motion.cableEnd, pointOf(part), 'gentle');
  };

  /** Lets the loose end spring back to where it came from. */
  const letGo = () => {
    const from = linking && partById(design, linking.from);
    if (from) motion.glide(motion.cableEnd, pointOf(from), 'gentle');
    setLinking(null);
  };

  /** Says so, and returns true, when a component has nothing to connect to. */
  const hasNoTarget = (from: string): boolean => {
    if (linkTargets(design, from).length > 0) return false;
    refuse(`There is nothing on the board that ${nameOf(design, from)} can connect to.`);
    return true;
  };

  return {
    boardRef,
    layout,
    motion,
    design,
    live,
    selection,
    linking,
    landing,
    pulledLink,
    canUndo: past.length > 0,
    canRedo: future.length > 0,
    problem,
    spoken,

    toBoard(clientX, clientY) {
      const rect = boardRef.current?.getBoundingClientRect();
      return { x: clientX - (rect?.left ?? 0), y: clientY - (rect?.top ?? 0) };
    },
    select: setChosen,

    add(kind, at) {
      const added = addPart(design, kind, at && layout ? pointCell(layout, at) : undefined);
      showLanding(null);
      if (!added) {
        refuse(`The board holds up to ${MAX_PARTS} components. Remove one to make room.`);
        return;
      }
      const part = partById(added.design, added.id);
      if (part) {
        // The id may have been used before, so always say where it starts.
        motion.jump(motion.of(added.id, pointOf(part)), at ?? pointOf(part));
        settle(part);
      }
      commit(added.design, `${nameOf(added.design, added.id)} added.`);
      setChosen({ type: 'part', id: added.id });
    },

    hold(point, id) {
      if (!layout) return;
      if (id === null && !onBoard(layout, point)) {
        showLanding(null);
        return;
      }
      const inside = {
        x: clamp(point.x, 0, layout.width),
        y: clamp(point.y, 0, layout.height),
      };
      const cell = nearestFreeCell(design, pointCell(layout, inside), id ?? undefined);
      if (!cell) return;
      motion.jump(motion.glow, inside);
      showLanding(cell);
      if (id !== null) {
        motion.setHeld(id);
        const to = magnetPoint(layout, inside, cellPoint(layout, cell));
        motion.glide(motion.of(id, to), to, 'snappy');
      }
    },

    drop(id, point) {
      motion.setHeld(null);
      showLanding(null);
      if (!layout) return;
      const next = movePart(design, id, pointCell(layout, point));
      const part = partById(next, id);
      if (part) settle(part);
      commit(next, `${nameOf(design, id)} moved.`);
    },

    release(id) {
      motion.setHeld(null);
      showLanding(null);
      const part = id === null ? undefined : partById(design, id);
      if (part) settle(part);
    },

    nudge(id, x, y) {
      const cell = layout && nextFreeCell(design, id, screenStep(layout, x, y));
      if (!cell) return;
      const where = `column ${cell.col + 1}, row ${cell.row + 1}`;
      commit(movePart(design, id, cell), `${nameOf(design, id)} moved to ${where}.`);
    },

    remove({ type, id }) {
      if (type === 'part') {
        commit(removePart(design, id), `${nameOf(design, id)} removed.`);
        return;
      }
      const link = design.links.find((other) => other.id === id);
      if (!link) return;
      commit(
        removeLink(design, id),
        `${nameOf(design, link.from)} no longer sends requests to ${nameOf(design, link.to)}.`,
      );
    },

    startLink(from, mode) {
      const part = partById(design, from);
      if (!part) return;
      setProblem(null);
      setChosen({ type: 'part', id: from });
      if (mode === 'pick' && hasNoTarget(from)) return;
      motion.jump(motion.cableEnd, pointOf(part));
      setLinking({ from, mode, aim: null, fits: false });
      if (mode === 'pick') {
        setSpoken(
          `Connecting ${nameOf(design, from)}. Choose where to with the arrow keys, Enter to connect, Escape to cancel.`,
        );
      }
    },

    aimAt(point) {
      if (!layout || !linking) return;
      const reach = layout.cellWidth * SNAP_REACH;
      const near = design.parts.find((part) => {
        const at = pointOf(part);
        return part.id !== linking.from && Math.hypot(at.x - point.x, at.y - point.y) < reach;
      });
      aim(near?.id ?? null);
      if (!near) motion.glide(motion.cableEnd, point, 'snappy');
    },

    aimNext(step) {
      if (!linking) return;
      const options = linkTargets(design, linking.from);
      const current = options.findIndex(({ id }) => id === linking.aim);
      // With nothing aimed at yet, forward starts at the first and back at the last.
      const next = current < 0 ? (step > 0 ? 0 : -1) : (current + step) % options.length;
      const part = options.at(next);
      if (!part) return;
      aim(part.id);
      setSpoken(`${partName(design, part)}?`);
    },

    aimAtPart(id) {
      if (linking && id !== linking.from) aim(id);
    },

    finishLink(to) {
      if (!linking) return;
      const { from, mode, aim: aimed } = linking;
      const target = to ?? aimed;
      if (!target) {
        letGo();
        return;
      }
      const reason = linkProblem(design, from, target);
      if (reason) {
        refuse(reason);
        // While picking, the cable stays open for another try.
        if (mode === 'pull') letGo();
        return;
      }
      setPulledLink(aimed === target ? `${from}>${target}` : null);
      setLinking(null);
      commit(
        addLink(design, from, target),
        `${nameOf(design, from)} now sends requests to ${nameOf(design, target)}.`,
      );
    },

    keepLinkOpen() {
      if (!linking) return;
      if (hasNoTarget(linking.from)) letGo();
      else setLinking({ ...linking, mode: 'pick' });
    },
    cancelLink() {
      // A pulled cable is seen to drop; a picked one only told the ear it was open.
      if (linking?.mode === 'pick') setSpoken('Connection cancelled.');
      letGo();
    },

    undo() {
      const before = store.get().design;
      if (!store.undo()) return;
      setProblem(null);
      sayHistory('Undone', before);
    },
    redo() {
      const before = store.get().design;
      if (!store.redo()) return;
      setProblem(null);
      sayHistory('Redone', before);
    },
    clear() {
      commit(EMPTY_DESIGN, 'Board cleared.');
    },
    loadExample() {
      setPulledLink(null);
      commit(store.start, 'Example loaded.');
    },
  };
}
