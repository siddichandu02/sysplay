/**
 * Links: the cables between nodes. A link is a calm S-shaped curve (see
 * `linkCurve`); one that leads to a dead node fades with it, so the learner
 * sees where traffic can no longer go.
 */
import { strokeCurve, type Curve } from './geometry';

/** Opacity of a link whose far end is dead. Still faintly there, like a cut cable. */
const DEAD_LINK_OPACITY = 0.25;
const LINK_WIDTH = 1.5;

/** Strokes a link. `life` (0 to 1) fades it along with the node it leads to. */
export function drawLink(
  ctx: CanvasRenderingContext2D,
  curve: Curve,
  color: string,
  life = 1,
): void {
  ctx.strokeStyle = color;
  ctx.lineWidth = LINK_WIDTH;
  ctx.globalAlpha = DEAD_LINK_OPACITY + (1 - DEAD_LINK_OPACITY) * life;
  strokeCurve(ctx, curve);
  ctx.globalAlpha = 1;
}
