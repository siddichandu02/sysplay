/**
 * Lays out the progress map: stops on one cable that winds back and forth, row
 * by row, like a snake. Everything is in units of the map's own box, so the
 * page can scale the drawing and place links on top of it by percentage.
 */

/** A shape for the map. */
export interface MapShape {
  readonly columns: number;
  readonly cellWidth: number;
  readonly cellHeight: number;
  /** Distance from the top of a cell to its stop. The label goes below. */
  readonly stopTop: number;
}

/** Seven in a row on wide screens; three on phones, where labels need the room below. */
export const WIDE_MAP: MapShape = { columns: 7, cellWidth: 156, cellHeight: 186, stopTop: 58 };
/** See {@link WIDE_MAP}. */
export const NARROW_MAP: MapShape = { columns: 3, cellWidth: 104, cellHeight: 142, stopTop: 42 };

/** How far stops swing off the middle of the row, so the cable never runs dead straight. */
const SWAY = 9;
/** How far the cable swings out where it turns to the next row, in cells. */
const TURN = 0.44;

/** A place on the map. */
export interface MapPoint {
  readonly x: number;
  readonly y: number;
}

/** Stops and the cable between them. */
export interface MapLayout {
  readonly width: number;
  readonly height: number;
  readonly stops: readonly MapPoint[];
  /** One path per pair of neighbours: `cables[0]` joins the first two stops. */
  readonly cables: readonly string[];
}

/** Places `count` stops. */
export function layoutMap(count: number, shape: MapShape): MapLayout {
  const { columns, cellWidth, cellHeight, stopTop } = shape;
  const stops = Array.from({ length: count }, (_, at) => {
    const row = Math.floor(at / columns);
    const along = at % columns;
    // Every other row runs back, so neighbours on the cable are neighbours on screen.
    const column = row % 2 === 0 ? along : columns - 1 - along;
    return {
      x: (column + 0.5) * cellWidth,
      y: row * cellHeight + stopTop + (at % 2 === 0 ? -SWAY : SWAY),
    };
  });

  const cables = stops.slice(1).map((to, at) => {
    const from = stops[at] ?? to;
    if (from.x === to.x) {
      const outward = from.x > (columns * cellWidth) / 2 ? 1 : -1;
      const x = from.x + outward * TURN * cellWidth * (4 / 3);
      return `M${from.x} ${from.y} C${x} ${from.y} ${x} ${to.y} ${to.x} ${to.y}`;
    }
    const middle = (from.x + to.x) / 2;
    return `M${from.x} ${from.y} C${middle} ${from.y} ${middle} ${to.y} ${to.x} ${to.y}`;
  });

  return {
    width: columns * cellWidth,
    height: Math.ceil(count / columns) * cellHeight,
    stops,
    cables,
  };
}
