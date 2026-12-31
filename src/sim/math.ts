/**
 * Small number helpers shared by the engine, the models and the drawing code.
 * They live here rather than in src/render/geometry.ts because the simulation
 * must not import drawing code, while the drawing side may import from here.
 */

/** `value` kept within `min` and `max`, both included. */
export function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

/**
 * `value` rounded to a whole number and kept within `min` and `max`. Learner
 * settings such as counts and limits arrive from sliders as any number.
 */
export function clampWhole(value: number, min: number, max: number): number {
  return Math.round(clamp(value, min, max));
}
