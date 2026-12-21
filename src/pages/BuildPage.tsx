/**
 * "Design a system" at #/build: the designer with nothing to live up to, and
 * the scenarios below it for learners who want a goal.
 */
import { useReducedMotion } from 'framer-motion';
import { useRef } from 'react';
import { Button } from '../ui/Button';
import { Designer } from './build/Designer';
import { ScenarioList } from './build/ScenarioList';

/** The design page. */
export function BuildPage() {
  const scenarios = useRef<HTMLHeadingElement>(null);
  const reduceMotion = useReducedMotion();
  return (
    <main className="relative mx-auto max-w-[90rem] px-4 pt-6 pb-16 sm:px-6 sm:pt-8">
      {/* The heading lines up with the header; the board takes all the room it can get. */}
      <div className="mx-auto flex max-w-6xl flex-wrap items-end justify-between gap-x-8 gap-y-3 lg:px-6">
        <div>
          <h1 className="text-headline font-semibold">Design a system</h1>
          <p className="mt-2 max-w-[60ch] text-body text-mist">
            Build it, send traffic through it, and find out what gives way first.
          </p>
        </div>
        <Button
          onClick={() => {
            scenarios.current?.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth' });
            scenarios.current?.focus({ preventScroll: true });
          }}
        >
          Try a scenario
        </Button>
      </div>
      <div className="mt-6">
        <Designer />
      </div>
      <section aria-labelledby="scenarios" className="mx-auto mt-16 max-w-6xl sm:mt-24 lg:px-6">
        <h2
          id="scenarios"
          ref={scenarios}
          tabIndex={-1}
          className="scroll-mt-28 text-title font-semibold sm:text-headline"
        >
          Scenarios
        </h2>
        <p className="mt-2 max-w-[60ch] text-body text-mist">
          Five products, each with a budget and a launch day. Your own design stays as it is.
        </p>
        <ScenarioList />
      </section>
    </main>
  );
}
