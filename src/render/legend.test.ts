/**
 * Legend rows laid out from measured text: centred when short, evenly spread
 * when long, never off the left edge.
 */
import { describe, expect, it } from 'vitest';
import { LEGEND_MAX_GAP, layoutLegendRow } from './legend';

describe('layoutLegendRow', () => {
  it('centers a short row with the widest gap', () => {
    const [first = 0, second = 0] = layoutLegendRow([40, 40], 0, 400);
    expect(second - first).toBe(40 + LEGEND_MAX_GAP);
    const rowWidth = 80 + LEGEND_MAX_GAP;
    expect(first).toBeCloseTo((400 - rowWidth) / 2);
  });

  it('shares the space out evenly when the row is long', () => {
    const starts = layoutLegendRow([100, 100, 100], 0, 320);
    expect(starts).toEqual([0, 110, 220]);
  });

  it('starts at the left margin when even small gaps do not fit', () => {
    const [first, second = 0] = layoutLegendRow([200, 200], 10, 300);
    expect(first).toBe(10);
    expect(second).toBeGreaterThan(210);
  });

  it('places a single item in the middle', () => {
    expect(layoutLegendRow([100], 0, 300)).toEqual([100]);
  });

  it('returns nothing for an empty row', () => {
    expect(layoutLegendRow([], 0, 300)).toEqual([]);
  });
});
