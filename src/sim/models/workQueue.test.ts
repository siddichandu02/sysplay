/**
 * Queues lesson model: pace, ordering, memory limits, dropping vs blocking
 * producers, and Little's law for the wait.
 */
import { describe, expect, it } from 'vitest';
import { replay } from '../engine';
import {
  createWorkQueue,
  DEFAULT_QUEUE_CONFIG,
  expectedWaitMs,
  longestWaitMs,
  QUEUE_HISTORY_MS,
  QUEUE_TICK_MS,
  queueModel,
  type QueueSnapshot,
  type WorkQueue,
} from './workQueue';

/** Runs for `ms`, handing every tick's snapshot to `look`. */
function watch(queue: WorkQueue, ms: number, look: (snapshot: QueueSnapshot) => void) {
  for (let t = 0; t < ms; t += QUEUE_TICK_MS) {
    queue.tick();
    look(queue.snapshot());
  }
}

describe('work queue', () => {
  it('replays exactly from its seed and inputs', () => {
    const queue = createWorkQueue();
    queue.sim.runFor(1500);
    queue.sendRush();
    queue.sim.runFor(400);
    queue.setPolicy('block');
    queue.setCapacity(5);
    queue.sim.runFor(2000);
    queue.setSlow(true);
    queue.setTraffic(12);
    queue.setConsumers(5);
    queue.setPolicy('drop');
    queue.sim.runFor(3000);
    const copy = replay(
      queueModel(DEFAULT_QUEUE_CONFIG),
      queue.sim.seed,
      queue.sim.inputs(),
      queue.sim.tick,
    );
    expect(copy.snapshot()).toEqual(queue.snapshot());
  });

  it('sends at the pace it is set to', () => {
    const queue = createWorkQueue({ traffic: 16, memoryLimit: Infinity });
    queue.sim.runFor(60_000);
    const { done, waiting } = queue.snapshot();
    expect((done + waiting) / 60).toBeGreaterThan(14.5);
    expect((done + waiting) / 60).toBeLessThan(17.5);
  });

  it('keeps up and loses nothing while consumers are faster', () => {
    const queue = createWorkQueue();
    let peak = 0;
    watch(queue, 40_000, (snapshot) => (peak = Math.max(peak, snapshot.waiting)));
    expect(queue.snapshot().done).toBeGreaterThan(120);
    expect(queue.snapshot().lost).toBe(0);
    expect(peak).toBeLessThan(20);
  });

  it('serves in the order messages joined', () => {
    const queue = createWorkQueue({ traffic: 12 });
    let head = 0;
    watch(queue, 8000, (snapshot) => {
      const line = snapshot.messages
        .filter((message) => message.stage === 'waiting')
        .sort((a, b) => a.place - b.place)
        .map((message) => message.id);
      expect(line).toEqual([...line].sort((a, b) => a - b));
      if (line[0] !== undefined) {
        expect(line[0]).toBeGreaterThanOrEqual(head);
        head = line[0];
      }
    });
  });

  it('grows until the broker runs out of memory, then comes back', () => {
    const queue = createWorkQueue({ traffic: 16 });
    for (let t = 0; t < 30_000 && queue.snapshot().crashes === 0; t += QUEUE_TICK_MS) queue.tick();
    const down = queue.snapshot();
    expect(down.crashes).toBe(1);
    expect(down.waiting).toBe(0);
    expect(down.lost).toBeGreaterThanOrEqual(60);
    expect(down.restartInMs).toBeGreaterThan(0);
    queue.sim.runFor(5000);
    expect(queue.snapshot().restartInMs).toBe(0);
    expect(queue.snapshot().waiting).toBeGreaterThan(0);
  });

  it('never waits longer than the queue is deep, as Little said', () => {
    for (const policy of ['drop', 'block'] as const) {
      const queue = createWorkQueue({ policy, capacity: 12, traffic: 12 });
      let longest = 0;
      watch(queue, 30_000, (snapshot) => {
        expect(snapshot.waiting).toBeLessThanOrEqual(12);
        longest = Math.max(longest, longestWaitMs(snapshot.waits));
      });
      expect(longest).toBeLessThanOrEqual(expectedWaitMs(12, 6));
      expect(longest).toBeGreaterThan(1500);
    }
  });

  it('drops what does not fit, and only then', () => {
    const queue = createWorkQueue({ policy: 'drop', traffic: 12 });
    queue.sim.runFor(20_000);
    expect(queue.snapshot().lost).toBeGreaterThan(40);
    expect(queue.snapshot().crashes).toBe(0);
  });

  it('pauses the producer instead of losing anything when blocking', () => {
    const queue = createWorkQueue({ policy: 'block', traffic: 12 });
    queue.sendRush();
    queue.sim.runFor(10_000);
    // One window is a noisy sample, so average the share over a long run.
    const windows = 12;
    let paused = 0;
    for (let window = 0; window < windows; window += 1) {
      queue.sim.runFor(QUEUE_HISTORY_MS);
      paused += queue.snapshot().pausedShare / windows;
    }
    const snapshot = queue.snapshot();
    expect(snapshot.lost).toBe(0);
    expect(paused).toBeGreaterThan(0.3);
    expect(paused).toBeLessThan(0.55);
    expect(snapshot.lastRush).toMatchObject({ sent: 30, done: 30, lost: 0 });
  });

  it('starves the consumers when a blocking queue is too small', () => {
    const finished = (capacity: number) => {
      const queue = createWorkQueue({ policy: 'block', capacity, traffic: 16, consumers: 6 });
      queue.sim.runFor(20_000);
      return queue.snapshot().done;
    };
    expect(finished(1)).toBeLessThan(finished(20) * 0.5);
  });

  it('takes back messages already on their way when the rules change', () => {
    const queue = createWorkQueue({ policy: 'keep', traffic: 16 });
    queue.sendRush();
    queue.sim.runFor(600);
    queue.setCapacity(2);
    queue.setPolicy('block');
    queue.sim.runFor(15_000);
    expect(queue.snapshot().lost).toBe(0);
    expect(queue.snapshot().lastRush.done).toBe(30);
  });

  it('lets a consumer finish its message when there are fewer of them', () => {
    const queue = createWorkQueue({ traffic: 16, consumers: 6 });
    queue.sim.runFor(5000);
    queue.setConsumers(1);
    queue.sim.runFor(1000);
    const busy = queue.snapshot().messages.filter((message) => message.stage === 'working');
    expect(busy.map((message) => message.consumer)).toEqual([0]);
    expect(queue.snapshot().lost).toBe(0);
  });
});

describe('queue maths', () => {
  it('turns a line and a rate into a wait', () => {
    expect(expectedWaitMs(12, 6)).toBe(2000);
    expect(expectedWaitMs(12, 0)).toBe(0);
  });

  it('finds the longest wait among messages that joined late enough', () => {
    const waits = [
      { joinedMs: 0, waitMs: 900 },
      { joinedMs: 500, waitMs: 300 },
    ];
    expect(longestWaitMs(waits)).toBe(900);
    expect(longestWaitMs(waits, 100)).toBe(300);
    expect(longestWaitMs([])).toBe(0);
  });
});
