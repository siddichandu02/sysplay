/**
 * Hash ring scene: stretches measured clockwise, names kept apart, rows
 * centred, and servers that grow in and fade out.
 */
import { describe, expect, it } from 'vitest';
import { createShardRing } from '../../sim/models/shardRing';
import {
  clockwise,
  createShardVisuals,
  rowPositions,
  spreadNames,
  updateShardVisuals,
} from './shardScene';

const FRAME_MS = 16;

describe('shard scene layout', () => {
  it('measures stretches clockwise, past the top and all the way round', () => {
    expect(clockwise(0.2, 0.5)).toBeCloseTo(0.3);
    expect(clockwise(0.9, 0.1)).toBeCloseTo(0.2);
    expect(clockwise(0.4, 0.4)).toBe(1);
  });

  it('only moves names apart where two points nearly touch', () => {
    const names = spreadNames([0.2, 0.5, 0.505]);
    expect(names[0]).toBe(0.2);
    expect((names[2] ?? 0) - (names[1] ?? 0)).toBeGreaterThan(0.03);
    expect(((names[1] ?? 0) + (names[2] ?? 0)) / 2).toBeCloseTo(0.5025);
  });

  it('keeps the rows centered as servers come and go', () => {
    const middle = (count: number) => {
      const rows = rowPositions(count);
      return ((rows[0] ?? 0) + (rows.at(-1) ?? 0)) / 2;
    };
    expect(middle(2)).toBeCloseTo(middle(6));
  });
});

describe('shard visuals', () => {
  it('start in place, then let a new server grow in', () => {
    const ring = createShardRing({ placement: 'ring' });
    const visuals = createShardVisuals();
    updateShardVisuals(visuals, ring.snapshot(), FRAME_MS);
    expect([...visuals.points.values()].every(({ life }) => life === 1)).toBe(true);

    ring.addServer();
    updateShardVisuals(visuals, ring.snapshot(), FRAME_MS);
    expect(visuals.points.get('4:0')?.life).toBeLessThan(0.2);
    for (let i = 0; i < 300; i += 1) updateShardVisuals(visuals, ring.snapshot(), FRAME_MS);
    expect(visuals.points.get('4:0')?.life).toBe(1);
  });

  it('let go of points and rows that are gone', () => {
    const ring = createShardRing({ placement: 'ring' });
    const visuals = createShardVisuals();
    updateShardVisuals(visuals, ring.snapshot(), FRAME_MS);
    ring.removeServer();
    ring.sim.runFor(5000);
    for (let i = 0; i < 300; i += 1) updateShardVisuals(visuals, ring.snapshot(), FRAME_MS);
    expect(visuals.points.size).toBe(3);
    expect(visuals.rows.size).toBe(3);
  });
});
