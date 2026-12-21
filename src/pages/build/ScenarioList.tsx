/**
 * The list of scenarios under the design board. Every row shows the shape of
 * its launch, so the calm ones and the wild ones can be told apart at a glance.
 */
import { Link } from 'react-router-dom';
import { useLessonProgress } from '../../lessons/useProgress';
import { scenarioPath } from '../../shell/routes';
import { peakTraffic, SCENARIO_PROGRESS_ID, SCENARIOS } from '../../sim/scenarios';
import { formatCount } from '../../sim/trafficReport';
import { ProgressRing } from '../../ui/ProgressRing';
import { LaunchPreview } from './LaunchTrack';

/** All scenarios, each a link to its page. */
export function ScenarioList() {
  const { challenges: finished } = useLessonProgress(SCENARIO_PROGRESS_ID);
  return (
    <ol className="mt-8 overflow-hidden rounded-card border border-line bg-surface shadow-soft backdrop-blur-xl">
      {SCENARIOS.map((scenario) => {
        const done = finished.includes(scenario.id);
        return (
          <li key={scenario.id} className="border-line not-first:border-t">
            <Link
              to={scenarioPath(scenario.id)}
              className="group grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-4 gap-y-4 px-5 py-5 -outline-offset-4 transition-colors duration-300 hover:bg-surface-hover sm:gap-x-6 sm:px-7 md:grid-cols-[auto_minmax(0,1fr)_15rem]"
            >
              <ProgressRing progress={0} done={done} accent="storage" size={36} />
              <span>
                <span className="block font-display text-xl font-semibold">
                  {scenario.title}
                  {done && <span className="sr-only"> (finished)</span>}
                </span>
                <span className="mt-1 block text-[0.9375rem] text-mist">
                  Up to {formatCount(peakTraffic(scenario))} requests a second for $
                  {formatCount(scenario.budget)} a month
                </span>
              </span>
              <LaunchPreview
                scenario={scenario}
                className="col-span-2 h-12 opacity-70 transition-opacity duration-500 group-hover:opacity-100 md:col-span-1"
              />
            </Link>
          </li>
        );
      })}
    </ol>
  );
}
