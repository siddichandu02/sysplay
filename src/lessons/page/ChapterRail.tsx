/**
 * The chapter rail beside a lesson on wide screens: the four parts in
 * order, a marker that glides to the part on screen, and a check on parts
 * already finished. Clicking a part scrolls to it. Below the `lg` breakpoint
 * the page is a single column and the rail is hidden.
 */
import { motion, useReducedMotion } from 'framer-motion';
import { useEffect, useState } from 'react';
import { accentVar, type Accent } from '../../ui/accent';
import { motionFor } from '../../ui/motion';
import { scrollToChapter } from './scrollToChapter';

/** One part of the lesson. */
export interface Chapter {
  /** Element id of the chapter's section. */
  id: string;
  label: string;
  done: boolean;
}

/** Props for {@link ChapterRail}. */
export interface ChapterRailProps {
  chapters: readonly Chapter[];
  accent: Accent;
}

/**
 * A chapter counts as current once its top passes this band of the
 * viewport (as a rootMargin): roughly the upper third of the screen.
 */
const CURRENT_BAND = '-30% 0px -60% 0px';

/** Sticky list of the lesson's parts with a gliding "you are here" marker. */
export function ChapterRail({ chapters, accent }: ChapterRailProps) {
  const reduceMotion = useReducedMotion();
  const [current, setCurrent] = useState(chapters[0]?.id ?? '');

  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.find((entry) => entry.isIntersecting);
        if (visible) setCurrent(visible.target.id);
      },
      { rootMargin: CURRENT_BAND },
    );
    chapters.forEach((chapter) => {
      const element = document.getElementById(chapter.id);
      if (element) observer.observe(element);
    });
    return () => observer.disconnect();
  }, [chapters]);

  return (
    <nav aria-label="Lesson parts" className="sticky top-28 hidden self-start lg:block">
      <ol className="relative grid gap-1 border-l border-line">
        {chapters.map((chapter, index) => {
          const here = chapter.id === current;
          return (
            <li key={chapter.id} className="relative">
              {here && (
                <motion.span
                  layoutId="chapter-marker"
                  aria-hidden="true"
                  className="absolute top-1.5 bottom-1.5 -left-px w-0.5 rounded-full"
                  style={{ background: accentVar(accent) }}
                  transition={motionFor('gentle', reduceMotion)}
                />
              )}
              <button
                type="button"
                onClick={() => scrollToChapter(chapter.id, reduceMotion)}
                aria-current={here ? 'location' : undefined}
                className={`flex w-full cursor-pointer items-center gap-3 rounded-r-xl py-2 pr-3 pl-4 text-left text-sm transition-colors duration-300 ${here ? 'text-ink' : 'text-mist hover:text-ink'}`}
              >
                <span className="tabular w-3 text-xs opacity-70">{index + 1}</span>
                <span className="flex-1">{chapter.label}</span>
                {chapter.done && (
                  <motion.svg
                    viewBox="0 0 16 16"
                    className="size-3.5"
                    initial={{ scale: reduceMotion ? 1 : 0.4, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    transition={motionFor('snappy', reduceMotion)}
                    role="img"
                    aria-label="finished"
                  >
                    <path
                      d="M3.5 8.5l3 3 6-7"
                      fill="none"
                      stroke={accentVar(accent)}
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </motion.svg>
                )}
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
