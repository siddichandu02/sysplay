/**
 * Event queue for the simulation engine: a binary min-heap of events keyed by
 * simulated time. Events due at the same moment come out in the order they
 * were scheduled, which keeps runs deterministic (a plain heap would not
 * promise that). Cancelling is lazy: a cancelled event stays in the heap and
 * is skipped when it reaches the top, so cancel is O(1).
 */

/** Handle returned by {@link EventQueue.push}, used to cancel an event. */
export type EventId = number;

/** An event waiting in the queue. */
export interface QueuedEvent<E> {
  readonly id: EventId;
  /** Simulated time the event fires at, in ms. */
  readonly atMs: number;
  readonly event: E;
}

/** A time-ordered queue of events. */
export interface EventQueue<E> {
  /** Adds an event that fires at `atMs`. */
  push(atMs: number, event: E): EventId;
  /** Removes the earliest event if it is due at or before `nowMs`. */
  popDue(nowMs: number): QueuedEvent<E> | undefined;
  /** Time of the earliest pending event, or `undefined` when empty. */
  peekTime(): number | undefined;
  /** Cancels an event; does nothing if it already fired or was cancelled. */
  cancel(id: EventId): void;
  /** Number of events still pending (cancelled ones not counted). */
  readonly size: number;
  /**
   * Drops every pending event and restarts ids from 1, so a cleared queue
   * behaves exactly like a new one (a reset sim must replay identically).
   */
  clear(): void;
}

/** True if `a` should fire before `b`: earlier time first, then first scheduled. */
function before<E>(a: QueuedEvent<E>, b: QueuedEvent<E>): boolean {
  return a.atMs < b.atMs || (a.atMs === b.atMs && a.id < b.id);
}

/** Creates an empty event queue. */
export function createEventQueue<E>(): EventQueue<E> {
  const heap: QueuedEvent<E>[] = [];
  /** Ids still waiting to fire; cancelling removes an id from here only. */
  const pending = new Set<EventId>();
  let nextId = 1;

  // Callers only pass indexes inside the heap, so the cast is safe.
  const at = (index: number) => heap[index] as QueuedEvent<E>;

  function swap(i: number, j: number): void {
    const a = at(i);
    heap[i] = at(j);
    heap[j] = a;
  }

  function siftUp(index: number): void {
    let child = index;
    while (child > 0) {
      const parent = (child - 1) >> 1;
      if (!before(at(child), at(parent))) return;
      swap(child, parent);
      child = parent;
    }
  }

  function siftDown(index: number): void {
    let parent = index;
    for (;;) {
      const left = parent * 2 + 1;
      const right = left + 1;
      let smallest = parent;
      if (left < heap.length && before(at(left), at(smallest))) smallest = left;
      if (right < heap.length && before(at(right), at(smallest))) smallest = right;
      if (smallest === parent) return;
      swap(parent, smallest);
      parent = smallest;
    }
  }

  function removeTop(): QueuedEvent<E> | undefined {
    const top = heap[0];
    const last = heap.pop();
    if (top && last && heap.length > 0) {
      heap[0] = last;
      siftDown(0);
    }
    return top;
  }

  /** Throws away cancelled events sitting at the top of the heap. */
  function skipCancelled(): void {
    while (heap.length > 0 && !pending.has(at(0).id)) removeTop();
  }

  return {
    push(atMs, event) {
      if (!Number.isFinite(atMs)) throw new RangeError(`Event time must be finite, got ${atMs}`);
      const id = nextId;
      nextId += 1;
      heap.push({ id, atMs, event });
      pending.add(id);
      siftUp(heap.length - 1);
      return id;
    },

    popDue(nowMs) {
      skipCancelled();
      const top = heap[0];
      if (!top || top.atMs > nowMs) return undefined;
      pending.delete(top.id);
      return removeTop();
    },

    peekTime() {
      skipCancelled();
      return heap[0]?.atMs;
    },

    cancel(id) {
      pending.delete(id);
    },

    get size() {
      return pending.size;
    },

    clear() {
      heap.length = 0;
      pending.clear();
      nextId = 1;
    },
  };
}
