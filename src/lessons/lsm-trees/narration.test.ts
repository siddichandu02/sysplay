/**
 * LSM tree narration agrees with the sim about what a crash lost and what the
 * log brought back.
 */
import { describe, expect, it } from 'vitest';
import { createLsmTree } from '../../sim/models/lsmTree';
import { describeLsm } from './narration';

/** A fresh store's snapshot, caught in the middle of a crash that lost `lost` values. */
function crashed(lost: number) {
  return {
    ...createLsmTree().snapshot(),
    outage: { stage: 'down' as const },
    lastCrash: { lost, recovered: 0 },
  };
}

describe('lsm narration', () => {
  it('agrees with the number of values a crash lost', () => {
    expect(describeLsm(crashed(1))).toContain('1 value held only in memory is lost.');
    expect(describeLsm(crashed(12))).toContain('12 values held only in memory are lost.');
  });

  it('says the log brings everything back when nothing was lost', () => {
    expect(describeLsm(crashed(0))).toMatch(/reads its log/);
  });
});
