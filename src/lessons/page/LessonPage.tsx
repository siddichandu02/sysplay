/**
 * The lesson page at #/learn/:id. It finds the lesson in the registry, loads
 * its content chunk and lays out the four parts: story, sandbox, challenges,
 * then recap and quiz, with the chapter rail beside them on wide screens.
 *
 * The page owns the running challenge. The sandbox reports its metrics here;
 * the page checks them against the challenge, shows the result over the
 * sandbox (through ChallengeContext) and saves it when the goal is met.
 * Starting a challenge remounts the sandbox, so every attempt begins from
 * the same fresh, seeded run.
 */
import { useReducedMotion } from 'framer-motion';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import { showToast } from '../../ui/toast';
import { ChallengeContext, type ActiveChallenge } from '../challengeContext';
import { markChallengeDone } from '../progress';
import { findLesson, lessonPath, nextLesson } from '../registry';
import type { ChallengeStatus, LessonContent, LessonEntry } from '../types';
import { useLessonProgress } from '../useProgress';
import { ChallengeSection } from './ChallengeSection';
import { ChapterRail, type Chapter } from './ChapterRail';
import { QuizCard } from './QuizCard';
import { chapterTitleId, scrollToChapter } from './scrollToChapter';
import { StorySection } from './StorySection';
import { useLessonContent } from './useLessonContent';

/** Element ids of the four parts, also used by the chapter rail. */
const CHAPTER_IDS = {
  story: 'lesson-story',
  sandbox: 'lesson-sandbox',
  challenges: 'lesson-challenges',
  recap: 'lesson-recap',
} as const;

/** What the HUD says the moment a challenge starts, before the first report. */
const STARTING_STATUS: ChallengeStatus = { progress: 0, done: false, note: 'Fresh run. Go.' };

/** Route component: looks the lesson up and shows it, or a not-found message. */
export function LessonPage() {
  const { lessonId = '' } = useParams();
  const lesson = findLesson(lessonId);

  useEffect(() => {
    document.title = `${lesson?.title ?? 'Lesson not found'} | SysPlay`;
  }, [lesson]);

  if (!lesson) return <LessonNotFound />;
  // Keyed so moving to another lesson starts with clean state.
  return <LessonLoader key={lesson.id} lesson={lesson} />;
}

/** Loads the content chunk, with a calm placeholder meanwhile. */
function LessonLoader({ lesson }: { lesson: LessonEntry }) {
  const load = useLessonContent(lesson);
  return (
    <main className="relative mx-auto max-w-6xl px-6 pt-10 pb-16 sm:pt-14">
      <LessonHeader lesson={lesson} />
      {load.state === 'ready' ? (
        <LessonBody lesson={lesson} content={load.content} />
      ) : load.state === 'failed' ? (
        <p className="mt-16 max-w-[52ch] text-mist" role="alert">
          This lesson didn’t load. Check your connection and reload the page to try again.
        </p>
      ) : (
        <div className="mt-14 grid gap-6" aria-busy="true" aria-label="Loading lesson">
          <div className="h-80 motion-safe:animate-pulse rounded-panel border border-line bg-surface" />
          <div className="h-96 motion-safe:animate-pulse rounded-panel border border-line bg-surface" />
        </div>
      )}
    </main>
  );
}

/** Title, summary and a link back to the list. */
function LessonHeader({ lesson }: { lesson: LessonEntry }) {
  return (
    <header className="max-w-3xl">
      <Link
        to="/learn"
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
        All lessons
      </Link>
      <h1 className="mt-5 text-headline font-semibold sm:text-display">{lesson.title}</h1>
      <p className="mt-4 max-w-[58ch] text-body text-mist">{lesson.summary}</p>
      <p className="mt-3 text-sm text-mist">About {lesson.minutes} minutes</p>
    </header>
  );
}

