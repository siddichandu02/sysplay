/**
 * The progress map layout snakes from row to row so the cable never crosses
 * itself, and keeps every stop inside the box on wide and narrow screens.
 */
import { describe, expect, it } from 'vitest';
import { layoutMap, NARROW_MAP, WIDE_MAP } from './mapLayout';

describe('layoutMap', () => {
  it('turns around at the end of a row, so the cable never crosses the map', () => {
    const { stops } = layoutMap(9, WIDE_MAP);
    expect(stops[7]?.x).toBe(stops[6]?.x);
    expect(stops[8]?.x).toBeLessThan(stops[7]?.x ?? 0);
  });

  it.each([WIDE_MAP, NARROW_MAP])('keeps every stop inside the box', (shape) => {
    const { stops, cables, width, height } = layoutMap(21, shape);
    expect(cables).toHaveLength(20);
    for (const { x, y } of stops) {
      expect(x).toBeGreaterThan(0);
      expect(x).toBeLessThan(width);
      expect(y).toBeGreaterThan(0);
      expect(y).toBeLessThan(height);
    }
  });
});
