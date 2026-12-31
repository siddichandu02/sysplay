/**
 * The story intro: one step at a time, text on one side and the lesson's
 * picture on the other. The text slides in the direction the learner moves
 * and the picture animates between steps. Arrow keys move through the steps
 * when the story has focus, and the furthest step reached is saved.
 */
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { useState, type CSSProperties } from 'react';
import { clamp } from '../../sim/math';
import { accentVar } from '../../ui/accent';
import { Button } from '../../ui/Button';
import { motionFor } from '../../ui/motion';
import { markStoryStep } from '../progress';
import type { LessonContent, LessonMeta } from '../types';

/** Props for {@link StorySection}. */
export interface StorySectionProps {
  lesson: LessonMeta;
  content: LessonContent;
  /** Step to open on (the furthest one reached on an earlier visit). */
  startStep: number;
  /** Called by the last step's button to move on to the sandbox. */
  onFinish: () => void;
}

/** How far the text slides when changing steps, in pixels. */
const SLIDE_PX = 28;

/** The stepped story with its animated picture. */
export function StorySection({ lesson, content, startStep, onFinish }: StorySectionProps) {
  const reduceMotion = useReducedMotion() ?? false;
  const { story, StoryScene } = content;
  const last = story.length - 1;
  const [{ step, direction }, setPosition] = useState({
    step: Math.min(startStep, last),
    direction: 1,
  });
  const current = story[step];
  const spring = motionFor('gentle', reduceMotion);

  function go(next: number) {
    const target = clamp(next, 0, last);
    if (target === step) return;
    setPosition({ step: target, direction: target > step ? 1 : -1 });
    markStoryStep(lesson.id, target);
  }

  if (!current) return null;

  return (
    <div
      className="grid overflow-hidden rounded-panel border border-line bg-surface shadow-soft md:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]"
      style={{ '--story-accent': accentVar(lesson.accent) } as CSSProperties}
      onKeyDown={(event) => {
        if (event.key === 'ArrowRight') go(step + 1);
        else if (event.key === 'ArrowLeft') go(step - 1);
      }}
    >
      <div className="order-2 flex flex-col gap-6 p-6 sm:p-8 md:order-1">
        <ol className="flex gap-1.5" aria-label="Story steps">
          {story.map((each, index) => (
            <li key={each.title} className="flex-1">
              <button
                type="button"
                onClick={() => go(index)}
                aria-label={`Step ${index + 1}: ${each.title}`}
                aria-current={index === step ? 'step' : undefined}
                className="group block w-full cursor-pointer py-2"
              >
                <span className="relative block h-1 overflow-hidden rounded-full bg-line-strong">
                  <motion.span
                    className="absolute inset-y-0 left-0 rounded-full"
                    style={{ background: 'var(--story-accent)' }}
                    initial={false}
                    animate={{ width: index <= step ? '100%' : '0%' }}
                    transition={spring}
                  />
                </span>
              </button>
            </li>
          ))}
        </ol>

        <div className="relative grid min-h-[11rem] sm:min-h-[10rem]" aria-live="polite">
          <AnimatePresence mode="popLayout" initial={false} custom={direction}>
            <motion.div
              key={step}
              custom={direction}
              initial={{ opacity: 0, x: reduceMotion ? 0 : direction * SLIDE_PX }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: reduceMotion ? 0 : direction * -SLIDE_PX }}
              transition={spring}
              className="[grid-area:1/1]"
            >
              <p className="text-sm text-mist tabular">
                Step {step + 1} of {story.length}
              </p>
              <h3 className="mt-2 text-title font-semibold">{current.title}</h3>
              <p className="mt-3 max-w-[46ch] text-body text-mist">{current.body}</p>
            </motion.div>
          </AnimatePresence>
        </div>

        <div className="mt-auto flex items-center gap-2.5">
          <Button variant="ghost" onClick={() => go(step - 1)} disabled={step === 0}>
            Back
          </Button>
          {step < last ? (
            <Button variant="primary" accent={lesson.accent} onClick={() => go(step + 1)}>
              Next
            </Button>
          ) : (
            <Button variant="primary" accent={lesson.accent} onClick={onFinish}>
              Open the sandbox
            </Button>
          )}
        </div>
      </div>

      <div className="dot-grid relative isolate order-1 grid place-items-center border-b border-line p-6 sm:p-10 md:order-2 md:border-b-0 md:border-l">
        <div className="w-full max-w-md">
          <StoryScene step={step} reduceMotion={reduceMotion} />
        </div>
      </div>
    </div>
  );
}
