/**
 * The learning path at #/learn/path: the lessons as chapters on one trail,
 * with a choice of where to begin for learners who know some of it already.
 * Picking a start dims the chapters before it and moves "Next up" there; the
 * saved progress still decides what counts as finished.
 */
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { learningPath, PATH_STARTS, type PathStart } from '../lessons/path';
import { lessonPath } from '../lessons/registry';
import { useProgressMap } from '../lessons/useProgress';
import { usePageTitle } from '../shell/pageTitle';
import { PROGRESS_PATH } from '../shell/routes';
import { accentVar } from '../ui/accent';
import { ChoiceGroup } from '../ui/ChoiceGroup';
import { ProgressRing } from '../ui/ProgressRing';
import { readPathStart, savePathStart, watchPathStart } from './path/pathStartStore';
import { PathTrail } from './path/PathTrail';

const START_CHOICES = PATH_STARTS.map((start) => ({
  value: start.id,
  label: start.label,
  description: start.description,
}));

/** The learning path page. */
export function PathPage() {
  const [start, setStart] = useState<PathStart>(readPathStart);
  const path = learningPath(useProgressMap(), start);
  const next = path.next;

  usePageTitle('Learning path');
  useEffect(() => watchPathStart(setStart), []);

  const choose = (id: string) => {
    const chosen = PATH_STARTS.find((option) => option.id === id);
    if (!chosen) return;
    setStart(chosen);
    savePathStart(chosen);
  };

  return (
    <main className="relative mx-auto grid max-w-6xl gap-12 px-6 pt-10 pb-16 sm:pt-16 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)] lg:gap-16">
      <div className="lg:sticky lg:top-28 lg:self-start">
        <h1 className="text-headline font-semibold sm:text-display">Learning path</h1>
        <p className="mt-4 max-w-[52ch] text-body text-mist">
          Five chapters, each building on the one before. Already know a part? Tell us where you
          stand and the path starts there.
        </p>
        <ChoiceGroup
          className="mt-8"
          label="What do you know already?"
          choices={START_CHOICES}
          value={start.id}
          onChange={choose}
          accent="messaging"
        />
        <div className="mt-8 flex flex-wrap items-center gap-3">
          {next ? (
            <Link
              to={lessonPath(next.lesson.id)}
              className="inline-flex min-h-11 items-center rounded-full px-5 py-2 text-[0.9375rem] font-medium text-on-accent transition-shadow duration-200"
              style={{
                background: accentVar(next.lesson.accent),
                boxShadow: `inset 0 1px 0 rgb(255 255 255 / 0.35), 0 8px 24px -12px ${accentVar(next.lesson.accent)}`,
              }}
            >
              {next.begun ? 'Continue' : 'Start'} {next.lesson.title}
            </Link>
          ) : (
            <p className="text-body text-ink">Every lesson on your path is finished.</p>
          )}
          <Link
            to={PROGRESS_PATH}
            className="inline-flex h-11 items-center gap-3 rounded-full border border-line bg-surface pr-5 pl-2.5 text-[0.9375rem] font-medium shadow-soft transition-colors duration-200 hover:border-line-strong hover:bg-surface-hover"
          >
            <ProgressRing progress={path.share} done={path.share === 1} size={26} />
            Your progress
          </Link>
        </div>
      </div>
      <PathTrail chapters={path.chapters} nextId={next?.lesson.id ?? null} />
    </main>
  );
}
