/**
 * The layer between the cables and the components where requests run. Its
 * draw loop also drives the simulation, so traffic stops while the board is
 * off screen or the tab is hidden.
 */
import { useReducedMotion } from 'framer-motion';
import { useRef } from 'react';
import type { BoardLayout } from '../../render/boardGeometry';
import { drawBoardTraffic, type BoardVisuals } from '../../render/scenes/boardScene';
import { usePalette } from '../../render/usePalette';
import { useSimCanvas } from '../../render/useSimCanvas';
import { TRAFFIC_TICK_MS } from '../../sim/models/designTraffic';
import type { BoardMotion } from './boardMotion';
import type { BoardTraffic } from './useBoardTraffic';

/** Props for {@link TrafficCanvas}. */
export interface TrafficCanvasProps {
  traffic: BoardTraffic;
  moving: BoardMotion;
  layout: BoardLayout;
}

/** Requests on their way. Decorative; the page describes the traffic in words. */
export function TrafficCanvas({ traffic, moving, layout }: TrafficCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const visuals = useRef<BoardVisuals>(new Map());
  const palette = usePalette();
  const reduceMotion = useReducedMotion();
  const { run } = traffic;

  useSimCanvas(canvasRef, {
    tickMs: TRAFFIC_TICK_MS,
    tick: run.advance,
    speed: run.controls.rate,
    draw: ({ ctx, alpha, frameMs }) => {
      traffic.onFrame(frameMs);
      drawBoardTraffic(ctx, {
        ...run.frames,
        alpha,
        frameMs,
        curveOf: (link) => moving.cables.get(link)?.get(),
        partSize: layout.partSize,
        palette: palette(),
        visuals: visuals.current,
        calm: Boolean(reduceMotion),
      });
    },
  });

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 -z-10 size-full"
    />
  );
}
