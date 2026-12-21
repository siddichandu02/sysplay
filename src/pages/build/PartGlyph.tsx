/**
 * The components' faces. Every kind has its own silhouette, so a design reads
 * at a glance and without relying on color: a browser window, a splitter, a
 * rack, a cell with a bolt, a line of slots and a stack of disks.
 */
import type { ReactNode } from 'react';
import type { PartKind } from '../../sim/design';
import { KIND_COLORS } from './kindColors';

/** Outline and details of a kind, drawn in a 64 x 64 box. */
const SHAPES: Readonly<Record<PartKind, { body: ReactNode; details: ReactNode }>> = {
  client: {
    body: <rect x="6" y="11" width="52" height="42" rx="9" />,
    details: (
      <>
        <path d="M6 23h52M17 33h30M17 42h18" />
        <path d="M14 17h.01M20 17h.01" strokeWidth="3" />
      </>
    ),
  },
  balancer: {
    body: <rect x="12" y="12" width="40" height="40" rx="9" transform="rotate(45 32 32)" />,
    details: <path d="M16 32h31M25 32c7 0 7-10 15-10h2M25 32c7 0 7 10 15 10h2M43 28l4 4-4 4" />,
  },
  server: {
    body: <rect x="9" y="8" width="46" height="48" rx="10" />,
    details: (
      <>
        <path d="M9 24h46M9 40h46M36 16h9M36 32h9M36 48h9" />
        <path d="M19 16h.01M19 32h.01M19 48h.01" strokeWidth="5" />
      </>
    ),
  },
  cache: {
    body: (
      <path d="M28 6q4-2 8 0l16 9q4 2 4 7v20q0 5-4 7l-16 9q-4 2-8 0l-16-9q-4-2-4-7V22q0-5 4-7z" />
    ),
    details: <path d="M35 17 23 34h9l-3 13 12-17h-9z" />,
  },
  queue: {
    body: <rect x="2" y="17" width="60" height="30" rx="13" />,
    details: <path d="M16 26v12M27 26v12M38 26v12M49 26v12" strokeWidth="5" />,
  },
  database: {
    body: <path d="M9 17c0-5 10-9 23-9s23 4 23 9v30c0 5-10 9-23 9S9 52 9 47z" />,
    details: <path d="M9 17c0 5 10 9 23 9s23-4 23-9M9 32c0 5 10 9 23 9s23-4 23-9" />,
  },
};

/** How much of its color a component's body takes on, in percent. */
const AWAKE_TINT = 16;
const ASLEEP_TINT = 5;

/** Props for {@link PartGlyph}. */
export interface PartGlyphProps {
  kind: PartKind;
  /** False while no requests reach the component: it loses its color. */
  awake?: boolean;
  /** Seconds before a change of `awake` shows, so waking up can travel along the cables. */
  delay?: number;
  className?: string;
}

/** Draws one kind of component. Decorative; the name next to it says what it is. */
export function PartGlyph({ kind, awake = true, delay = 0, className = '' }: PartGlyphProps) {
  const color = awake ? KIND_COLORS[kind] : 'var(--sp-mist)';
  const tint = awake ? AWAKE_TINT : ASLEEP_TINT;
  const { body, details } = SHAPES[kind];
  const wake = `500ms ease-out ${delay}s`;
  return (
    <svg
      viewBox="0 0 64 64"
      aria-hidden="true"
      className={`block ${className}`}
      style={{ stroke: color, transition: `stroke ${wake}` }}
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {/* Opaque, so cables disappear behind the component. */}
      <g
        style={{
          fill: `color-mix(in srgb, ${color} ${tint}%, var(--sp-base-raised))`,
          transition: `fill ${wake}`,
        }}
      >
        {body}
      </g>
      <g fill="none">{details}</g>
    </svg>
  );
}
