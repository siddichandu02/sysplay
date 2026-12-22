/**
 * ShortcutHint: a small keyboard button that opens a card listing the time
 * shortcuts. It opens on click (not hover) so it works the same on touch and
 * keyboard, and closes with Escape, a second click or a click elsewhere.
 * The card only knows the time keys; `onMore` lets the page offer a way on
 * to the full shortcuts sheet without the design system knowing about it.
 */
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { useEffect, useId, useRef, useState } from 'react';
import { motionFor } from './motion';
import { SHORTCUT_HELP } from './timeShortcuts';

/** Props for {@link ShortcutHint}. */
export interface ShortcutHintProps {
  className?: string;
  /** Opens the full list of shortcuts; shows an "All shortcuts" button when given. */
  onMore?: () => void;
}

/** The shortcuts button and its card. */
export function ShortcutHint({ className = '', onMore }: ShortcutHintProps) {
  const id = useId();
  const toggle = useRef<HTMLButtonElement>(null);
  const reduceMotion = useReducedMotion();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return undefined;
    const close = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [open]);

  return (
    <div
      ref={root}
      className={`relative ${className}`}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && open) {
          event.stopPropagation();
          setOpen(false);
        }
      }}
    >
      <button
        ref={toggle}
        type="button"
        aria-expanded={open}
        aria-controls={id}
        aria-label="Keyboard shortcuts"
        onClick={() => setOpen((value) => !value)}
        className="grid size-10 cursor-pointer place-items-center rounded-full border border-line bg-surface text-mist shadow-soft backdrop-blur-xl transition-colors duration-200 hover:text-ink hover:bg-surface-hover"
      >
        <svg viewBox="0 0 24 24" className="size-[1.125rem]" aria-hidden="true" fill="none">
          <rect x="3" y="6" width="18" height="12" rx="3" stroke="currentColor" strokeWidth="1.6" />
          <path
            d="M7 10h.01M10.5 10h.01M14 10h.01M17 10h.01M8 14h8"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
        </svg>
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            id={id}
            role="group"
            aria-label="Keyboard shortcuts"
            initial={{ opacity: 0, y: 6, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 4, scale: 0.98 }}
            transition={motionFor('gentle', reduceMotion)}
            style={{ originX: 1, originY: 1 }}
            className="absolute right-0 bottom-full z-40 mb-2.5 w-60 rounded-soft border border-line bg-raised/95 p-4 shadow-soft backdrop-blur-xl"
          >
            <dl className="grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-2.5 text-sm">
              {SHORTCUT_HELP.map((shortcut) => (
                <div key={shortcut.keys} className="contents">
                  <dt>
                    <kbd className="inline-grid h-6 min-w-6 place-items-center rounded-md border border-line-strong bg-surface px-1.5 font-sans text-xs font-semibold text-ink">
                      {shortcut.keys}
                    </kbd>
                  </dt>
                  <dd className="text-mist">{shortcut.label}</dd>
                </div>
              ))}
            </dl>
            {onMore && (
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  // Focus the toggle first: the sheet hands focus back to whatever had
                  // it, and this button is about to disappear with the card.
                  toggle.current?.focus();
                  onMore();
                }}
                className="mt-4 flex w-full cursor-pointer items-center justify-between rounded-full border border-line px-3.5 py-2 text-sm font-medium text-ink transition-colors duration-200 hover:bg-surface-hover"
              >
                All shortcuts
                <kbd
                  aria-hidden="true"
                  className="inline-grid h-6 min-w-6 place-items-center rounded-md border border-line-strong bg-surface px-1.5 font-sans text-xs font-semibold"
                >
                  ?
                </kbd>
              </button>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
