/**
 * Slider: picks a number in a range, e.g. requests per second in a sandbox.
 *
 * A native range input sits invisibly on top of the drawn track, so keyboard,
 * touch and screen readers get the browser's own behavior for free. The drawn
 * fill and thumb follow the value on a spring, so jumps (Page Up, clicking far
 * along the track) glide instead of snapping.
 */
import { motion, useReducedMotion } from 'framer-motion';
import { useId, useState, type CSSProperties } from 'react';
import { accentVar, type Accent } from './accent';
import { motionFor } from './motion';
import { rangeFraction } from './range';

/** Props for {@link Slider}. */
export interface SliderProps {
  /** Visible label, also the input's accessible name. */
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (value: number) => void;
  /** Formats the value for the readout and for screen readers, e.g. `v => `${v} rps``. */
  format?: (value: number) => string;
  accent?: Accent;
  disabled?: boolean;
  className?: string;
}

/** Diameter of the thumb in pixels; the track is inset by half of it. */
const THUMB_PX = 20;

/** A labelled range slider with a spring-smoothed thumb. */
export function Slider({
  label,
  value,
  min,
  max,
  step = 1,
  onChange,
  format = String,
  accent = 'networking',
  disabled = false,
  className = '',
}: SliderProps) {
  const id = useId();
  const reduceMotion = useReducedMotion();
  const [active, setActive] = useState(false);
  const percent = `${rangeFraction(value, min, max) * 100}%`;
  const spring = motionFor('snappy', reduceMotion);
  const formatted = format(value);

  return (
    <div
      className={`grid gap-2.5 ${className}`}
      style={{ '--slider-accent': accentVar(accent) } as CSSProperties}
    >
      <div className="flex items-baseline justify-between gap-4 text-sm">
        <label htmlFor={id} className="text-mist">
          {label}
        </label>
        {/* Only the track fades when disabled: the words stay readable (AA), just quieter. */}
        <output
          htmlFor={id}
          className={`tabular font-medium transition-colors duration-300 ${disabled ? 'text-mist' : 'text-ink'}`}
        >
          {formatted}
        </output>
      </div>

      <div
        className={`relative h-6 transition-opacity duration-300 ${disabled ? 'opacity-45' : ''}`}
        style={{ marginInline: THUMB_PX / 2 }}
      >
        <div className="absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-line-strong" />
        <motion.div
          className="absolute top-1/2 left-0 h-1.5 -translate-y-1/2 rounded-full bg-[var(--slider-accent)]"
          initial={false}
          animate={{ width: percent }}
          transition={spring}
        />
        <motion.div
          aria-hidden="true"
          className="absolute top-1/2 rounded-full bg-[var(--sp-base-raised)] shadow-[0_0_0_2px_var(--slider-accent),0_4px_12px_-4px_rgb(0_0_0/0.5)]"
          style={{ width: THUMB_PX, height: THUMB_PX, marginLeft: -THUMB_PX / 2, y: '-50%' }}
          initial={false}
          animate={{ left: percent, scale: active ? 1.15 : 1 }}
          transition={spring}
        />
        <input
          id={id}
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          disabled={disabled}
          aria-valuetext={formatted}
          onChange={(event) => onChange(Number(event.target.value))}
          onPointerDown={() => setActive(true)}
          onPointerUp={() => setActive(false)}
          onBlur={() => setActive(false)}
          className="peer absolute -inset-x-2.5 inset-y-0 m-0 cursor-pointer opacity-0 disabled:cursor-not-allowed"
        />
        {/* The real input is invisible, so draw its focus ring around the track. */}
        <div className="pointer-events-none absolute -inset-x-3 -inset-y-1 rounded-full peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[var(--sp-networking)]" />
      </div>
    </div>
  );
}
