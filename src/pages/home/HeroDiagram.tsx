/**
 * A small, self-running picture of a system: a client sends requests to a
 * load balancer, which spreads them across three servers. It is a static SVG
 * with looping motion, a stand-in until the real sim engine drives the hero.
 */
import { useReducedMotion } from 'framer-motion';

interface Point {
  x: number;
  y: number;
}

/** Curve between two points that bows horizontally, like a cable. */
function linkPath(from: Point, to: Point): string {
  const midX = (from.x + to.x) / 2;
  return `M ${from.x} ${from.y} C ${midX} ${from.y}, ${midX} ${to.y}, ${to.x} ${to.y}`;
}

const CLIENT: Point = { x: 44, y: 130 };
const BALANCER: Point = { x: 170, y: 130 };
const SERVERS: Point[] = [
  { x: 318, y: 54 },
  { x: 318, y: 130 },
  { x: 318, y: 206 },
];

/** Seconds a packet takes to cross one link. */
const HOP_SECONDS = 1.6;
const NODE_RADIUS = 18;

/** Decorative hero illustration; hidden from assistive tech. */
export function HeroDiagram() {
  const reduceMotion = useReducedMotion();
  const ingress = linkPath(CLIENT, BALANCER);
  const egress = SERVERS.map((server) => linkPath(BALANCER, server));

  return (
    <svg
      viewBox="0 0 360 260"
      className="h-auto w-full max-w-[460px]"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <filter id="glow" x="-200%" y="-200%" width="500%" height="500%">
          <feGaussianBlur stdDeviation="3" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
        <radialGradient id="node-fill" cx="50%" cy="35%" r="70%">
          <stop offset="0%" stopColor="var(--sp-base-raised)" />
          <stop offset="100%" stopColor="var(--sp-base)" />
        </radialGradient>
      </defs>

      {[ingress, ...egress].map((d) => (
        <path key={d} d={d} fill="none" stroke="var(--sp-line-strong)" strokeWidth="1.5" />
      ))}

      {!reduceMotion && (
        <g filter="url(#glow)">
          <Packet path={ingress} color="var(--sp-networking)" delay={0} />
          <Packet path={ingress} color="var(--sp-networking)" delay={HOP_SECONDS / 2} />
          {egress.map((d, i) => (
            <Packet
              key={d}
              path={d}
              color="var(--sp-storage)"
              delay={HOP_SECONDS * (1 + i / SERVERS.length)}
              duration={HOP_SECONDS * SERVERS.length * 0.5}
            />
          ))}
        </g>
      )}

      <Node at={CLIENT} color="var(--sp-networking)" />
      <Node at={BALANCER} color="var(--sp-messaging)" />
      {SERVERS.map((server) => (
        <Node key={`${server.x}-${server.y}`} at={server} color="var(--sp-storage)" />
      ))}
    </svg>
  );
}

interface NodeProps {
  at: Point;
  color: string;
}

function Node({ at, color }: NodeProps) {
  return (
    <g className="breathe">
      <circle
        cx={at.x}
        cy={at.y}
        r={NODE_RADIUS}
        fill="url(#node-fill)"
        stroke={color}
        strokeOpacity="0.55"
      />
      <circle cx={at.x} cy={at.y} r={4} fill={color} />
    </g>
  );
}

interface PacketProps {
  path: string;
  color: string;
  delay: number;
  duration?: number;
}

/** A glowing dot that eases along a link and fades at each end. */
function Packet({ path, color, delay, duration = HOP_SECONDS }: PacketProps) {
  const timing = {
    dur: `${duration}s`,
    begin: `${delay}s`,
    repeatCount: 'indefinite',
  };
  return (
    <circle r="3.5" fill={color} opacity="0">
      <animateMotion
        {...timing}
        path={path}
        calcMode="spline"
        keyPoints="0;1"
        keyTimes="0;1"
        keySplines="0.45 0.05 0.25 1"
      />
      <animate {...timing} attributeName="opacity" values="0;1;1;0" keyTimes="0;0.15;0.85;1" />
    </circle>
  );
}
