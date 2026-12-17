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
  /** `sm` for three or more tiles in a narrow panel. */
  size?: 'md' | 'sm';
}

/** A label above a big ticking number. Use inside a `<dl>`. */
export function StatTile({ label, value, tone = 'text-ink', format, size = 'md' }: StatTileProps) {
  return (
    <div className={`rounded-soft border border-line py-3 ${size === 'sm' ? 'px-3' : 'px-4'}`}>
      <dt className="text-sm text-mist">{label}</dt>
      <dd
        className={`mt-0.5 font-display whitespace-nowrap font-semibold ${size === 'sm' ? 'text-xl' : 'text-title'} transition-colors duration-500 ${tone}`}
      >
        <NumberTicker value={value} format={format} />
      </dd>
    </div>
  );
}
