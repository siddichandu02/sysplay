/** Tests for the numbers behind the board's traffic. */
import { describe, expect, it } from 'vitest';
import { linkCurve } from '../geometry';
import { bouncePosition, flowShare } from './boardScene';

describe('flowShare', () => {
  it('is widest for a cable that carries everything and nothing for an idle one', () => {
    expect(flowShare(1000, 1000)).toBe(1);
    expect(flowShare(0, 1000)).toBe(0);
    expect(flowShare(100, 1000)).toBeGreaterThan(0.3);
    expect(flowShare(10, 0)).toBe(0);
  });
});

describe('bouncePosition', () => {
  const curve = linkCurve({ x: 0, y: 0 }, { x: 200, y: 0 });

  it('starts at the edge of the component and moves away from it', () => {
    const start = bouncePosition(curve, 60, 0);
    expect(start * 200).toBeLessThan(200 - 30);
    expect(bouncePosition(curve, 60, 1)).toBeLessThan(start);
  });

  it('stays on the cable between two components side by side', () => {
    const short = linkCurve({ x: 0, y: 0 }, { x: 40, y: 0 });
    expect(bouncePosition(short, 60, 1)).toBeGreaterThanOrEqual(0);
  });
});
