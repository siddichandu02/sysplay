/**
 * SandboxFrame: the shared shell around every lesson's simulation, so each
 * lesson only builds its scene and its knobs.
 *
 *   ┌───────────────── stage ────────────────┬──── panel ────┐
 *   │ (challenge HUD)                        │ sliders,      │
 *   │                                        │ buttons       │
 *   │          canvas / scene                │               │
 *   │                                        │               │
 *   │ [time controls]          [shortcuts]   │               │
 *   │ readouts                               │               │
 *   └────────────────────────────────────────┴───────────────┘
 *
 * On wide screens the stage column sticks below the header while the panel
 * scrolls past, so a long panel never leaves the learner tweaking knobs
 * without seeing the result; the readouts sit under the scene for the same
 * reason. On phones everything stacks: stage, panel, then readouts. The frame is a labelled,
 * focusable region that owns the time shortcuts (Space, period, [ ], R) and
 * a calmed-down live region, so keyboard and screen reader users get the same
 * sandbox as everyone else.
 */
import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import { useTimeState } from '../render/useTimeControls';
import type { TimeControls } from '../sim/timeControls';
import { accentVar, type Accent } from '../ui/accent';
import { ShortcutHint } from '../ui/ShortcutHint';
import { TimeControlCluster } from '../ui/TimeControlCluster';
import { useTimeShortcuts } from '../ui/timeShortcuts';
import { useActiveChallenge } from './challengeContext';
import { ChallengeHud } from './ChallengeHud';
import { useCalmText } from './useCalmText';

/** Props for {@link SandboxFrame}. */
export interface SandboxFrameProps {
  /** Names the sandbox for screen readers, e.g. "Load balancer sandbox". */
  label: string;
  controls: TimeControls;
  accent: Accent;
  /** The simulation itself, usually a canvas plus any invisible buttons over it. */
  stage: ReactNode;
  /** Width / height of the stage, so the canvas keeps its shape. */
  aspect: number;
  /** Knobs and actions beside (or under) the stage. */
  panel: ReactNode;
  /** Numbers that summarise what is happening, under the knobs. */
  readouts?: ReactNode;
  /** A sentence or two describing the simulation right now, read out politely. */
  narration: string;
}

/** How far below the viewport top the stage sticks: clear of the sticky site header. */
const STAGE_STICKY_TOP = 'lg:top-24';

/** The lesson sandbox layout, time bar, shortcuts and challenge HUD. */
export function SandboxFrame({
  label,
  controls,
  accent,
  stage,
  aspect,
  panel,
  readouts,
  narration,
}: SandboxFrameProps) {
  const root = useRef<HTMLElement>(null);
  // One sandbox per lesson page, so it may also take shortcuts from the page itself.
  useTimeShortcuts(controls, root, { global: true });
  const { playing } = useTimeState(controls);
  const challenge = useActiveChallenge();
  const spoken = useCalmText(
    [playing ? '' : 'Paused.', challenge?.status.note ?? '', narration].filter(Boolean).join(' '),
  );

  // Starting a challenge remounts the sandbox further up the page. Bring the
  // keyboard along, so the next Tab lands on the sandbox's own controls.
  const challenged = useRef(challenge !== null);
  useEffect(() => {
    if (challenged.current) root.current?.focus({ preventScroll: true });
  }, []);

  return (
    <section
      ref={root}
      aria-label={label}
      tabIndex={-1}
      className="grid grid-cols-1 overflow-clip rounded-panel border border-line bg-surface shadow-soft backdrop-blur-xl lg:grid-cols-[minmax(0,1.65fr)_minmax(17rem,1fr)]"
      style={{ '--sandbox-accent': accentVar(accent) } as CSSProperties}
    >
      <div className="dot-grid relative isolate border-b border-line lg:border-r lg:border-b-0">
        <div className={`relative lg:sticky ${STAGE_STICKY_TOP}`}>
          {/* On phones the HUD sits above the scene; from sm up it floats over its top-left corner. */}
          <div className="pointer-events-none relative z-10 flex px-3 sm:absolute sm:top-4 sm:left-4 sm:px-0">
            <div className="pointer-events-auto max-w-full">
              <ChallengeHud onClose={() => root.current?.focus({ preventScroll: true })} />
            </div>
          </div>
          <div className="relative mx-auto w-full max-w-[52rem]" style={{ aspectRatio: aspect }}>
            {stage}
          </div>
          <div className="flex items-center justify-between gap-3 px-3 pb-3 sm:px-4 sm:pb-4">
            <TimeControlCluster controls={controls} withReset label={`${label} time`} />
            <ShortcutHint />
          </div>
          {readouts && <div className="hidden px-4 pt-2 pb-5 lg:block">{readouts}</div>}
        </div>
      </div>

      <div className="grid content-start gap-7 p-5 sm:p-7">
        {panel}
        {/* Readouts render twice; only one is ever displayed, so screen readers hear one. */}
        {readouts && <div className="lg:hidden">{readouts}</div>}
      </div>

      <p className="sr-only" aria-live="polite">
        {spoken}
      </p>
    </section>
  );
}
