/**
 * plural() keeps the noun as is for exactly one and adds an s for everything
 * else.
 */
import { describe, expect, it } from 'vitest';
import { plural } from './words';

describe('plural', () => {
  it('keeps the noun as is for exactly one', () => {
    expect(plural(1, 'read')).toBe('1 read');
  });

  it('adds an s for zero, many and fractions', () => {
    expect(plural(0, 'table')).toBe('0 tables');
    expect(plural(3, 'table')).toBe('3 tables');
    expect(plural(1.5, 'second')).toBe('1.5 seconds');
  });
});
