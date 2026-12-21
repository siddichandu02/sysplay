/**
 * What a scenario asks for, above the board: the goals, checked live against
 * the running design, and the launch that decides. Once a design gets through,
 * the panel says why it worked and offers the next scenario.
 */
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { useRef, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { findLesson, lessonPath } from '../../lessons/registry';
import type { Design } from '../../sim/design';
import type { LaunchState } from '../../sim/launch';
import {
  checkGoals,
  launchProblem,
  nextScenario,
  type GoalStatus,
  type Scenario,
} from '../../sim/scenarios';
import { PROGRESS_PATH, scenarioPath } from '../../shell/routes';
import { AutoHeight } from '../../ui/AutoHeight';
import { Burst } from '../../ui/Burst';
import { Button } from '../../ui/Button';
import { motionFor } from '../../ui/motion';
import { LaunchTrack } from './LaunchTrack';
import { useTrafficValue, type BoardTraffic } from './useBoardTraffic';
import { useLaunchDay } from './useLaunchDay';

/** Props for {@link LaunchPanel}. */
export interface LaunchPanelProps {
  scenario: Scenario;
  design: Design;
  traffic: BoardTraffic;
}

/** Goals on the left, the launch on the right. */
export function LaunchPanel({ scenario, design, traffic }: LaunchPanelProps) {
  const reduceMotion = useReducedMotion();
  const { day, launch } = useLaunchDay(traffic, scenario, design);
  const track = useRef<HTMLDivElement>(null);
  const problem = launchProblem(scenario, design);
  const isRunning = launch?.running ?? false;

  return (
    <section
      aria-label="Goals and launch"
      className="grid gap-x-10 gap-y-5 border-b border-line p-4 sm:p-6 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1fr)]"
    >
      <Goals scenario={scenario} design={design} traffic={traffic} launch={launch} />
      <div ref={track} className="scroll-mt-24">
        <LaunchTrack scenario={scenario} day={day} launch={launch} />
        <div className="mt-4 flex items-start gap-4">
          <span className="relative">
            <Button
              variant="primary"
              accent={launch?.passed ? 'storage' : 'networking'}
              disabled={problem !== null || isRunning}
              onClick={() => {
                day.start(design);
                // The traffic stands still while the board is out of sight.
                track.current?.scrollIntoView({
                  behavior: reduceMotion ? 'auto' : 'smooth',
                  block: 'start',
                });
              }}
            >
              {launch && !isRunning ? 'Launch again' : 'Launch'}
            </Button>
            <Burst trigger={launch?.passed ? 1 : 0} accent="storage" reach={110} />
          </span>
          <div className="min-w-0 flex-1 pt-1">
            <AutoHeight>
              <Verdict scenario={scenario} launch={launch} problem={problem} />
            </AutoHeight>
          </div>
        </div>
      </div>
    </section>
  );
}

/** The goals with a check on each one that is met right now. */
function Goals({
  scenario,
  design,
  traffic,
  launch,
}: LaunchPanelProps & { launch: LaunchState | null }) {
  // One string per goal, so the list only renders when something in it changes.
  const summary = useTrafficValue(traffic, (now) =>
    JSON.stringify(checkGoals(scenario, design, now)),
  );
  const goals = JSON.parse(summary) as readonly GoalStatus[];
  return (
    <ul aria-label="Goals" className="grid content-start gap-3">
      {goals.map((goal) => (
        <Goal key={goal.id} goal={goal} missed={launch?.failure?.goal === goal.id} />
      ))}
    </ul>
  );
}

/** One goal. `missed`: the launch failed on it. */
function Goal({ goal: { label, met, now }, missed }: { goal: GoalStatus; missed: boolean }) {
  const reduceMotion = useReducedMotion();
  return (
    <li className="flex items-baseline gap-3 text-[0.9375rem]">
      <svg viewBox="0 0 20 20" className="size-5 shrink-0 translate-y-1" aria-hidden="true">
        <circle
          cx="10"
          cy="10"
          r="8.5"
          strokeWidth="1.75"
          className={`transition-[fill,stroke] duration-500 ${met ? 'fill-storage/15 stroke-storage' : 'fill-transparent stroke-line-strong'}`}
        />
        <motion.path
          d="M6.2 10.4 L8.9 13 L13.8 7.4"
          fill="none"
          className="stroke-storage"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          initial={false}
          animate={{ pathLength: met ? 1 : 0, opacity: met ? 1 : 0 }}
          transition={motionFor('gentle', reduceMotion)}
        />
      </svg>
      <span className="min-w-0 flex-1">
        {label}
        <span className="sr-only">{met ? ' (met)' : ' (not met)'}</span>
        {missed && <span className="block text-sm text-consensus">Missed at the launch</span>}
      </span>
      <span
        className={`font-display font-semibold whitespace-nowrap tabular transition-colors duration-500 ${met ? 'text-ink' : 'text-consensus'}`}
      >
        {now}
      </span>
    </li>
  );
}

/** What to say next to the button: what is missing, what happens, or how it went. */
function Verdict({
  scenario,
  launch,
  problem,
}: {
  scenario: Scenario;
  launch: LaunchState | null;
  problem: string | null;
}) {
  const reduceMotion = useReducedMotion();
  const next = nextScenario(scenario.id);
  const lesson = findLesson(scenario.lesson);
  const phase = scenario.phases[launch?.phase ?? 0];

  let key = 'ready';
  let headline = 'Goals only count at the launch. Until then, try things out.';
  let detail: string | null = null;
  if (launch?.failure) {
    key = 'failed';
    headline = `It gave way at “${scenario.phases[launch.failure.phase]?.label ?? ''}”.`;
    detail = launch.failure.reason;
  } else if (launch?.running) {
    key = `phase-${launch.phase}`;
    headline = `${phase?.label ?? ''}…`;
  } else if (launch?.passed) {
    key = 'passed';
    headline = 'It held.';
    detail = scenario.takeaway;
  } else if (problem) {
    key = 'problem';
    headline = problem;
  } else if (launch?.stopped) {
    key = 'stopped';
    headline = 'The launch stopped because something was changed on the way.';
  }

  return (
    <div role="status" aria-label="Launch news">
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.div
          key={key}
          initial={{ opacity: 0, y: reduceMotion ? 0 : 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: reduceMotion ? 0 : -8 }}
          transition={motionFor('gentle', reduceMotion)}
          className="text-[0.9375rem] text-pretty"
        >
          <p className={detail ? 'font-display text-lg font-semibold' : 'pt-1 text-mist'}>
            {headline}
          </p>
          {detail && <p className="mt-1 max-w-[60ch] text-mist">{detail}</p>}
          {key === 'passed' && (
            <p className="mt-3">
              <TextLink to={next ? scenarioPath(next.id) : PROGRESS_PATH}>
                {next ? `Next: ${next.title}` : 'See your progress'}
              </TextLink>
            </p>
          )}
          {key === 'failed' && !launch?.running && (
            <p className="mt-2 max-w-[60ch] text-mist">
              {scenario.hint}{' '}
              {lesson && (
                <TextLink to={lessonPath(lesson.id)}>Go to the lesson “{lesson.title}”</TextLink>
              )}
            </p>
          )}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}

/** A link inside running text. */
function TextLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link
      to={to}
      className="rounded font-medium text-ink underline decoration-line-strong underline-offset-4 transition-colors duration-200 hover:decoration-networking"
    >
      {children}
    </Link>
  );
}
