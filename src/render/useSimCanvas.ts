/**
 * React hook that runs a fixed-step loop into a canvas. It keeps the canvas
 * sharp (backing store at device pixel ratio, capped at 2), and only runs
 * while the canvas is on screen and the tab is visible, so a sim scrolled out
 * of view costs nothing.
 */
import { useEffect, useRef, type RefObject } from 'react';
import { createFixedStepLoop } from './fixedStepLoop';
import { notePixelRatio } from './text';

/** Highest pixel ratio we render at; beyond 2 the extra pixels aren't visible. */
export const MAX_PIXEL_RATIO = 2;

/** What a draw call gets. */
export interface CanvasFrame {
  ctx: CanvasRenderingContext2D;
  /** Size in CSS pixels; the context is already scaled for the pixel ratio. */
  width: number;
  height: number;
  /** Position between the last sim tick and the next, 0 to 1. */
  alpha: number;
  /** Real milliseconds since the previous frame. */
  frameMs: number;
}

/** Options for {@link useSimCanvas}. Callbacks may change between renders. */
export interface SimCanvasOptions {
  tickMs: number;
  tick: () => void;
  draw: (frame: CanvasFrame) => void;
  /**
   * How fast simulated time runs, read every frame: 1 is real time, 0 holds
   * the sim still while drawing carries on. Pass `controls.rate` here.
   */
  speed?: () => number;
}

/** Drives `canvasRef` with a fixed-step loop while it is visible. */
export function useSimCanvas(
  canvasRef: RefObject<HTMLCanvasElement | null>,
  options: SimCanvasOptions,
): void {
  // Read through a ref so new callbacks don't restart the loop.
  const latest = useRef(options);
  useEffect(() => {
    latest.current = options;
  });

  const { tickMs } = options;

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d', { alpha: true, colorSpace: 'srgb' });
    if (!canvas || !ctx) return undefined;

    let width = 0;
    let height = 0;
    let onScreen = false;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const ratio = Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO);
      width = rect.width;
      height = rect.height;
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      notePixelRatio(ctx, ratio);
    };

    const loop = createFixedStepLoop({
      tickMs,
      tick: () => latest.current.tick(),
      speed: () => latest.current.speed?.() ?? 1,
      draw: (alpha, frameMs) => {
        ctx.clearRect(0, 0, width, height);
        latest.current.draw({ ctx, width, height, alpha, frameMs });
      },
    });

    const update = () => {
      if (onScreen && document.visibilityState === 'visible') loop.start();
      else loop.stop();
    };

    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(canvas);
    const visibilityObserver = new IntersectionObserver(([entry]) => {
      onScreen = entry?.isIntersecting ?? false;
      update();
    });
    visibilityObserver.observe(canvas);
    document.addEventListener('visibilitychange', update);
    resize();

    return () => {
      loop.stop();
      resizeObserver.disconnect();
      visibilityObserver.disconnect();
      document.removeEventListener('visibilitychange', update);
    };
  }, [canvasRef, tickMs]);
}
