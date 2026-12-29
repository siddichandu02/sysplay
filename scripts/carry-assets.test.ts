/**
 * carryAssets keeps chunks from earlier builds so a page that is still open
 * can load them after a deploy, without ever overwriting a file of the current
 * build.
 */
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { carryAssets } from './carry-assets.ts';

let root: string;
let dist: string;
let history: string;

/** Replaces dist/assets with the given files, like a fresh build would. */
function build(files: Record<string, string>) {
  rmSync(dist, { recursive: true, force: true });
  mkdirSync(join(dist, 'assets'), { recursive: true });
  for (const [name, body] of Object.entries(files)) {
    writeFileSync(join(dist, 'assets', name), body);
  }
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'carry-assets-'));
  dist = join(root, 'dist');
  history = join(root, 'history');
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('carryAssets', () => {
  it('restores chunks from the previous build', () => {
    build({ 'index-old.js': 'old', 'lesson-a1.js': 'a1' });
    carryAssets(dist, history, '001');

    build({ 'index-new.js': 'new', 'lesson-a2.js': 'a2' });
    const result = carryAssets(dist, history, '002');

    expect(readdirSync(join(dist, 'assets')).sort()).toEqual([
      'index-new.js',
      'index-old.js',
      'lesson-a1.js',
      'lesson-a2.js',
    ]);
    expect(result.restored.sort()).toEqual(['index-old.js', 'lesson-a1.js']);
  });

  it('never overwrites a file from the current build', () => {
    build({ 'shared.js': 'first' });
    carryAssets(dist, history, '001');

    build({ 'shared.js': 'second' });
    carryAssets(dist, history, '002');

    expect(readFileSync(join(dist, 'assets', 'shared.js'), 'utf8')).toBe('second');
  });

  it('only keeps the most recent builds', () => {
    for (const id of ['001', '002', '003']) {
      build({ [`chunk-${id}.js`]: id });
      carryAssets(dist, history, id, 2);
    }

    expect(readdirSync(history)).toEqual(['002', '003']);
    expect(readdirSync(join(dist, 'assets')).sort()).toEqual(['chunk-002.js', 'chunk-003.js']);
  });

  it('fails clearly when there is no build', () => {
    expect(() => carryAssets(dist, history, '001')).toThrow(/Run the build first/);
  });
});
