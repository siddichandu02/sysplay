/**
 * The course of a launch as a hill to get over: the curve is the traffic, a
 * crack is something breaking. `LaunchPreview` is the still version for lists;
 * `LaunchTrack` lights up along the curve while the launch runs, and turns red
 * from the point where the design gave way.
 */
import {
  motion,
  useAnimationFrame,
  useMotionValue,
  useReducedMotion,
  useTransform,
} from 'framer-motion';
import { useId, useMemo } from 'react';
import { easeToward } from '../../render/geometry';
import { launchProfile, PROFILE_BOX, type LaunchProfile } from '../../render/launchProfile';
import type { LaunchState } from '../../sim/launch';
import type { Scenario } from '../../sim/scenarios';
import { motionFor } from '../../ui/motion';
import type { LaunchDay } from './useLaunchDay';

/** How calmly the light follows the launch, in ms. Smooths over the ticks. */
const FOLLOW_MS = 90;

/** SVG that stretches to its box without thickening the lines. */
const STRETCHED = {
  viewBox: `0 0 ${PROFILE_BOX.width} ${PROFILE_BOX.height}`,
  preserveAspectRatio: 'none',
  'aria-hidden': true,
} as const;

/** The hill with its cracks, nothing lit. */
function Hill({ profile, id }: { profile: LaunchProfile; id: string }) {
  return (
    <>
      <svg {...STRETCHED} className="absolute inset-0 size-full">
        <defs>
          <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="var(--sp-mist)" stopOpacity="0.26" />
            <stop offset="1" stopColor="var(--sp-mist)" stopOpacity="0.02" />
          </linearGradient>
        </defs>
        <path d={profile.area} fill={`url(#${id})`} />
        <path
          d={profile.line}
          fill="none"
          stroke="var(--sp-mist)"
          strokeOpacity="0.55"
          strokeWidth="1.5"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      {profile.breaks.map(({ at }) => (
        <svg
          key={at}
          viewBox="0 0 12 60"
          preserveAspectRatio="none"
          aria-hidden="true"
          className="absolute bottom-0 w-3 -translate-x-1/2"
          style={{ left: `${at * 100}%`, height: `${profile.heightAt(at) * 100}%` }}
        >
          <path
            d="M7 0 L3 13 L9 24 L4 37 L8 48 L6 60"
            fill="none"
            stroke="var(--sp-consensus)"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
      ))}
    </>
  );
}

/** A small still picture of a launch. Decorative: say what happens in words next to it. */
export function LaunchPreview({
  scenario,
  className = '',
}: {
  scenario: Scenario;
  className?: string;
}) {
  const profile = useMemo(() => launchProfile(scenario), [scenario]);
  return (
    <div className={`relative ${className}`}>
      <Hill profile={profile} id={useId()} />
    </div>
  );
}

/** Props for {@link LaunchTrack}. */
export interface LaunchTrackProps {
  scenario: Scenario;
  day: LaunchDay;
  launch: LaunchState | null;
}

/** The launch as it happens, with the name of every phase under its stretch. */
export function LaunchTrack({ scenario, day, launch }: LaunchTrackProps) {
  const reduceMotion = useReducedMotion();
  const profile = useMemo(() => launchProfile(scenario), [scenario]);
  const id = useId();
  const share = useMotionValue(0);
  const totalMs = launch?.totalMs ?? 1;
  const failedAt = launch?.failure ? launch.failure.atMs / totalMs : null;
  // A launch that was called off has nothing left to show, unless it had failed by then.
  const isLit = launch !== null && !(launch.stopped && !launch.failure);

  useAnimationFrame((_, frameMs) => {
    const target = isLit ? day.elapsedMs() / totalMs : 0;
    // A new launch starts from the left instead of running backwards.
    if (target < share.get() - 0.1) share.set(target);
    else share.set(easeToward(share.get(), target, frameMs, FOLLOW_MS));
  });

  const litWidth = useTransform(share, (at) => Math.min(at, failedAt ?? 1) * PROFILE_BOX.width);
  const failedWidth = useTransform(
    share,
    (at) => Math.max(0, at - (failedAt ?? 1)) * PROFILE_BOX.width,
  );
  const left = useTransform(share, (at) => `${at * 100}%`);
  const top = useTransform(share, (at) => `${(1 - profile.heightAt(at)) * 100}%`);
  const lit = launch?.passed ? 'var(--sp-storage)' : 'var(--sp-networking)';

  return (
    <div>
      <div className="relative h-20 sm:h-24">
        <Hill profile={profile} id={`${id}-hill`} />
        <svg {...STRETCHED} className="absolute inset-0 size-full">
          <defs>
            <clipPath id={`${id}-lit`}>
              <motion.rect x="0" y="0" height={PROFILE_BOX.height} width={litWidth} />
            </clipPath>
            <clipPath id={`${id}-failed`}>
              <motion.rect
                x={(failedAt ?? 1) * PROFILE_BOX.width}
                y="0"
                height={PROFILE_BOX.height}
                width={failedWidth}
              />
            </clipPath>
          </defs>
          {[
            { part: 'lit', color: lit },
            { part: 'failed', color: 'var(--sp-consensus)' },
          ].map(({ part, color }) => (
            <g
              key={part}
              clipPath={`url(#${id}-${part})`}
              style={{ color, transition: 'color 600ms' }}
            >
              <path d={profile.area} fill="currentColor" fillOpacity="0.2" />
              <path
                d={profile.line}
                fill="none"
                stroke="currentColor"
                strokeWidth="2.5"
                vectorEffect="non-scaling-stroke"
              />
            </g>
          ))}
        </svg>
        <motion.span
          aria-hidden="true"
          className="absolute size-3 -translate-1/2 rounded-full"
          style={{
            left,
            top,
            background: failedAt === null ? lit : 'var(--sp-consensus)',
            boxShadow: `0 0 0 5px color-mix(in srgb, ${failedAt === null ? lit : 'var(--sp-consensus)'} 22%, transparent), 0 0 22px ${failedAt === null ? lit : 'var(--sp-consensus)'}`,
          }}
          initial={false}
          animate={{ opacity: isLit ? 1 : 0, scale: isLit ? 1 : 0.4 }}
          transition={motionFor('gentle', reduceMotion)}
        />
      </div>
      <ol
        aria-label="What happens at the launch"
        className="mt-2 grid gap-2 text-xs leading-snug sm:text-[0.8125rem]"
        style={{
          gridTemplateColumns: profile.spans
            .map(({ from, to }) => `minmax(0, ${to - from}fr)`)
            .join(' '),
        }}
      >
        {profile.spans.map(({ label }, at) => {
          const isNow = launch?.running === true && launch.phase === at;
          const isFailed = launch?.failure?.phase === at;
          return (
            <li
              key={label}
              aria-current={isNow ? 'step' : undefined}
              className={`text-balance transition-colors duration-500 ${isFailed ? 'text-consensus' : isNow ? 'text-ink' : 'text-mist'}`}
            >
              {label}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
