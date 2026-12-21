/**
 * An achievement as a badge. The ring is cut into as many pieces as there are
 * things to do, so it also says how far away it is. The picture in the middle
 * lights up once they are all done.
 */
import { motion, useReducedMotion } from 'framer-motion';
import type { Achievement, AchievementIcon, Count } from '../../lessons/achievements';
import { accentVar } from '../../ui/accent';
import { motionFor } from '../../ui/motion';

/** Line drawings on a 24 x 24 grid. */
const ICONS: Readonly<Record<AchievementIcon, string>> = {
  light: 'M9.5 20h5M9.4 16.5h5.2c0-1.4.4-2 1-2.6a5.5 5.5 0 1 0-7.2 0c.6.6 1 1.2 1 2.6z',
  star: 'M12 4l2.4 5.1 5.6.7-4.1 3.8 1.1 5.5-5-2.8-5 2.8 1.1-5.5L4 9.8l5.6-.7z',
  crack: 'M13.5 3.5L8 12.5h7.5L10.5 20.5',
  topic: 'M4.5 12h5L14.5 7h5M9.5 12l5 5h5',
  rocket:
    'M12 3.5c3 2.5 4 5.5 4 8.5l-1.5 4h-5L8 12c0-3 1-6 4-8.5zM8 12l-2.5 4h4M16 12l2.5 4h-4M12 19v2',
  map: 'M5 6.5h11a3 3 0 0 1 0 6H8a3 3 0 0 0 0 6h11',
};

/** Radius of the ring and its length all the way round. */
const RADIUS = 29;
const AROUND = 2 * Math.PI * RADIUS;
/** Gap between two pieces of the ring. */
const GAP = 6;
/** With more pieces than this they would be dust, so the ring stays whole. */
const MAX_PIECES = 16;

/** Props for {@link Badge}. */
export interface BadgeProps {
  achievement: Achievement;
  count: Count;
}

/** The badge with its name, what it takes and how far along it is. */
export function Badge({ achievement, count: { have, need } }: BadgeProps) {
  const reduceMotion = useReducedMotion();
  const { title, task, icon, accent } = achievement;
  const earned = have >= need;
  const color = accentVar(accent);
  const pieces = need > 1 && need <= MAX_PIECES ? need : 1;
  const piece = AROUND / pieces;
  const ring = { cx: 34, cy: 34, r: RADIUS };

  return (
    <li className="flex items-center gap-4">
      <svg viewBox="0 0 68 68" className="size-[4.25rem] shrink-0 overflow-visible" aria-hidden>
        <circle
          cx="34"
          cy="34"
          r="24"
          fill={color}
          className={`transition-opacity duration-500 ${earned ? 'opacity-20' : 'opacity-0'}`}
        />
        <g transform="rotate(-90 34 34)" fill="none" strokeWidth="3" strokeLinecap="round">
          <circle
            {...ring}
            className="stroke-line-strong"
            strokeDasharray={pieces > 1 ? `${piece - GAP} ${GAP}` : undefined}
          />
          {pieces > 1 ? (
            Array.from({ length: have }, (_, at) => (
              <motion.circle
                key={at}
                {...ring}
                stroke={color}
                strokeDasharray={`${piece - GAP} ${AROUND}`}
                strokeDashoffset={-at * piece}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={motionFor('soft', reduceMotion)}
              />
            ))
          ) : (
            <motion.circle
              {...ring}
              stroke={color}
              initial={{ pathLength: 0, opacity: 0 }}
              animate={{ pathLength: have / need, opacity: have > 0 ? 1 : 0 }}
              transition={motionFor('soft', reduceMotion)}
            />
          )}
        </g>
        <path
          d={ICONS[icon]}
          transform="translate(20.8 20.8) scale(1.1)"
          fill="none"
          stroke={earned ? color : 'var(--sp-mist)'}
          strokeOpacity={earned ? 1 : 0.6}
          strokeWidth="1.7"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      <div className="min-w-0">
        <h3 className={`text-lg leading-tight font-semibold ${earned ? 'text-ink' : 'text-mist'}`}>
          {title}
        </h3>
        <p className="mt-1 text-sm text-pretty text-mist">{task}</p>
        <p className={earned || need === 1 ? 'sr-only' : 'mt-0.5 text-sm text-mist tabular'}>
          {earned ? 'Earned' : `${have} of ${need}`}
        </p>
      </div>
    </li>
  );
}
