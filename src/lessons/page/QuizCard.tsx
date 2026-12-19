/**
 * The quiz: one question at a time. Picking an answer locks the choices,
 * marks the right one (and the wrong pick, if it was wrong) and slides the
 * explanation in. After the last question the score rolls up, the best
 * score is saved, and the learner can try again or go on.
 */
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { useState, type ReactNode } from 'react';
import { Burst } from '../../ui/Burst';
import { Button } from '../../ui/Button';
import { motionFor } from '../../ui/motion';
import { NumberTicker } from '../../ui/NumberTicker';
import { recordQuizScore } from '../progress';
import type { LessonMeta, QuizQuestion } from '../types';

/** Props for {@link QuizCard}. */
export interface QuizCardProps {
  lesson: LessonMeta;
  questions: readonly QuizQuestion[];
  /** Best earlier score, shown on the results. */
  best: number | null;
  /** Shown under the results, e.g. a link to the next lesson. */
  after?: ReactNode;
}

interface QuizState {
  index: number;
  /** The choice picked for the current question, or null before answering. */
  picked: number | null;
  correct: number;
}

const START: QuizState = { index: 0, picked: null, correct: 0 };

/** A short multiple-choice quiz with instant feedback. */
export function QuizCard({ lesson, questions, best, after }: QuizCardProps) {
  const reduceMotion = useReducedMotion();
  const spring = motionFor('gentle', reduceMotion);
  const [quiz, setQuiz] = useState(START);
  // Set once the learner has answered, so the page doesn't steal focus as it loads.
  const [started, setStarted] = useState(false);
  const question = questions[quiz.index];
  const finished = !question;
  const perfect = finished && quiz.correct === questions.length;

  function pick(choice: number) {
    if (!question || quiz.picked !== null) return;
    const right = choice === question.answer;
    setStarted(true);
    setQuiz({ ...quiz, picked: choice, correct: quiz.correct + (right ? 1 : 0) });
  }

  function next() {
    const index = quiz.index + 1;
    if (index >= questions.length) recordQuizScore(lesson.id, quiz.correct);
    setQuiz({ index, picked: null, correct: quiz.correct });
  }

  return (
    <div className="relative rounded-panel border border-line bg-surface p-6 shadow-soft backdrop-blur-xl sm:p-8">
      <AnimatePresence mode="wait" initial={false}>
        {question ? (
          <motion.div
            key={quiz.index}
            initial={{ opacity: 0, y: reduceMotion ? 0 : 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: reduceMotion ? 0 : -6 }}
            transition={spring}
          >
            <p className="text-sm text-mist tabular">
              Question {quiz.index + 1} of {questions.length}
            </p>
            <h3
              // The button just pressed is gone, so focus moves on to the new question.
              ref={started && quiz.picked === null ? focusOnce : undefined}
              tabIndex={-1}
              className="mt-2 text-lg leading-snug font-semibold"
            >
              {question.prompt}
            </h3>
            <ul className="mt-5 grid gap-2.5">
              {question.choices.map((choice, index) => (
                <li key={choice}>
                  <Choice
                    text={choice}
                    state={choiceState(index, question.answer, quiz.picked)}
                    onPick={() => pick(index)}
                  />
                </li>
              ))}
            </ul>
            <AnimatePresence>
              {quiz.picked !== null && (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  transition={spring}
                  className="overflow-hidden"
                >
                  <p className="pt-5 text-[0.9375rem] text-mist" role="status">
                    <span className="font-semibold text-ink">
                      {quiz.picked === question.answer ? 'Right. ' : 'Not quite. '}
                    </span>
                    {question.explain}
                  </p>
                  <Button
                    className="mt-5"
                    variant="primary"
                    accent={lesson.accent}
                    onClick={next}
                    autoFocus
                  >
                    {quiz.index + 1 < questions.length ? 'Next question' : 'See your score'}
                  </Button>
                </motion.div>
              )}
            </AnimatePresence>
          </motion.div>
        ) : (
          <motion.div
            key="score"
            initial={{ opacity: 0, scale: reduceMotion ? 1 : 0.97 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={spring}
            className="grid justify-items-start gap-4"
            role="status"
          >
            <p ref={focusOnce} tabIndex={-1} className="text-sm text-mist">
              Your score
            </p>
            <p className="relative font-display text-display leading-none font-semibold">
              <NumberTicker value={quiz.correct} />
              <span className="text-mist"> / {questions.length}</span>
              <Burst trigger={perfect ? 1 : 0} accent={lesson.accent} reach={90} />
            </p>
            <p className="text-mist">
              {perfect
                ? 'Every answer right.'
                : 'Have another look at the sandbox, then try again.'}
              {best !== null && best > quiz.correct && ` Your best is ${best}.`}
            </p>
            <div className="flex flex-wrap items-center gap-3">
              <Button onClick={() => setQuiz(START)}>Try again</Button>
              {after}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/** A ref that focuses its element as it appears, without scrolling the page. */
function focusOnce(element: HTMLElement | null) {
  element?.focus({ preventScroll: true });
}

type ChoiceState = 'open' | 'right' | 'wrong' | 'faded';

function choiceState(index: number, answer: number, picked: number | null): ChoiceState {
  if (picked === null) return 'open';
  if (index === answer) return 'right';
  return index === picked ? 'wrong' : 'faded';
}

const CHOICE_CLASSES: Record<ChoiceState, string> = {
  open: 'border-line hover:border-line-strong hover:bg-surface-hover cursor-pointer',
  right: 'border-storage bg-storage/10',
  wrong: 'border-consensus bg-consensus/10',
  faded: 'border-line opacity-55',
};

const CHOICE_SUFFIX: Record<ChoiceState, string> = {
  open: '',
  right: ', correct answer',
  wrong: ', your answer, wrong',
  faded: '',
};

/** One answer button. */
function Choice({ text, state, onPick }: { text: string; state: ChoiceState; onPick: () => void }) {
  return (
    <button
      type="button"
      onClick={onPick}
      disabled={state !== 'open'}
      aria-label={`${text}${CHOICE_SUFFIX[state]}`}
      className={`flex w-full items-center gap-3 rounded-soft border px-4 py-3 text-left text-[0.9375rem] transition-[background-color,border-color,opacity] duration-300 disabled:cursor-default ${CHOICE_CLASSES[state]}`}
    >
      <span
        aria-hidden="true"
        className={`grid size-5 shrink-0 place-items-center rounded-full border text-[0.7rem] font-bold transition-colors duration-300 ${
          state === 'right'
            ? 'border-storage bg-storage text-on-accent'
            : state === 'wrong'
              ? 'border-consensus bg-consensus text-on-accent'
              : 'border-line-strong'
        }`}
      >
        {state === 'right' ? '✓' : state === 'wrong' ? '×' : ''}
      </span>
      {text}
    </button>
  );
}
