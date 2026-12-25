/**
 * Drawing for the replication lesson. Laid out in a fixed 400 x 310 design
 * space and scaled to fit, like the other scenes.
 *
 * Each server is a row with its log running to the right, and the three logs
 * are lined up by position. A follower that is behind simply ends earlier,
 * so replication lag is a gap you can see. Copies fall from the leader's row
 * into the place they will take, and reads rise from below to the place
 * where the write they want should be.
 *
 * The color of a write says how safe it is: hollow while it isn't saved yet,
 * warm while only one server has it, mint once there are two. The leader is
 * always the top row; after a failover the rows trade places.
 */
import { clamp01, easeToward, fitScene, lerp, settleEase, travelEase } from '../geometry';
import { drawCrack, drawNode } from '../node';
import { PACKET_RADIUS } from '../packet';
import type { RenderPalette } from '../palette';
import {
  LOG_VIEW,
  READ_WINDOW,
  SERVER_NAMES,
  type ReadOutcome,
  type ReplicaSnapshot,
  type ServerId,
  type ServerView,
} from '../../sim/models/replicaSet';
import { readableFont } from '../text';

/** Size of the design space the layout is drawn in. */
export const REPLICA_SCENE_WIDTH = 400;
export const REPLICA_SCENE_HEIGHT = 310;

const RIGHT = 386;
/** Middle of each row, leader first. */
const ROWS = [98, 163, 228] as const;
const NODE = { x: 30, radius: 14 };
/** The part of a row the log is drawn in. */
const LOG = { left: 56, right: RIGHT };
const TILE_HEIGHT = 22;
const CAPTION_RISE = TILE_HEIGHT / 2 + 8;

/** Room one log position takes. Fast traffic and long delays need more positions. */
const PITCH = { min: (LOG.right - LOG.left) / LOG_VIEW, max: 17 };
/** Positions shown beyond the gap that traffic and delay normally cause. */
const SPARE_POSITIONS = 8;

/** The last reads: one pip each, with the server that answered. */
const LANE = { y: 285, left: 56, pitch: 19, size: 15 };
/** Where reads set off from, just above their pips. */
const READ_START_Y = 268;

/** How far above its place a new write starts, and how far a lost one sinks. */
const DROP_RISE = 24;
const SINK = 16;

const SCROLL_EASE_MS = 260;
const FADE_EASE_MS = 180;
/** Rows trade places and the zoom changes slowly enough to follow. */
const ROW_EASE_MS = 380;

const LABEL_FONT = '500 11px "Figtree Variable", system-ui, sans-serif';
const SMALL_FONT = '500 9.5px "Figtree Variable", system-ui, sans-serif';
const TITLE_FONT = '600 12px "Bricolage Grotesque Variable", system-ui, sans-serif';
const NAME_FONT = '600 13px "Bricolage Grotesque Variable", system-ui, sans-serif';

/** One write in one server's log. Levels run from 0 to 1. */
interface TileVisual {
  pos: number;
  life: number;
  /** Distance above its place while it settles in, below it while it sinks. */
  lift: number;
  saved: number;
  /** On two servers or more. */
  safe: number;
  orphan: number;
}

interface RowVisual {
  y: number;
  up: number;
  tiles: Map<number, TileVisual>;
}

/** Values that ease toward the sim each frame instead of jumping. */
export interface ReplicaVisuals {
  rows: RowVisual[];
  /** Length of the longest log, followed smoothly; the logs scroll with it. */
  head: number;
  pitch: number;
  /** One level per finished read still shown, by read id. */
  pips: Map<number, { slot: number; life: number }>;
  clockMs: number;
  /** True until the first frame, when everything starts in place. */
  first: boolean;
}

/** Fresh visuals; the first update puts everything where it belongs. */
export function createReplicaVisuals(): ReplicaVisuals {
  return {
    rows: ROWS.map((y) => ({ y, up: 1, tiles: new Map() })),
    head: 0,
    pitch: PITCH.max,
    pips: new Map(),
    clockMs: 0,
    first: true,
  };
}

/** Which row each server belongs on: the leader on top, the others in order below. */
export function rowsOf({ servers, leader }: Pick<ReplicaSnapshot, 'servers' | 'leader'>): number[] {
  let next = 1;
  return servers.map(({ id }) => (id === leader ? 0 : next++));
}

/**
 * Room per log position. It follows the settings, not the current gap, or
 * the whole picture would keep zooming in and out with every write.
 */
export function pitchFor({
  writesPerSecond,
  delayMs,
}: Pick<ReplicaSnapshot, 'writesPerSecond' | 'delayMs'>): number {
  const gap = writesPerSecond * ((delayMs * 2) / 1000);
  const positions = gap * 1.3 + SPARE_POSITIONS;
  return Math.min(Math.max((LOG.right - LOG.left) / positions, PITCH.min), PITCH.max);
}

