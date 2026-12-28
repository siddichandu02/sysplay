/**
 * Board geometry: cells found again from their own middles, the grid turned on
 * narrow screens, arrow keys true to the screen, and cables that bow round parts.
 */
import { describe, expect, it } from 'vitest';
import { addPart, EMPTY_DESIGN, GRID_COLS, GRID_ROWS, type Design } from '../sim/design';
import {
  cableBow,
  cableCurve,
  cellPoint,
  curveMiddle,
  layoutBoard,
  magnetPoint,
  onBoard,
  pointCell,
  screenStep,
} from './boardGeometry';

const WIDE = layoutBoard(800);
const NARROW = layoutBoard(320);

describe('board layout', () => {
  it('turns the board on narrow screens', () => {
    expect(WIDE.portrait).toBe(false);
    expect(NARROW.portrait).toBe(true);
    expect(NARROW.height).toBeGreaterThan(NARROW.width);
  });

  it('finds every cell again from its own middle', () => {
    for (const layout of [WIDE, NARROW]) {
      for (let col = 0; col < GRID_COLS; col++) {
        for (let row = 0; row < GRID_ROWS; row++) {
          const point = cellPoint(layout, { col, row });
          expect(onBoard(layout, point)).toBe(true);
          expect(pointCell(layout, point)).toEqual({ col, row });
        }
      }
    }
  });

  it('counts points off the board as the nearest edge', () => {
    expect(pointCell(WIDE, { x: -50, y: 9000 })).toEqual({ col: 0, row: GRID_ROWS - 1 });
  });

  it('keeps arrow keys true to the screen', () => {
    expect(screenStep(WIDE, 1, 0)).toEqual({ col: 1, row: 0 });
    expect(screenStep(NARROW, 1, 0)).toEqual({ col: 0, row: 1 });
  });
});

describe('magnetPoint', () => {
  const spot = { x: 100, y: 100 };

  it('leans toward the cell when close and follows the pointer when far', () => {
    expect(magnetPoint(WIDE, { x: 110, y: 100 }, spot).x).toBeLessThan(110);
    expect(magnetPoint(WIDE, { x: 300, y: 100 }, spot)).toEqual({ x: 300, y: 100 });
  });
});

describe('cables', () => {
  it('starts and ends at the components, whatever pushes it', () => {
    const from = { x: 10, y: 20 };
    const to = { x: 210, y: 90 };
    for (const portrait of [false, true]) {
      const curve = cableCurve(from, to, portrait, { bow: 40, sway: { x: 9, y: -5 } });
      expect(curve[0]).toEqual(from);
      expect(curve[3]).toEqual(to);
    }
  });

  it('leaves along the way requests travel', () => {
    const from = { x: 0, y: 0 };
    const to = { x: 100, y: 100 };
    expect(cableCurve(from, to, false)[1]).toEqual({ x: 50, y: 0 });
    expect(cableCurve(from, to, true)[1]).toEqual({ x: 0, y: 50 });
  });

  it('knows which way it runs in the middle', () => {
    const middle = curveMiddle(cableCurve({ x: 100, y: 0 }, { x: 0, y: 0 }, false));
    expect(middle.x).toBeCloseTo(50);
    expect(Math.abs(middle.angle)).toBeCloseTo(180);
  });
});

describe('cableBow', () => {
  const place = (cells: readonly (readonly [number, number])[]): Design =>
    cells.reduce<Design>(
      (design, [col, row]) => addPart(design, 'server', { col, row })?.design ?? design,
      EMPTY_DESIGN,
    );
  const link = { from: 'server-1', to: 'server-2' };

  it('stays straight when nothing is in the way', () => {
    expect(
      cableBow(
        place([
          [0, 2],
          [4, 2],
          [2, 4],
        ]),
        link,
      ),
    ).toBe(0);
  });

  it('bends around a component in the same row or column', () => {
    const row: [number, number][] = [
      [0, 2],
      [4, 2],
      [2, 2],
    ];
    const column: [number, number][] = [
      [3, 0],
      [3, 4],
      [3, 2],
    ];
    expect(cableBow(place(row), link)).not.toBe(0);
    expect(cableBow(place(column), link)).not.toBe(0);
  });

  it('does not leave the board to get around something', () => {
    const top: [number, number][] = [
      [0, 0],
      [4, 0],
      [2, 0],
    ];
    expect(cableBow(place(top), link)).toBeGreaterThan(0);
  });
});
