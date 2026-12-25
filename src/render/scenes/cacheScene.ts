/**
 * Drawing for the caching lesson. A client on the left, the cache in the
 * middle drawn as a tray of key chips, the database on the right with its
 * queue, and a hit rate strip along the bottom. Laid out in a fixed
 * 400 x 310 design space and scaled to fit, like the other scenes.
 *
 * The tray is the point of the picture: each chip is one cached key, tinted
 * warmer the more popular that key is. A hit makes its chip glow; a new key
 * pops into its slot while the one it replaced shrinks and fades; the entry
 * the policy would throw out next wears a dashed outline; with a TTL each
 * chip drains a thin bar; unsaved (write-back) entries carry a violet dot.
 */
import { drawChart } from '../chart';
import { clamp01, easeToward, fitScene, linkCurve, settleEase, type Point } from '../geometry';
import { drawLink } from '../link';
import { drawLoadGlow, drawNode, NODE_RADIUS } from '../node';
import {
  blendProgress,
  drawBurst,
  drawFall,
  drawTravelling,
  packetsById,
  PACKET_RADIUS,
} from '../packet';
import type { RenderPalette } from '../palette';
import { drawQueue, levelColor, WARM_LEVEL } from '../queue';
import type { Series } from '../series';
import {
  MAX_CACHE_SLOTS,
  SCAN_KEY_BASE,
  type CachePacket,
  type CacheSnapshot,
  type EvictionPolicy,
} from '../../sim/models/cache';
import { readableFont } from '../text';

/** Size of the design space the layout is drawn in. */
export const CACHE_SCENE_WIDTH = 400;
export const CACHE_SCENE_HEIGHT = 310;

const CLIENT: Point = { x: 34, y: 113 };
const DATABASE: Point = { x: 346, y: 113 };
const DATABASE_RADIUS = NODE_RADIUS * 1.15;

/** The cache tray. */
const TRAY = { x: 96, y: 38, width: 188, height: 150, radius: 18 };
const TRAY_IN: Point = { x: TRAY.x, y: CLIENT.y };
const TRAY_OUT: Point = { x: TRAY.x + TRAY.width, y: DATABASE.y };
const TRAY_TITLE_Y = TRAY.y + 19;

/** Key chips: four to a row, three rows, centered in the tray under its title. */
const COLUMNS = 4;
const CHIP = { width: 38, height: 30, radius: 9, gap: 8 };
const GRID_TOP = TRAY.y + 32;
const GRID_LEFT = TRAY.x + (TRAY.width - (COLUMNS * CHIP.width + (COLUMNS - 1) * CHIP.gap)) / 2;

/** The hit rate strip. */
const CHART = { x: 24, y: 240, width: 330, height: 50 };
const CHART_TITLE_GAP = 8;

const ENTER_MS = 420;
const LEAVE_MS = 520;
const FLASH_MS = 650;
const EASE_MS = 240;
const LOAD_EASE_MS = 260;
/** How far past its size a new chip overshoots before settling. */
const POP_OVERSHOOT = 1.5;
/** Keys ranked below this are tinted warm; the hottest most. */
const HEAT_RANKS = 8;
/** Waiting requests circle the tray's exit at this radius, one turn in this long. */
const ORBIT_RADIUS = 9;
const ORBIT_TURN_MS = 1400;
const GLOW_PULSE_HZ = { calm: 0.8, frantic: 1.3 };
const LABEL_FONT = '500 11px "Figtree Variable", system-ui, sans-serif';
const SMALL_FONT = '500 9.5px "Figtree Variable", system-ui, sans-serif';
const KEY_FONT = '600 11px "Figtree Variable", system-ui, sans-serif';

/** Short names for the policies, as the tray shows them. */
export const POLICY_LABELS: Record<EvictionPolicy, string> = {
  lru: 'least recently used',
  lfu: 'least frequently used',
};

/** Center of chip slot `index`. */
export function slotCenter(index: number): Point {
  const column = index % COLUMNS;
  const row = Math.floor(index / COLUMNS);
  return {
    x: GRID_LEFT + CHIP.width / 2 + column * (CHIP.width + CHIP.gap),
    y: GRID_TOP + CHIP.height / 2 + row * (CHIP.height + CHIP.gap),
  };
}

