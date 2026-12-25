/**
 * Drawing for the Raft log lesson. Laid out in a fixed 400 x 310 design space
 * and scaled to fit, like the other scenes.
 *
 * Every server is a row with its log running to the right, and all logs are
 * lined up by position. A write wears the color and number of its term, so
 * two leaders writing at the same time can't be mistaken for each other. It
 * is hollow while it waits and solid once its server knows it is confirmed.
 *
 * One line runs down through all rows and marks how far each server knows
 * writes to be confirmed. It bends while the news travels, and when the
 * network is cut it tears: one half moves on, the other one stands still.
 */
import { clamp01, easeToward, fitScene, lerp, travelEase } from '../geometry';
import { drawCrack, drawLoadGlow, drawNode } from '../node';
import { blendProgress, PACKET_RADIUS } from '../packet';
import { seriesColors, type RenderPalette } from '../palette';
import { MAJORITY, RAFT_SERVERS } from '../../sim/models/raft';
import {
  LOG_VIEW,
  type LogMessageView,
  type LogServerView,
  type LogSnapshot,
} from '../../sim/models/raftLog';
import { serverName } from './raftScene';
import { drawLegendRow } from '../legend';
import { readableFont } from '../text';

/** Size of the design space the layout is drawn in. */
export const LOG_SCENE_WIDTH = 400;
export const LOG_SCENE_HEIGHT = 310;

const LEFT = 14;
const RIGHT = 386;
/** Middle of the first row, and the way from one to the next. */
const ROWS = { top: 74, pitch: 43 };
/** How far a cut pushes the two groups apart. */
const CUT_SPREAD = 9;
const NODE = { x: 29, radius: 13, timerRadius: 17 };
/** Messages without writes travel here, between the servers and their logs. */
const LANE = { x: 49, bulge: 15 };
/** The part of a row the log is drawn in. */
const LOG = { left: 74, right: RIGHT };
const TILE_HEIGHT = 17;
const CAPTION_RISE = TILE_HEIGHT / 2 + 5;
/** Room per position. Below `roomy` there is none for numbers. */
const PITCH = { min: (LOG.right - LOG.left) / LOG_VIEW, max: 17, roomy: 12 };
/** Positions kept in view before the oldest one that still waits somewhere. */
const SPARE_POSITIONS = 7;
const LEGEND_Y = 296;
/** How far new writes fall into place, and thrown away ones sink. */
const DROP_RISE = 14;
const SINK = 13;
/** Part of its way on which a message fades at the cut. */
const LOST = { from: 0.3, to: 0.55 };
/** A follower this many writes behind gets a mention. */
const FAR_BEHIND = 4;

const SCROLL_EASE_MS = 260;
const FADE_EASE_MS = 180;
/** Thrown away writes go slowly: it's the moment to look at after a cut. */
const FAREWELL_EASE_MS = 520;
const LINE_EASE_MS = 130;
const TIMER_EASE_MS = 80;
/** Rows move apart and the zoom changes slowly enough to follow. */
const ROW_EASE_MS = 380;

const SMALL_FONT = '500 9.5px "Figtree Variable", system-ui, sans-serif';
const NUMBER_FONT = '600 9px "Figtree Variable", system-ui, sans-serif';
const NAME_FONT = '700 12px "Bricolage Grotesque Variable", system-ui, sans-serif';
const TITLE_FONT = '600 13px "Bricolage Grotesque Variable", system-ui, sans-serif';

/** One write in one server's log. Levels run from 0 to 1. */
interface TileVisual {
  pos: number;
  term: number;
  life: number;
  /** Distance above its place while it settles in, below it while it sinks. */
  lift: number;
  solid: number;
  thrown: number;
}

interface RowVisual {
  y: number;
  life: number;
  leading: number;
  asking: number;
  cracked: number;
  timer: number;
  timerShown: number;
  /** Where the confirmed part ends, in log positions. */
  line: number;
  tiles: Map<number, TileVisual>;
}

