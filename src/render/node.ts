/**
 * Nodes: the round machines in every scene (clients, balancers, servers,
 * brokers). A node has a soft inner light, breathes slowly while idle, glows
 * and pulses faster under load, and when it dies it dims and a hairline crack
 * draws itself across it instead of the node popping out of existence.
 */
import type { Point } from './geometry';
import type { RenderPalette } from './palette';

/** Radius of a standard node in design units. */
export const NODE_RADIUS = 18;
/** One full breath, in ms. Slow enough to read as calm, not as a signal. */
const BREATH_PERIOD_MS = 4800;
/** How much a breath grows the node. */
const BREATH_DEPTH = 0.035;
/** Opacity of a fully dead node; it stays faintly visible so the gap reads. */
const DEAD_OPACITY = 0.35;
const CORE_RADIUS = 4;
/** How far the load glow reaches, as a multiple of the node radius. */
const GLOW_REACH = 2.2;
/** Gap between the hover ring and the node edge. */
const HOVER_RING_GAP = 7;

/** How to draw one node. */
export interface NodeStyle {
  at: Point;
  /** Rim and core color. */
  color: string;
  palette: RenderPalette;
  /** 1 = healthy, 0 = dead; values in between fade. */
  life?: number;
  radius?: number;
  /** Animation clock for breathing, in ms. */
  clockMs: number;
  /** Offsets the breath so neighbouring nodes don't move in lockstep. */
  phase?: number;
  /** False for reduced motion: no breathing. */
  animate?: boolean;
  /** False to leave out the glowing core, e.g. to write a name there. */
  core?: boolean;
}

/** Radius of a node at this moment of its breath. */
export function breathingRadius(
  radius: number,
  clockMs: number,
  phase: number,
  animate: boolean,
): number {
  if (!animate) return radius;
  return (
    radius * (1 + BREATH_DEPTH * Math.sin(((clockMs / BREATH_PERIOD_MS) * 2 + phase) * Math.PI))
  );
}

/** Paints a node: a lit body, a thin colored rim and a small glowing core. */
export function drawNode(ctx: CanvasRenderingContext2D, style: NodeStyle): void {
  const { at, color, palette, life = 1, clockMs, phase = 0, animate = true } = style;
  const radius = breathingRadius(style.radius ?? NODE_RADIUS, clockMs, phase, animate);
  const opacity = DEAD_OPACITY + (1 - DEAD_OPACITY) * life;

  // Light from slightly above, so the node reads as a soft raised button.
  const fill = ctx.createRadialGradient(at.x, at.y - radius * 0.4, 1, at.x, at.y, radius);
  fill.addColorStop(0, palette.raised);
  fill.addColorStop(1, palette.base);

  ctx.globalAlpha = opacity;
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.arc(at.x, at.y, radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.2;
  ctx.globalAlpha = opacity * 0.6;
  ctx.stroke();

  if (style.core ?? true) {
    ctx.globalAlpha = opacity;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(at.x, at.y, CORE_RADIUS * (0.6 + 0.4 * life), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

/**
 * A warm halo around a busy node. `strength` (0 to 1) sets how bright it is;
 * `pulseHz` how fast it throbs, so a struggling node visibly races.
 */
export function drawLoadGlow(
  ctx: CanvasRenderingContext2D,
  at: Point,
  color: string,
  strength: number,
  clockMs: number,
  pulseHz: number,
  radius = NODE_RADIUS,
): void {
  if (strength <= 0) return;
  const pulse = 0.5 + 0.5 * Math.sin((clockMs / 1000) * pulseHz * Math.PI * 2);
  const glow = ctx.createRadialGradient(at.x, at.y, radius * 0.6, at.x, at.y, radius * GLOW_REACH);
  glow.addColorStop(0, color);
  // Plain `transparent` is black, which would turn the edge grey on a light page.
  glow.addColorStop(1, `color-mix(in srgb, ${color} 1%, transparent)`);
  ctx.globalAlpha = strength * (0.6 + 0.4 * pulse);
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(at.x, at.y, radius * GLOW_REACH, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;
}

/** A dashed ring that shows which node the pointer or keyboard is on. */
export function drawHoverRing(
  ctx: CanvasRenderingContext2D,
  at: Point,
  color: string,
  radius = NODE_RADIUS,
): void {
  ctx.strokeStyle = color;
  ctx.globalAlpha = 0.35;
  ctx.lineWidth = 1;
  ctx.setLineDash([3, 4]);
  ctx.beginPath();
  ctx.arc(at.x, at.y, radius + HOVER_RING_GAP, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.globalAlpha = 1;
}

/** The crack's path, relative to the node center. Hand-drawn to look natural. */
const CRACK_PATH: readonly Point[] = [
  { x: -9, y: -12 },
  { x: -2, y: -4 },
  { x: -6, y: 2 },
  { x: 3, y: 7 },
  { x: 1, y: 13 },
];

/**
 * A hairline crack across a dying node; `amount` 0 to 1 draws it in. Scenes
 * that scale it up to crack something bigger pass a thinner `lineWidth`.
 */
export function drawCrack(
  ctx: CanvasRenderingContext2D,
  at: Point,
  amount: number,
  color: string,
  lineWidth = 1.4,
): void {
  if (amount <= 0.02) return;
  const visible = Math.max(1, Math.round(amount * (CRACK_PATH.length - 1)));
  ctx.strokeStyle = color;
  ctx.globalAlpha = 0.85 * amount;
  ctx.lineWidth = lineWidth;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  CRACK_PATH.slice(0, visible + 1).forEach((point, step) => {
    if (step === 0) ctx.moveTo(at.x + point.x, at.y + point.y);
    else ctx.lineTo(at.x + point.x, at.y + point.y);
  });
  ctx.stroke();
  ctx.globalAlpha = 1;
}
