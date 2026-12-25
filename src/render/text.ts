/**
 * Keeps canvas text readable when a scene is shrunk to fit a phone.
 *
 * Scenes set their fonts in design pixels and then draw scaled by the fit
 * (see fitScene). On a 360 px screen a lesson canvas is about 0.78 of its
 * design size, so a 9.5 px caption comes out near 7 real pixels: crisp, but
 * a squint. `readableFont` grows a font just enough to stay at
 * MIN_TEXT_CSS_PX on screen and leaves every font that is already large
 * enough alone, so wide screens look exactly as designed.
 *
 * The context's transform holds pixel ratio times fit scale. useSimCanvas
 * records the pixel ratio it applied with `notePixelRatio`, which lets us
 * recover the fit scale from the transform without threading it through
 * every draw helper.
 */

/** Smallest text size, in CSS pixels, a scene may shrink to. */
export const MIN_TEXT_CSS_PX = 8;

/** Sizes are rounded to this step so the cache of font strings stays tiny. */
const SIZE_STEP_PX = 0.25;

/** The pixel ratio each canvas context was set up with. */
const pixelRatios = new WeakMap<CanvasRenderingContext2D, number>();

/** Font strings split once into the parts around their px size. */
const parsedFonts = new Map<string, { before: string; size: number; after: string } | null>();

/** Grown font strings by font and size, so steady frames build no new strings. */
const grownFonts = new Map<string, string>();

const FONT_SIZE = /(\d+(?:\.\d+)?)px/;

/**
 * Records the pixel ratio a context's base transform was set to, so
 * `readableFont` can tell the fit scale apart from the pixel density.
 */
export function notePixelRatio(ctx: CanvasRenderingContext2D, ratio: number): void {
  pixelRatios.set(ctx, ratio);
}

function parseFont(font: string) {
  let parsed = parsedFonts.get(font);
  if (parsed === undefined) {
    const match = FONT_SIZE.exec(font);
    parsed = match
      ? {
          before: font.slice(0, match.index),
          size: Number(match[1]),
          after: font.slice(match.index + match[0].length),
        }
      : null;
    parsedFonts.set(font, parsed);
  }
  return parsed;
}

/**
 * Returns `font` with its size raised, if needed, so it draws at least
 * `minCssPx` tall under the context's current transform. Fonts that are
 * already large enough come back unchanged.
 */
export function readableFont(
  ctx: CanvasRenderingContext2D,
  font: string,
  minCssPx: number = MIN_TEXT_CSS_PX,
): string {
  const ratio = pixelRatios.get(ctx);
  const parsed = parseFont(font);
  if (!ratio || !parsed) return font;
  const scale = ctx.getTransform().a / ratio;
  if (scale <= 0 || parsed.size * scale >= minCssPx) return font;
  const size = Math.ceil(minCssPx / scale / SIZE_STEP_PX) * SIZE_STEP_PX;
  const key = `${size}|${font}`;
  let grown = grownFonts.get(key);
  if (!grown) {
    grown = `${parsed.before}${size}px${parsed.after}`;
    grownFonts.set(key, grown);
  }
  return grown;
}