/** Values that ease toward the sim each frame instead of jumping. */
export interface LogVisuals {
  rows: RowVisual[];
  /** Length of the longest log, followed smoothly; the logs scroll with it. */
  head: number;
  pitch: number;
  /** 0 for a whole network, 1 for a torn one. */
  torn: number;
  status: number;
  /** Said last, so it can fade out after it stopped being true. */
  statusText: readonly [string, string];
  clockMs: number;
  /** True until the first frame, when everything starts in place. */
  first: boolean;
}

/** Fresh visuals; the first update puts everything where it belongs. */
export function createLogVisuals(): LogVisuals {
  return {
    rows: Array.from({ length: RAFT_SERVERS }, (_, id) => ({
      y: ROWS.top + id * ROWS.pitch,
      life: 1,
      leading: 0,
      asking: 0,
      cracked: 0,
      timer: 0,
      timerShown: 0,
      line: 0,
      tiles: new Map(),
    })),
    head: 0,
    pitch: PITCH.max,
    torn: 0,
    status: 0,
    statusText: ['', ''],
    clockMs: 0,
    first: true,
  };
}

/** Which row each server belongs on: whoever is cut off goes to the bottom. */
export function logRowsOf(servers: readonly Pick<LogServerView, 'id' | 'cutOff'>[]): number[] {
  const order = [...servers].sort((a, b) => Number(a.cutOff) - Number(b.cutOff) || a.id - b.id);
  return servers.map(({ id }) => order.findIndex((server) => server.id === id));
}

/** Middle of each server's row. A cut leaves a gap between the two groups. */
export function logRowYs(servers: readonly Pick<LogServerView, 'id' | 'cutOff'>[]): number[] {
  const rows = logRowsOf(servers);
  const cut = servers.some(({ cutOff }) => cutOff);
  return servers.map(({ cutOff }, i) => {
    const shift = cut ? (cutOff ? CUT_SPREAD : -CUT_SPREAD / 2) : 0;
    return ROWS.top + (rows[i] as number) * ROWS.pitch + shift;
  });
}

/**
 * Room per log position. It shrinks to keep everything in view that still
 * waits on a running server, so both halves of a cut network stay visible.
 */
export function logPitchFor({ servers }: Pick<LogSnapshot, 'servers'>): number {
  const longest = Math.max(...servers.map(({ length }) => length));
  const running = servers.filter(({ up }) => up);
  const oldest = Math.min(longest, ...running.map(({ confirmed }) => confirmed));
  const positions = longest - oldest + SPARE_POSITIONS;
  return Math.min(Math.max((LOG.right - LOG.left) / positions, PITCH.min), PITCH.max);
}

/** Headline and detail about what the cluster is going through, or null when all is well. */
export function logStatus(snapshot: LogSnapshot): readonly [string, string] | null {
  const { leader, formerLeader, reach, running, servers } = snapshot;
  const outdated = servers.find((server) => server.outdated);
  if (outdated) {
    return [`no votes for ${serverName(outdated.id)}`, 'it has missed writes'];
  }
  if (leader === null) {
    return running < MAJORITY
      ? ['no leader', `${running} running, ${MAJORITY} votes needed`]
      : ['no leader', 'new writes have to wait'];
  }
  if (formerLeader !== null) return ['two leaders', `only one can reach ${MAJORITY} servers`];
  if (reach < MAJORITY)
    return ['nothing is confirmed', `${leaderName(leader)} reaches ${reach} of 5`];
  const ahead = servers[leader] as LogServerView;
  const behind = servers.find(
    ({ up, cutOff, length }) =>
      up && cutOff === ahead.cutOff && ahead.confirmed - length >= FAR_BEHIND,
  );
  if (behind) {
    return [
      `${serverName(behind.id)} catches up`,
      `${ahead.confirmed - behind.length} writes to go`,
    ];
  }
  return null;
}