/** Eases the visuals toward a snapshot. Call once per frame. */
export function updateReplicaVisuals(
  visuals: ReplicaVisuals,
  snapshot: ReplicaSnapshot,
  frameMs: number,
): void {
  // Starting in place is one very long frame; after that, everything glides.
  const ms = visuals.first ? 1e6 : frameMs;
  const fade = (from: number, to: number) => easeToward(from, to, ms, FADE_EASE_MS);
  visuals.clockMs += frameMs;

  const longest = Math.max(...snapshot.servers.map(({ length }) => length));
  visuals.head = easeToward(visuals.head, longest, ms, SCROLL_EASE_MS);
  visuals.pitch = easeToward(visuals.pitch, pitchFor(snapshot), ms, ROW_EASE_MS);

  const rows = rowsOf(snapshot);
  for (const server of snapshot.servers) {
    const row = visuals.rows[server.id] as RowVisual;
    row.y = easeToward(row.y, ROWS[rows[server.id] as number] as number, ms, ROW_EASE_MS);
    row.up = fade(row.up, server.up ? 1 : 0);
    updateTiles(row, server, snapshot, fade);
  }

  const shown = new Set(snapshot.results.map(({ id }) => id));
  snapshot.results.forEach(({ id }, slot) => {
    // New ones come in from the right, so they never lie on top of the one before.
    const pip = visuals.pips.get(id) ?? { slot: slot + 1, life: 0 };
    pip.slot = easeToward(pip.slot, slot, ms, SCROLL_EASE_MS);
    pip.life = fade(pip.life, 1);
    visuals.pips.set(id, pip);
  });
  for (const id of visuals.pips.keys()) if (!shown.has(id)) visuals.pips.delete(id);
  visuals.first = false;
}

type Fade = (from: number, to: number) => number;

function updateTiles(
  row: RowVisual,
  server: ServerView,
  { savedLength }: ReplicaSnapshot,
  fade: Fade,
): void {
  const present = new Set<number>();
  for (const { id, pos, copies, orphan } of server.entries) {
    present.add(id);
    let tile = row.tiles.get(id);
    if (!tile) {
      // New writes fall in from above. Followers get theirs from a falling copy already.
      const lift = server.leader ? DROP_RISE : 0;
      tile = { pos, life: 0, lift, saved: 0, safe: copies >= 2 ? 1 : 0, orphan: 0 };
      row.tiles.set(id, tile);
    }
    tile.life = fade(tile.life, 1);
    tile.lift = fade(tile.lift, 0);
    tile.saved = fade(tile.saved, orphan || pos < savedLength ? 1 : 0);
    tile.safe = fade(tile.safe, copies >= 2 ? 1 : 0);
    tile.orphan = fade(tile.orphan, orphan ? 1 : 0);
  }
  for (const [id, tile] of row.tiles) {
    if (present.has(id)) continue;
    tile.life = fade(tile.life, 0);
    tile.lift = fade(tile.lift, -SINK);
    if (tile.life < 0.02) row.tiles.delete(id);
  }
}

/** Everything one frame needs. */
export interface ReplicaFrame {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  previous: ReplicaSnapshot;
  current: ReplicaSnapshot;
  alpha: number;
  visuals: ReplicaVisuals;
  palette: RenderPalette;
  /** Travelling copies and reads, and breathing nodes; off for reduced motion. */
  animate: boolean;
}

/** Paints one frame of the replication scene. */
export function drawReplicaScene(frame: ReplicaFrame): void {
  const { ctx, width, height } = frame;
  const fit = fitScene(width, height, REPLICA_SCENE_WIDTH, REPLICA_SCENE_HEIGHT);
  ctx.save();
  ctx.translate(fit.offsetX, fit.offsetY);
  ctx.scale(fit.scale, fit.scale);
  drawTracks(frame);
  // Travellers go behind the tiles, so they slip under the rows they pass.
  if (frame.animate) {
    drawCopies(frame);
    drawReads(frame);
  }
  drawTiles(frame);
  drawAnswers(frame);
  drawServers(frame);
  drawLane(frame);
  ctx.restore();
}

/** Center of a log position. The end of the longest log stays at the right edge. */
const tileX = ({ head, pitch }: ReplicaVisuals, pos: number) =>
  LOG.right - (head - pos - 0.5) * pitch;

/**
 * Fades things out as they scroll away under the server's node, and in at the
 * right, where a burst of writes can briefly run ahead of the scrolling.
 */
