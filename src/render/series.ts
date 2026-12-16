/**
 * Rolling series: the data behind a live chart. A scene samples a number
 * (throughput, p99 latency, queue length) every few sim ticks and pushes it
 * here; the series keeps the most recent `capacity` samples. It is plain data
 * with no drawing, so the chart's maths can be unit tested.
 */

/** A fixed-length window of recent samples, oldest first. */
export interface Series {
  readonly capacity: number;
  /** The samples, oldest first. At most `capacity` long. */
  readonly values: readonly number[];
  /** Adds a sample, dropping the oldest once full. */
  push(value: number): void;
  /** Largest sample in the window, or 0 when empty. */
  max(): number;
  /** Most recent sample, or undefined when empty. */
  latest(): number | undefined;
  clear(): void;
}

/** Creates an empty series that keeps `capacity` samples. */
export function createSeries(capacity: number): Series {
  if (!Number.isInteger(capacity) || capacity < 2) {
    throw new RangeError(`A series needs room for at least 2 samples, got ${capacity}`);
  }
  let values: number[] = [];
  return {
    capacity,
    get values() {
      return values;
    },
    push(value) {
      values.push(value);
      if (values.length > capacity) values = values.slice(values.length - capacity);
    },
    max: () => values.reduce((largest, value) => Math.max(largest, value), 0),
    latest: () => values[values.length - 1],
    clear() {
      values = [];
    },
  };
}

/**
 * Rounds a chart's top up to a friendly number (1, 2, 2.5 or 5 times a power
 * of ten), so the axis reads "40" instead of "37.3". Never returns 0.
 */
export function niceCeiling(value: number): number {
  if (!(value > 0)) return 1;
  const magnitude = 10 ** Math.floor(Math.log10(value));
  const steps = [1, 2, 2.5, 5, 10];
  const step = steps.find((candidate) => candidate * magnitude >= value) ?? 10;
  return step * magnitude;
}
