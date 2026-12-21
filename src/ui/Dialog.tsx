/**
 * Dialog: a modal panel over a soft frosted backdrop, used by the command
 * palette and the shortcuts sheet.
 *
 * It does the parts every modal needs: Escape and a click on the backdrop
 * close it, Tab stays inside, the page behind doesn't scroll, and focus goes
 * back to wherever it was when the dialog closes. The panel drops in from a
 * little above on a spring, so it reads as coming forward rather than
 * appearing.
 *
 * Focus goes back the moment the dialog starts closing, not after its exit
 * animation: an action in the dialog may open a page, which then moves focus
 * to its own heading, and that must win.
 */
import { AnimatePresence, motion, useIsPresent, useReducedMotion } from 'framer-motion';
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { durations, easings, motionFor } from './motion';

/** Props for {@link Dialog}. */
export interface DialogProps {
  open: boolean;
  onClose: () => void;
  /** Accessible name of the dialog. */
  label: string;
  /** Classes for the panel: width, padding. */
  className?: string;
  children: ReactNode;
}

/** How far above its place the panel starts, in pixels. */
const DROP_PX = 10;

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), textarea, select, [tabindex]:not([tabindex="-1"])';

/** A modal dialog that animates in and out. */
export function Dialog({ open, onClose, label, className = '', children }: DialogProps) {
  return (
    <AnimatePresence>
      {open && (
        <DialogBody onClose={onClose} label={label} className={className}>
          {children}
        </DialogBody>
      )}
    </AnimatePresence>
  );
}

/** The mounted dialog; split out so its effects run only while open. */
function DialogBody({ onClose, label, className, children }: Omit<DialogProps, 'open'>) {
  const reduceMotion = useReducedMotion();
  const panel = useRef<HTMLDivElement>(null);
  const isPresent = useIsPresent();
  const [before] = useState(() =>
    document.activeElement instanceof HTMLElement ? document.activeElement : null,
  );

  useEffect(() => {
    if (!isPresent) return undefined;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    // Focus the first field, or the panel itself.
    const first = panel.current?.querySelector<HTMLElement>(FOCUSABLE);
    (first ?? panel.current)?.focus();
    return () => {
      document.body.style.overflow = overflow;
      before?.focus({ preventScroll: true });
    };
  }, [isPresent, before]);

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      onClose();
      return;
    }
    if (event.key !== 'Tab' || !panel.current) return;
    const items = [...panel.current.querySelectorAll<HTMLElement>(FOCUSABLE)];
    const first = items[0];
    const last = items.at(-1);
    if (!first || !last) {
      event.preventDefault();
    } else if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center px-3 pt-[12vh] sm:px-6"
      // A dialog on its way out lets clicks through to the page.
      style={{ pointerEvents: isPresent ? undefined : 'none' }}
    >
      <motion.div
        aria-hidden="true"
        className="absolute inset-0 bg-night/55 backdrop-blur-sm"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: durations.base, ease: easings.out }}
        onClick={onClose}
      />
      <motion.div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        tabIndex={-1}
        onKeyDown={onKeyDown}
        initial={{ opacity: 0, y: reduceMotion ? 0 : -DROP_PX, scale: reduceMotion ? 1 : 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{
          opacity: 0,
          y: reduceMotion ? 0 : -DROP_PX / 2,
          transition: { duration: durations.quick, ease: easings.out },
        }}
        transition={motionFor('gentle', reduceMotion)}
        className={`relative w-full overflow-hidden rounded-panel border border-line-strong bg-raised/90 shadow-soft backdrop-blur-2xl focus:outline-none ${className}`}
      >
        {children}
      </motion.div>
    </div>
  );
}