const leaderName = (id: number) => `leader ${serverName(id)}`;

/** Eases the visuals toward a snapshot. Call once per frame. */
export function updateLogVisuals(
  visuals: LogVisuals,
  snapshot: LogSnapshot,
  frameMs: number,
): void {
  // Starting in place is one very long frame; after that, everything glides.
  const ms = visuals.first ? 1e6 : frameMs;
  const fade = (from: number, to: number) => easeToward(from, to, ms, FADE_EASE_MS);
  visuals.clockMs += frameMs;

  const longest = Math.max(...snapshot.servers.map(({ length }) => length));
  visuals.head = easeToward(visuals.head, longest, ms, SCROLL_EASE_MS);
  visuals.pitch = easeToward(visuals.pitch, logPitchFor(snapshot), ms, ROW_EASE_MS);
  visuals.torn = easeToward(visuals.torn, snapshot.cut ? 1 : 0, ms, ROW_EASE_MS);

  const ys = logRowYs(snapshot.servers);
  for (const server of snapshot.servers) {
    const { id, up, role, timer } = server;
    const row = visuals.rows[id] as RowVisual;
    row.y = easeToward(row.y, ys[id] as number, ms, ROW_EASE_MS);
    row.life = fade(row.life, up ? 1 : 0);
    row.cracked = fade(row.cracked, up ? 0 : 1);
    row.leading = fade(row.leading, role === 'leader' ? 1 : 0);
    row.asking = fade(row.asking, role === 'candidate' ? 1 : 0);
    row.timerShown = fade(row.timerShown, timer === null ? 0 : 1);
    if (timer !== null) row.timer = easeToward(row.timer, timer, ms, TIMER_EASE_MS);
    row.line = easeToward(row.line, server.confirmed, ms, LINE_EASE_MS);
    updateTiles(row, server, snapshot.viewStart, visuals.first, ms);
  }

  const status = logStatus(snapshot);
  if (status) visuals.statusText = status;
  visuals.status = fade(visuals.status, status ? 1 : 0);
  visuals.first = false;
}

function updateTiles(
  row: RowVisual,
  server: LogServerView,
  viewStart: number,
  first: boolean,
  ms: number,
): void {
  const fade = (from: number, to: number) => easeToward(from, to, ms, FADE_EASE_MS);
  const leave = (from: number, to: number) => easeToward(from, to, ms, FAREWELL_EASE_MS);
  const present = new Set<number>();
  server.entries.forEach(({ id, term }, at) => {
    present.add(id);
    const pos = viewStart + at;
    let tile = row.tiles.get(id);
    if (!tile) {
      // New writes fall in from above. Copies arrive as dots, so they just appear.
      const lift = server.role === 'leader' && !first ? DROP_RISE : 0;
      tile = { pos, term, life: 0, lift, solid: 0, thrown: 0 };
      row.tiles.set(id, tile);
    }
    // After a reset the same id can stand for another write.
    tile.pos = pos;
    tile.term = term;
    tile.life = fade(tile.life, 1);
    tile.lift = fade(tile.lift, 0);
    tile.solid = fade(tile.solid, pos < server.confirmed ? 1 : 0);
    tile.thrown = fade(tile.thrown, 0);
  });
  for (const [id, tile] of row.tiles) {
    if (present.has(id)) continue;
    if (tile.pos < viewStart) {
      // Scrolled out of sight, not thrown away.
      row.tiles.delete(id);
      continue;
    }
    tile.thrown = fade(tile.thrown, 1);
    tile.lift = leave(tile.lift, -SINK);
    // Holds on until it has turned red, so it's clear what is going.
    if (tile.thrown > 0.9) tile.life = leave(tile.life, 0);
    if (tile.life < 0.02) row.tiles.delete(id);
  }
}

