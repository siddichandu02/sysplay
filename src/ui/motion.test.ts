/**
 * The motion tokens: presets from calm to snappy, and crossfades instead of
 * springs under reduced motion.
 */
import { describe, expect, it } from 'vitest';
import { motionFor, reducedTransition, springs } from './motion';

describe('motion tokens', () => {
  it('orders presets from calm to snappy', () => {
    const stiffness = (['soft', 'gentle', 'snappy'] as const).map(
      (name) => (springs[name] as { stiffness: number }).stiffness,
    );
    expect(stiffness).toEqual([...stiffness].sort((a, b) => a - b));
  });

  it('uses springs normally and a crossfade under reduced motion', () => {
    expect(motionFor('gentle', false)).toBe(springs.gentle);
    expect(motionFor('gentle', null)).toBe(springs.gentle);
    expect(motionFor('gentle', true)).toBe(reducedTransition);
  });
});
