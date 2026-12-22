/**
 * Traffic controls and readouts for the design board: how many requests come
 * in, how many of them only read, and what that does to the answer times, the
 * errors and the bill. The sliders sit above the board, `TrafficBar` with the
 * clock and the key to the dots below it.
 */
import type { ReactNode } from 'react';
import { TRAFFIC_RANGE } from '../../sim/models/designTraffic';
import { formatCount, formatErrors, formatShare } from '../../sim/trafficReport';
import { NumberTicker } from '../../ui/NumberTicker';
import { ShortcutHint } from '../../ui/ShortcutHint';
import { setSheet } from '../../shell/sheets';
import { Slider } from '../../ui/Slider';
import { TimeControlCluster } from '../../ui/TimeControlCluster';
import { useTrafficValue, type BoardTraffic } from './useBoardTraffic';

/** Traffic the slider stops at. The steps grow, because twice as much is what matters. */
const TRAFFIC_STOPS: readonly number[] = [
  TRAFFIC_RANGE.min,
  100,
  200,
  500,
  1000,
  1500,
  2000,
  3000,
  5000,
  7500,
  10_000,
  15_000,
  TRAFFIC_RANGE.max,
];

/** Slowest answers that still feel instant, and those that feel broken, in ms. */
const SLOW_MS = 200;
const TOO_SLOW_MS = 1000;

const formatMs = (ms: number) => `${formatCount(ms)} ms`;
const formatDollars = (dollars: number) => `$${formatCount(dollars)}`;

/** Text color for a number that should stay low. */
function toneFor(value: number, warnAt: number, badAt: number): string {
  if (value >= badAt) return 'text-consensus';
  return value >= warnAt ? 'text-caching' : 'text-ink';
}

/** The stop closest to an amount of traffic. A launch uses amounts in between. */
function stopFor(traffic: number): number {
  let closest = 0;
  TRAFFIC_STOPS.forEach((stop, at) => {
    if (Math.abs(stop - traffic) < Math.abs((TRAFFIC_STOPS[closest] ?? 0) - traffic)) closest = at;
  });
  return closest;
}

/** Props for {@link TrafficSliders}. */
export interface TrafficSlidersProps {
  traffic: BoardTraffic;
  /** Whether the share of reads is given, as in a scenario. */
  fixedReads?: boolean;
}

/** How much traffic comes in, and what kind. */
export function TrafficSliders({ traffic, fixedReads = false }: TrafficSlidersProps) {
  const { model } = traffic.run;
  const requests = useTrafficValue(traffic, (now) => now.traffic);
  const reads = useTrafficValue(traffic, (now) => Math.round(now.readShare * 100));
  const stop = stopFor(requests);
  return (
    <div
      className={`grid grid-cols-1 gap-x-8 gap-y-2 px-3 pt-2 pb-1 sm:px-2 ${fixedReads ? '' : 'sm:grid-cols-[3fr_2fr]'}`}
    >
      <Slider
        label="Traffic"
        min={0}
        max={TRAFFIC_STOPS.length - 1}
        value={stop}
        format={(at) =>
          `${formatCount(at === stop ? requests : (TRAFFIC_STOPS[at] ?? 0))} requests a second`
        }
        onChange={(at) => model.setTraffic(TRAFFIC_STOPS[at] ?? 0)}
      />
      {!fixedReads && (
        <Slider
          label="Only reading"
          min={0}
          max={100}
          step={10}
          value={reads}
          format={(percent) => `${percent}%`}
          onChange={(percent) => model.setReadShare(percent / 100)}
        />
      )}
    </div>
  );
}

/** The four numbers that sum up a design. */
export function TrafficReadouts({ traffic }: { traffic: BoardTraffic }) {
  const { p50Ms, p99Ms, errorShare, costPerMonth } = useTrafficValue(traffic, (now) => now);
  return (
    <dl aria-label="How the design does" className="grid gap-1.5">
      <Readout
        label="Typical answer"
        value={p50Ms}
        format={formatMs}
        tone={toneFor(p50Ms, SLOW_MS, TOO_SLOW_MS)}
      />
      <Readout
        label="Slowest 1% (p99)"
        value={p99Ms}
        format={formatMs}
        tone={toneFor(p99Ms, SLOW_MS, TOO_SLOW_MS)}
      />
      <Readout
        label="Failed requests"
        value={errorShare}
        format={formatErrors}
        tone={errorShare > 0 ? 'text-consensus' : 'text-ink'}
      />
      <Readout label="Cost a month" value={costPerMonth} format={formatDollars} />
    </dl>
  );
}

/** One line of the readouts: what it is on the left, a rolling number on the right. */
function Readout({
  label,
  value,
  format,
  tone = 'text-ink',
}: {
  label: string;
  value: number;
  format: (value: number) => string;
  tone?: string;
}) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="text-sm text-mist">{label}</dt>
      <dd
        className={`font-display text-lg font-semibold whitespace-nowrap transition-colors duration-500 ${tone}`}
      >
        <NumberTicker value={value} format={format} />
      </dd>
    </div>
  );
}

/** Rounds to tens once there are plenty: 221 requests a dot is a false precision. */
const roughly = (count: number) => (count > 20 ? Math.round(count / 10) * 10 : Math.round(count));

/** Play, pause and speed, and what the dots mean. */
export function TrafficBar({ traffic }: { traffic: BoardTraffic }) {
  const perDot = useTrafficValue(traffic, (now) => roughly(now.requestsPerDot));
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-3 px-3 pt-2 pb-2 sm:px-1 sm:pb-0">
      <div className="flex items-center gap-2">
        <TimeControlCluster controls={traffic.run.controls} withReset label="Traffic time" />
        <ShortcutHint onMore={() => setSheet('shortcuts')} />
      </div>
      <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-mist">
        <Key color="var(--sp-networking)">Read</Key>
        <Key color="var(--sp-messaging)">Write</Key>
        <Key color="var(--sp-consensus)">Failed</Key>
        <li className="tabular">One dot is about {formatCount(perDot)} requests</li>
      </ul>
    </div>
  );
}

/** A dot and what it stands for. */
function Key({ color, children }: { color: string; children: ReactNode }) {
  return (
    <li className="flex items-center gap-1.5">
      <span aria-hidden="true" className="size-2 rounded-full" style={{ background: color }} />
      {children}
    </li>
  );
}

/** What one component has to deal with, for the details panel. */
export function PartTrafficDetails({ traffic, id }: { traffic: BoardTraffic; id: string }) {
  const part = useTrafficValue(traffic, (now) => now.parts.get(id));
  if (!part) return null;
  const { kind, load, gets, capacity, waiting, hitShare, down } = part;
  if (kind === 'client') {
    return (
      <dl className="mt-4 grid gap-1">
        <Readout label="Sends a second" value={gets} format={formatCount} />
      </dl>
    );
  }
  return (
    <dl className="mt-4 grid gap-1">
      <Readout label="Gets a second" value={gets} format={formatCount} />
      <Readout label="Can handle" value={capacity} format={formatCount} />
      <Readout
        label="Busy"
        value={down ? 0 : load}
        format={formatShare}
        tone={toneFor(load, 0.8, 1.001)}
      />
      {kind === 'cache' && (
        <Readout label="Reads it answers" value={hitShare} format={formatShare} />
      )}
      {kind !== 'cache' && (
        <Readout
          label={kind === 'queue' ? 'Jobs waiting' : 'Waiting in line'}
          value={waiting}
          format={formatCount}
        />
      )}
    </dl>
  );
}
