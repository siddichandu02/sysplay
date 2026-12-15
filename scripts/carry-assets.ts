/**
 * Keeps hashed assets from recent builds alive across deploys.
 *
 * A GitHub Pages deploy replaces the whole site. A tab that was opened before
 * the deploy still references the old hashed chunks, so lazy-loading a page
 * would 404. Before each deploy we save this build's assets into a history
 * folder (cached between workflow runs), prune it to the last few builds, and
 * copy every remembered asset back into dist/assets. New files always win.
 *
 * Usage: node scripts/carry-assets.ts [distDir] [historyDir] [keepBuilds]
 */
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

/** How many previous builds to keep assets from by default. */
export const DEFAULT_KEEP_BUILDS = 5;

/** Summary of what a carry-forward run did, for logs and tests. */
export interface CarryResult {
  /** Build folders kept in history after pruning, oldest first. */
  keptBuilds: string[];
  /** Asset file names copied into dist from older builds. */
  restored: string[];
}

/**
 * Saves the current build's assets under `buildId`, prunes old builds and
 * restores older assets into `distDir/assets` without overwriting anything.
 */
export function carryAssets(
  distDir: string,
  historyDir: string,
  buildId: string,
  keepBuilds = DEFAULT_KEEP_BUILDS,
): CarryResult {
  const assetsDir = join(distDir, 'assets');
  if (!existsSync(assetsDir)) {
    throw new Error(`No assets folder at ${assetsDir}. Run the build first.`);
  }

  mkdirSync(historyDir, { recursive: true });
  cpSync(assetsDir, join(historyDir, buildId), { recursive: true });

  // Build ids start with a sortable timestamp, so name order is age order.
  const builds = readdirSync(historyDir).sort();
  const stale = builds.slice(0, Math.max(0, builds.length - keepBuilds));
  for (const build of stale) {
    rmSync(join(historyDir, build), { recursive: true, force: true });
  }
  const keptBuilds = builds.slice(stale.length);

  const current = new Set(readdirSync(assetsDir));
  const restored: string[] = [];
  for (const build of keptBuilds) {
    for (const file of readdirSync(join(historyDir, build))) {
      if (current.has(file)) continue;
      cpSync(join(historyDir, build, file), join(assetsDir, file), { recursive: true });
      current.add(file);
      restored.push(file);
    }
  }

  return { keptBuilds, restored };
}

/** Sortable id for this build: UTC timestamp plus the commit, when known. */
function makeBuildId(): string {
  const stamp = new Date().toISOString().replace(/[-:.]/g, '');
  const sha = process.env.GITHUB_SHA?.slice(0, 7) ?? 'local';
  return `${stamp}-${sha}`;
}

if (import.meta.main) {
  const [distDir = 'dist', historyDir = '.asset-history', keep] = process.argv.slice(2);
  const result = carryAssets(
    distDir,
    historyDir,
    makeBuildId(),
    keep ? Number(keep) : DEFAULT_KEEP_BUILDS,
  );
  console.log(
    `Asset history: ${result.keptBuilds.length} build(s) kept, ${result.restored.length} older file(s) restored.`,
  );
}