/** Everything one frame needs. */
export interface LogFrame {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  previous: LogSnapshot;
  current: LogSnapshot;
  alpha: number;
  visuals: LogVisuals;
  palette: RenderPalette;
  /** Travelling messages and breathing servers; off for reduced motion. */
  animate: boolean;
}

/** Colors that terms take in turn. The sixth one is grey, which would look switched off. */
const termColors = (palette: RenderPalette) => seriesColors(palette).slice(0, 5);
const colorOf = (colors: readonly string[], term: number) =>
  colors[Math.max(term - 1, 0) % colors.length] as string;

/** Paints one frame of the log scene. */
export function drawLogScene(frame: LogFrame): void {
  const { ctx, width, height, palette } = frame;
  const fit = fitScene(width, height, LOG_SCENE_WIDTH, LOG_SCENE_HEIGHT);
  const colors = termColors(palette);
  ctx.save();
  ctx.translate(fit.offsetX, fit.offsetY);
  ctx.scale(fit.scale, fit.scale);
  ctx.lineCap = 'round';
  drawTracks(frame);
  drawCut(frame);
  // Travellers go behind the tiles, so they slip under the rows they pass.
  if (frame.animate) drawMessages(frame, colors);
  drawTiles(frame, colors);
  drawLine(frame);
  for (const server of frame.current.servers) drawServer(frame, server, colors);
  drawWords(frame);
  drawLegend(frame);
  ctx.restore();
}

/** Left edge of a log position. The end of the longest log stays at the right. */
const posX = ({ head, pitch }: LogVisuals, pos: number) => LOG.right - (head - pos) * pitch;

/**
 * Fades things out as they scroll away to the left, and in at the right,
 * where new writes can briefly run ahead of the scrolling.
 */
const edgeFade = (x: number) =>
  clamp01((x - LOG.left + 2) / 12) * clamp01((LOG.right + 10 - x) / 10);

