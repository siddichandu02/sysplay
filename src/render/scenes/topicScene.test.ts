/**
 * Kafka topic scene: even columns, each consumer under the partitions it
 * reads, and idle consumers parked below.
 */
import { describe, expect, it } from 'vitest';
import { createKafkaTopic } from '../../sim/models/kafkaTopic';
import {
  consumerPlace,
  createTopicVisuals,
  lanePlaces,
  TOPIC_SCENE_WIDTH,
  updateTopicVisuals,
} from './topicScene';

describe('topic scene layout', () => {
  it('spreads the columns evenly and inside the picture', () => {
    for (const count of [3, 4, 6]) {
      const places = lanePlaces(count);
      expect(places).toHaveLength(count);
      const first = places[0] as { x: number; width: number };
      const last = places.at(-1) as { x: number; width: number };
      expect(first.x - first.width / 2).toBeGreaterThan(0);
      expect(last.x + last.width / 2).toBeLessThan(TOPIC_SCENE_WIDTH);
    }
  });

  it('puts a consumer under exactly the partitions it reads', () => {
    const lanes = lanePlaces(4);
    const bar = consumerPlace([1, 2], 4, 0);
    const [, second, third] = lanes as [unknown, { x: number }, { x: number }];
    expect(bar.x).toBeCloseTo((second.x + third.x) / 2);
    expect(bar.x - bar.width / 2).toBeLessThan(second.x);
    expect(bar.x + bar.width / 2).toBeGreaterThan(third.x);
  });

  it('parks idle consumers side by side below the others', () => {
    const [a, b] = [consumerPlace([], 3, 0), consumerPlace([], 3, 1)];
    expect(a.y).toBeGreaterThan(consumerPlace([0], 3, 0).y);
    expect(a.x - b.x).toBeGreaterThan(a.width);
  });
});

describe('topic visuals', () => {
  it('start in place and follow a reset back to fewer partitions', () => {
    const topic = createKafkaTopic();
    const visuals = createTopicVisuals();
    updateTopicVisuals(visuals, topic.snapshot(), 16);
    expect(visuals.lanes.map(({ x }) => x)).toEqual(
      lanePlaces(3).map(({ x }) => expect.closeTo(x)),
    );

    topic.addPartition();
    topic.setConsumers(6);
    topic.sim.runFor(8000);
    updateTopicVisuals(visuals, topic.snapshot(), 16);
    expect(visuals.lanes).toHaveLength(4);
    expect(visuals.team.size).toBe(6);

    topic.sim.reset();
    for (let i = 0; i < 200; i += 1) updateTopicVisuals(visuals, topic.snapshot(), 16);
    expect(visuals.lanes).toHaveLength(3);
    expect(visuals.team.size).toBe(2);
    topic.snapshot().partitions.forEach(({ messages }, at) => {
      const shown = [...(visuals.lanes[at]?.tiles.keys() ?? [])];
      expect(shown.sort((a, b) => a - b)).toEqual(messages.map(({ offset }) => offset));
    });
  });
});
