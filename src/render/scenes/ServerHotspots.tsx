/**
 * Invisible buttons laid over the mini cluster's servers, so a server can be
 * taken down or brought back with a click, a tap or the keyboard, and screen
 * readers hear what each one does. Hovering or focusing one lights the ring
 * the canvas draws around that server.
 */
import { SCENE_HEIGHT, SCENE_WIDTH, SERVERS } from './miniClusterScene';

/** Props for {@link ServerHotspots}. */
export interface ServerHotspotsProps {
  /** Which servers are up, by index. */
  up: readonly boolean[];
  onToggle: (index: number) => void;
  /** Called with the server under the pointer or focus, or -1 when it leaves. */
  onHover: (index: number) => void;
}

/** One button per server, positioned over the canvas in scene space. */
export function ServerHotspots({ up, onToggle, onHover }: ServerHotspotsProps) {
  return SERVERS.map((point, index) => {
    const isUp = up[index] ?? true;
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
        aria-label={isUp ? `Take server ${index + 1} down` : `Bring server ${index + 1} back`}
        className="absolute size-12 -translate-x-1/2 -translate-y-1/2 cursor-pointer rounded-full focus-visible:outline-offset-0"
        style={{
          left: `${(point.x / SCENE_WIDTH) * 100}%`,
          top: `${(point.y / SCENE_HEIGHT) * 100}%`,
        }}
      />
    );
  });
}