/** The empty part of each log: a thin line where the missing writes will go. */
function drawTracks({ ctx, visuals, palette }: LogFrame): void {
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

/** Where the network is torn: between the last row above and the first one below. */
function cutY({ current, visuals }: LogFrame): number {
  const rows = logRowsOf(current.servers);
  const whole = current.servers.filter(({ cutOff }) => !cutOff).length;
  const yAt = (row: number) =>
    visuals.rows[rows.indexOf(Math.min(Math.max(row, 0), RAFT_SERVERS - 1))]?.y ?? 0;
  // The captions sit above the tiles, so the middle between rows would hit them.
  return (yAt(whole - 1) + yAt(whole)) / 2 - 3;
}

function drawCut(frame: LogFrame): void {
  const { ctx, visuals, palette, current } = frame;
  if (visuals.torn < 0.02 || !current.cut) return;
  const y = cutY(frame);
  // Opens from the middle to both sides.
  const half = ((RIGHT - LEFT) / 2) * visuals.torn;
  const middle = (LEFT + RIGHT) / 2;
  const step = 6;
  ctx.strokeStyle = palette.dropped;
  ctx.globalAlpha = 0.75 * visuals.torn;
  ctx.lineWidth = 1.2;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  for (let i = 0; i * step <= half * 2; i += 1) {
    const x = middle - half + i * step;
    const jag = i % 2 === 0 ? -2 : 2;
    if (i === 0) ctx.moveTo(x, y + jag);
    else ctx.lineTo(x, y + jag);
  }
  ctx.stroke();
  ctx.globalAlpha = 1;
}

/** One message as its sign: a dot, a ring that asks, a ballot, a cross or a tick. */
function paintSign(
  ctx: CanvasRenderingContext2D,
  kind: LogMessageView['kind'],
  x: number,
  y: number,
): void {
  ctx.beginPath();
  switch (kind) {
    case 'append':
      ctx.arc(x, y, 2.4, 0, Math.PI * 2);
      ctx.fill();
      return;
    case 'ask':
      ctx.lineWidth = 1.7;
      ctx.arc(x, y, 3.6, 0, Math.PI * 2);
      ctx.stroke();
      return;
    case 'vote':
      ctx.roundRect(x - 3.6, y - 3.6, 7.2, 7.2, 2);
      ctx.fill();
      return;
    case 'have':
      ctx.lineWidth = 1.5;
      ctx.moveTo(x - 2.8, y);
      ctx.lineTo(x - 0.8, y + 2.2);
      ctx.lineTo(x + 3, y - 2.4);
      ctx.stroke();
      return;
    case 'mismatch':
    case 'refuse':
      ctx.lineWidth = 1.5;
      ctx.moveTo(x - 2.6, y - 2.6);
      ctx.lineTo(x + 2.6, y + 2.6);
      ctx.moveTo(x + 2.6, y - 2.6);
      ctx.lineTo(x - 2.6, y + 2.6);
      ctx.stroke();
  }
}

function drawMessages(frame: LogFrame, colors: readonly string[]): void {
  const { ctx, previous, current, alpha, visuals, palette } = frame;
  const before = new Map(previous.messages.map((message) => [message.id, message]));
  const staged = (message: LogMessageView) => ({ ...message, stage: 'way' });
  for (const message of current.messages) {
    const { id, kind, from, to, term, pos, count, lost } = message;
    const last = before.get(id);
    const t = blendProgress(last && staged(last), staged(message), alpha);
    const start = visuals.rows[from]?.y ?? 0;
    const end = visuals.rows[to]?.y ?? 0;
    const eased = travelEase(t);
    const y = lerp(start, end, eased);
    const heard = !lost && current.servers[to]?.up;
    const strength =
      clamp01(t * 6) *
      (lost
        ? clamp01((LOST.to - t) / (LOST.to - LOST.from))
        : heard
          ? 1
          : clamp01((1 - t) / LOST.from));
    if (strength < 0.02) continue;
    const refusal = kind === 'refuse' || kind === 'mismatch';
    const color = refusal ? palette.dropped : colorOf(colors, term);
    ctx.fillStyle = color;
    ctx.strokeStyle = color;

    // Writes fall straight to the place they will take.
    for (let i = 0; i < count; i += 1) {
      const entry = current.servers[from]?.entries[pos + i - current.viewStart];
      const x = posX(visuals, pos + i + 0.5);
      ctx.globalAlpha = strength * edgeFade(x);
      ctx.fillStyle = colorOf(colors, entry?.term ?? term);
      ctx.beginPath();
      ctx.arc(x, y, PACKET_RADIUS * 0.85, 0, Math.PI * 2);
      ctx.fill();
    }
    if (count > 0) continue;
    // Everything else swings along the lane; longer ways swing out further.
    const reach = Math.min(Math.abs(end - start) / (ROWS.pitch * 2), 1);
    const x = LANE.x + Math.sin(eased * Math.PI) * LANE.bulge * reach;
    ctx.globalAlpha = strength * (kind === 'append' || kind === 'have' ? 0.75 : 1);
    paintSign(ctx, kind, x, y);
  }
  ctx.globalAlpha = 1;
}

function drawTiles({ ctx, visuals, palette }: LogFrame, colors: readonly string[]): void {
  const { pitch } = visuals;
  const width = pitch * 0.82;
  const numbers = clamp01((pitch - PITCH.roomy + 1.5) / 1.5);
  ctx.textAlign = 'center';
  ctx.font = readableFont(ctx, NUMBER_FONT);
  for (const row of visuals.rows) {
    for (const tile of row.tiles.values()) {
      const x = posX(visuals, tile.pos + 0.5);
      const strength = tile.life * edgeFade(x) * lerp(0.4, 1, row.life);
      if (strength < 0.02) continue;
      const y = row.y - tile.lift;
      ctx.beginPath();
      ctx.roundRect(
        x - width / 2,
        y - TILE_HEIGHT / 2,
        width,
        TILE_HEIGHT,
        Math.min(4.5, width / 3),
      );
      // An opaque base first, so travellers really disappear behind the row.
      ctx.globalAlpha = strength;
      ctx.fillStyle = palette.raised;
      ctx.fill();
      for (const [color, level] of [
        [colorOf(colors, tile.term), 1 - tile.thrown],
        [palette.dropped, tile.thrown],
      ] as const) {
        if (level < 0.02) continue;
        ctx.fillStyle = color;
        ctx.globalAlpha = strength * level * lerp(0.08, 0.85, tile.solid);
        ctx.fill();
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.1;
        ctx.globalAlpha = strength * level;
        ctx.stroke();
      }
      if (numbers < 0.02) continue;
      ctx.fillStyle = tile.solid > 0.5 ? palette.base : palette.ink;
      ctx.globalAlpha = strength * numbers * lerp(0.3, 1, Math.abs(tile.solid * 2 - 1));
      ctx.fillText(String(tile.term), x, y + 3.2);
    }
  }
  ctx.globalAlpha = 1;
}

/** The line that marks how far writes are confirmed, from row to row. */
function drawLine({ ctx, visuals, current, palette }: LogFrame): void {
  const rows = logRowsOf(current.servers);
  const order = current.servers.map((_, at) => {
    const id = rows.indexOf(at);
    const visual = visuals.rows[id] as RowVisual;
    const { cutOff } = current.servers[id] as LogServerView;
    return { x: posX(visuals, visual.line), y: visual.y, life: visual.life, cutOff };
  });
  const half = TILE_HEIGHT / 2 + 4;
  ctx.strokeStyle = palette.ink;
  ctx.lineWidth = 1.8;
  order.forEach(({ x, y, life, cutOff }, at) => {
    const shown = life * clamp01((x - LOG.left + 4) / 10);
    ctx.globalAlpha = 0.9 * shown;
    ctx.beginPath();
    ctx.moveTo(x, y - half);
    ctx.lineTo(x, y + half);
    ctx.stroke();
    const next = order[at + 1];
    if (!next || next.cutOff !== cutOff) return;
    const top = y + half;
    const bottom = next.y - half;
    const middle = (top + bottom) / 2;
    const nextShown = next.life * clamp01((next.x - LOG.left + 4) / 10);
    ctx.globalAlpha = 0.45 * Math.min(shown, nextShown);
    ctx.beginPath();
    ctx.moveTo(x, top);
    ctx.bezierCurveTo(x, middle, next.x, middle, next.x, bottom);
    ctx.stroke();
  });
  ctx.globalAlpha = 1;
}

/** What a server says about itself. */
function roleLabel({ id, up, role, term }: LogServerView, formerLeader: number | null): string {
  if (!up) return 'crashed';
  if (role === 'candidate') return `asks for votes, term ${term}`;
  if (id === formerLeader) return `still leads term ${term}`;
  return role === 'leader' ? `leads term ${term}` : `follows, term ${term}`;
}

function drawServer(
  { ctx, current, visuals, palette, animate }: LogFrame,
  server: LogServerView,
  colors: readonly string[],
): void {
  const { id, up, role, term } = server;
  const visual = visuals.rows[id] as RowVisual;
  const at = { x: NODE.x, y: visual.y };
  const color = colorOf(colors, term);

  if (animate) {
    const glow = Math.max(visual.leading * visual.life * 0.3, visual.asking * 0.4);
    drawLoadGlow(
      ctx,
      at,
      color,
      glow,
      visuals.clockMs,
      role === 'candidate' ? 1.4 : 0.4,
      NODE.radius,
    );
  }
  drawNode(ctx, {
    at,
    color,
    palette,
    life: visual.life,
    radius: NODE.radius,
    clockMs: visuals.clockMs,
    phase: id * 0.4,
    animate: animate && up,
    core: false,
  });
  // The leader is filled from the middle outward.
  if (visual.leading > 0.02) {
    ctx.globalAlpha = visual.leading;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(at.x, at.y, (NODE.radius - 2) * lerp(0.4, 1, visual.leading), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = lerp(0.5, 1, visual.life);
  ctx.font = readableFont(ctx, NAME_FONT);
  ctx.textAlign = 'center';
  ctx.fillStyle = visual.leading > 0.5 ? palette.base : palette.ink;
  ctx.fillText(serverName(id), at.x, at.y + 4.3);
  drawCrack(ctx, at, visual.cracked, palette.dropped);

  if (visual.timerShown > 0.02 && visual.timer > 0.005) {
    ctx.globalAlpha = visual.timerShown * 0.7;
    ctx.strokeStyle = palette.mist;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(at.x, at.y, NODE.timerRadius, -Math.PI / 2, (visual.timer * 2 - 0.5) * Math.PI);
    ctx.stroke();
  }

  ctx.textAlign = 'left';
  ctx.font = readableFont(ctx, SMALL_FONT);
  ctx.globalAlpha = 1;
  ctx.fillStyle = up && role !== 'follower' ? palette.ink : palette.mist;
  ctx.fillText(roleLabel(server, current.formerLeader), LOG.left, at.y - CAPTION_RISE);
}

/** Title, the rule, and what is going on. */
function drawWords({ ctx, visuals, palette }: LogFrame): void {
  ctx.globalAlpha = 1;
  ctx.textAlign = 'left';
  ctx.font = readableFont(ctx, TITLE_FONT);
  ctx.fillStyle = palette.ink;
  ctx.fillText('one log, five copies', LEFT, 19);
  ctx.font = readableFont(ctx, SMALL_FONT);
  ctx.fillStyle = palette.mist;
  ctx.fillText(`${MAJORITY} copies confirm a write`, LEFT, 33);

  const [headline, detail] = visuals.statusText;
  ctx.globalAlpha = visuals.status;
  ctx.textAlign = 'right';
  ctx.font = readableFont(ctx, TITLE_FONT);
  ctx.fillStyle = palette.warm;
  ctx.fillText(headline, RIGHT, 19);
  ctx.font = readableFont(ctx, SMALL_FONT);
  ctx.fillStyle = palette.mist;
  ctx.fillText(detail, RIGHT, 33);
  ctx.globalAlpha = 1;
}

/** What the marks mean. */
function drawLegend({ ctx, palette }: LogFrame): void {
  const tile = (solid: boolean) => (x: number, y: number) => {
    ctx.beginPath();
    ctx.roundRect(x - 5, y - 5, 10, 10, 3);
    ctx.globalAlpha = 0.85;
    ctx.strokeStyle = palette.ink;
    ctx.fillStyle = palette.ink;
    ctx.lineWidth = 1.1;
    if (solid) ctx.fill();
    ctx.stroke();
  };
  const sign = (kind: 'have' | 'refuse') => (x: number, y: number) => {
    ctx.globalAlpha = 0.85;
    ctx.strokeStyle = palette.ink;
    ctx.fillStyle = palette.ink;
    paintSign(ctx, kind, x, y);
  };
  drawLegendRow(
    ctx,
    [
      { text: 'waiting', markWidth: 10, paintMark: tile(false) },
      { text: 'confirmed', markWidth: 10, paintMark: tile(true) },
      {
        text: 'known to be confirmed',
        markWidth: 2,
        paintMark: (x, y) => {
          ctx.strokeStyle = palette.ink;
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.moveTo(x, y - 6);
          ctx.lineTo(x, y + 6);
          ctx.stroke();
        },
      },
      { text: 'got it', markWidth: 10, paintMark: sign('have') },
      { text: 'refused', markWidth: 10, paintMark: sign('refuse') },
    ],
    { left: LEFT, right: RIGHT, y: LEGEND_Y, font: SMALL_FONT, color: palette.mist },
  );
}
