/**
 * Live chart maths: where each sample sits as the chart scrolls, with no jump
 * when a new sample arrives.
 */
import { describe, expect, it } from 'vitest';
import { samplePoint, segmentAtX } from './chart';

const rect = { x: 0, y: 0, width: 100, height: 50 };

describe('samplePoint', () => {
  it('puts the newest sample one slot past the edge, sliding in as scroll grows', () => {
    // capacity 11: one slot is 10 units wide.
    expect(samplePoint(rect, 11, 5, 4, 0, 10, 0).x).toBeCloseTo(110);
    expect(samplePoint(rect, 11, 5, 4, 0, 10, 1).x).toBeCloseTo(100);
  });

  it('is continuous across a new sample arriving', () => {
    // Just before a push the newest sample is at the edge...
    const before = samplePoint(rect, 11, 5, 4, 3, 10, 1);
    // ...and just after, the same sample (now second newest, scroll 0) is too.
    const after = samplePoint(rect, 11, 6, 4, 3, 10, 0);
    expect(after).toEqual(before);
  });

  it('maps values onto the height with 0 at the base', () => {
    expect(samplePoint(rect, 11, 1, 0, 0, 10, 0).y).toBe(50);
    expect(samplePoint(rect, 11, 1, 0, 10, 10, 0).y).toBe(0);
    expect(samplePoint(rect, 11, 1, 0, -5, 10, 0).y).toBe(50);
  });
});

describe('segmentAtX', () => {
  const from = { x: 0, y: 40 };
  const to = { x: 10, y: 0 };

  it('meets both ends', () => {
    expect(segmentAtX(from, to, 0).y).toBeCloseTo(40);
    expect(segmentAtX(from, to, 10).y).toBeCloseTo(0, 3);
  });

  it('is halfway at the midpoint and never overshoots', () => {
    expect(segmentAtX(from, to, 5).y).toBeCloseTo(20, 2);
    for (let x = 0; x <= 10; x += 0.5) {
      const { y } = segmentAtX(from, to, x);
      expect(y).toBeLessThanOrEqual(40.0001);
      expect(y).toBeGreaterThanOrEqual(-0.0001);
    }
  });
});
