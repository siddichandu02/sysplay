/**
 * The event queue behaves like a stable sort by time: due events only,
 * cancelled ones skipped, ties kept in scheduling order.
 */
import { describe, expect, it } from 'vitest';
import { createRng } from './random';
import { createEventQueue, type EventQueue } from './eventQueue';

/** Pops everything due by `nowMs`, returning the payloads in order. */
function drain<E>(queue: EventQueue<E>, nowMs = Number.POSITIVE_INFINITY): E[] {
  const out: E[] = [];
  for (let next = queue.popDue(nowMs); next; next = queue.popDue(nowMs)) out.push(next.event);
  return out;
}

describe('createEventQueue', () => {
  it('pops events in time order', () => {
    const queue = createEventQueue<string>();
    queue.push(30, 'c');
    queue.push(10, 'a');
    queue.push(20, 'b');
    expect(drain(queue)).toEqual(['a', 'b', 'c']);
  });

  it('keeps scheduling order for events at the same time', () => {
    const queue = createEventQueue<number>();
    for (let i = 0; i < 20; i += 1) queue.push(5, i);
    expect(drain(queue)).toEqual(Array.from({ length: 20 }, (_, i) => i));
  });

  it('only hands out events that are due', () => {
    const queue = createEventQueue<string>();
    queue.push(100, 'later');
    queue.push(50, 'soon');
    expect(drain(queue, 60)).toEqual(['soon']);
    expect(queue.peekTime()).toBe(100);
    expect(queue.size).toBe(1);
  });

  it('skips cancelled events and does not count them', () => {
    const queue = createEventQueue<string>();
    const first = queue.push(10, 'first');
    queue.push(20, 'second');
    queue.cancel(first);
    expect(queue.size).toBe(1);
    expect(queue.peekTime()).toBe(20);
    expect(drain(queue)).toEqual(['second']);
  });

  it('ignores cancelling an event that already fired', () => {
    const queue = createEventQueue<string>();
    const id = queue.push(10, 'x');
    drain(queue);
    queue.cancel(id);
    expect(queue.size).toBe(0);
  });

  it('sorts a large random batch like a stable sort would', () => {
    const rng = createRng(5);
    const queue = createEventQueue<number>();
    const times = Array.from({ length: 500 }, () => Math.floor(rng.next() * 50));
    times.forEach((time, index) => queue.push(time, index));
    const expected = times
      .map((time, index) => ({ time, index }))
      .sort((a, b) => a.time - b.time || a.index - b.index)
      .map((entry) => entry.index);
    expect(drain(queue)).toEqual(expected);
  });

  it('rejects times that are not finite', () => {
    const queue = createEventQueue<string>();
    expect(() => queue.push(Number.NaN, 'x')).toThrow(RangeError);
    expect(() => queue.push(Number.POSITIVE_INFINITY, 'x')).toThrow(RangeError);
  });

  it('clears everything', () => {
    const queue = createEventQueue<string>();
    queue.push(1, 'a');
    queue.push(2, 'b');
    queue.clear();
    expect(queue.size).toBe(0);
    expect(queue.peekTime()).toBeUndefined();
  });
});
