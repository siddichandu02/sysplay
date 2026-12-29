/**
 * Kafka basics challenges, played on the real sim over many seeds: keys for
 * order, consumers and partitions for a rush, a second team from the first
 * message. Also the notes and the tracker.
 */
import { describe, expect, it } from 'vitest';
import { createKafkaTopic, TOPIC_TICK_MS, type KafkaTopic } from '../../sim/models/kafkaTopic';
import type { Challenge, ChallengeStatus } from '../types';
import { inOrder, nothingMissed, rushHour, RUSH_TRAFFIC, type TopicMetrics } from './challenges';
import { createTopicTracker, metricsOf, REPORT_INTERVAL_MS } from './tracker';

/** Seeds and warm-up times to play each case with, so a pass is never down to luck. */
const SEEDS = [7, 11, 23, 42, 99];
const WARM_UPS_MS = [0, 2350];
const CASES = SEEDS.length * WARM_UPS_MS.length;
const PLAY_MS = 60_000;

type Act = (topic: KafkaTopic) => void;

/** Runs a while, does `act` (the learner's move), then plays on until done or out of time. */
function play(challenge: Challenge<TopicMetrics>, act: Act, seed: number, warmMs: number): boolean {
  const topic = createKafkaTopic({ seed });
  const tracker = createTopicTracker();
  topic.sim.runFor(warmMs);
  act(topic);
  let status: ChallengeStatus = { progress: 0, done: false, note: '' };
  for (let t = 0; t < PLAY_MS && !status.done; t += TOPIC_TICK_MS) {
    topic.tick();
    const metrics = tracker.observe(topic.snapshot(), TOPIC_TICK_MS);
    if (metrics) status = challenge.check(metrics);
  }
  return status.done;
}

/** Plays every seed and warm-up; returns how many cases finished. */
function passes(challenge: Challenge<TopicMetrics>, act: Act): number {
  return SEEDS.flatMap((seed) =>
    WARM_UPS_MS.map((warmMs) => play(challenge, act, seed, warmMs)),
  ).filter(Boolean).length;
}

const grow =
  (partitions: number, consumers: number): Act =>
  (topic) => {
    for (let count = 3; count < partitions; count += 1) topic.addPartition();
    topic.setConsumers(consumers);
  };

describe('kafka challenges on the real sim', () => {
  it('only a key keeps orders in order', () => {
    expect(passes(inOrder, () => {})).toBe(0);
    for (const consumers of [1, 3]) expect(passes(inOrder, grow(3, consumers))).toBe(0);
    expect(passes(inOrder, grow(6, 6))).toBe(0);
    expect(passes(inOrder, (topic) => topic.setTraffic(1))).toBe(0);
    for (const consumers of [1, 2, 3]) {
      const keyed: Act = (topic) => {
        grow(3, consumers)(topic);
        topic.setRouting('key');
      };
      expect(passes(inOrder, keyed)).toBe(CASES);
    }
  });

  it('a rush needs consumers and partitions', () => {
    const rush =
      (partitions: number, consumers: number, keyed = false): Act =>
      (topic) => {
        if (keyed) topic.setRouting('key');
        grow(partitions, consumers)(topic);
        topic.setTraffic(RUSH_TRAFFIC);
      };
    expect(passes(rushHour, grow(6, 6))).toBe(0);
    for (const [partitions, consumers] of [
      [3, 2],
      [3, 6],
      [6, 2],
      [6, 3],
    ] as const) {
      expect(passes(rushHour, rush(partitions, consumers))).toBe(0);
    }
    expect(passes(rushHour, rush(6, 6))).toBe(CASES);
    expect(passes(rushHour, rush(6, 6, true))).toBe(CASES);
  });

  it('a second team has to start at the first message', () => {
    expect(passes(nothingMissed, () => {})).toBe(0);
    expect(passes(nothingMissed, grow(6, 6))).toBe(0);
    expect(passes(nothingMissed, (topic) => topic.startReports('newest'))).toBe(0);
    expect(passes(nothingMissed, (topic) => topic.startReports('first'))).toBe(CASES);
  });
});

describe('kafka challenge notes', () => {
  const base = metricsOf(createKafkaTopic().snapshot(), 0);

  it('do not accept less traffic as a fix', () => {
    expect(inOrder.check({ ...base, messagesPerSecond: 1 }).note).toMatch(/only hides it/);
    expect(rushHour.check(base).note).toMatch(/Turn the traffic up/);
  });

  it('point at idle consumers before anything else', () => {
    const rush = { ...base, messagesPerSecond: RUSH_TRAFFIC, waiting: 80 };
    expect(rushHour.check({ ...rush, idle: 3 }).note).toMatch(/3 consumers with nothing to do/);
    expect(rushHour.check(rush).note).toMatch(/more hands/);
  });

  it('say what a late start missed', () => {
    const late = { ...base, reports: { skipped: 20, waiting: 0 } };
    expect(nothingMissed.check(late).note).toMatch(/skipped 20 messages/);
    expect(nothingMissed.check({ ...base, consumers: 4 }).note).toMatch(/its own bookmarks/);
  });
});

describe('kafka tracker', () => {
  it('reports every interval and starts counting once the rush is on', () => {
    const tracker = createTopicTracker();
    const topic = createKafkaTopic();
    expect(tracker.observe(topic.snapshot(), REPORT_INTERVAL_MS / 2)).toBeNull();
    topic.sim.runFor(1000);
    expect(tracker.observe(topic.snapshot(), REPORT_INTERVAL_MS)?.keptUpMs).toBe(0);
    topic.setTraffic(RUSH_TRAFFIC);
    topic.sim.runFor(500);
    expect(tracker.observe(topic.snapshot(), REPORT_INTERVAL_MS)?.keptUpMs).toBe(500);
  });
});
