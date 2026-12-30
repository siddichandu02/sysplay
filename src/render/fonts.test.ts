/**
 * canvasFont: builds the same font strings the scenes used to spell out, in
 * the shape readableFont knows how to grow.
 */
import { describe, expect, it } from 'vitest';
import { BODY_FAMILY, canvasFont, DISPLAY_FAMILY } from './fonts';
import { notePixelRatio, readableFont } from './text';

describe('canvasFont', () => {
  it('uses the body face unless told otherwise', () => {
    expect(canvasFont(500, 9.5)).toBe('500 9.5px "Figtree Variable", system-ui, sans-serif');
    expect(canvasFont(600, 13, DISPLAY_FAMILY)).toBe(
      '600 13px "Bricolage Grotesque Variable", system-ui, sans-serif',
    );
  });

  it('gives fonts readableFont can grow', () => {
    const ctx = { getTransform: () => ({ a: 1 }) } as unknown as CanvasRenderingContext2D;
    notePixelRatio(ctx, 2);
    expect(readableFont(ctx, canvasFont(500, 9.5))).toBe(`500 16px ${BODY_FAMILY}`);
  });
});