const edgeFade = (x: number, pitch: number) =>
  clamp01((x - pitch / 2 - LOG.left) / 14) * clamp01((LOG.right + 10 - x - pitch / 2) / 10);

const rowY = (visuals: ReplicaVisuals, server: ServerId) => visuals.rows[server]?.y ?? ROWS[0];

/** The empty part of each log: a thin line where the missing writes will go. */
function drawTracks({ ctx, visuals, palette }: ReplicaFrame): void {
  ctx.strokeStyle = palette.line;
  ctx.lineWidth = 1;
  ctx.setLineDash([2, 4]);
  for (const { y } of visuals.rows) {
    ctx.beginPath();
    ctx.moveTo(LOG.left, y);
    ctx.lineTo(LOG.right, y);
    ctx.stroke();
  }
  ctx.setLineDash([]);
}

function drawDot(ctx: CanvasRenderingContext2D, x: number, y: number, color: string): void {
  ctx.fillStyle = color;
  ctx.shadowColor = color;
  ctx.shadowBlur = 10;
  ctx.beginPath();
  ctx.arc(x, y, PACKET_RADIUS * 0.9, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowBlur = 0;
}

function drawCopies({ ctx, previous, current, alpha, visuals, palette }: ReplicaFrame): void {
  const before = new Map(previous.copying.map((copy) => [`${copy.to}:${copy.id}`, copy.progress]));
  const top = rowY(visuals, current.leader) + TILE_HEIGHT / 2;
  for (const { id, pos, to, progress } of current.copying) {
    const x = tileX(visuals, pos);
    const t = lerp(before.get(`${to}:${id}`) ?? 0, progress, alpha);
    ctx.globalAlpha = edgeFade(x, visuals.pitch) * clamp01(t * 6);
    drawDot(ctx, x, lerp(top, rowY(visuals, to), travelEase(t)), palette.served);
  }
  ctx.globalAlpha = 1;
}

function drawReads({ ctx, previous, current, alpha, visuals, palette }: ReplicaFrame): void {
  for (const read of current.reads) {
    if (read.stage !== 'travel') continue;
    const before = previous.reads.find((other) => other.id === read.id)?.progress ?? 0;
    const t = lerp(before, read.progress, alpha);
    const x = tileX(visuals, read.pos);
    ctx.globalAlpha = edgeFade(x, visuals.pitch) * clamp01(t * 6);
    const to = rowY(visuals, read.server) + TILE_HEIGHT / 2;
    drawDot(ctx, x, lerp(READ_START_Y, to, travelEase(t)), palette.request);
  }
  ctx.globalAlpha = 1;
}

function drawTiles({ ctx, visuals, palette }: ReplicaFrame): void {
  const { pitch } = visuals;
  const width = pitch * 0.78;
  for (const row of visuals.rows) {
    for (const tile of row.tiles.values()) {
      const x = tileX(visuals, tile.pos);
      const strength = tile.life * edgeFade(x, pitch) * lerp(0.4, 1, row.up);
      if (strength < 0.02) continue;
      ctx.beginPath();
      ctx.roundRect(
        x - width / 2,
        row.y - TILE_HEIGHT / 2 - tile.lift,
        width,
        TILE_HEIGHT,
        Math.min(5, width / 3),
      );
      // An opaque base first, so travellers really disappear behind the row.
      ctx.globalAlpha = strength;
      ctx.fillStyle = palette.raised;
      ctx.fill();
      const body = tile.saved * (1 - tile.orphan);
      for (const [color, level] of [
        [palette.balancer, 1 - tile.saved],
        [palette.warm, body * (1 - tile.safe)],
        [palette.served, body * tile.safe],
        [palette.dropped, tile.orphan],
      ] as const) {
        if (level < 0.02) continue;
        ctx.fillStyle = color;
        // Not saved yet is hollow: an outline with barely any fill.
        ctx.globalAlpha = strength * level * (color === palette.balancer ? 0.12 : 0.72);
        ctx.fill();
        ctx.strokeStyle = color;
        ctx.globalAlpha = strength * level * 0.9;
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    }
  }
  ctx.globalAlpha = 1;
}

const outcomeColor = (outcome: ReadOutcome, palette: RenderPalette) =>
  ({ fresh: palette.request, stale: palette.dropped, failed: palette.mist })[outcome];

/** A ring around the place a read looked at: solid if its write was there, dashed if not. */
function drawAnswers({ ctx, previous, current, alpha, visuals, palette }: ReplicaFrame): void {
  for (const { id, server, pos, outcome, progress } of current.reads) {
    if (!outcome) continue;
    const last = previous.reads.find((other) => other.id === id);
    const t = lerp(last?.outcome ? last.progress : 0, progress, alpha);
    const x = tileX(visuals, pos);
    const grow = settleEase(t * 3) * 3;
    const width = visuals.pitch * 0.78 + grow;
    const height = TILE_HEIGHT + grow;
    ctx.beginPath();
    ctx.roundRect(x - width / 2, rowY(visuals, server) - height / 2, width, height, 6);
    ctx.strokeStyle = outcomeColor(outcome, palette);
    ctx.lineWidth = 1.8;
    ctx.globalAlpha = (1 - t) * edgeFade(x, visuals.pitch);
    if (outcome !== 'fresh') ctx.setLineDash([3, 3]);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  ctx.globalAlpha = 1;
}

/** What a row says about its server. */
function captionOf(server: ServerView, { leaderless }: ReplicaSnapshot): string {
  if (!server.up) return server.leader ? 'leader, down' : 'down';
  if (server.leader) return 'leader, takes every write';
  if (leaderless) return 'follower, waiting for the leader';
  return server.behind === 0 ? 'follower, up to date' : `follower, ${server.behind} behind`;
}

/** What is special right now, or nothing. */
function statusOf({ leaderless, blocked }: ReplicaSnapshot): string {
  if (leaderless) return 'no leader, nobody can write';
  return blocked ? 'waiting for followers' : '';
}

function drawServers({ ctx, current, visuals, palette, animate }: ReplicaFrame): void {
  for (const server of current.servers) {
    const row = visuals.rows[server.id] as RowVisual;
    const at = { x: NODE.x, y: row.y };
    drawNode(ctx, {
      at,
      color: server.leader ? palette.served : palette.line,
      palette,
      life: row.up,
      radius: NODE.radius,
      clockMs: visuals.clockMs,
      phase: server.id * 0.6,
      animate,
    });
    // The name sits where the node's core would be.
    ctx.fillStyle = palette.raised;
    ctx.beginPath();
    ctx.arc(at.x, at.y, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.font = readableFont(ctx, NAME_FONT);
    ctx.textAlign = 'center';
    ctx.fillStyle = palette.ink;
    ctx.globalAlpha = lerp(0.5, 1, row.up);
    ctx.fillText(SERVER_NAMES[server.id], at.x, at.y + 4.5);
    ctx.globalAlpha = 1;
    drawCrack(ctx, at, 1 - row.up, palette.dropped);

    ctx.font = readableFont(ctx, SMALL_FONT);
    ctx.textAlign = 'left';
    ctx.fillStyle = server.up ? palette.mist : palette.dropped;
    ctx.fillText(captionOf(server, current), LOG.left, row.y - CAPTION_RISE);
  }
  const status = statusOf(current);
  if (!status) return;
  ctx.font = readableFont(ctx, TITLE_FONT);
  ctx.textAlign = 'right';
  ctx.fillStyle = current.leaderless ? palette.dropped : palette.warm;
  ctx.fillText(status, RIGHT, ROWS[0] - CAPTION_RISE);
}

/** The last reads, oldest on the left: who answered, and whether the answer was right. */
function drawLane({ ctx, current, visuals, palette }: ReplicaFrame): void {
  const { y, left, pitch, size } = LANE;
  ctx.font = readableFont(ctx, LABEL_FONT);
  ctx.textAlign = 'left';
  ctx.fillStyle = palette.ink;
  ctx.fillText('reads', 14, y + 4);
  for (const { id, server, outcome } of current.results) {
    const pip = visuals.pips.get(id);
    if (!pip) continue;
    const color = outcomeColor(outcome, palette);
    const x = left + pip.slot * pitch;
    ctx.beginPath();
    ctx.roundRect(x, y - size / 2, size, size, 5);
    ctx.fillStyle = color;
    ctx.globalAlpha = pip.life * 0.2;
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = 1;
    ctx.globalAlpha = pip.life * 0.9;
    if (outcome !== 'fresh') ctx.setLineDash([2.5, 2]);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.font = readableFont(ctx, SMALL_FONT);
    ctx.textAlign = 'center';
    ctx.fillStyle = palette.ink;
    ctx.globalAlpha = pip.life;
    ctx.fillText(SERVER_NAMES[server], x + size / 2, y + 3.4);
  }
  ctx.globalAlpha = 1;
  if (current.results.length < READ_WINDOW) return;
  const failed = current.results.filter(({ outcome }) => outcome === 'failed').length;
  ctx.font = readableFont(ctx, LABEL_FONT);
  ctx.textAlign = 'right';
  const wrong = failed > 0 || current.staleReads > 0;
  ctx.fillStyle = wrong ? palette.dropped : palette.request;
  const text = failed > 0 ? `${failed} no answer` : `${current.staleReads} out of date`;
  ctx.fillText(wrong ? text : 'all fresh', RIGHT, y + 4);
}
