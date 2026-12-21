/**
 * Puts the traffic through a design into words: what is going wrong and which
 * component is behind it, or which one will be the first to fill up. The
 * "Design a system" page shows and reads out the same sentence.
 */
import { designGap, partById, partName, type Design } from './design';
import type { PartTraffic, TrafficSnapshot } from './models/designTraffic';

/** From this load on, a component is worth a warning. */
export const HOT_LOAD = 0.8;
/** Rounds to 100%, so there is nothing "close" about it. */
const FULL_LOAD = 0.995;
/** A hair over full is rounding, not trouble. */
const OVER_LOAD = 1.001;
/** Fewest jobs in a queue that count as a backlog. */
const BACKLOG_JOBS = 100;
/** Errors below this share don't make the headline. */
const ERROR_SHARE = 0.005;

/** How a component copes, from fine to broken. */
export type PartHealth = 'calm' | 'hot' | 'over' | 'down';

/** Whether jobs in a queue pile up faster than they are fetched. */
function isBackedUp(part: PartTraffic): boolean {
  return part.kind === 'queue' && part.waiting > BACKLOG_JOBS && part.gets > part.fetched * 1.01;
}

/** How a component is doing right now. */
export function healthOf(part: PartTraffic): PartHealth {
  if (part.down) return 'down';
  if (part.load > OVER_LOAD || (part.rejected > 0 && part.gets > 0)) return 'over';
  // A line left over from a rush is trouble too, even if the rush has passed.
  if (part.kind !== 'queue' && part.waiting >= part.capacity * 0.05) return 'over';
  return part.load >= HOT_LOAD || isBackedUp(part) ? 'hot' : 'calm';
}

/** A share as a whole percentage. */
export function formatShare(share: number): string {
  return `${Math.round(share * 100)}%`;
}

/** An error rate: small ones keep a decimal, so they never look like zero. */
export function formatErrors(share: number): string {
  const percent = share * 100;
  return percent > 0 && percent < 10 ? `${percent.toFixed(1)}%` : `${Math.round(percent)}%`;
}

/** Requests a second (or a number of jobs) with thousands separators. */
export function formatCount(value: number): string {
  return Math.round(value).toLocaleString('en-US');
}

/** The component that is closest to its limit, or furthest past it. */
export function busiestPart(traffic: TrafficSnapshot): PartTraffic | undefined {
  let busiest: PartTraffic | undefined;
  for (const part of traffic.parts.values()) {
    if (!part.down && part.load > (busiest?.load ?? 0)) busiest = part;
  }
  return busiest;
}

/** One sentence on what is going on. `design` must be the one the traffic runs through. */
export function describeTraffic(design: Design, traffic: TrafficSnapshot): string {
  const nameOf = ({ id }: PartTraffic) => {
    const part = partById(design, id);
    return part ? partName(design, part) : 'A component';
  };
  const parts = [...traffic.parts.values()].filter(({ id }) => partById(design, id));
  const fails = traffic.errorShare > ERROR_SHARE;

  const broken = parts.find(({ down }) => down);
  if (broken && fails) {
    return `${nameOf(broken)} is broken, and ${formatErrors(traffic.errorShare)} of requests fail.`;
  }
  const busiest = busiestPart(traffic);
  if (busiest && busiest.load > OVER_LOAD) {
    return `${nameOf(busiest)} is the bottleneck: it gets ${formatCount(busiest.gets)} requests a second and can handle ${formatCount(busiest.capacity)}.`;
  }
  const backlog = parts.find(isBackedUp);
  if (backlog) {
    return `${nameOf(backlog)} is filling up: jobs arrive faster than its servers fetch them.`;
  }
  const catchingUp = parts.find((part) => part.kind !== 'client' && healthOf(part) === 'over');
  if (catchingUp) return `${nameOf(catchingUp)} is working off the requests that piled up.`;

  const gap = designGap(design);
  if (gap) return gap;
  if (broken) return `${nameOf(broken)} is broken, but every request still gets an answer.`;
  if (fails) return `${formatErrors(traffic.errorShare)} of requests fail.`;
  if (!busiest) return 'Requests reach every component.';
  if (busiest.load >= FULL_LOAD)
    return `${nameOf(busiest)} is at its limit, with no room for more.`;
  if (busiest.load >= HOT_LOAD) {
    return `${nameOf(busiest)} is close to its limit, at ${formatShare(busiest.load)}.`;
  }
  return `Every request gets an answer. ${nameOf(busiest)} is the busiest, at ${formatShare(busiest.load)}.`;
}
