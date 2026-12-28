/** Gauge: the needle angle for a value, clamped to the dial. */
import { describe, expect, it } from 'vitest';
import { gaugeAngle } from './gauge';

describe('gaugeAngle', () => {
  it('sweeps 240 degrees, symmetric around the top', () => {
    const start = gaugeAngle(0);
    const end = gaugeAngle(1);
    expect(end - start).toBeCloseTo((Math.PI * 4) / 3);
    // Halfway points straight up (-90 degrees, or 270).
    expect(Math.sin(gaugeAngle(0.5))).toBeCloseTo(-1);
  });

  it('clamps values outside 0 to 1', () => {
    expect(gaugeAngle(-1)).toBe(gaugeAngle(0));
    expect(gaugeAngle(3)).toBe(gaugeAngle(1));
  });
});
