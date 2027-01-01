/**
 * A key cap, for keyboard help: the shortcuts sheet, the hint card by the
 * time controls, the design board's key list and the command palette footer.
 * One component so every key on the site is drawn the same way; only the
 * size changes with how much room the help around it has.
 */
import type { ReactNode } from 'react';

/** How big the cap is: `xs` sits in a line of small print, `md` in the full sheet. */
export type KbdSize = 'xs' | 'sm' | 'md';

const SIZE_CLASSES: Record<KbdSize, string> = {
  xs: 'h-5 min-w-5 rounded px-1 text-[0.6875rem]',
  sm: 'h-6 min-w-6 rounded-md bg-surface px-1.5 text-xs',
  md: 'h-7 min-w-7 rounded-lg bg-surface px-2 text-xs shadow-[inset_0_-1px_0_var(--sp-line-strong)]',
};

/** One key. Text colour comes from the surrounding text unless `className` sets one. */
export function Kbd({
  children,
  size = 'sm',
  className = '',
  decorative = false,
}: {
  children: ReactNode;
  size?: KbdSize;
  className?: string;
  /** Hide it from screen readers when the words around it already say the key. */
  decorative?: boolean;
}) {
  return (
    <kbd
      aria-hidden={decorative || undefined}
      className={`inline-grid place-items-center border border-line-strong font-sans font-semibold ${SIZE_CLASSES[size]} ${className}`}
    >
      {children}
    </kbd>
  );
}
