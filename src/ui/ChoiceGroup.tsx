/**
 * ChoiceGroup: pick one of a few options, each with a short description,
 * e.g. the load balancing strategy in a sandbox. A soft lit panel glides to
 * the chosen option on a spring, so switching reads as one thing moving
 * rather than two things blinking.
 *
 * It is a proper radio group: Tab lands on the chosen option, the arrow keys
 * move and choose, and screen readers hear the label and description.
 */
import { motion, useReducedMotion } from 'framer-motion';
import { useId, useRef, type CSSProperties, type KeyboardEvent } from 'react';
import { accentVar, type Accent } from './accent';
import { motionFor } from './motion';

/** One option in a {@link ChoiceGroup}. */
export interface Choice<T extends string> {
  value: T;
  label: string;
  /** One short line on what this option does. */
  description?: string;
}

/** Props for {@link ChoiceGroup}. */
export interface ChoiceGroupProps<T extends string> {
  /** Visible heading, also the group's accessible name. */
  label: string;
  choices: readonly Choice<T>[];
  value: T;
  onChange: (value: T) => void;
  accent?: Accent;
  className?: string;
}

/** Keys that move the choice, and which way. */
const STEPS: Record<string, number> = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 };

/** A labelled radio group with a gliding highlight. */
export function ChoiceGroup<T extends string>({
  label,
  choices,
  value,
  onChange,
  accent = 'networking',
  className = '',
}: ChoiceGroupProps<T>) {
  const id = useId();
  const reduceMotion = useReducedMotion();
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const selected = Math.max(
    0,
    choices.findIndex((choice) => choice.value === value),
  );

  function onKeyDown(event: KeyboardEvent) {
    let next: number | undefined;
    if (event.key in STEPS) {
      next = (selected + (STEPS[event.key] ?? 0) + choices.length) % choices.length;
    } else if (event.key === 'Home') {
      next = 0;
    } else if (event.key === 'End') {
      next = choices.length - 1;
    }
    const choice = next === undefined ? undefined : choices[next];
    if (next === undefined || !choice) return;
    event.preventDefault();
    onChange(choice.value);
    buttons.current[next]?.focus();
  }

  return (
    <div className={`grid gap-2.5 ${className}`}>
      <span id={`${id}-label`} className="text-sm font-medium text-ink">
        {label}
      </span>
      <div
        role="radiogroup"
        aria-labelledby={`${id}-label`}
        onKeyDown={onKeyDown}
        className="grid gap-1 rounded-[1.1rem] border border-line bg-line/40 p-1"
        style={{ '--choice-accent': accentVar(accent) } as CSSProperties}
      >
        {choices.map((choice, index) => {
          const checked = index === selected;
          return (
            <button
              key={choice.value}
              ref={(element) => {
                buttons.current[index] = element;
              }}
              type="button"
              role="radio"
              aria-checked={checked}
              aria-labelledby={`${id}-name-${index}`}
              aria-describedby={choice.description ? `${id}-${index}` : undefined}
              tabIndex={checked ? 0 : -1}
              onClick={() => onChange(choice.value)}
              className="relative cursor-pointer rounded-[0.85rem] px-3.5 py-2.5 text-left focus-visible:outline-offset-0"
            >
              {checked && (
                <motion.span
                  layoutId={`${id}-highlight`}
                  aria-hidden="true"
                  className="absolute inset-0 rounded-[0.85rem] border border-[color-mix(in_srgb,var(--choice-accent)_45%,transparent)] bg-[color-mix(in_srgb,var(--choice-accent)_14%,var(--sp-base-raised))] shadow-soft"
                  transition={motionFor('gentle', reduceMotion)}
                />
              )}
              <span className="relative flex items-center gap-2.5">
                <span
                  aria-hidden="true"
                  className={`size-2 shrink-0 rounded-full transition-colors duration-300 ${
                    checked ? 'bg-[var(--choice-accent)]' : 'bg-line-strong'
                  }`}
                />
                <span
                  id={`${id}-name-${index}`}
                  className={`text-sm font-medium transition-colors duration-300 ${checked ? 'text-ink' : 'text-mist'}`}
                >
                  {choice.label}
                </span>
              </span>
              {choice.description && (
                <span
                  id={`${id}-${index}`}
                  className="relative mt-0.5 block pl-[18px] text-xs text-mist"
                >
                  {choice.description}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
