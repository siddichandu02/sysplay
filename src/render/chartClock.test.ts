/** Chart clock: how often a chart takes a sample, and the scroll in between. */
import { describe, expect, it } from 'vitest';
import { CHART_SAMPLE_TICKS, chartScroll, isChartSampleTick } from './chartClock';

describe('chart clock', () => {
  it('samples every few ticks', () => {
    const ticks = Array.from({ length: 20 }, (_, tick) => tick * 50);
    const sampled = ticks.filter((timeMs) => isChartSampleTick(timeMs, 50));
    expect(sampled).toEqual([0, 250, 500, 750]);
  });

  it('scrolls from 0 to 1 between samples, blending with alpha', () => {
    expect(chartScroll(0, 50, 0)).toBe(0);
    expect(chartScroll(100, 50, 0.5)).toBeCloseTo(2.5 / CHART_SAMPLE_TICKS);
    expect(chartScroll(200, 50, 1)).toBe(1);
  });
});
