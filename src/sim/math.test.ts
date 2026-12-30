/**
 * clamp: the one bound check every model uses for learner settings.
 */
import { describe, expect, it } from 'vitest';
import { clamp } from './math';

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
