/**
 * The lessons list at #/learn: every lesson from the registry, in order,
 * each as a card that leans toward the pointer and glows in its topic color.
 * Saved progress shows on each card, so a returning learner sees where they
 * left off.
 */
import { motion, useReducedMotion } from 'framer-motion';
import type { CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import { tallyProgress } from '../lessons/achievements';
import { LESSONS, lessonPath } from '../lessons/registry';
import type { LessonEntry } from '../lessons/types';
import { useLessonProgress, useProgressMap } from '../lessons/useProgress';
import { progressLabel } from '../lessons/progress';
import { LEARNING_PATH, PROGRESS_PATH } from '../shell/routes';
import { accentVar } from '../ui/accent';
import { Card } from '../ui/Card';
import { motionFor, STAGGER_SECONDS } from '../ui/motion';
import { ProgressRing } from '../ui/ProgressRing';

/** The lessons page. */
export function LessonsPage() {
  const { lessons } = tallyProgress(useProgressMap());
  return (
    <main className="relative mx-auto max-w-5xl px-6 pt-10 pb-16 sm:pt-16">
      <h1 className="text-headline font-semibold sm:text-display">Lessons</h1>
      <p className="mt-4 max-w-[56ch] text-body text-mist">
        Each lesson is a small system you can run, break and fix. Take them in order; later ones
        build on the words and ideas from earlier ones.
      </p>
      <div className="mt-6 flex flex-wrap gap-3">
        <Link
          to={PROGRESS_PATH}
          className="inline-flex h-11 items-center gap-3 rounded-full border border-line bg-surface pr-5 pl-2.5 text-[0.9375rem] font-medium shadow-soft transition-colors duration-200 hover:border-line-strong hover:bg-surface-hover"
        >
          <ProgressRing
            progress={lessons.have / lessons.need}
            done={lessons.have === lessons.need}
            size={26}
          />
          Your progress
        </Link>
        <Link
          to={LEARNING_PATH}
          className="inline-flex h-11 items-center rounded-full border border-line bg-surface px-5 text-[0.9375rem] font-medium shadow-soft transition-colors duration-200 hover:border-line-strong hover:bg-surface-hover"
        >
          Learning path
        </Link>
      </div>
      <ol className="mt-12 grid gap-5 md:grid-cols-2">
        {LESSONS.map((lesson, index) => (
          <LessonCard key={lesson.id} lesson={lesson} index={index} />
        ))}
      </ol>
    </main>
  );
}

/** One lesson as a tilting card linking to its page. */
function LessonCard({ lesson, index }: { lesson: LessonEntry; index: number }) {
  const reduceMotion = useReducedMotion();
  const progress = useLessonProgress(lesson.id);
  const status = progressLabel(progress);

  return (
    <motion.li
      initial={{ opacity: 0, y: reduceMotion ? 0 : 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ ...motionFor('soft', reduceMotion), delay: index * STAGGER_SECONDS }}
    >
      <Link
        to={lessonPath(lesson.id)}
        className="block h-full rounded-card"
        style={{ '--lesson-accent': accentVar(lesson.accent) } as CSSProperties}
      >
        <Card tilt className="flex h-full flex-col overflow-hidden p-7">
          <span
            aria-hidden="true"
            className="pointer-events-none absolute -top-16 -right-16 -z-10 size-44 rounded-full opacity-25 blur-3xl transition-opacity duration-500 group-hover:opacity-45"
            style={{ background: 'var(--lesson-accent)' }}
          />
          <div className="flex items-center justify-between gap-4 text-sm text-mist">
            <span className="tabular">Lesson {index + 1}</span>
            <span className="flex items-center gap-2">
              <span
                aria-hidden="true"
                className="size-1.5 rounded-full"
                style={{
                  background:
                    status === 'Not started' ? 'var(--sp-line-strong)' : 'var(--lesson-accent)',
                }}
              />
              {status}
            </span>
          </div>
          <h2 className="mt-6 text-title font-semibold">{lesson.title}</h2>
          <p className="mt-2 text-[0.9375rem] text-mist">{lesson.summary}</p>
          {/* Pinned to the bottom so cards side by side line up even when one summary runs longer. */}
          <p className="mt-auto pt-6 text-sm text-mist">About {lesson.minutes} minutes</p>
        </Card>
      </Link>
    </motion.li>
  );
}
