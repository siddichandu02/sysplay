/**
 * Toast store: short messages that slide in at the bottom of the screen.
 * Anything can call `showToast` (React or not, e.g. a global error listener);
 * the single <Toaster /> in the app renders whatever is in the store.
 */

/** What a toast is about; picks its accent dot. */
export type ToastTone = 'info' | 'success' | 'warning';

/** An optional button inside a toast. */
export interface ToastAction {
  label: string;
  onClick: () => void;
}

/** Everything needed to show a toast. */
export interface ToastOptions {
  title: string;
  description?: string;
  tone?: ToastTone;
  action?: ToastAction;
  /** Milliseconds before it leaves by itself; `null` keeps it until dismissed. */
  duration?: number | null;
}

/** A toast in the store. */
export interface Toast extends ToastOptions {
  id: number;
}

/** How long a toast stays when no duration is given. */
export const DEFAULT_TOAST_MS = 5000;

/** Oldest toasts are dropped past this many, so the stack never covers the page. */
export const MAX_TOASTS = 3;

let toasts: readonly Toast[] = [];
let nextId = 1;
const timers = new Map<number, ReturnType<typeof setTimeout>>();
const listeners = new Set<() => void>();

function publish(next: readonly Toast[]): void {
  toasts = next;
  listeners.forEach((listener) => listener());
}

/** Shows a toast and returns its id. */
export function showToast(options: ToastOptions): number {
  const toast: Toast = { tone: 'info', ...options, id: nextId++ };
  const kept = toasts.slice(-(MAX_TOASTS - 1));
  toasts.filter((old) => !kept.includes(old)).forEach((old) => clearTimer(old.id));
  publish([...kept, toast]);

  const duration = options.duration === undefined ? DEFAULT_TOAST_MS : options.duration;
  if (duration !== null) {
    timers.set(
      toast.id,
      setTimeout(() => dismissToast(toast.id), duration),
    );
  }
  return toast.id;
}

function clearTimer(id: number): void {
  clearTimeout(timers.get(id));
  timers.delete(id);
}

/** Removes a toast (no-op if it is already gone). */
export function dismissToast(id: number): void {
  clearTimer(id);
  if (toasts.some((toast) => toast.id === id)) {
    publish(toasts.filter((toast) => toast.id !== id));
  }
}

/** Current toasts, oldest first. The array is replaced on every change. */
export function getToasts(): readonly Toast[] {
  return toasts;
}

/** Registers a change listener; returns the unsubscribe function. */
export function subscribeToasts(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
