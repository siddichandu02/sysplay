/**
 * Turns the rate limiter's snapshots into what the lesson page and the
 * readouts need: the challenge metrics (how the latest edge burst and burst
 * went, how long spiky traffic has run on the current settings) and the
 * numbers the panel shows. Kept apart from the sandbox component so the
 * rules are plain code with tests.
 */
import { busiestSecond, type LimiterSnapshot } from '../../sim/models/rateLimiter';
import type { RateLimitMetrics } from './challenges';

/** How often metrics go out, in real milliseconds. */
export const REPORT_INTERVAL_MS = 250;
/**
 * An edge burst lands within two seconds of being sent; leaky bucket
 * stragglers are out a second or so later. The burst counts as over then.
 */
export const EDGE_WATCH_MS = 3500;
/** A drop this recent (sim time) counts as "dropping now". */
const RECENT_DROP_MS = 2000;

/** One report: the metrics plus what the readouts show. */
export interface LimiterReport {
  metrics: RateLimitMetrics;
  /** Share of requests turned away in the last few seconds, 0 to 1. */
  rejectedShare: number;
  /** Most let through in any second of the last few. */
  busiest: number;
  serverDrops: number;
  /** True if the server dropped anything in the last couple of seconds. */
  dropping: boolean;
  p99Ms: number;
}

/** Keeps the clocks and records behind the metrics. Mutated only through its methods. */
export interface LimiterTracker {
  /** Notes a snapshot; returns a report when one is due, else null. */
  observe(snapshot: LimiterSnapshot, frameMs: number): LimiterReport | null;
  /** Call just before sending an edge burst, with the snapshot from then. */
  markEdge(before: LimiterSnapshot): void;
  /** Call just before sending a burst, with the snapshot from then. */
  markBurst(before: LimiterSnapshot): void;
  reset(): void;
}

interface EdgeRecord {
  atMs: number;
  limit: number | null;
  algorithm: LimiterSnapshot['algorithm'];
  peak: number;
}

interface SpikyRecord {
  settings: string;
  atMs: number;
  drops: number;
  offered: number;
  rejected: number;
}

/** The settings a spiky run is judged on; changing any of them starts it over. */
const settingsKey = (s: LimiterSnapshot) => `${s.algorithm}|${s.limit}|${s.burst}|${s.traffic}`;

/** Creates a tracker with nothing recorded. */
export function createLimiterTracker(): LimiterTracker {
  let sinceReportMs = 0;
  let lastDrops = 0;
  let lastDropAtMs = -Infinity;
  let edge: EdgeRecord | null = null;
  let burstLimit: number | null = null;
  let spiky: SpikyRecord | null = null;

  function follow(snapshot: LimiterSnapshot): void {
    const { timeMs } = snapshot;
    if (snapshot.serverDrops > lastDrops) lastDropAtMs = timeMs;
    lastDrops = snapshot.serverDrops;

    if (edge && timeMs - edge.atMs <= EDGE_WATCH_MS) {
      if (snapshot.limit !== edge.limit || snapshot.algorithm !== edge.algorithm) edge.limit = null;
      edge.peak = Math.max(edge.peak, busiestSecond(snapshot.decisions, edge.atMs));
    }
    if (burstLimit !== null && snapshot.limit !== burstLimit) burstLimit = null;

    if (!snapshot.spiky) spiky = null;
    else if (!spiky || spiky.settings !== settingsKey(snapshot)) {
      spiky = {
        settings: settingsKey(snapshot),
        atMs: timeMs,
        drops: snapshot.serverDrops,
        offered: snapshot.offered,
        rejected: snapshot.rejected,
      };
    }
  }

  function metricsFor(s: LimiterSnapshot): RateLimitMetrics {
    const edgeAge = edge ? s.timeMs - edge.atMs : 0;
    return {
      algorithm: s.algorithm,
      limit: s.limit,
      burst: s.burst,
      traffic: s.traffic,
      spiky: s.spiky,
      edgePhase: edge ? (edgeAge > EDGE_WATCH_MS ? 'over' : 'running') : 'none',
      edgeProgress: edge ? Math.min(edgeAge / EDGE_WATCH_MS, 1) : 0,
      edgePeak: edge?.peak ?? 0,
      edgeLimit: edge?.limit ?? null,
      burstSent: s.lastBurst.sent,
      burstAllowed: s.lastBurst.allowed,
      burstRejected: s.lastBurst.rejected,
      burstPending: s.lastBurst.pending,
      burstMaxWaitMs: s.lastBurst.maxWaitMs,
      burstLimit,
      spikySeconds: spiky ? (s.timeMs - spiky.atMs) / 1000 : 0,
      spikyServerDrops: spiky ? s.serverDrops - spiky.drops : 0,
      spikyOffered: spiky ? s.offered - spiky.offered : 0,
      spikyRejected: spiky ? s.rejected - spiky.rejected : 0,
    };
  }

  return {
    observe(snapshot, frameMs) {
      follow(snapshot);
      sinceReportMs += frameMs;
      if (sinceReportMs < REPORT_INTERVAL_MS) return null;
      sinceReportMs = 0;
      const { decisions } = snapshot;
      const rejected = decisions.filter((decision) => !decision.allowed).length;
      return {
        metrics: metricsFor(snapshot),
        rejectedShare: decisions.length > 0 ? rejected / decisions.length : 0,
        busiest: busiestSecond(decisions),
        serverDrops: snapshot.serverDrops,
        dropping: snapshot.timeMs - lastDropAtMs < RECENT_DROP_MS,
        p99Ms: snapshot.p99Ms,
      };
    },
    markEdge(before) {
      edge = { atMs: before.timeMs, limit: before.limit, algorithm: before.algorithm, peak: 0 };
    },
    markBurst(before) {
      burstLimit = before.limit;
    },
    reset() {
      sinceReportMs = 0;
      lastDrops = 0;
      lastDropAtMs = -Infinity;
      edge = null;
      burstLimit = null;
      spiky = null;
    },
  };
}
