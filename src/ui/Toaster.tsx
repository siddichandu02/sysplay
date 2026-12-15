/**
 * Toaster: renders the toast store (./toast) as a stack at the bottom of the
 * screen. Toasts spring up into place, the stack re-flows smoothly when one
 * leaves, and the region is a polite live region so screen readers announce
 * new messages without interrupting.
 */
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { useSyncExternalStore } from 'react';
import { Button } from './Button';
import { motionFor } from './motion';
import { dismissToast, getToasts, subscribeToasts, type ToastTone } from './toast';

const TONE_DOT: Record<ToastTone, string> = {
  info: 'bg-networking',
  success: 'bg-storage',
  warning: 'bg-caching',
};

/** Mount once near the app root. */
export function Toaster() {
  const toasts = useSyncExternalStore(subscribeToasts, getToasts, getToasts);
  const reduceMotion = useReducedMotion();
  const spring = motionFor('gentle', reduceMotion);

  return (
    <section
      aria-label="Notifications"
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 bottom-0 z-50 flex flex-col items-center gap-2.5 p-4 sm:bottom-2"
    >
      <AnimatePresence initial={false}>
        {toasts.map((toast) => (
          <motion.div
            key={toast.id}
            layout={!reduceMotion}
            role="status"
            initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 24, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 12, scale: 0.96 }}
            transition={spring}
            className="pointer-events-auto flex w-full max-w-md items-start gap-3 rounded-card border border-line bg-raised/85 py-3.5 pr-3 pl-4 shadow-soft backdrop-blur-2xl"
          >
            <span
              aria-hidden="true"
              className={`mt-[7px] size-2 shrink-0 rounded-full ${TONE_DOT[toast.tone ?? 'info']}`}
            />
            <div className="min-w-0 flex-1">
              <p className="font-medium text-ink">{toast.title}</p>
              {toast.description && (
                <p className="mt-0.5 text-sm leading-snug text-mist">{toast.description}</p>
              )}
            </div>
            {toast.action && (
              <Button
                size="sm"
                variant="primary"
                onClick={() => {
                  toast.action?.onClick();
                  dismissToast(toast.id);
                }}
              >
                {toast.action.label}
              </Button>
            )}
            <button
              type="button"
              aria-label="Dismiss notification"
              onClick={() => dismissToast(toast.id)}
              className="grid size-9 shrink-0 cursor-pointer place-items-center rounded-full text-mist transition-colors hover:bg-surface-hover hover:text-ink"
            >
              <svg viewBox="0 0 16 16" className="size-3.5" aria-hidden="true">
                <path
                  d="M4 4l8 8M12 4l-8 8"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                />
              </svg>
            </button>
          </motion.div>
        ))}
      </AnimatePresence>
    </section>
  );
}
