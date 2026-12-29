/**
 * The B-tree behind the database indexes lesson: every key is found in its
 * own leaf, the tree only grows taller when the root splits, and bigger pages
 * keep it flatter.
 */
import { describe, expect, it } from 'vitest';
import { createBTree, insertKey, isLeaf, levelsOf, pathTo, type BTree } from './btree';
import { createRng } from './random';

/** `count` different keys in a seeded random order. */
function shuffledKeys(count: number, seed: number): number[] {
  const rng = createRng(seed);
  return Array.from({ length: count }, (_, index) => ({ key: index + 1, at: rng.next() }))
    .sort((a, b) => a.at - b.at)
    .map(({ key }) => key);
}

const leafKeys = (tree: BTree) => (levelsOf(tree).at(-1) ?? []).flatMap((leaf) => leaf.keys);

describe('B-tree', () => {
  it.each([2, 3, 4, 7, 12])('keeps its shape with %i keys to a page', (maxKeys) => {
    const tree = createBTree(maxKeys);
    const keys = shuffledKeys(200, maxKeys);
    keys.forEach((key, index) => {
      insertKey(tree, key);
      const sorted = keys.slice(0, index + 1).sort((a, b) => a - b);
      expect(leafKeys(tree)).toEqual(sorted);
    });
    const levels = levelsOf(tree);
    levels.forEach((level, depth) => {
      for (const node of level) {
        // Every leaf is on the bottom level, and nothing else is.
        expect(isLeaf(node)).toBe(depth === levels.length - 1);
        expect(node.keys.length).toBeLessThanOrEqual(maxKeys);
        if (node !== tree.root) {
          expect(node.keys.length).toBeGreaterThanOrEqual(Math.floor(maxKeys / 2));
        }
        if (!isLeaf(node)) expect(node.children).toHaveLength(node.keys.length + 1);
      }
    });
  });

  it('leads every key to the leaf that holds it', () => {
    const keys = shuffledKeys(120, 3);
    const tree = createBTree(4, keys);
    for (const key of keys) {
      const path = pathTo(tree, key);
      expect(path).toHaveLength(levelsOf(tree).length);
      expect(path.at(-1)?.keys).toContain(key);
    }
  });

  it('gets taller only when the root splits', () => {
    const tree = createBTree(4, [10, 20, 30, 40]);
    expect(levelsOf(tree)).toHaveLength(1);
    insertKey(tree, 25);
    expect(levelsOf(tree).map((level) => level.map((node) => node.keys))).toEqual([
      [[30]],
      [
        [10, 20, 25],
        [30, 40],
      ],
    ]);
  });

  it('stays flatter with more keys to a page', () => {
    const keys = shuffledKeys(500, 9);
    const depth = (maxKeys: number) => levelsOf(createBTree(maxKeys, keys)).length;
    expect(depth(4)).toBeGreaterThan(depth(12));
  });

  it('refuses pages too small to split', () => {
    expect(() => createBTree(1)).toThrow(RangeError);
  });
});
