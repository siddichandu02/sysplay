/**
 * Tooltip: a short hint above a control, shown on hover (after a small delay,
 * so passing the mouse over a toolbar stays quiet) and immediately on keyboard
 * focus. It rises out of the trigger on a gentle spring and is linked with
 * aria-describedby so screen readers hear it too. Escape dismisses it.
 */
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  cloneElement,
  isValidElement,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react';
import { motionFor } from './motion';

/** Props for {@link Tooltip}. */
export interface TooltipProps {
  /** The hint text. Keep it to a few words. */
  content: string;
  /** The control the hint describes; it gets `aria-describedby` pointing at the hint. */
  children: ReactElement<{ 'aria-describedby'?: string }> | ReactNode;
}

/** Hover delay before showing, so tooltips don't flicker while the mouse travels. */
const HOVER_DELAY_MS = 350;

/** Wraps a control and shows a hint above it. */
export function Tooltip({ content, children }: TooltipProps) {
  const id = useId();
  const reduceMotion = useReducedMotion();
  const [open, setOpen] = useState(false);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  const show = (delay: number) => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setOpen(true), delay);
  };
  const hide = () => {
    window.clearTimeout(timer.current);
    setOpen(false);
  };

  return (
    <span
      className="relative inline-flex"
      onPointerEnter={(event) => event.pointerType === 'mouse' && show(HOVER_DELAY_MS)}
      onPointerLeave={hide}
      onFocus={() => show(0)}
      onBlur={hide}
      onKeyDown={(event) => event.key === 'Escape' && hide()}
    >
      {isValidElement<{ 'aria-describedby'?: string }>(children)
        ? cloneElement(children, { 'aria-describedby': id })
        : children}
      {/* Always in the DOM so aria-describedby resolves; only the bubble animates. */}
      <span id={id} role="tooltip" className="sr-only">
        {content}
      </span>
      <AnimatePresence>
        {open && (
          <motion.span
            aria-hidden="true"
            initial={{ opacity: 0, y: 4, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 2, scale: 0.98 }}
            transition={motionFor('gentle', reduceMotion)}
            className="pointer-events-none absolute bottom-full left-1/2 z-50 mb-2.5 rounded-xl border border-line bg-raised/90 px-3 py-1.5 text-[0.8125rem] whitespace-nowrap text-ink shadow-soft backdrop-blur-xl"
            style={{ originY: 1, x: '-50%' }}
          >
            {content}
          </motion.span>
        )}
      </AnimatePresence>
    </span>
  );
}
