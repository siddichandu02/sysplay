/**
 * The map of everything there is to do: every lesson and scenario is a lamp on
 * one long cable. Finishing one switches its lamp on and sends light down the
 * cable to the next. Round lamps are lessons, square ones are scenarios.
 */
import { motion, useReducedMotion } from 'framer-motion';
import { useId, useSyncExternalStore } from 'react';
import { Link } from 'react-router-dom';
import { accentVar } from '../../ui/accent';
import { motionFor, STAGGER_SECONDS } from '../../ui/motion';
import { layoutMap, NARROW_MAP, WIDE_MAP } from './mapLayout';
import type { MapStop } from './mapStops';

/** From this width on, seven stops fit next to each other. */
const WIDE_QUERY = '(min-width: 60rem)';

function subscribeWide(listener: () => void): () => void {
  const query = window.matchMedia(WIDE_QUERY);
  query.addEventListener('change', listener);
  return () => query.removeEventListener('change', listener);
}
const isWideNow = () => window.matchMedia(WIDE_QUERY).matches;

/** A lit cable is a soft wide glow with a bright line on it. */
const LIGHT_LAYERS = [
  { strokeWidth: 9, strokeOpacity: 0.16 },
  { strokeWidth: 2.5, strokeOpacity: 0.9 },
];

/** Props for {@link ProgressMap}. */
export interface ProgressMapProps {
  stops: readonly MapStop[];
  /** Id of the stop to do next, if any is left. */
  nextId: string | null;
}

