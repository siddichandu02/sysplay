/**
 * A scenario at #/build/:scenarioId: what is needed, and the designer to build
 * it with. Each scenario keeps its own design.
 */
import { useEffect } from 'react';
import { Link, useParams } from 'react-router-dom';
import { NotFound } from '../shell/NotFound';
import { findScenario } from '../sim/scenarios';
import { Designer } from './build/Designer';

/** The page of one scenario, or the shared not-found message if there is no such thing. */
export function ScenarioPage() {
  const { scenarioId } = useParams();
  const scenario = findScenario(scenarioId);

  useEffect(() => {
    document.title = `${scenario?.title ?? 'Scenario not found'} | SysPlay`;
  }, [scenario]);

  if (!scenario) {
    return (
      <NotFound
        heading="No scenario here"
        missing="That scenario"
        backTo="/build"
        backLabel="Go to the design board"
      />
    );
  }

  return (
    <main className="relative mx-auto max-w-[90rem] px-4 pt-6 pb-16 sm:px-6 sm:pt-8">
      <div className="mx-auto max-w-6xl lg:px-6">
        <Link
          to="/build"
          className="inline-flex items-center gap-1.5 rounded-full text-sm text-mist transition-colors duration-200 hover:text-ink"
        >
          <svg viewBox="0 0 16 16" className="size-3.5" aria-hidden="true">
            <path
              d="M10 3.5L5.5 8l4.5 4.5"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          Design a system
        </Link>
        <h1 className="mt-3 text-headline font-semibold">{scenario.title}</h1>
        <p className="mt-2 max-w-[68ch] text-body text-mist">{scenario.brief}</p>
      </div>
      <div className="mt-6">
        {/* Keyed, so another scenario starts with its own board and traffic. */}
        <Designer key={scenario.id} scenario={scenario} />
      </div>
    </main>
  );
}
