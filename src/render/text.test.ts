/**
 * readableFont: grows canvas fonts that would draw below the minimum on
 * screen, and hands back the same string every frame.
 */
import { describe, expect, it } from 'vitest';
import { MIN_TEXT_CSS_PX, notePixelRatio, readableFont } from './text';

const SMALL = '500 9.5px "Figtree Variable", system-ui, sans-serif';

/** A context stand-in whose transform scales by `a`, as the scenes leave it. */
function fakeContext(a: number) {
  return { getTransform: () => ({ a }) } as unknown as CanvasRenderingContext2D;
}

describe('readableFont', () => {
  it('leaves fonts alone on a context with no recorded pixel ratio', () => {
    expect(readableFont(fakeContext(0.5), SMALL)).toBe(SMALL);
  });

  it('keeps a font that is already large enough on screen', () => {
    const ctx = fakeContext(2);
    notePixelRatio(ctx, 2);
    expect(readableFont(ctx, SMALL)).toBe(SMALL);
  });

  it('grows a font shrunk below the minimum, ignoring the pixel ratio', () => {
    const ctx = fakeContext(2 * 0.775);
    notePixelRatio(ctx, 2);
    const grown = readableFont(ctx, SMALL);
    const size = Number(/([\d.]+)px/.exec(grown)?.[1]);
    expect(size * 0.775).toBeGreaterThanOrEqual(MIN_TEXT_CSS_PX);
    expect(size).toBeLessThan(11);
    expect(grown).toBe(`500 ${size}px "Figtree Variable", system-ui, sans-serif`);
  });

  it('hands back the same string on every frame', () => {
    const ctx = fakeContext(0.7);
    notePixelRatio(ctx, 1);
    expect(readableFont(ctx, SMALL)).toBe(readableFont(ctx, SMALL));
  });

  it('accepts a custom minimum', () => {
    const ctx = fakeContext(1);
    notePixelRatio(ctx, 1);
    expect(readableFont(ctx, SMALL, 12)).toContain('12px');
  });
});
