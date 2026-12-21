/**
 * Everything the learner has done, at #/learn/progress: the map of lessons and
 * scenarios with the finished ones lit, and the achievements below it.
 */
import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { ACHIEVEMENTS, tallyProgress, type Count } from '../lessons/achievements';
import { useProgressMap } from '../lessons/useProgress';
import { Card } from '../ui/Card';
import { Badge } from './progress/Badge';
import { mapStops } from './progress/mapStops';
import { ProgressMap } from './progress/ProgressMap';

const outOf = ({ have, need }: Count, what: string) => `${have} of ${need} ${what}`;

/** The progress page. */
export function ProgressPage() {
  const map = useProgressMap();
  const tally = tallyProgress(map);
  const { lessons, challenges, scenarios } = tally;
  const stops = mapStops(map);
  const next = stops.find(({ finished }) => !finished);
  const hasBegun = lessons.have + challenges.have + scenarios.have > 0;
  const badges = ACHIEVEMENTS.map((achievement) => ({
    achievement,
    count: achievement.count(tally),
  }));
  const earned = badges.filter(({ count }) => count.have >= count.need).length;

  useEffect(() => {
    document.title = 'Your progress | SysPlay';
  }, []);

  return (
    <main className="relative mx-auto max-w-[76rem] px-4 pt-10 pb-16 sm:px-6 sm:pt-16">
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-6 px-2">
        <div>
          <h1 className="text-headline font-semibold sm:text-display">Your progress</h1>
          <p className="mt-4 max-w-[58ch] text-body text-mist">
            {hasBegun
              ? `${outOf(lessons, 'lessons')}, ${outOf(challenges, 'challenges')} and ${outOf(scenarios, 'scenarios')} finished.`
              : 'It’s still dark in here. Finish a lesson, and its lamp lights the way to the next one.'}
          </p>
        </div>
        {next && (
          <Link
            to={next.path}
            className="inline-flex min-h-11 items-center rounded-full bg-networking px-5 py-2 text-[0.9375rem] font-medium text-on-accent shadow-[inset_0_1px_0_rgb(255_255_255/0.35),0_8px_24px_-12px_var(--sp-networking)] transition-shadow duration-200 hover:shadow-[inset_0_1px_0_rgb(255_255_255/0.35),0_10px_32px_-8px_var(--sp-networking)]"
          >
            {hasBegun ? 'Continue with' : 'Start with'} {next.title}
          </Link>
        )}
      </div>
      <Card radius="panel" className="mt-10 px-2 pt-6 pb-2 sm:px-5 sm:pt-8">
        <ProgressMap stops={stops} nextId={next?.id ?? null} />
      </Card>
      <section aria-labelledby="achievements" className="mt-16 px-2 sm:mt-20">
        <h2 id="achievements" className="text-title font-semibold sm:text-headline">
          Achievements
        </h2>
        <p className="mt-2 text-body text-mist">
          {earned} of {badges.length} earned.
        </p>
        <ul className="mt-8 grid gap-x-10 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
          {badges.map(({ achievement, count }) => (
            <Badge key={achievement.id} achievement={achievement} count={count} />
          ))}
        </ul>
      </section>
    </main>
  );
}
