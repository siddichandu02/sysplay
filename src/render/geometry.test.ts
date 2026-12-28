/**
 * Shared geometry: curved links, the easings packets travel with, and
 * frame-rate independent smoothing.
 */
import { describe, expect, it } from 'vitest';
import {
  bezierPoint,
  clamp01,
  easeToward,
  fitScene,
  lerp,
  linkCurve,
  settleEase,
  travelEase,
} from './geometry';

describe('linkCurve and bezierPoint', () => {
  const curve = linkCurve({ x: 0, y: 0 }, { x: 100, y: 40 });

  it('starts and ends on the two nodes', () => {
    expect(bezierPoint(curve, 0)).toEqual({ x: 0, y: 0 });
    expect(bezierPoint(curve, 1)).toEqual({ x: 100, y: 40 });
  });

  it('passes through the midpoint halfway, as a symmetric S-bend', () => {
    const middle = bezierPoint(curve, 0.5);
    expect(middle.x).toBeCloseTo(50);
    expect(middle.y).toBeCloseTo(20);
  });
});

describe('easings', () => {
  it('travelEase is clamped, symmetric and slow at both ends', () => {
    expect(travelEase(-1)).toBe(0);
    expect(travelEase(2)).toBe(1);
    expect(travelEase(0.5)).toBeCloseTo(0.5);
    expect(travelEase(0.1)).toBeLessThan(0.1);
    expect(travelEase(0.9)).toBeGreaterThan(0.9);
  });

  it('settleEase moves fast first and lands softly', () => {
    expect(settleEase(0)).toBe(0);
    expect(settleEase(1)).toBe(1);
    expect(settleEase(0.25)).toBeGreaterThan(0.5);
  });

  it('clamp01 and lerp behave', () => {
    expect(clamp01(-3)).toBe(0);
    expect(clamp01(0.4)).toBe(0.4);
    expect(clamp01(7)).toBe(1);
    expect(lerp(10, 20, 0.25)).toBe(12.5);
  });
});

describe('easeToward', () => {
  it('lands in the same place at 60 Hz and at 120 Hz', () => {
    let at60 = 0;
    let at120 = 0;
    for (let frame = 0; frame < 60; frame += 1) at60 = easeToward(at60, 1, 1000 / 60, 300);
    for (let frame = 0; frame < 120; frame += 1) at120 = easeToward(at120, 1, 1000 / 120, 300);
    expect(at60).toBeCloseTo(at120, 10);
  });

  it('closes about 63% of the gap after one time constant', () => {
    expect(easeToward(0, 1, 300, 300)).toBeCloseTo(1 - Math.exp(-1));
  });

  it('does not move on a zero-length frame', () => {
    expect(easeToward(0.3, 1, 0, 300)).toBe(0.3);
  });
});

describe('fitScene', () => {
  it('scales to the tighter side and centers the other', () => {
    expect(fitScene(720, 1000, 360, 260)).toEqual({ scale: 2, offsetX: 0, offsetY: 240 });
    expect(fitScene(1000, 260, 360, 260)).toEqual({ scale: 1, offsetX: 320, offsetY: 0 });
  });
});
