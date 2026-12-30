/**
 * Small number helpers shared by the engine and the models. Kept apart from
 * src/render/geometry.ts because the simulation must not import drawing code.
 */

/** `value` kept within `min` and `max`, both included. */
export function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}