/** A label for a key: "k3" for regular keys, "s12" for batch scan keys. */
export function keyLabel(key: number): string {
  return key >= SCAN_KEY_BASE ? `s${key - SCAN_KEY_BASE + 1}` : `k${key + 1}`;
}

/** What one chip looked like when it started to leave. */
interface Leaving {
  key: number;
  rank: number;
  uses: number;
  t: number;
}

/** One chip slot's eased state. */
interface ChipVisual {
  key: number | null;
  rank: number;
  uses: number;
  /** 0 just arrived, 1 settled. */
  enter: number;
  leaving: Leaving | null;
  /** Glow after a hit, 1 fading to 0. */
  flash: number;
  lastHitMs: number;
  /** 1 while the slot is within the cache's capacity. */
  active: number;
  nextOut: number;
  freshness: number;
  dirty: number;
}

/** Values that ease toward the sim each frame instead of jumping. */
export interface CacheVisuals {
  chips: ChipVisual[];
  dbLoad: number;
  clockMs: number;
}

/** Fresh visuals: an empty cache with every slot sized to the starting capacity. */
export function createCacheVisuals(capacity: number): CacheVisuals {
  return {
    chips: Array.from({ length: MAX_CACHE_SLOTS }, (_, index) => ({
      key: null,
      rank: -1,
      uses: 0,
      enter: 1,
      leaving: null,
      flash: 0,
      lastHitMs: -Infinity,
      active: index < capacity ? 1 : 0,
      nextOut: 0,
      freshness: 1,
      dirty: 0,
    })),
    dbLoad: 0,
    clockMs: 0,
  };
}

/** Eases the visuals toward a snapshot. Call once per frame. */
export function updateCacheVisuals(
  visuals: CacheVisuals,
  snapshot: CacheSnapshot,
  frameMs: number,
): void {
  visuals.clockMs += frameMs;
  visuals.dbLoad = easeToward(visuals.dbLoad, snapshot.dbLoad, frameMs, LOAD_EASE_MS);
  visuals.chips.forEach((chip, index) => {
    const slot = snapshot.slots[index];
    const key = slot?.key ?? null;
    if (key !== chip.key) {
      // A key moving out keeps its look while it fades, so eviction reads clearly.
      if (chip.key !== null) {
        chip.leaving = { key: chip.key, rank: chip.rank, uses: chip.uses, t: 0 };
      }
      chip.key = key;
      chip.enter = 0;
      chip.flash = 0;
      chip.lastHitMs = -Infinity;
      chip.freshness = 1;
      chip.dirty = 0;
    }
    if (slot && slot.key !== null) {
      chip.rank = slot.rank;
      chip.uses = slot.uses;
      if (slot.lastHitMs > chip.lastHitMs) {
        chip.lastHitMs = slot.lastHitMs;
        chip.flash = 1;
      }
    }
    chip.enter = Math.min(1, chip.enter + frameMs / ENTER_MS);
    chip.flash = Math.max(0, chip.flash - frameMs / FLASH_MS);
    if (chip.leaving) {
      chip.leaving.t += frameMs / LEAVE_MS;
      if (chip.leaving.t >= 1) chip.leaving = null;
    }
    chip.active = easeToward(chip.active, slot ? 1 : 0, frameMs, EASE_MS);
    chip.nextOut = easeToward(chip.nextOut, slot?.nextOut ? 1 : 0, frameMs, EASE_MS);
    chip.freshness = easeToward(chip.freshness, slot?.freshness ?? 1, frameMs, EASE_MS / 2);
    chip.dirty = easeToward(chip.dirty, slot?.dirty ? 1 : 0, frameMs, EASE_MS);
  });
}

/** Everything one frame needs. */
export interface CacheFrame {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  previous: CacheSnapshot;
  current: CacheSnapshot;
  alpha: number;
  visuals: CacheVisuals;
  palette: RenderPalette;
  hitRate: Series;
  /** Chart scroll toward the next sample, 0 to 1. */
  scroll: number;
  /** Flying packets, popping chips and pulsing; off for reduced motion. */
  animate: boolean;
}

