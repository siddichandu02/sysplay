/**
 * Rate sampler: per-second rates from running totals, its scroll between
 * samples, and a clean start after a reset.
 */
import { describe, expect, it } from 'vitest';
import { createRateSampler } from './rateSampler';
import { createSeries } from './series';

describe('createRateSampler', () => {
  it('pushes a per-second rate every few ticks', () => {
    const series = createSeries(10);
    // 4 ticks of 50 ms: a 0.2 s window.
    const sampler = createRateSampler({ series, tickMs: 50, everyTicks: 4 });
    sampler.reset(0);
    [1, 1, 2, 3].forEach((total) => sampler.tick(total));
    expect(series.values).toEqual([15]);
    [3, 3, 3, 3].forEach((total) => sampler.tick(total));
    expect(series.values).toEqual([15, 0]);
  });

  it('reports scroll toward the next sample, including the frame alpha', () => {
    const sampler = createRateSampler({ series: createSeries(4), tickMs: 50, everyTicks: 4 });
    expect(sampler.scroll(0)).toBe(0);
    sampler.tick(0);
    sampler.tick(0);
    expect(sampler.scroll(0.5)).toBeCloseTo(2.5 / 4);
  });

  it('starts counting from the first total it sees', () => {
    const series = createSeries(4);
    const sampler = createRateSampler({ series, tickMs: 500, everyTicks: 2 });
    sampler.tick(100);
    sampler.tick(101);
    expect(series.values).toEqual([1]);
  });

  it('measures over a longer trailing window when asked', () => {
    const series = createSeries(10);
    const sampler = createRateSampler({ series, tickMs: 250, everyTicks: 2, windowTicks: 4 });
    sampler.reset(0);
    // One request per tick, then a burst of 4 in one tick.
    [1, 2].forEach((total) => sampler.tick(total));
    expect(series.values).toEqual([4]);
    [3, 8].forEach((total) => sampler.tick(total));
    // Over the last 4 ticks (1 s): 8 requests.
    expect(series.values).toEqual([4, 8]);
    [8, 8].forEach((total) => sampler.tick(total));
    // Window now spans totals 2 to 8.
    expect(series.values).toEqual([4, 8, 6]);
  });

  it('clears the series on reset', () => {
    const series = createSeries(4);
    const sampler = createRateSampler({ series, tickMs: 500, everyTicks: 1 });
    sampler.tick(2);
    sampler.reset();
    expect(series.values).toEqual([]);
    expect(sampler.scroll(0)).toBe(0);
  });
});