/** The four parts and the challenge they share. */
function LessonBody({ lesson, content }: { lesson: LessonEntry; content: LessonContent }) {
  const reduceMotion = useReducedMotion();
  const progress = useLessonProgress(lesson.id);
  const [active, setActive] = useState<{ id: string; status: ChallengeStatus } | null>(null);
  // Bumped on every challenge start so the sandbox remounts with a fresh run.
  const [run, setRun] = useState(0);
  const { Sandbox, challenges } = content;
  const challenge = challenges.find((each) => each.id === active?.id) ?? null;

  const report = useCallback(
    (metrics: unknown) => {
      setActive((old) => {
        if (!old || old.status.done) return old;
        const status = challenges.find((each) => each.id === old.id)?.check(metrics);
        if (!status || sameStatus(status, old.status)) return old;
        return { id: old.id, status };
      });
    },
    [challenges],
  );

  const finishedId = active?.status.done ? active.id : null;
  useEffect(() => {
    if (!finishedId) return;
    markChallengeDone(lesson.id, finishedId);
    const title = challenges.find((each) => each.id === finishedId)?.title ?? 'Challenge';
    showToast({ title: 'Challenge complete', description: title, tone: 'success' });
  }, [finishedId, lesson.id, challenges]);

  const stop = useCallback(() => setActive(null), []);

  function start(id: string) {
    setActive({ id, status: STARTING_STATUS });
    setRun((count) => count + 1);
    scrollToChapter(CHAPTER_IDS.sandbox, reduceMotion);
  }

  const hud = useMemo<ActiveChallenge | null>(
    () =>
      active && challenge
        ? { title: challenge.title, status: active.status, accent: lesson.accent, stop }
        : null,
    [active, challenge, lesson.accent, stop],
  );

  const chapters = useMemo<Chapter[]>(
    () => [
      {
        id: CHAPTER_IDS.story,
        label: 'Story',
        done: progress.storyStep >= content.story.length - 1,
      },
      { id: CHAPTER_IDS.sandbox, label: 'Sandbox', done: false },
      {
        id: CHAPTER_IDS.challenges,
        label: 'Challenges',
        done: challenges.every((each) => progress.challenges.includes(each.id)),
      },
      { id: CHAPTER_IDS.recap, label: 'Recap and quiz', done: progress.quizBest !== null },
    ],
    [progress, content.story.length, challenges],
  );

  const following = nextLesson(lesson.id);

  return (
    <div className="mt-12 grid gap-10 lg:mt-16 lg:grid-cols-[10.5rem_minmax(0,1fr)] lg:gap-12">
      <ChapterRail chapters={chapters} accent={lesson.accent} />

      <div className="grid gap-20 sm:gap-24">
        <Part
          id={CHAPTER_IDS.story}
          title="Story"
          lead="Step through the idea before you touch it."
        >
          <StorySection
            lesson={lesson}
            content={content}
            startStep={progress.storyStep}
            onFinish={() => scrollToChapter(CHAPTER_IDS.sandbox, reduceMotion)}
          />
        </Part>

        <Part
          id={CHAPTER_IDS.sandbox}
          title="Sandbox"
          lead="A live system. Change it, break it, and watch what happens."
        >
          <ChallengeContext.Provider value={hud}>
            <Sandbox key={run} challenge={challenge} report={report} />
          </ChallengeContext.Provider>
        </Part>

        <Part
          id={CHAPTER_IDS.challenges}
          title="Challenges"
          lead="Goals to reach in the sandbox. Starting one gives you a fresh run."
        >
          <ChallengeSection
            lesson={lesson}
            challenges={challenges}
            finished={progress.challenges}
            active={active}
            onStart={start}
            onStop={stop}
          />
        </Part>

        <Part id={CHAPTER_IDS.recap} title="Recap and quiz" lead="What to remember, then check it.">
          <div className="grid gap-6 md:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] md:gap-10">
            <ul className="grid content-start gap-4">
              {content.recap.map((point) => (
                <li key={point} className="flex gap-3 text-body">
                  <span
                    aria-hidden="true"
                    className="mt-[0.6em] size-1.5 shrink-0 rounded-full"
                    style={{ background: `var(--sp-${lesson.accent})` }}
                  />
                  {point}
                </li>
              ))}
            </ul>
            <QuizCard
              lesson={lesson}
              questions={content.quiz}
              best={progress.quizBest}
              after={
                <Link
                  to={following ? lessonPath(following.id) : '/learn'}
                  className="rounded-full px-2 text-[0.9375rem] font-medium text-mist transition-colors duration-200 hover:text-ink"
                >
                  {following ? `Next: ${following.title}` : 'Back to all lessons'}
                </Link>
              }
            />
          </div>
        </Part>
      </div>
    </div>
  );
}

/** One part of the lesson: a heading, a short lead and its content. */
function Part({
  id,
  title,
  lead,
  children,
}: {
  id: string;
  title: string;
  lead: string;
  children: ReactNode;
}) {
  return (
    <section id={id} aria-labelledby={chapterTitleId(id)} className="scroll-mt-28">
      <h2
        id={chapterTitleId(id)}
        tabIndex={-1}
        className="text-title font-semibold sm:text-headline"
      >
        {title}
      </h2>
      <p className="mt-2 mb-7 text-mist">{lead}</p>
      {children}
    </section>
  );
}

/** Shown for a lesson id that isn't in the registry. */
function LessonNotFound() {
  return (
    <main className="relative mx-auto max-w-3xl px-6 pt-16 pb-24">
      <h1 className="text-headline font-semibold">No lesson here</h1>
      <p className="mt-4 text-mist">
        That lesson doesn't exist, or its address changed.{' '}
        <Link to="/learn" className="text-ink underline underline-offset-4">
          See all lessons
        </Link>
        .
      </p>
    </main>
  );
}

function sameStatus(a: ChallengeStatus, b: ChallengeStatus): boolean {
  return a.done === b.done && a.note === b.note && Math.abs(a.progress - b.progress) < 0.005;
}