/** Paints one frame of the cache scene. */
export function drawCacheScene(frame: CacheFrame): void {
  const { ctx, width, height, palette, visuals, animate } = frame;
  const { scale, offsetX, offsetY } = fitScene(
    width,
    height,
    CACHE_SCENE_WIDTH,
    CACHE_SCENE_HEIGHT,
  );
  ctx.save();
  ctx.translate(offsetX, offsetY);
  ctx.scale(scale, scale);

  drawLink(ctx, linkCurve(CLIENT, TRAY_IN), palette.line);
  drawLink(ctx, linkCurve(TRAY_OUT, DATABASE), palette.line);
  drawTray(frame);
  if (animate) drawPackets(frame);

  const { clockMs } = visuals;
  drawNode(ctx, { at: CLIENT, color: palette.request, palette, clockMs, animate });
  drawDatabase(frame);
  drawLabels(frame);
  drawHitRateStrip(frame);
  ctx.restore();
}

function drawTray(frame: CacheFrame): void {
  const { ctx, palette, current, visuals, animate } = frame;
  ctx.fillStyle = palette.raised;
  ctx.globalAlpha = 0.55;
  ctx.beginPath();
  ctx.roundRect(TRAY.x, TRAY.y, TRAY.width, TRAY.height, TRAY.radius);
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.strokeStyle = palette.warm;
  ctx.globalAlpha = 0.45;
  ctx.lineWidth = 1.2;
  ctx.stroke();
  ctx.globalAlpha = 1;

  ctx.font = readableFont(ctx, LABEL_FONT);
  ctx.textAlign = 'left';
  ctx.fillStyle = palette.ink;
  ctx.fillText('cache', TRAY.x + 14, TRAY_TITLE_Y);
  ctx.textAlign = 'right';
  ctx.font = readableFont(ctx, SMALL_FONT);
  ctx.fillStyle = palette.warm;
  ctx.fillText(POLICY_LABELS[current.policy], TRAY.x + TRAY.width - 14, TRAY_TITLE_Y);

  const showTtl = current.ttlMs > 0;
  visuals.chips.forEach((chip, index) => {
    const at = slotCenter(index);
    drawEmptySlot(ctx, at, chip.active, palette);
    if (chip.leaving) drawLeavingChip(ctx, at, chip.leaving, palette, animate);
    if (chip.key !== null) drawChip(ctx, at, chip, showTtl, palette, animate);
  });
}

function chipPath(ctx: CanvasRenderingContext2D, at: Point, scale = 1, grow = 0): void {
  const width = CHIP.width * scale + grow * 2;
  const height = CHIP.height * scale + grow * 2;
  ctx.beginPath();
  ctx.roundRect(at.x - width / 2, at.y - height / 2, width, height, CHIP.radius * scale + grow);
}

/** A free slot is a faint dashed outline; one beyond the capacity all but vanishes. */
function drawEmptySlot(
  ctx: CanvasRenderingContext2D,
  at: Point,
  active: number,
  palette: RenderPalette,
): void {
  ctx.strokeStyle = palette.line;
  ctx.globalAlpha = 0.12 + 0.5 * active;
  ctx.lineWidth = 1;
  ctx.setLineDash([3, 3]);
  chipPath(ctx, at);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.globalAlpha = 1;
}

/** How warm a key's chip is: 1 for the hottest key, 0 past {@link HEAT_RANKS} or for scan keys. */
function heat(rank: number): number {
  if (rank < 0) return 0;
  return clamp01(1 - rank / HEAT_RANKS) ** 1.4;
}

/** Ease out with a small overshoot, so a new chip pops into its slot. */
function popEase(t: number): number {
  const u = clamp01(t) - 1;
  return 1 + (POP_OVERSHOOT + 1) * u ** 3 + POP_OVERSHOOT * u ** 2;
}

function drawChipBody(
  ctx: CanvasRenderingContext2D,
  at: Point,
  key: number,
  rank: number,
  uses: number,
  scale: number,
  palette: RenderPalette,
): void {
  const scan = key >= SCAN_KEY_BASE;
  chipPath(ctx, at, scale);
  ctx.fillStyle = palette.base;
  ctx.fill();
  const warmth = heat(rank);
  if (warmth > 0) {
    ctx.save();
    ctx.globalAlpha *= 0.12 + 0.3 * warmth;
    ctx.fillStyle = palette.warm;
    ctx.fill();
    ctx.restore();
  }
  ctx.save();
  ctx.globalAlpha *= 0.7;
  ctx.strokeStyle = warmth > 0 ? palette.warm : palette.line;
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.restore();

  ctx.textAlign = 'center';
  ctx.font = readableFont(ctx, KEY_FONT);
  ctx.fillStyle = scan ? palette.mist : palette.ink;
  ctx.fillText(keyLabel(key), at.x, at.y + 1 * scale);
  ctx.font = readableFont(ctx, SMALL_FONT);
  ctx.fillStyle = palette.mist;
  ctx.fillText(`${uses}x`, at.x, at.y + 11 * scale);
}

