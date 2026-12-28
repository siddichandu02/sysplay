/**
 * CDN map scene: places inside the picture, arcs that bow by distance, a city
 * swinging over to a new edge, and the status line.
 */
import { describe, expect, it } from 'vitest';
import {
  createEdgeNetwork,
  PLACES,
  type EdgeNetwork,
  type EdgeSnapshot,
} from '../../sim/models/edgeNetwork';
import {
  arcBetween,
  createEdgeVisuals,
  EDGE_SCENE_HEIGHT,
  EDGE_SCENE_WIDTH,
  edgeStatus,
  msLabel,
  toScene,
  updateEdgeVisuals,
} from './edgeScene';

function until(network: EdgeNetwork, when: (snapshot: EdgeSnapshot) => boolean): EdgeSnapshot {
  for (let i = 0; i < 4000; i += 1) {
    const snapshot = network.snapshot();
    if (when(snapshot)) return snapshot;
    network.tick();
  }
  throw new Error('It never happened');
}

describe('the map', () => {
  it('fits every place inside the scene, clear of the title and the legend', () => {
    const { origin, dns, edges, cities } = PLACES;
    for (const place of [origin, dns, ...edges, ...cities]) {
      const { x, y } = toScene(place);
      expect(x).toBeGreaterThan(20);
      expect(x).toBeLessThan(EDGE_SCENE_WIDTH - 20);
      expect(y).toBeGreaterThan(45);
      expect(y).toBeLessThan(EDGE_SCENE_HEIGHT - 50);
    }
  });

  it('bows arcs up, the longer the higher, and the same both ways', () => {
    const from = { x: 50, y: 200 };
    const short = arcBetween(from, { x: 150, y: 200 }, 0.2);
    const long = arcBetween(from, { x: 350, y: 200 }, 0.2);
    expect(long[1].y).toBeLessThan(short[1].y);
    const back = arcBetween({ x: 150, y: 200 }, from, 0.2);
    expect(back[1].x).toBeCloseTo(short[2].x, 6);
    expect(back[1].y).toBeCloseTo(short[2].y, 6);
  });

  it('rounds travel times to tens of ms', () => {
    expect(msLabel(503.4)).toBe('500 ms');
    expect(msLabel(96)).toBe('100 ms');
  });
});

describe('edge visuals', () => {
  it('swing a city’s line over to its new edge slowly, and let a broken edge go dark', () => {
    const network = createEdgeNetwork({ dnsTtlMs: 2000 });
    const visuals = createEdgeVisuals();
    updateEdgeVisuals(
      visuals,
      until(network, ({ cities }) => cities[2]?.edge === 2),
      16,
    );
    expect(visuals.answers[2]?.x).toBeCloseTo(toScene(PLACES.edges[2]).x, 3);
    network.breakEdge(2);
    const moved = until(network, ({ cities }) => cities[2]?.edge === 1);
    updateEdgeVisuals(visuals, moved, 100);
    const x = visuals.answers[2]?.x ?? 0;
    expect(x).toBeLessThan(toScene(PLACES.edges[2]).x);
    expect(x).toBeGreaterThan(toScene(PLACES.edges[1]).x + 20);
    for (let i = 0; i < 40; i += 1) updateEdgeVisuals(visuals, moved, 100);
    expect(visuals.answers[2]?.x).toBeCloseTo(toScene(PLACES.edges[1]).x, 1);
    expect(visuals.edgeLife[2]).toBeLessThan(0.02);
  });
});

describe('edge status', () => {
  it('says what is going on', () => {
    const network = createEdgeNetwork();
    network.sim.runFor(2000);
    expect(edgeStatus(network.snapshot())).toBeNull();
    network.breakEdge(1);
    expect(edgeStatus(network.snapshot())?.[0]).toBe('about to break');
    const down = until(network, ({ edges }) => edges[1]?.state === 'down');
    expect(edgeStatus(down)?.[0]).toBe('middle edge is down');
    network.repairEdge(1);
    network.launch();
    expect(edgeStatus(network.snapshot())).toEqual(['new file out', 'origin asked 0 times']);
  });
});
