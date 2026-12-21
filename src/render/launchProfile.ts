/**
 * The shape of a launch: how the traffic of a scenario rises and falls over
 * time, as a curve to draw. The scenario list shows it as a small preview and
 * the scenario page as the track the launch runs along, so a learner sees
 * what is coming before it comes.
 */
import { launchSeconds, peakTraffic, type Scenario } from '../sim/scenarios';

/** Width and height the path is drawn in. Stretch it to any size. */
export const PROFILE_BOX = { width: 240, height: 60 };

/** Share of the launch a change of traffic takes on the curve. */
const RAMP = 0.06;
/** Height of no traffic and of the most there is in this launch, as shares of the box. */
const LOW = 0.2;
const HIGH = 0.92;
/** Height of a launch whose traffic never changes, so it doesn't look like one long peak. */
const LEVEL = 0.6;
/** Points along the curve. */
const SAMPLES = 120;

/** Something that breaks on the way. */
export interface ProfileBreak {
  /** When, as a share of the launch. */
  readonly at: number;
  readonly label: string;
}

/** A curve with everything needed to draw and follow it. */
export interface LaunchProfile {
  /** Height of the curve at a share of the launch; both from 0 to 1. */
  heightAt(share: number): number;
  /** The curve as an SVG path, open at both ends. */
  readonly line: string;
  /** The same, closed along the bottom. */
  readonly area: string;
  /** Where each phase begins and ends, as shares of the launch. */
  readonly spans: readonly { label: string; from: number; to: number }[];
  readonly breaks: readonly ProfileBreak[];
}

/** Starts and ends flat, so ramps join the level stretches without a corner. */
const smooth = (t: number) => t * t * (3 - 2 * t);

/** Works out the curve of a scenario's launch. */
export function launchProfile(scenario: Scenario): LaunchProfile {
  const total = launchSeconds(scenario);
  let seconds = 0;
  const spans = scenario.phases.map(({ label, seconds: length }) => {
    const from = seconds / total;
    seconds += length;
    return { label, from, to: seconds / total };
  });
  const peak = peakTraffic(scenario);
  const isLevel = scenario.phases.every(({ traffic }) => traffic === peak);
  const levels = scenario.phases.map(({ traffic }) =>
    isLevel ? LEVEL : LOW + (HIGH - LOW) * (traffic / peak),
  );

  const heightAt = (share: number) => {
    let height = levels[0] ?? 0;
    spans.forEach(({ from }, at) => {
      if (at === 0 || share <= from) return;
      const target = levels[at] ?? height;
      height += (target - height) * smooth(Math.min(1, (share - from) / RAMP));
    });
    return height;
  };

  const { width, height } = PROFILE_BOX;
  const points = Array.from({ length: SAMPLES + 1 }, (_, at) => {
    const share = at / SAMPLES;
    return `${(share * width).toFixed(1)} ${((1 - heightAt(share)) * height).toFixed(2)}`;
  });
  const line = `M${points.join(' L')}`;
  return {
    heightAt,
    line,
    area: `${line} L${width} ${height} L0 ${height} Z`,
    spans,
    breaks: scenario.phases.flatMap(({ breaks, label }, at) =>
      breaks ? [{ at: spans[at]?.from ?? 0, label }] : [],
    ),
  };
}
