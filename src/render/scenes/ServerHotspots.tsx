/**
 * Invisible buttons laid over a scene's servers, so a server can be taken
 * down or brought back with a click, a tap or the keyboard, and screen
 * readers hear what each one does. Hovering or focusing one lights the ring
 * the canvas draws around that server. Works for any scene: pass where the
 * servers sit in its design space.
 */
import type { Point } from '../geometry';
import { SCENE_HEIGHT, SCENE_WIDTH, SERVERS } from './miniClusterScene';

/** Props for {@link ServerHotspots}. */
export interface ServerHotspotsProps {
  /** Which servers are up, by index. */
  up: readonly boolean[];
  onToggle: (index: number) => void;
  /** Called with the server under the pointer or focus, or -1 when it leaves. */
  onHover: (index: number) => void;
  /** Server centers in design space. Defaults to the mini cluster's layout. */
  points?: readonly Point[];
  /** Size of the design space the points are in. */
  scene?: { width: number; height: number };
  /** Spoken name of each server; defaults to "server 1", "server 2"... */
  names?: readonly string[];
}

/** One button per server, positioned over the canvas in scene space. */
export function ServerHotspots({
  up,
  onToggle,
  onHover,
  points = SERVERS,
  scene = { width: SCENE_WIDTH, height: SCENE_HEIGHT },
  names,
}: ServerHotspotsProps) {
  return points.map((point, index) => {
    const isUp = up[index] ?? true;
    const name = names?.[index] ?? `server ${index + 1}`;
    const hover = (on: boolean) => onHover(on ? index : -1);
    return (
      <button
        key={index}
        type="button"
        onClick={() => onToggle(index)}
        onPointerEnter={() => hover(true)}
        onPointerLeave={() => hover(false)}
        onFocus={() => hover(true)}
        onBlur={() => hover(false)}
        aria-label={isUp ? `Take ${name} down` : `Bring ${name} back`}
        className="absolute size-12 -translate-x-1/2 -translate-y-1/2 cursor-pointer rounded-full focus-visible:outline-offset-0"
        style={{
          left: `${(point.x / scene.width) * 100}%`,
          top: `${(point.y / scene.height) * 100}%`,
        }}
      />
    );
  });
}
