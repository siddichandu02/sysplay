/**
 * The servers as a list beside the scene: each one's live share of the
 * traffic as a bar that springs to its new width, and buttons to slow it
 * down or take it down. Clicking a server in the picture does the same as
 * its Down button; this list is where slowing lives, and it is the easiest
 * way in for keyboards and screen readers.
 */
import { motion, useReducedMotion } from 'framer-motion';
import { BALANCER_SERVER_NAMES, BIG_SERVER } from '../../render/scenes/balancerScene';
import { motionFor } from '../../ui/motion';

/** What the list knows about one server. */
export interface ServerControlState {
  up: boolean;
  slow: boolean;
}

/** Props for {@link ServerList}. */
export interface ServerListProps {
  servers: readonly ServerControlState[];
  /** Each server's recent share of requests, 0 to 1. */
  shares: readonly number[];
  /** Speed of the big server, for its caption. */
  bigSpeed: number;
  onToggleUp: (index: number) => void;
  onToggleSlow: (index: number) => void;
}

/** One row per server with a share bar and Slow / Down switches. */
export function ServerList({
  servers,
  shares,
  bigSpeed,
  onToggleUp,
  onToggleSlow,
}: ServerListProps) {
  const reduceMotion = useReducedMotion();
  const spring = motionFor('gentle', reduceMotion);

  return (
    <div className="grid gap-2.5">
      <p className="text-sm font-medium text-ink">Servers and their share of traffic</p>
      <ul className="grid gap-2">
        {servers.map((server, index) => {
          const name = BALANCER_SERVER_NAMES[index] ?? `server ${index + 1}`;
          const share = server.up ? (shares[index] ?? 0) : 0;
          const percent = Math.round(share * 100);
          const barColor = server.slow ? 'bg-caching' : 'bg-messaging';
          return (
            <li
              key={name}
              className={`grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 rounded-soft border border-line px-3.5 py-2.5 transition-opacity duration-500 ${server.up ? '' : 'opacity-55'}`}
            >
              <span className="flex items-baseline gap-2">
                <span className="text-sm text-ink">{name}</span>
                <span className="text-xs text-mist">
                  {index === BIG_SERVER ? `${bigSpeed}x speed` : '1x speed'}
                </span>
              </span>
              <span
                className="col-start-1 row-start-2 col-span-2 flex items-center gap-2.5"
                aria-label={`${percent}% of requests`}
              >
                <span className="relative h-1.5 flex-1 overflow-hidden rounded-full bg-line">
                  <motion.span
                    className={`absolute inset-y-0 left-0 rounded-full ${barColor}`}
                    initial={false}
                    animate={{ width: `${percent}%` }}
                    transition={spring}
                  />
                </span>
                <span className="w-8 text-right text-xs text-mist tabular-nums">{percent}%</span>
              </span>
              <span className="col-start-2 row-start-1 flex gap-1.5">
                <PressButton
                  pressed={server.slow}
                  tone="caching"
                  label={`Slow ${name} down`}
                  onClick={() => onToggleSlow(index)}
                >
                  Slow
                </PressButton>
                <PressButton
                  pressed={!server.up}
                  tone="consensus"
                  label={`Take ${name} down`}
                  onClick={() => onToggleUp(index)}
                >
                  Down
                </PressButton>
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** Tailwind classes for a pressed button in each tone. Spelled out so Tailwind sees them. */
const PRESSED: Record<'caching' | 'consensus', string> = {
  caching: 'border-caching/60 bg-caching/15 text-caching',
  consensus: 'border-consensus/60 bg-consensus/15 text-consensus',
};

/** A small on/off pill. */
function PressButton({
  pressed,
  tone,
  label,
  onClick,
  children,
}: {
  pressed: boolean;
  tone: keyof typeof PRESSED;
  label: string;
  onClick: () => void;
  children: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      aria-label={label}
      onClick={onClick}
      className={`cursor-pointer rounded-full border px-2.5 py-1 text-xs font-medium transition-colors duration-300 ${
        pressed ? PRESSED[tone] : 'border-line text-mist hover:border-line-strong hover:text-ink'
      }`}
    >
      {children}
    </button>
  );
}
