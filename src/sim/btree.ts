/**
 * A B-tree index as databases build it (strictly a B+ tree): every key sits
 * in a leaf, and the pages above only hold signposts that say which way to
 * go. All leaves are at the same depth, so every lookup costs the same.
 *
 * Inserting is split into small steps (find the leaf, place the key, split a
 * page that is too full) so a simulation can play them one at a time;
 * {@link insertKey} does them all at once. Keys are unique.
 */

/** One page of the index. */
export interface TreeNode {
  readonly id: number;
  /** Sorted. In a leaf, the keys themselves; above, signposts between the children. */
  keys: number[];
  /** One more than `keys`, or empty for a leaf. */
  children: TreeNode[];
}

/** An index. `maxKeys` is how many keys fit on a page. */
export interface BTree {
  root: TreeNode;
  readonly maxKeys: number;
  nextId: number;
}

/** Creates an index holding `keys`, inserted in the order given. */
export function createBTree(maxKeys: number, keys: readonly number[] = []): BTree {
  if (maxKeys < 2) throw new RangeError(`maxKeys must be at least 2, got ${maxKeys}`);
  const tree: BTree = { root: { id: 0, keys: [], children: [] }, maxKeys, nextId: 1 };
  for (const key of keys) insertKey(tree, key);
  return tree;
}

/** Whether a page is at the bottom of the tree. */
export const isLeaf = (node: TreeNode) => node.children.length === 0;

/** How many of `keys` are less than or equal to `key`: which child to follow. */
function childIndex(keys: readonly number[], key: number): number {
  const index = keys.findIndex((signpost) => key < signpost);
  return index === -1 ? keys.length : index;
}

/** The pages a lookup of `key` reads, from the root down to a leaf. */
export function pathTo(tree: BTree, key: number): TreeNode[] {
  const path = [tree.root];
  for (let node = tree.root; !isLeaf(node);) {
    node = node.children[childIndex(node.keys, key)] as TreeNode;
    path.push(node);
  }
  return path;
}

/** Puts `key` in its place on a leaf, which may now be too full. */
export function placeKey(leaf: TreeNode, key: number): void {
  leaf.keys.splice(childIndex(leaf.keys, key), 0, key);
}

/** The lowest page on `path` holding more keys than fit, if any. */
export function findOverfull(tree: BTree, path: readonly TreeNode[]): TreeNode | undefined {
  return path.filter((node) => node.keys.length > tree.maxKeys).at(-1);
}

/**
 * Splits a page in two and puts a signpost for the new right half in the
 * parent, which may now be too full itself. Splitting the root puts a new
 * root on top: the only way a B-tree gets taller. Returns the new pages.
 */
export function splitNode(tree: BTree, node: TreeNode, parent: TreeNode | undefined): TreeNode[] {
  const right: TreeNode = { id: tree.nextId++, keys: [], children: [] };
  let signpost: number;
  if (isLeaf(node)) {
    // A leaf keeps all its keys, so the signpost is a copy.
    right.keys = node.keys.splice(Math.ceil(node.keys.length / 2));
    signpost = right.keys[0] as number;
  } else {
    // Above the leaves the middle signpost moves up instead.
    const middle = Math.floor(node.keys.length / 2);
    right.keys = node.keys.splice(middle);
    signpost = right.keys.shift() as number;
    right.children = node.children.splice(middle + 1);
  }
  if (!parent) {
    tree.root = { id: tree.nextId++, keys: [signpost], children: [node, right] };
    return [right, tree.root];
  }
  const at = parent.children.indexOf(node);
  parent.keys.splice(at, 0, signpost);
  parent.children.splice(at + 1, 0, right);
  return [right];
}

/** Adds a key and splits whatever gets too full on the way up. */
export function insertKey(tree: BTree, key: number): void {
  const path = pathTo(tree, key);
  placeKey(path.at(-1) as TreeNode, key);
  for (let full = findOverfull(tree, path); full; full = findOverfull(tree, path)) {
    splitNode(tree, full, path[path.indexOf(full) - 1]);
  }
}

/** The pages level by level, root first, each level from left to right. */
export function levelsOf(tree: BTree): TreeNode[][] {
  const levels: TreeNode[][] = [];
  for (let level = [tree.root]; level.length > 0; level = level.flatMap((n) => n.children)) {
    levels.push(level);
  }
  return levels;
}
