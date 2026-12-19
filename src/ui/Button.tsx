/**
 * Button: the one clickable control style for the site.
 *
 * - `primary` is filled with a topic accent and glows softly on hover.
 * - `secondary` is a frosted glass pill for everyday actions.
 * - `ghost` is text-only, for low-emphasis actions next to others.
 *
 * Buttons lean slightly toward the cursor (magnetic hover) and sink when
 * pressed, both on springs from the motion tokens.
 *
 * A disabled button stays focusable (`aria-disabled`, not `disabled`). Many
 * buttons switch themselves off when pressed, like "Crash the leader", and a
 * natively disabled one would drop the keyboard user's focus on the floor.
 */
import { motion, useReducedMotion, type HTMLMotionProps } from 'framer-motion';
import type { CSSProperties, ReactNode } from 'react';
import { accentVar, type Accent } from './accent';
import { motionFor, PRESS_SCALE } from './motion';
import { useMagnetic } from './usePointerMotion';

/** Visual weight of a button. */
export type ButtonVariant = 'primary' | 'secondary' | 'ghost';

/** Button height and padding. */
export type ButtonSize = 'sm' | 'md';

/** Props for {@link Button}. Everything else goes to the underlying `<button>`. */
export interface ButtonProps extends Omit<HTMLMotionProps<'button'>, 'children'> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Topic color for the primary fill and the hover glow. */
  accent?: Accent;
  /** Optional icon shown before the label. */
  icon?: ReactNode;
  children: ReactNode;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    'bg-[var(--btn-accent)] text-on-accent shadow-[inset_0_1px_0_rgb(255_255_255/0.35),0_8px_24px_-12px_var(--btn-accent)] hover:shadow-[inset_0_1px_0_rgb(255_255_255/0.35),0_10px_32px_-8px_var(--btn-accent)]',
  secondary:
    'border border-line bg-surface text-ink shadow-soft backdrop-blur-xl hover:bg-surface-hover hover:border-line-strong',
  ghost: 'text-mist hover:text-ink hover:bg-surface',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'h-9 gap-1.5 px-4 text-sm',
  md: 'h-11 gap-2 px-5 text-[0.9375rem]',
};

/** Pixels a button drifts toward the cursor. */
const MAGNET_STRENGTH = 4;

/** A pill-shaped button with magnetic hover and a tactile press. */
export function Button({
  variant = 'secondary',
  size = 'md',
  accent = 'networking',
  icon,
  children,
  className = '',
  style,
  disabled = false,
  onClick,
  ...rest
}: ButtonProps) {
  const reduceMotion = useReducedMotion();
  const magnet = useMagnetic(MAGNET_STRENGTH);

  return (
    <motion.button
      type="button"
      aria-disabled={disabled || undefined}
      onClick={(event) => {
        // Without the native attribute, a disabled submit button would still submit.
        if (disabled) event.preventDefault();
        else onClick?.(event);
      }}
      {...magnet.handlers}
      whileTap={disabled ? undefined : { scale: PRESS_SCALE }}
      transition={motionFor('snappy', reduceMotion)}
      style={
        {
          x: magnet.x,
          y: magnet.y,
          '--btn-accent': accentVar(accent),
          ...style,
        } as CSSProperties & typeof style
      }
      className={`inline-flex shrink-0 cursor-pointer items-center justify-center rounded-full font-medium tracking-[-0.005em] whitespace-nowrap transition-[background-color,border-color,box-shadow,color] duration-200 select-none aria-disabled:cursor-not-allowed aria-disabled:opacity-45 ${VARIANT_CLASSES[variant]} ${SIZE_CLASSES[size]} ${className}`}
      {...rest}
    >
      {icon && (
        <span aria-hidden="true" className="-ml-1 grid size-4 place-items-center">
          {icon}
        </span>
      )}
      {children}
    </motion.button>
  );
}
