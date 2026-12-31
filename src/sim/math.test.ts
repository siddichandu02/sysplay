/**
 * clamp and clampWhole: the bound checks every model uses for learner settings.
 */
import { describe, expect, it } from 'vitest';
import { clamp, clampWhole } from './math';

describe('clamp', () => {
  it('keeps values inside the range as they are', () => {
    expect(clamp(5, 1, 10)).toBe(5);
    expect(clamp(1, 1, 10)).toBe(1);
  });

  it('pulls values outside the range back to its nearest end', () => {
    expect(clamp(-3, 1, 10)).toBe(1);
    expect(clamp(42, 1, 10)).toBe(10);
  });
});

describe('clampWhole', () => {
  it('rounds to a whole number inside the range', () => {
    expect(clampWhole(3.4, 1, 10)).toBe(3);
    expect(clampWhole(3.6, 1, 10)).toBe(4);
  });

  it('pulls values outside the range back to its nearest end', () => {
    expect(clampWhole(-0.4, 1, 10)).toBe(1);
    expect(clampWhole(12.7, 1, 10)).toBe(10);
  });
});
