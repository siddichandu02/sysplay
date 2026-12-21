/**
 * What each kind of component can take, and where it sends a request next.
 *
 * These are the traffic rules of the "Design a system" page, apart from the
 * model that runs them (`models/designTraffic.ts`). The model asks the same
 * question for whole streams of requests and for single ones, so the rules
 * are written once, as shares: "80% of reads stop here, the rest go there".
 */
import type { DesignLink, PartKind } from './design';

/** What a component is able to do, and what it costs. */
export interface PartSpec {
  /** Requests a second it can handle. */
  readonly capacity: number;
  /** Time it spends on one request when it isn't busy, in ms. */
  readonly serviceMs: number;
  /** Dollars a month. */
  readonly costPerMonth: number;
}

/**
 * Round numbers in the right proportions to each other: a server does real
 * work per request, a database reads from disk, the rest mostly pass things on.
 */
export const PART_SPECS: Readonly<Record<PartKind, PartSpec>> = {
  // Clients are the visitors themselves: nothing to run, nothing to pay.
  client: { capacity: Infinity, serviceMs: 0, costPerMonth: 0 },
  balancer: { capacity: 20_000, serviceMs: 1, costPerMonth: 20 },
  server: { capacity: 1000, serviceMs: 20, costPerMonth: 40 },
  cache: { capacity: 20_000, serviceMs: 1, costPerMonth: 30 },
  queue: { capacity: 10_000, serviceMs: 2, costPerMonth: 20 },
  database: { capacity: 2000, serviceMs: 8, costPerMonth: 120 },
};

/** Share of reads a warm cache answers by itself. */
export const CACHE_HIT_SHARE = 0.8;

/** Reads look something up; writes change something, so no cache can answer them. */
export type RequestType = 'read' | 'write';

/** What the rules need to know about a component. */
export interface RoutingPart {
  readonly id: string;
  readonly kind: PartKind;
  readonly links: readonly DesignLink[];
  /** Whether clients call it directly, so nobody else can make up for what it lacks. */
  readonly facesClients: boolean;
}

/** What the rules need to know about the rest of the system right now. */
export interface RoutingView {
  part(id: string): RoutingPart | undefined;
  /** Broken, whether or not anyone has noticed. */
  isDown(id: string): boolean;
  /** Broken for long enough that a load balancer's health checks have seen it. */
  isKnownDown(id: string): boolean;
  /** Share of reads this cache answers at the moment, from 0 to 1. */
  hitShare(id: string): number;
}

/** One thing a component does for a request: a call to any one of `links`. */
export interface Call {
  /** The links to choose from, all equally likely. With none, the request fails here. */
  readonly links: readonly DesignLink[];
  /** Share of requests that need this call. */
  readonly chance: number;
}

/** Calls for a server's data: its caches first, then what is behind them. */
function readData(links: Readonly<Record<PartKind, DesignLink[]>>, view: RoutingView): Call[] {
  const { cache: caches, database: databases } = links;
  if (caches.length === 0) return databases.length > 0 ? [{ links: databases, chance: 1 }] : [];

  // Every key lives in one of the caches. A cache with links of its own fetches
  // what it doesn't have; otherwise that is up to the server.
  const up = caches.filter(({ to }) => !view.isDown(to));
  const calls: Call[] = [{ links: up, chance: up.length / caches.length }];
  let missed = 0;
  let isStranded = false;
  for (const { to } of caches) {
    const fetchesItself = (view.part(to)?.links.length ?? 0) > 0;
    if (view.isDown(to)) {
      missed += 1;
      isStranded ||= fetchesItself;
    } else if (!fetchesItself) missed += 1 - view.hitShare(to);
  }
  // Without a database the server works the answer out itself, unless the data
  // sits behind a cache that is gone.
  if (databases.length > 0 || isStranded) {
    calls.push({ links: databases, chance: missed / caches.length });
  }
  return calls;
}

/** Calls for a write: handed to a queue if there is one, stored right away if not. */
function writeData(links: Readonly<Record<PartKind, DesignLink[]>>, view: RoutingView): Call[] {
  if (links.queue.length > 0) return [{ links: links.queue, chance: 1 }];
  if (links.database.length > 0) return [{ links: links.database, chance: 1 }];
  const through = links.cache.filter(({ to }) => (view.part(to)?.links.length ?? 0) > 0);
  return through.length > 0 ? [{ links: through, chance: 1 }] : [];
}

/**
 * Everything a component does for one request of `type`. An empty list means
 * the request is finished here.
 *
 * Components of the same kind share the work evenly; different kinds each
 * have their own job. So a server with two databases uses either, while one
 * with a cache and a database uses the cache first.
 */
export function callsFor(part: RoutingPart, type: RequestType, view: RoutingView): readonly Call[] {
  switch (part.kind) {
    case 'client':
      return [{ links: part.links, chance: 1 }];
    case 'balancer':
      return [{ links: part.links.filter(({ to }) => !view.isKnownDown(to)), chance: 1 }];
    // A queue answers at once. Its servers come and fetch the work later.
    case 'queue':
    case 'database':
      return [];
    case 'cache': {
      // With nothing behind it, a miss goes back to the server that asked, which
      // looks further by itself. A client has nowhere else to look.
      if (part.links.length === 0 && !part.facesClients) return [];
      const passedOn = type === 'read' ? 1 - view.hitShare(part.id) : 1;
      return [{ links: part.links, chance: passedOn }];
    }
    case 'server': {
      const links: Record<PartKind, DesignLink[]> = {
        client: [],
        balancer: [],
        server: [],
        cache: [],
        queue: [],
        database: [],
      };
      for (const link of part.links) {
        const kind = view.part(link.to)?.kind;
        if (kind) links[kind].push(link);
      }
      const services = [...links.balancer, ...links.server];
      const data = type === 'read' ? readData(links, view) : writeData(links, view);
      return services.length > 0 ? [{ links: services, chance: 1 }, ...data] : data;
    }
  }
}
