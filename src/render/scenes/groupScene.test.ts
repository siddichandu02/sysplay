/**
 * Consumer group scene: tapes and consumers inside the picture, the tape
 * moving under a fixed head, and the status line.
 */
import { describe, expect, it } from 'vitest';
import {
  CONSUMER_SLOTS,
  createConsumerGroup,
  GROUP_PARTITIONS,
  VIEW_AHEAD,
} from '../../sim/models/consumerGroup';
import {
  consumerAt,
  createGroupVisuals,
  GROUP_SCENE_HEIGHT,
  GROUP_SCENE_WIDTH,
  laneY,
  statusOf,
  tapeX,
  updateGroupVisuals,
} from './groupScene';

describe('group scene layout', () => {
  it('keeps tapes and consumers inside the picture', () => {
    expect(laneY(GROUP_PARTITIONS - 1)).toBeLessThan(GROUP_SCENE_HEIGHT - 60);
    expect(consumerAt(CONSUMER_SLOTS - 1).y).toBeLessThan(GROUP_SCENE_HEIGHT - 60);
    expect(tapeX(VIEW_AHEAD, 0)).toBeLessThan(GROUP_SCENE_WIDTH);
  });

  it('runs the tape from right to left under a head that stays put', () => {
    expect(tapeX(5, 5)).toBe(tapeX(9, 9));
    expect(tapeX(5, 6)).toBeLessThan(tapeX(5, 5));
  });
});

describe('group status', () => {
  it('says nothing while all is well, then who is missing, then what stands still', () => {
    const group = createConsumerGroup({ handoverStyle: 'moved' });
    expect(statusOf(group.snapshot())).toBeNull();
    group.crash();
    while (group.snapshot().phase !== 'silent') group.tick();
    group.tick();
    expect(statusOf(group.snapshot())?.[0]).toMatch(/consumer \d is silent/);
    while (group.snapshot().phase !== 'handover') group.tick();
    expect(statusOf(group.snapshot())?.[1]).toBe('2 of 6 stand still');
  });
});

describe('group visuals', () => {
  it('start in place, wind back to the bookmark and follow a reset', () => {
    const group = createConsumerGroup();
    const visuals = createGroupVisuals();
    const settle = () => {
      for (let i = 0; i < 200; i += 1) updateGroupVisuals(visuals, group.snapshot(), 16);
    };
    const inPlace = () =>
      group.snapshot().partitions.forEach(({ position, saved, owner, messages }, at) => {
        const lane = visuals.lanes[at];
        expect(lane?.head).toBeCloseTo(position, 3);
        expect(lane?.saved).toBeCloseTo(saved, 3);
        expect(lane?.from.y).toBeCloseTo(consumerAt(owner ?? 0).y, 0);
        expect([...(lane?.cards.keys() ?? [])].sort((a, b) => a - b)).toEqual(
          messages.map(({ offset }) => offset),
        );
      });

    updateGroupVisuals(visuals, group.snapshot(), 16);
    inPlace();
    group.sim.runFor(4000);
    group.crash();
    while (group.snapshot().phase !== 'handover') group.tick();
    while (group.snapshot().phase === 'handover') group.tick();
    settle();
    inPlace();
    group.sim.reset();
    settle();
    inPlace();
  });
});