function drawChip(
  ctx: CanvasRenderingContext2D,
  at: Point,
  chip: ChipVisual,
  showTtl: boolean,
  palette: RenderPalette,
  animate: boolean,
): void {
  if (chip.key === null) return;
  const scale = animate ? 0.6 + 0.4 * popEase(chip.enter) : 1;
  ctx.save();
  ctx.globalAlpha = animate ? clamp01(chip.enter * 2.5) : settleEase(chip.enter);

  if (chip.flash > 0) {
    ctx.save();
    ctx.shadowColor = palette.served;
    ctx.shadowBlur = 14 * chip.flash;
    ctx.globalAlpha *= chip.flash;
    ctx.strokeStyle = palette.served;
    ctx.lineWidth = 1.6;
    chipPath(ctx, at, scale, 1);
    ctx.stroke();
    ctx.restore();
  }

  drawChipBody(ctx, at, chip.key, chip.rank, chip.uses, scale, palette);

  if (showTtl) {
    const inset = 7;
    const length = (CHIP.width - inset * 2) * chip.freshness * scale;
    const y = at.y + (CHIP.height / 2 - 4) * scale;
    ctx.strokeStyle = palette.warm;
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    ctx.globalAlpha *= 0.85;
    ctx.beginPath();
    ctx.moveTo(at.x - (CHIP.width / 2 - inset) * scale, y);
    ctx.lineTo(at.x - (CHIP.width / 2 - inset) * scale + length, y);
    ctx.stroke();
    ctx.lineCap = 'butt';
  }
  ctx.restore();

  if (chip.dirty > 0.02) {
    ctx.globalAlpha = chip.dirty;
    ctx.fillStyle = palette.balancer;
    ctx.beginPath();
    ctx.arc(at.x + CHIP.width / 2 - 6, at.y - CHIP.height / 2 + 6, 2.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  }
  if (chip.nextOut > 0.02) {
    ctx.strokeStyle = palette.dropped;
    ctx.globalAlpha = 0.85 * chip.nextOut;
    ctx.lineWidth = 1.2;
    ctx.setLineDash([3, 3]);
    chipPath(ctx, at, 1, 3);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
  }
}

/** An evicted or expired chip shrinks, sinks a touch and fades out. */
function drawLeavingChip(
  ctx: CanvasRenderingContext2D,
  at: Point,
  leaving: Leaving,
  palette: RenderPalette,
  animate: boolean,
): void {
  const t = settleEase(leaving.t);
  ctx.save();
  ctx.globalAlpha = 1 - t;
  const sunk = animate ? { x: at.x, y: at.y + 5 * t } : at;
  drawChipBody(
    ctx,
    sunk,
    leaving.key,
    leaving.rank,
    leaving.uses,
    animate ? 1 - 0.25 * t : 1,
    palette,
  );
  ctx.restore();
}

function packetColor(packet: CachePacket, palette: RenderPalette): string {
  if (packet.kind === 'write') return palette.balancer;
  if (packet.kind === 'scan') return palette.mist;
  return palette.request;
}

function drawPackets({ ctx, previous, current, alpha, palette, visuals }: CacheFrame): void {
  const before = packetsById(previous.packets);
  for (const packet of current.packets) {
    const progress = blendProgress(before.get(packet.id), packet, alpha);
    const color = packetColor(packet, palette);
    switch (packet.stage) {
      case 'ingress':
        drawTravelling(ctx, linkCurve(CLIENT, TRAY_IN), progress, color);
        break;
      case 'fetch':
      case 'flush':
        drawTravelling(ctx, linkCurve(TRAY_OUT, DATABASE), progress, color);
        break;
      case 'reply':
        drawTravelling(ctx, linkCurve(DATABASE, TRAY_OUT), progress, palette.warm);
        break;
      case 'hit':
      case 'filled':
        // At a slot the chip's own glow shows the hit; a saved write rings the database.
        if (packet.slot < 0) drawBurst(ctx, DATABASE, DATABASE_RADIUS, progress, color);
        break;
      case 'waiting':
        drawWaiting(ctx, packet.id, visuals.clockMs, color);
        break;
      case 'dropped':
        drawFall(ctx, DATABASE, DATABASE_RADIUS, packet.id, progress, palette.dropped);
        break;
      case 'db':
        break;
    }
  }
}

/** A request waiting on someone else's database fetch circles the tray's exit. */
function drawWaiting(ctx: CanvasRenderingContext2D, id: number, clockMs: number, color: string) {
  const angle = (clockMs / ORBIT_TURN_MS + id * 0.37) * Math.PI * 2;
  ctx.fillStyle = color;
  ctx.globalAlpha = 0.85;
  ctx.beginPath();
  ctx.arc(
    TRAY_OUT.x + Math.cos(angle) * ORBIT_RADIUS,
    TRAY_OUT.y + Math.sin(angle) * ORBIT_RADIUS,
    PACKET_RADIUS * 0.7,
    0,
    Math.PI * 2,
  );
  ctx.fill();
  ctx.globalAlpha = 1;
}

function drawDatabase({ ctx, palette, visuals, animate }: CacheFrame): void {
  const { dbLoad, clockMs } = visuals;
  if (dbLoad > WARM_LEVEL) {
    const urgency = (dbLoad - WARM_LEVEL) / (1 - WARM_LEVEL);
    const pulseHz = GLOW_PULSE_HZ.calm + (GLOW_PULSE_HZ.frantic - GLOW_PULSE_HZ.calm) * urgency;
    drawLoadGlow(
      ctx,
      DATABASE,
      levelColor(dbLoad, palette),
      (dbLoad - WARM_LEVEL) * 0.8,
      clockMs,
      animate ? pulseHz : 0,
      DATABASE_RADIUS,
    );
  }
  drawNode(ctx, {
    at: DATABASE,
    color: palette.served,
    palette,
    radius: DATABASE_RADIUS,
    clockMs,
    phase: 0.9,
    animate,
  });
  drawQueue(ctx, {
    at: { x: DATABASE.x - 3.5, y: DATABASE.y + DATABASE_RADIUS + 26 },
    level: dbLoad,
    height: 30,
    palette,
    clockMs,
    animate,
  });
}

function drawLabels({ ctx, palette, current }: CacheFrame): void {
  ctx.font = readableFont(ctx, LABEL_FONT);
  ctx.textAlign = 'center';
  ctx.fillStyle = palette.mist;
  ctx.fillText('clients', CLIENT.x, CLIENT.y + NODE_RADIUS + 17);
  ctx.fillText('database', DATABASE.x, DATABASE.y + DATABASE_RADIUS + 17);
  ctx.font = readableFont(ctx, SMALL_FONT);
  const busy = current.dbPerSecond / current.dbCapacity;
  ctx.fillStyle = busy > 0.85 ? palette.dropped : busy > 0.6 ? palette.warm : palette.mist;
  ctx.fillText(
    `${current.dbPerSecond.toFixed(1)} of ${current.dbCapacity} jobs/s`,
    DATABASE.x,
    DATABASE.y - DATABASE_RADIUS - 10,
  );
  if (current.coalesce) {
    ctx.fillStyle = palette.request;
    ctx.fillText('coalescing misses', TRAY_OUT.x - 50, TRAY.y + TRAY.height + 14);
  }
}

function drawHitRateStrip({ ctx, hitRate, palette, scroll }: CacheFrame): void {
  ctx.font = readableFont(ctx, LABEL_FONT);
  ctx.fillStyle = palette.ink;
  ctx.textAlign = 'left';
  ctx.fillText('hit rate', CHART.x, CHART.y - CHART_TITLE_GAP);
  drawChart(ctx, {
    rect: CHART,
    lines: [{ series: hitRate, color: palette.served }],
    top: 100,
    scroll,
    palette,
    format: (value) => `${Math.round(value)}%`,
  });
}