/** The cable with all its lamps. */
export function ProgressMap({ stops, nextId }: ProgressMapProps) {
  const isWide = useSyncExternalStore(subscribeWide, isWideNow);
  const reduceMotion = useReducedMotion();
  const gradient = useId();
  const shape = isWide ? WIDE_MAP : NARROW_MAP;
  const { width, height, stops: places, cables } = layoutMap(stops.length, shape);

  return (
    <div
      className="relative mx-auto w-full max-w-[34rem] min-[60rem]:max-w-none"
      style={{ aspectRatio: `${width} / ${height}` }}
    >
      <svg viewBox={`0 0 ${width} ${height}`} className="absolute inset-0 size-full" aria-hidden>
        <defs>
          {cables.map((path, at) => {
            const from = places[at];
            const to = places[at + 1];
            const a = stops[at];
            const b = stops[at + 1];
            if (!from || !to || !a || !b) return null;
            return (
              <linearGradient
                key={path}
                id={`${gradient}-${at}`}
                gradientUnits="userSpaceOnUse"
                x1={from.x}
                y1={from.y}
                x2={to.x}
                y2={to.y}
              >
                <stop offset="0.2" stopColor={accentVar(a.accent)} />
                <stop offset="0.8" stopColor={accentVar(b.accent)} />
              </linearGradient>
            );
          })}
        </defs>
        {cables.map((path) => (
          <path key={path} d={path} fill="none" className="stroke-line-strong" strokeWidth="2" />
        ))}
        {cables.map((path, at) => {
          if (!stops[at]?.finished) return null;
          return (
            <g key={path} fill="none" stroke={`url(#${gradient}-${at})`} strokeLinecap="round">
              {/* The light runs down the cable once when the map opens, stretch by stretch. */}
              {LIGHT_LAYERS.map((look) => (
                <motion.path
                  key={look.strokeWidth}
                  d={path}
                  {...look}
                  initial={reduceMotion ? { opacity: 0 } : { pathLength: 0, opacity: 0 }}
                  animate={{ pathLength: 1, opacity: 1 }}
                  transition={{ ...motionFor('soft', reduceMotion), delay: at * STAGGER_SECONDS }}
                />
              ))}
              {!reduceMotion && <path d={path} className="cable-flow" strokeWidth="5" />}
            </g>
          );
        })}
      </svg>
      <ol aria-label="Lessons and scenarios">
        {stops.map((stop, at) => {
          const place = places[at];
          if (!place) return null;
          return (
            <li
              key={stop.id}
              className="absolute -translate-x-1/2"
              style={{
                left: `${(place.x / width) * 100}%`,
                top: `${(place.y / height) * 100}%`,
                width: `${100 / shape.columns}%`,
              }}
            >
              <Lamp stop={stop} isNext={stop.id === nextId} order={at} />
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/** Half the size of a lamp's own drawing. */
const HALF = 28;
/** Radius of the ring around a lamp, and of the bulb in it. */
const RING = 24;
const BULB = 15;
/** Size of a bulb that isn't on yet. */
const DIM_SCALE = 0.36;

/** One lamp with its name. The ring fills with what is done; the bulb is on once it is finished. */
function Lamp({ stop, isNext, order }: { stop: MapStop; isNext: boolean; order: number }) {
  const reduceMotion = useReducedMotion();
  const { title, status, finished, complete, share, shape } = stop;
  const color = accentVar(stop.accent);
  // A lamp comes on as the light gets there.
  const delay = reduceMotion ? 0 : order * STAGGER_SECONDS;
  const soft = { ...motionFor('soft', reduceMotion), delay };
  const gentle = { ...motionFor('gentle', reduceMotion), delay };
  const ring = {
    x: -RING,
    y: -RING,
    width: RING * 2,
    height: RING * 2,
    rx: shape === 'round' ? RING : 13,
    strokeWidth: 3,
  };

  return (
    <Link
      to={stop.path}
      className="group flex flex-col items-center rounded-soft px-1 pb-1 text-center"
    >
      <svg
        viewBox={`${-HALF} ${-HALF} ${HALF * 2} ${HALF * 2}`}
        aria-hidden="true"
        // Pulled up by half its height, so its middle sits on the cable.
        className="-mt-[1.375rem] size-11 overflow-visible transition-transform duration-300 ease-out group-hover:scale-110 min-[60rem]:-mt-7 min-[60rem]:size-14"
      >
        {isNext && <circle r={RING + 12} fill={color} fillOpacity="0.16" className="breathe" />}
        <rect {...ring} className="fill-night stroke-line-strong" />
        {finished && (
          <motion.circle
            r={RING + 9}
            fill={color}
            initial={{ opacity: 0 }}
            animate={{ opacity: 0.18 }}
            transition={soft}
          />
        )}
        <motion.rect
          {...ring}
          fill="none"
          stroke={color}
          strokeLinecap="round"
          initial={{ pathLength: 0, opacity: 0 }}
          animate={{ pathLength: share, opacity: share > 0 ? 1 : 0 }}
          transition={soft}
        />
        <motion.rect
          x={-BULB}
          y={-BULB}
          width={BULB * 2}
          height={BULB * 2}
          rx={shape === 'round' ? BULB : 8}
          fill={share > 0 || isNext ? color : 'var(--sp-line-strong)'}
          initial={{ scale: DIM_SCALE }}
          animate={{ scale: finished ? 1 : DIM_SCALE }}
          transition={gentle}
        />
        {complete && (
          <motion.path
            d="M-6 0.5 L-1.8 4.6 L6.4 -4.4"
            fill="none"
            stroke="var(--sp-on-accent)"
            strokeWidth="3"
            strokeLinecap="round"
            strokeLinejoin="round"
            initial={{ pathLength: 0, opacity: 0 }}
            animate={{ pathLength: 1, opacity: 1 }}
            transition={gentle}
          />
        )}
      </svg>
      <span
        // Narrower than its cell, to stay clear of the cable where it turns.
        className={`mt-2.5 max-w-[76%] text-xs leading-tight font-medium text-balance transition-colors duration-300 group-hover:text-ink sm:text-sm min-[60rem]:text-[0.9375rem] ${finished || isNext ? 'text-ink' : 'text-mist'}`}
      >
        {/* The link's name is its visible words, with a pause between them. */}
        {title}
        <span className="sr-only">.</span>
      </span>
      <span className="mt-1 text-[0.6875rem] leading-tight text-mist sm:text-xs min-[60rem]:text-[0.8125rem]">
        {isNext ? (
          <>
            Next up<span className="sr-only">. {status}</span>
          </>
        ) : (
          status
        )}
      </span>
    </Link>
  );
}
