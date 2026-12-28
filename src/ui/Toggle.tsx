/**
 * Toggle: an on/off switch, e.g. "show request paths" in a sandbox. The knob
 * springs across and stretches slightly while it travels, and the track fills
 * with the topic accent when on.
 */
import { motion, useReducedMotion } from 'framer-motion';
import { useId, type CSSProperties } from 'react';
import { accentVar, type Accent } from './accent';
import { motionFor } from './motion';

/** Props for {@link Toggle}. */
export interface ToggleProps {
  /** Visible label, also the switch's accessible name. */
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  accent?: Accent;
  disabled?: boolean;
  className?: string;
}

/** Pixels the knob travels between off and on. */
const KNOB_TRAVEL_PX = 18;

/** A labelled switch with a springy knob. */
export function Toggle({
  label,
  checked,
  onChange,
  accent = 'networking',
  disabled = false,
  className = '',
}: ToggleProps) {
  const labelId = useId();
  const reduceMotion = useReducedMotion();
  const spring = motionFor('snappy', reduceMotion);

  return (
    <div
      className={`inline-flex items-center gap-3 ${disabled ? 'opacity-45' : ''} ${className}`}
      style={{ '--toggle-accent': accentVar(accent) } as CSSProperties}
    >
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-labelledby={labelId}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={`relative h-6 w-[42px] shrink-0 cursor-pointer rounded-full border transition-colors duration-300 disabled:cursor-not-allowed ${
          checked ? 'border-transparent bg-[var(--toggle-accent)]' : 'border-line-strong bg-line'
        }`}
      >
        <motion.span
          aria-hidden="true"
          // whileTap makes Motion give the knob a tab stop of its own; the switch is the one.
          tabIndex={-1}
          className="absolute top-[2px] left-[2px] block h-[18px] w-[18px] rounded-full bg-white shadow-[0_2px_6px_-1px_rgb(0_0_0/0.4)]"
          initial={false}
          animate={{ x: checked ? KNOB_TRAVEL_PX : 0 }}
          whileTap={reduceMotion ? undefined : { width: 22 }}
          transition={spring}
        />
      </button>
      <span
        id={labelId}
        className="cursor-pointer text-sm text-ink select-none"
        onClick={() => !disabled && onChange(!checked)}
      >
        {label}
      </span>
    </div>
  );
}
