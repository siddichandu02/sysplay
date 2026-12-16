/**
 * StatTile: a small labelled number for a sandbox's readouts (served,
 * dropped, p99...). The number rolls to new values and its color eases
 * between tones, so a readout going bad is noticed without flashing.
 */
import { NumberTicker } from './NumberTicker';

/** Props for {@link StatTile}. */
export interface StatTileProps {
  label: string;
  value: number;
  /** Tailwind text color class for the number, e.g. `text-storage`. */
  tone?: string;
  format?: (value: number) => string;
}

/** A label above a big ticking number. Use inside a `<dl>`. */
export function StatTile({ label, value, tone = 'text-ink', format }: StatTileProps) {
  return (
    <div className="rounded-soft border border-line px-4 py-3">
      <dt className="text-sm text-mist">{label}</dt>
      <dd
        className={`mt-0.5 font-display text-title font-semibold transition-colors duration-500 ${tone}`}
      >
        <NumberTicker value={value} format={format} />
      </dd>
    </div>
  );
}
