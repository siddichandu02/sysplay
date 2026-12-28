/** Rolling series and nice chart ceilings. */
import { describe, expect, it } from 'vitest';
import { createSeries, niceCeiling } from './series';

describe('createSeries', () => {
  it('keeps the most recent samples, oldest first', () => {
    const series = createSeries(3);
    [1, 2, 3, 4, 5].forEach((value) => series.push(value));
    expect(series.values).toEqual([3, 4, 5]);
    expect(series.latest()).toBe(5);
    expect(series.max()).toBe(5);
  });

  it('is empty after clear', () => {
    const series = createSeries(4);
    series.push(7);
    series.clear();
    expect(series.values).toEqual([]);
    expect(series.latest()).toBeUndefined();
    expect(series.max()).toBe(0);
  });

  it('rejects a window too small to draw a line', () => {
    expect(() => createSeries(1)).toThrow(RangeError);
    expect(() => createSeries(2.5)).toThrow(RangeError);
  });
});

describe('niceCeiling', () => {
  it.each([
    [0, 1],
    [-4, 1],
    [1, 1],
    [1.2, 2],
    [2.2, 2.5],
    [3, 5],
    [7, 10],
    [37.3, 50],
    [180, 200],
    [0.3, 0.5],
  ])('rounds %s up to %s', (value, expected) => {
    expect(niceCeiling(value)).toBeCloseTo(expected);
  });
});
