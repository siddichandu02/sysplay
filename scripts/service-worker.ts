/**
 * Offline support: builds the service worker that lets SysPlay open and run
 * without a network once it has been visited.
 *
 * Everything the site needs is static and small (about 1.5 MB before gzip),
 * so the worker simply downloads the whole build when it installs. After that:
 *
 * - Page loads go to the network first, so a fresh deploy is picked up at
 *   once, and fall back to the saved page when there is no connection.
 * - Hashed assets never change under a name, so they come straight from the
 *   cache, and anything missing is fetched and kept.
 * - The previous build's cache is kept next to the current one, so a tab
 *   opened before an update can still lazy-load its own chunks.
 *
 * The worker code lives in `worker()` below as a typed function. The build
 * plugin (`offlinePlugin`, used in vite.config.ts) writes its source into
 * dist/sw.js together with the list of files and a version made from them.
 * A new version gives a new sw.js, which is how browsers notice an update.
 */
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import type { Plugin, ResolvedConfig } from 'vite';

/** What the worker needs to know about one build. */
export interface Precache {
  /** Short hash of the build's files; names the cache. */
  readonly version: string;
  /** Path the site is served under, with slashes on both ends ("/sysplay/"). */
  readonly base: string;
  /** Files to download at install, relative to `base`. "" is the page itself. */
  readonly files: readonly string[];
}

/** File name of the worker in the build output, next to index.html. */
export const SERVICE_WORKER_FILE = 'sw.js';

/** Built files that are never precached (the page is cached as "" instead). */
const SKIPPED_FILES = new Set(['index.html', SERVICE_WORKER_FILE]);

/** Hex characters of the content hash kept in the version. */
const VERSION_LENGTH = 12;

/** The JavaScript source of dist/sw.js for one build. */
export function serviceWorkerSource(precache: Precache): string {
  return [
    '// SysPlay offline support, written at build time from scripts/service-worker.ts.',
    `(${worker.toString()})(self, ${JSON.stringify(precache)});`,
    '',
  ].join('\n');
}

/**
 * Version for a set of files: changes whenever a file name or a file's
 * contents change. Hashed asset names already change with their contents;
 * the page and public files keep their names, so their bytes go in too.
 */
export function precacheVersion(files: ReadonlyMap<string, string | Uint8Array>): string {
  const hash = createHash('sha256');
  for (const name of [...files.keys()].sort()) {
    hash.update(name);
    hash.update('\0');
    hash.update(files.get(name) ?? '');
    hash.update('\0');
  }
  return hash.digest('hex').slice(0, VERSION_LENGTH);
}

/** Vite plugin that adds dist/sw.js to production builds. */
export function offlinePlugin(): Plugin {
  let config: ResolvedConfig;
  return {
    name: 'sysplay-offline',
    apply: 'build',
    configResolved(resolved) {
      config = resolved;
    },
    generateBundle(_options, bundle) {
      const files = new Map<string, string | Uint8Array>();
      for (const output of Object.values(bundle)) {
        files.set(output.fileName, output.type === 'chunk' ? output.code : output.source);
      }
      for (const path of publicFiles(config.publicDir)) {
        files.set(path, readFileSync(join(config.publicDir, path)));
      }
      const precache: Precache = {
        version: precacheVersion(files),
        base: config.base,
        files: ['', ...[...files.keys()].filter((name) => !SKIPPED_FILES.has(name)).sort()],
      };
      this.emitFile({
        type: 'asset',
        fileName: SERVICE_WORKER_FILE,
        source: serviceWorkerSource(precache),
      });
    },
  };
}

/** Every file under the public folder, as URL paths relative to it. */
function publicFiles(dir: string): string[] {
  if (!dir) return [];
  try {
    return readdirSync(dir, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => relative(dir, join(entry.parentPath, entry.name)).split(sep).join('/'));
  } catch {
    return [];
  }
}

// The few service worker types the worker uses. The scripts are type-checked
// against Node's types, which have fetch but no service worker globals.

/** An install or activate event. */
interface LifecycleEvent {
  waitUntil(work: Promise<unknown>): void;
}

/** A request the page makes while the worker is in charge. */
interface WorkerFetchEvent extends LifecycleEvent {
  readonly request: Request;
  respondWith(response: Promise<Response>): void;
}

/** One named cache. */
interface WorkerCache {
  addAll(requests: Request[]): Promise<void>;
  put(request: Request | string, response: Response): Promise<void>;
}

/** The parts of the worker's global scope that `worker()` touches. */
export interface WorkerScope {
  readonly location: { readonly origin: string };
  readonly caches: {
    open(name: string): Promise<WorkerCache>;
    keys(): Promise<string[]>;
    delete(name: string): Promise<boolean>;
    match(
      request: Request | string,
      options?: { ignoreVary?: boolean },
    ): Promise<Response | undefined>;
  };
  readonly clients: { claim(): Promise<void> };
  skipWaiting(): Promise<void>;
  addEventListener(type: 'install' | 'activate', listener: (event: LifecycleEvent) => void): void;
  addEventListener(type: 'fetch', listener: (event: WorkerFetchEvent) => void): void;
}

/**
 * The service worker itself. It is turned into source text, so it may only
 * use its two parameters and browser globals, never anything else from this
 * module.
 */
export function worker(scope: WorkerScope, precache: Precache): void {
  const prefix = 'sysplay-';
  const current = prefix + precache.version;
  const shell = precache.base;

  scope.addEventListener('install', (event) => {
    // `reload` skips the browser's HTTP cache, so the copies are really this build's.
    const requests = precache.files.map(
      (file) => new Request(scope.location.origin + precache.base + file, { cache: 'reload' }),
    );
    event.waitUntil(
      scope.caches
        .open(current)
        .then((cache) => cache.addAll(requests))
        .then(() => scope.skipWaiting()),
    );
  });

  scope.addEventListener('activate', (event) => {
    event.waitUntil(
      scope.caches
        .keys()
        .then((names) => {
          // Cache names come back oldest first. Keep the newest older build
          // for tabs that are still running it; drop the rest.
          const older = names.filter((name) => name.startsWith(prefix) && name !== current);
          return Promise.all(older.slice(0, -1).map((name) => scope.caches.delete(name)));
        })
        .then(() => scope.clients.claim()),
    );
  });

  scope.addEventListener('fetch', (event) => {
    const request = event.request;
    const url = new URL(request.url);
    if (
      request.method !== 'GET' ||
      url.origin !== scope.location.origin ||
      !url.pathname.startsWith(precache.base)
    ) {
      return;
    }

    if (request.mode === 'navigate') {
      event.respondWith(
        fetch(request)
          .then((response) => {
            if (response.ok) {
              const copy = response.clone();
              event.waitUntil(scope.caches.open(current).then((cache) => cache.put(shell, copy)));
            }
            return response;
          })
          .catch(() => scope.caches.match(shell).then((saved) => saved ?? Response.error())),
      );
      return;
    }

    // Servers send `Vary: Origin`, and module scripts carry an Origin header
    // that the saved requests do not, so a strict match would always miss.
    // Saved files never change under their name, so the header can't matter.
    event.respondWith(
      scope.caches.match(request, { ignoreVary: true }).then(
        (saved) =>
          saved ??
          fetch(request).then((response) => {
            if (response.ok && url.pathname.startsWith(precache.base + 'assets/')) {
              const copy = response.clone();
              event.waitUntil(scope.caches.open(current).then((cache) => cache.put(request, copy)));
            }
            return response;
          }),
      ),
    );
  });
}
