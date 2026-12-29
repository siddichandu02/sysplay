/**
 * Kafka basics lesson model: partitions and offsets, ordering by key, how a
 * consumer team shares partitions, and replays from bookmarks.
 */
import { describe, expect, it } from 'vitest';
import { replay } from '../engine';
import {
  assign,
  createKafkaTopic,
  createKafkaTopicModel,
  HISTORY_ORDERS,
  MAX_CONSUMERS,
  MAX_PARTITIONS,
  ORDER_STEPS,
  partitionOf,
  PARTITION_VIEW,
  REWIND,
  START_PARTITIONS,
  type TopicSnapshot,
} from './kafkaTopic';

const HISTORY = HISTORY_ORDERS * ORDER_STEPS.length;
const bookmarks = ({ partitions }: TopicSnapshot) => partitions.map(({ shipping }) => shipping);

describe('partitions', () => {
  it('hand out offsets one by one and keep what was read', () => {
    const topic = createKafkaTopic();
    topic.sim.runFor(20_000);
    const { partitions, total, waiting } = topic.snapshot();
    expect(total).toBeGreaterThan(HISTORY + 40);
    expect(waiting).toBeLessThan(total - HISTORY);
    for (const { length, messages } of partitions) {
      expect(messages.length).toBe(Math.min(length, PARTITION_VIEW));
      expect(messages.map(({ offset }) => offset)).toEqual(
        messages.map((_, at) => length - messages.length + at),
      );
    }
  });

  it('get the traffic that is asked for', () => {
    const topic = createKafkaTopic({ messagesPerSecond: 12 });
    topic.sim.runFor(120_000);
    expect((topic.snapshot().total - HISTORY) / 120).toBeGreaterThan(10.8);
    expect((topic.snapshot().total - HISTORY) / 120).toBeLessThan(13.2);
  });

  it('hold all of an order when the key decides', () => {
    const topic = createKafkaTopic({ routing: 'key' });
    for (let i = 0; i < 200; i += 1) {
      topic.sim.runFor(100);
      for (const { id, messages } of topic.snapshot().partitions) {
        for (const { order } of messages) expect(partitionOf(order, START_PARTITIONS)).toBe(id);
      }
    }
  });

  it('start empty when added, up to a limit', () => {
    const topic = createKafkaTopic();
    topic.addPartition();
    expect(topic.snapshot().partitions.at(-1)).toMatchObject({ length: 0, shipping: 0 });
    for (let i = 0; i < MAX_PARTITIONS; i += 1) topic.addPartition();
    expect(topic.snapshot().partitions).toHaveLength(MAX_PARTITIONS);
  });
});

describe('order of handling', () => {
  const mixUps = (topic: ReturnType<typeof createKafkaTopic>) => {
    let count = 0;
    let last = topic.snapshot().lastMixUp;
    for (let i = 0; i < 1200; i += 1) {
      topic.tick();
      const { lastMixUp } = topic.snapshot();
      if (JSON.stringify(lastMixUp) !== JSON.stringify(last)) count += 1;
      last = lastMixUp;
    }
    return count;
  };

  it('is never mixed up with a key, however far behind the team is', () => {
    for (const consumers of [1, 2, 3]) {
      for (const messagesPerSecond of [4, 12]) {
        expect(mixUps(createKafkaTopic({ routing: 'key', consumers, messagesPerSecond }))).toBe(0);
      }
    }
  });

  it('breaks without one', () => {
    for (const consumers of [1, 2, 3]) {
      expect(mixUps(createKafkaTopic({ consumers }))).toBeGreaterThan(3);
    }
  });

  it('names the message that should have come first', () => {
    const topic = createKafkaTopic();
    while (!topic.snapshot().lastMixUp) topic.tick();
    const { lastMixUp, recentMixUps, streak } = topic.snapshot();
    expect(lastMixUp?.before).toBeLessThan(lastMixUp?.step ?? 0);
    expect(recentMixUps).toBe(1);
    expect(streak).toBe(0);
  });
});

describe('the shipping team', () => {
  it('shares partitions out in neighbouring runs', () => {
    expect(assign(6, 4)).toEqual([[0, 1], [2, 3], [4], [5]]);
    expect(assign(3, 5)).toEqual([[0], [1], [2], [], []]);
  });

  it('leaves consumers idle when there are more of them than partitions', () => {
    const topic = createKafkaTopic();
    topic.setConsumers(MAX_CONSUMERS);
    topic.sim.runFor(3000);
    const { consumers, idle } = topic.snapshot();
    expect(idle).toBe(MAX_CONSUMERS - START_PARTITIONS);
    for (const { partitions, work } of consumers) if (!partitions.length) expect(work).toBeNull();
  });

  it('carries on from the bookmarks when its size changes', () => {
    const topic = createKafkaTopic();
    topic.sim.runFor(5000);
    const before = bookmarks(topic.snapshot());
    topic.setConsumers(3);
    expect(bookmarks(topic.snapshot())).toEqual(before);
    topic.setConsumers(1);
    topic.sim.runFor(2000);
    bookmarks(topic.snapshot()).forEach((offset, id) =>
      expect(offset).toBeGreaterThanOrEqual(before[id] as number),
    );
  });

  it('can read messages again without calling them mixed up', () => {
    const topic = createKafkaTopic({ routing: 'key', messagesPerSecond: 0 });
    topic.rewind();
    const behind = topic.snapshot();
    expect(behind.waiting).toBe(
      behind.partitions.reduce((all, { length }) => all + Math.min(length, REWIND), 0),
    );
    topic.sim.runFor(15_000);
    expect(topic.snapshot()).toMatchObject({ waiting: 0, streak: 0, lastMixUp: null });
  });
});

describe('the reports team', () => {
  it('reads everything from the first message, without slowing anyone down', () => {
    const alone = createKafkaTopic({ routing: 'key' });
    const both = createKafkaTopic({ routing: 'key' });
    for (const topic of [alone, both]) topic.sim.runFor(4000);
    both.startReports('first');
    expect(both.snapshot().reports).toEqual({ skipped: 0, waiting: both.snapshot().total });
    for (const topic of [alone, both]) topic.sim.runFor(12_000);
    expect(both.snapshot().reports?.waiting).toBeLessThan(5);
    expect(bookmarks(both.snapshot())).toEqual(bookmarks(alone.snapshot()));
  });

  it('never sees older messages when it starts at the newest', () => {
    const topic = createKafkaTopic();
    topic.startReports('newest');
    expect(topic.snapshot().reports).toEqual({ skipped: HISTORY, waiting: 0 });
    topic.stopReports();
    expect(topic.snapshot().reports).toBeNull();
  });
});

describe('replay', () => {
  it('repeats a run exactly', () => {
    const topic = createKafkaTopic({ seed: 5 });
    topic.sim.runFor(2000);
    topic.setConsumers(4);
    topic.addPartition();
    topic.sim.runFor(1500);
    topic.setRouting('key');
    topic.startReports('first');
    topic.setTraffic(10);
    topic.sim.runFor(3000);
    topic.rewind();
    topic.sim.runFor(1000);
    const again = replay(createKafkaTopicModel(), 5, topic.sim.inputs(), topic.sim.tick);
    expect(again.snapshot()).toEqual(topic.snapshot());
  });
});
