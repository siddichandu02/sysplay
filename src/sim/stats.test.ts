/**
 * Nearest-rank percentiles and the sliding latency window behind every p50/p99
 * readout.
 */
import { describe, expect, it } from 'vitest';
import { createLatencyWindow, percentile } from './stats';

describe('percentile', () => {
  const values = [40, 10, 30, 20, 50, 60, 70, 80, 90, 100];

  it('uses nearest rank, so the answer is a real sample', () => {
    expect(percentile(values, 50)).toBe(50);
    expect(percentile(values, 90)).toBe(90);
    expect(percentile(values, 99)).toBe(100);
    expect(percentile(values, 0)).toBe(10);
  });

  it('is 0 for no samples and does not reorder the input', () => {
    expect(percentile([], 99)).toBe(0);
    percentile(values, 50);
    expect(values[0]).toBe(40);
  });
});

describe('latency window', () => {
  it('forgets samples older than the window', () => {
    const window = createLatencyWindow(1000);
    window.add(100, 500);
    window.add(900, 20);
    window.add(1500, 30);
    expect(window.count(1500)).toBe(2);
    expect(window.percentile(1500, 99)).toBe(30);
    expect(window.count(2600)).toBe(0);
    expect(window.percentile(2600, 99)).toBe(0);
  });

  it('clears', () => {
    const window = createLatencyWindow(1000);
    window.add(0, 10);
    window.clear();
    expect(window.count(0)).toBe(0);
  });

  it('rejects an empty window', () => {
    expect(() => createLatencyWindow(0)).toThrow(RangeError);
  });
});
