/**
 * Geometry of the design board: where grid cells are on screen, and the shape
 * of the cables between components.
 *
 * Requests travel left to right on wide screens and top to bottom on narrow
 * ones. All shapes are worked out in the "flow frame" (x along the way
 * requests travel, y across it) and swapped at the edges of this module, so
 * nothing else has to think about which way round the board is.
 */
import { GRID_COLS, GRID_ROWS, type Cell, type Design, type DesignLink } from '../sim/design';
import { clamp } from '../sim/math';
import { bezierPoint, clamp01, type Curve, type Point } from './geometry';

/** Boards narrower than this run top to bottom. */
export const PORTRAIT_BELOW_PX = 560;
/** Cells on a portrait board are a little taller than wide, to leave room for names. */
const PORTRAIT_CELL_RATIO = 1.14;
/** How much of a cell a component fills, and the largest it gets. */
const PART_SHARE = 0.66;
const MAX_PART_PX = 68;
/** Components sit slightly above the middle of their cell; the name goes below. */
const LIFT_SHARE = 0.08;

/** Measurements of the board at its current size, in CSS pixels. */
export interface BoardLayout {
  readonly width: number;
  readonly height: number;
  /** True when requests travel top to bottom. */
  readonly portrait: boolean;
  readonly cellWidth: number;
  readonly cellHeight: number;
  /** Width and height of a component. */
  readonly partSize: number;
}

/** Works out the board for a width; the height follows from it. */
export function layoutBoard(width: number): BoardLayout {
  const portrait = width < PORTRAIT_BELOW_PX;
  const cellWidth = width / (portrait ? GRID_ROWS : GRID_COLS);
  const cellHeight = cellWidth * (portrait ? PORTRAIT_CELL_RATIO : 1);
  return {
    width,
    height: cellHeight * (portrait ? GRID_COLS : GRID_ROWS),
    portrait,
    cellWidth,
    cellHeight,
    partSize: Math.min(cellWidth * PART_SHARE, MAX_PART_PX),
  };
}

/** Swaps the axes on a portrait board. Doing it twice changes nothing. */
function turn(point: Point, portrait: boolean): Point {
  return portrait ? { x: point.y, y: point.x } : point;
}

/** Where a component in `cell` has its middle. */
export function cellPoint(layout: BoardLayout, cell: Cell): Point {
  const at = turn({ x: cell.col, y: cell.row }, layout.portrait);
  return {
    x: (at.x + 0.5) * layout.cellWidth,
    y: (at.y + 0.5 - LIFT_SHARE) * layout.cellHeight,
  };
}

/** The cell whose middle is closest to a point; points off the board count as its edge. */
export function pointCell(layout: BoardLayout, point: Point): Cell {
  const at = turn(
    {
      x: Math.round(point.x / layout.cellWidth - 0.5),
      y: Math.round(point.y / layout.cellHeight - 0.5 + LIFT_SHARE),
    },
    layout.portrait,
  );
  return {
    col: clamp(at.x, 0, GRID_COLS - 1),
    row: clamp(at.y, 0, GRID_ROWS - 1),
  };
}

/** Turns an arrow key's direction on screen into a step on the grid. */
export function screenStep(layout: BoardLayout, x: number, y: number): Cell {
  const at = turn({ x, y }, layout.portrait);
  return { col: at.x, row: at.y };
}

/** Whether a point is on the board. */
export function onBoard(layout: BoardLayout, { x, y }: Point): boolean {
  return x >= 0 && y >= 0 && x <= layout.width && y <= layout.height;
}

/** Strongest pull of a cell on a component held right over it. */
const MAGNET_PULL = 0.6;
/** Share of a cell within which the pull can be felt. */
const MAGNET_REACH = 0.5;

/**
 * Where a held component goes: with the pointer, but leaning toward the cell
 * it would land in, more so the closer it is.
 */
