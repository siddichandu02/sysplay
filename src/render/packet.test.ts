/**
 * Packets between ticks: blended while they stay in one stage, shown where
 * they are when they change stage or are new.
 */
import { describe, expect, it } from 'vitest';
import { blendProgress, packetsById } from './packet';

describe('blendProgress', () => {
  const at = (stage: string, progress: number) => ({ id: 1, stage, progress });

  it('blends between ticks while a packet stays in one stage', () => {
    expect(blendProgress(at('egress', 0.2), at('egress', 0.6), 0.5)).toBeCloseTo(0.4);
  });

  it('shows a packet that just changed stage at its new position', () => {
    expect(blendProgress(at('ingress', 0.9), at('egress', 0.1), 0.5)).toBe(0.1);
  });

  it('shows a brand new packet where it is', () => {
    expect(blendProgress(undefined, at('ingress', 0.05), 0.8)).toBe(0.05);
  });
});

describe('packetsById', () => {
  it('indexes packets by id', () => {
    const packets = [
      { id: 4, stage: 'ingress', progress: 0 },
      { id: 9, stage: 'egress', progress: 0.5 },
    ];
    expect(packetsById(packets).get(9)).toBe(packets[1]);
  });
});
