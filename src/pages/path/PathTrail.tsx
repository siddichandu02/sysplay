/**
 * The trail on the learning path page: every chapter with its lessons as
 * stops on one vertical line. The line is lit in each lesson's color up to
 * where the learner got, dashed across chapters they chose to skip, and a
 * "Next up" marker glides to the lesson to do next whenever that changes.
 */
import { motion, useReducedMotion } from 'framer-motion';
import type { CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import type { PathChapter, PathLesson } from '../../lessons/path';
import { lessonPath } from '../../lessons/registry';
import { accentVar } from '../../ui/accent';
import { motionFor } from '../../ui/motion';

/** Props for {@link PathTrail}. */
export interface PathTrailProps {
  chapters: readonly PathChapter[];
  /** Id of the lesson to do next, or null when everything is done. */
  nextId: string | null;
}

/** All chapters as one trail. */
export function PathTrail({ chapters, nextId }: PathTrailProps) {
  return (
    <ol className="grid gap-14 sm:gap-16">
      {chapters.map((chapter) => (
        <ChapterBlock key={chapter.id} chapter={chapter} nextId={nextId} />
      ))}
    </ol>
  );
}

/** How many lessons, in words. */
function lessonCount(count: number): string {
  return count === 1 ? 'One lesson' : `${count} lessons`;
}

/** One chapter: its heading and its stops. */
function ChapterBlock({ chapter, nextId }: { chapter: PathChapter; nextId: string | null }) {
  const finished = chapter.entries.filter((entry) => entry.finished).length;
  return (
    <li
      aria-labelledby={`chapter-${chapter.id}`}
      className={`transition-opacity duration-500 ${chapter.skippable ? 'opacity-60' : ''}`}
      style={{ '--chapter-accent': accentVar(chapter.accent) } as CSSProperties}
    >
      <div className="grid grid-cols-[3rem_1fr] items-start gap-x-4 sm:grid-cols-[4rem_1fr] sm:gap-x-6">
        <span
          aria-hidden="true"
          className="font-display text-[2.75rem] leading-none font-semibold text-[var(--chapter-accent)] tabular sm:text-[3.5rem]"
        >
          {chapter.number}
        </span>
        <div>
          <h2 id={`chapter-${chapter.id}`} className="text-title font-semibold">
            <span className="sr-only">Chapter {chapter.number}: </span>
            {chapter.title}
          </h2>
          <p className="mt-2 max-w-[52ch] text-[0.9375rem] text-mist">{chapter.outcome}</p>
          <p className="mt-3 text-sm text-mist">
            {lessonCount(chapter.entries.length)}, about {chapter.minutes} minutes
            {finished > 0 && `, ${finished} finished`}
            {chapter.skippable && (
              <span className="ml-2 inline-block rounded-full border border-line px-2.5 py-0.5 text-xs">
                You can skip this
              </span>
            )}
          </p>
        </div>
      </div>
      <ol className="mt-6">
        {chapter.entries.map((entry, index) => (
          <Stop
            key={entry.lesson.id}
            entry={entry}
            isNext={entry.lesson.id === nextId}
            isLast={index === chapter.entries.length - 1}
          />
        ))}
      </ol>
    </li>
  );
}

/** Where a stop stands, in words for screen readers and the status line. */
function stopStatus(entry: PathLesson, isNext: boolean): string {
  if (entry.finished) return 'Finished';
  if (isNext) return entry.begun ? 'Next up, started' : 'Next up';
  if (entry.begun) return 'Started';
  return entry.skippable ? 'Optional' : 'Not started';
}

/** One lesson on the trail. */
function Stop({ entry, isNext, isLast }: { entry: PathLesson; isNext: boolean; isLast: boolean }) {
  const reduceMotion = useReducedMotion();
  const { lesson, finished, begun, skippable } = entry;
  const status = stopStatus(entry, isNext);
  const accent = accentVar(lesson.accent);

  return (
    <li className="relative grid grid-cols-[3rem_1fr] gap-x-4 sm:grid-cols-[4rem_1fr] sm:gap-x-6">
      {/* The line down to the next stop. Lit once this lesson is finished. */}
      {!isLast && (
        <span
          aria-hidden="true"
          className={`absolute top-7 bottom-[-0.25rem] left-[1.5rem] w-0.5 -translate-x-1/2 rounded-full transition-[background,opacity,box-shadow] duration-700 sm:left-[2rem] ${
            skippable ? 'opacity-70' : ''
          }`}
          style={{
            background: finished
              ? accent
              : skippable
                ? 'repeating-linear-gradient(to bottom, var(--sp-line-strong) 0 5px, transparent 5px 11px)'
                : 'var(--sp-line-strong)',
            boxShadow: finished
              ? `0 0 12px color-mix(in srgb, ${accent} 55%, transparent)`
              : 'none',
          }}
        />
      )}
      <span aria-hidden="true" className="relative mt-3 grid h-5 place-items-center">
        {isNext && !reduceMotion && (
          <motion.span
            className="absolute size-5 rounded-full"
            style={{ background: accent }}
            animate={{ scale: [1, 2.1], opacity: [0.35, 0] }}
            transition={{ duration: 2.2, repeat: Infinity, ease: 'easeOut' }}
          />
        )}
        <span
          className="relative grid size-5 place-items-center rounded-full border-2 transition-[background-color,border-color] duration-500"
          style={{
            borderColor: finished || isNext || begun ? accent : 'var(--sp-line-strong)',
            borderStyle: skippable && !finished && !begun ? 'dashed' : 'solid',
            background: finished ? accent : 'var(--sp-base)',
          }}
        >
          {finished ? (
            <svg viewBox="0 0 16 16" className="size-3 text-on-accent" fill="none">
              <path
                d="M3.5 8.5l3 3 6-7"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          ) : (
            (begun || isNext) && (
              <span className="size-2 rounded-full" style={{ background: accent }} />
            )
          )}
        </span>
      </span>
      <Link
        to={lessonPath(lesson.id)}
        className="group relative mb-2 block rounded-soft px-4 py-3 transition-colors duration-300 hover:bg-surface-hover sm:-ml-2"
      >
        {isNext && (
          <motion.span
            layoutId="path-next"
            aria-hidden="true"
            className="absolute inset-0 -z-10 rounded-soft border bg-surface shadow-soft backdrop-blur-xl"
            style={{ borderColor: `color-mix(in srgb, ${accent} 40%, transparent)` }}
            transition={motionFor('soft', reduceMotion)}
          />
        )}
        <span className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <span className="text-[1.0625rem] font-semibold text-ink">
            <span className="mr-2 text-mist tabular">{entry.number}.</span>
            {lesson.title}
          </span>
          <span
            className="text-sm"
            style={{ color: isNext || finished ? accent : 'var(--sp-mist)' }}
          >
            {status}
          </span>
        </span>
        <span className="mt-1 block max-w-[58ch] text-[0.9375rem] text-mist">{lesson.summary}</span>
      </Link>
    </li>
  );
}