export function magnetPoint(layout: BoardLayout, pointer: Point, spot: Point): Point {
  const reach = layout.cellWidth * MAGNET_REACH;
  const near = clamp01(1 - Math.hypot(spot.x - pointer.x, spot.y - pointer.y) / reach);
  const pull = near * MAGNET_PULL;
  return {
    x: pointer.x + (spot.x - pointer.x) * pull,
    y: pointer.y + (spot.y - pointer.y) * pull,
  };
}

/** Things that push a cable out of its resting shape. */
export interface CableShape {
  /** Sideways bend in pixels, to pass around something. */
  readonly bow?: number;
  /** How far the middle lags behind while its ends move. */
  readonly sway?: Point;
}

/** An S-bend from middle to middle, bent sideways by `bow`. Flow frame. */
function flowCurve(from: Point, to: Point, bow: number): Curve {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const length = Math.hypot(dx, dy) || 1;
  const push = { x: (-dy / length) * bow, y: (dx / length) * bow };
  const midX = from.x + dx / 2;
  return [
    from,
    { x: midX + push.x, y: from.y + push.y },
    { x: midX + push.x, y: to.y + push.y },
    to,
  ];
}

/** The cable between two points on the board. */
export function cableCurve(
  from: Point,
  to: Point,
  portrait: boolean,
  { bow = 0, sway = { x: 0, y: 0 } }: CableShape = {},
): Curve {
  const [a, b, c, d] = flowCurve(turn(from, portrait), turn(to, portrait), bow);
  const loose = (point: Point) => {
    const at = turn(point, portrait);
    return { x: at.x + sway.x, y: at.y + sway.y };
  };
  return [turn(a, portrait), loose(b), loose(c), turn(d, portrait)];
}

/** A curve as the `d` of an SVG path. */
export function curvePath([p0, p1, p2, p3]: Curve): string {
  const at = ({ x, y }: Point) => `${x.toFixed(2)} ${y.toFixed(2)}`;
  return `M ${at(p0)} C ${at(p1)}, ${at(p2)}, ${at(p3)}`;
}

/** The middle of a curve and the direction it runs there, in degrees. */
export function curveMiddle(curve: Curve): Point & { angle: number } {
  const before = bezierPoint(curve, 0.48);
  const after = bezierPoint(curve, 0.52);
  const angle = (Math.atan2(after.y - before.y, after.x - before.x) * 180) / Math.PI;
  return { ...bezierPoint(curve, 0.5), angle };
}

/** Bends to try, in cells, gentlest first. */
const BOWS: readonly number[] = [0, 0.9, -0.9, 1.5, -1.5];
/** A cable closer than this to a component's middle, in cells, seems to run into it. */
const CLEARANCE = 0.4;
const BOW_SAMPLES = 24;

/**
 * How far a cable bends, in cells, so that it passes around components it
 * has nothing to do with. Without this, a link that skips over a component in
 * the same row would look like two links through it.
 */
export function cableBow(design: Design, link: Pick<DesignLink, 'from' | 'to'>): number {
  const spot = (id: string): Point | undefined => {
    const cell = design.parts.find((part) => part.id === id)?.cell;
    return cell && { x: cell.col, y: cell.row };
  };
  const from = spot(link.from);
  const to = spot(link.to);
  if (!from || !to) return 0;
  const others = design.parts.filter((part) => part.id !== link.from && part.id !== link.to);
  const isClear = (bow: number) => {
    const curve = flowCurve(from, to, bow);
    return Array.from({ length: BOW_SAMPLES }, (_, i) => bezierPoint(curve, i / BOW_SAMPLES)).every(
      ({ x, y }) =>
        y > -0.5 &&
        y < GRID_ROWS - 0.5 &&
        others.every(({ cell }) => Math.hypot(cell.col - x, cell.row - y) > CLEARANCE),
    );
  };
  return BOWS.find(isClear) ?? 0;
}
