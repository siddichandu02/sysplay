/**
 * The offline worker, run against a small in-memory stand-in for the
 * browser's cache and network: what it saves at install, which caches it
 * keeps, and where each kind of request is answered from.
 */
import { describe, expect, it } from 'vitest';
import {
  precacheVersion,
  serviceWorkerSource,
  type Precache,
  type WorkerScope,
} from './service-worker.ts';

const ORIGIN = 'https://example.test';
const PRECACHE: Precache = {
  version: 'v2',
  base: '/sysplay/',
  files: ['', 'favicon.svg', 'assets/index-abc.js'],
};

type Listener = (event: never) => void;

/** A fake worker scope with caches as maps from URL to body. */
function fakeScope(online: { value: boolean }, existing: string[] = []) {
  const stores = new Map<string, Map<string, string>>(existing.map((name) => [name, new Map()]));
  const listeners = new Map<string, Listener>();
  const network: string[] = [];
  const keyOf = (request: Request | string) =>
    new URL(typeof request === 'string' ? request : request.url, ORIGIN).href;

  globalThis.fetch = (async (input: Request | string) => {
    const url = keyOf(input);
    network.push(url);
    if (!online.value) throw new TypeError('offline');
    return new Response(`network ${new URL(url).pathname}`);
  }) as typeof fetch;

  const scope: WorkerScope = {
    location: { origin: ORIGIN },
    caches: {
      async open(name) {
        const store = stores.get(name) ?? new Map<string, string>();
        stores.set(name, store);
        return {
          async addAll(requests) {
            for (const request of requests) {
              const response = await fetch(request);
              store.set(keyOf(request), await response.text());
            }
          },
          async put(request, response) {
            store.set(keyOf(request), await response.text());
          },
        };
      },
      async keys() {
        return [...stores.keys()];
      },
      async delete(name) {
        return stores.delete(name);
      },
      async match(request) {
        for (const store of stores.values()) {
          const body = store.get(keyOf(request));
          if (body !== undefined) return new Response(body);
        }
        return undefined;
      },
    },
    clients: { claim: async () => undefined },
    skipWaiting: async () => undefined,
    addEventListener(type: string, listener: Listener) {
      listeners.set(type, listener);
    },
  };

  /** The worker's handler for an event; it must have registered one. */
  function listenerFor(type: string): Listener {
    const listener = listeners.get(type);
    if (!listener) throw new Error(`no ${type} listener`);
    return listener;
  }

  /** Fires a lifecycle event and waits for the work it hands over. */
  async function lifecycle(type: 'install' | 'activate') {
    const work: Promise<unknown>[] = [];
    listenerFor(type)({ waitUntil: (p: Promise<unknown>) => work.push(p) } as never);
    await Promise.all(work);
  }

  /** Sends a request through the worker; undefined when it lets it pass. */
  async function request(path: string, mode: Request['mode'] = 'cors') {
    let answer: Promise<Response> | undefined;
    const work: Promise<unknown>[] = [];
    const request = { url: ORIGIN + path, method: 'GET', mode } as Request;
    listenerFor('fetch')({
      request,
      respondWith: (p: Promise<Response>) => (answer = p),
      waitUntil: (p: Promise<unknown>) => work.push(p),
    } as never);
    if (!answer) return undefined;
    const response = await answer;
    await Promise.all(work);
    return response.type === 'error' ? 'error' : await response.text();
  }

  // Runs the real built source, which proves the worker uses nothing from its module.
  new Function('self', serviceWorkerSource(PRECACHE))(scope);
  return { stores, network, lifecycle, request };
}

/** The saved files of one cache; fails the test if it does not exist. */
function cacheOf(worker: ReturnType<typeof fakeScope>, name: string): Map<string, string> {
  const store = worker.stores.get(name);
  if (!store) throw new Error(`no cache ${name}`);
  return store;
}

describe('offline worker', () => {
  it('saves every file of the build at install', async () => {
    const worker = fakeScope({ value: true });
    await worker.lifecycle('install');
    expect([...cacheOf(worker, 'sysplay-v2').keys()]).toEqual([
      `${ORIGIN}/sysplay/`,
      `${ORIGIN}/sysplay/favicon.svg`,
      `${ORIGIN}/sysplay/assets/index-abc.js`,
    ]);
  });

  it('keeps the previous build next to the current one', async () => {
    const worker = fakeScope({ value: true }, ['sysplay-v0', 'sysplay-v1', 'other-app']);
    await worker.lifecycle('install');
    await worker.lifecycle('activate');
    expect([...worker.stores.keys()].sort()).toEqual(['other-app', 'sysplay-v1', 'sysplay-v2']);
  });

  it('loads pages from the network and falls back to the saved page offline', async () => {
    const online = { value: true };
    const worker = fakeScope(online);
    await worker.lifecycle('install');
    expect(await worker.request('/sysplay/', 'navigate')).toBe('network /sysplay/');
    online.value = false;
    expect(await worker.request('/sysplay/?x', 'navigate')).toBe('network /sysplay/');
  });

  it('answers assets from the cache without the network', async () => {
    const worker = fakeScope({ value: false });
    worker.stores.set('sysplay-v2', new Map([[`${ORIGIN}/sysplay/assets/index-abc.js`, 'saved']]));
    expect(await worker.request('/sysplay/assets/index-abc.js')).toBe('saved');
    expect(worker.network).toEqual([]);
  });

  it('keeps assets it had to fetch', async () => {
    const worker = fakeScope({ value: true });
    expect(await worker.request('/sysplay/assets/late-123.js')).toBe(
      'network /sysplay/assets/late-123.js',
    );
    expect(cacheOf(worker, 'sysplay-v2').get(`${ORIGIN}/sysplay/assets/late-123.js`)).toBe(
      'network /sysplay/assets/late-123.js',
    );
  });

  it('leaves other sites and other paths alone', async () => {
    const worker = fakeScope({ value: true });
    expect(await worker.request('/elsewhere/page')).toBeUndefined();
  });
});

describe('precacheVersion', () => {
  it('changes when a file changes and not when the order does', () => {
    const a = precacheVersion(
      new Map([
        ['index.html', 'one'],
        ['a.js', 'x'],
      ]),
    );
    const b = precacheVersion(
      new Map([
        ['a.js', 'x'],
        ['index.html', 'one'],
      ]),
    );
    const c = precacheVersion(
      new Map([
        ['a.js', 'x'],
        ['index.html', 'two'],
      ]),
    );
    expect(a).toBe(b);
    expect(a).not.toBe(c);
  });
});
