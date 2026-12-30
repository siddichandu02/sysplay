/**
 * The site's two typefaces for canvas text. Canvas can't read CSS variables,
 * so scenes build their font strings here instead of spelling the families
 * out in every file. Keep the faces in step with --font-sans and
 * --font-display in styles/index.css.
 */

/** The calm body face, for labels, captions and numbers. */
export const BODY_FAMILY = '"Figtree Variable", system-ui, sans-serif';

/** The display face, for titles and big numbers. */
export const DISPLAY_FAMILY = '"Bricolage Grotesque Variable", system-ui, sans-serif';

/**
 * A canvas font string such as `500 9.5px "Figtree Variable", ...`.
 * Sizes are in design pixels; readableFont grows small ones on phones.
 */
export function canvasFont(weight: number, sizePx: number, family: string = BODY_FAMILY): string {
  return `${weight} ${sizePx}px ${family}`;
}
