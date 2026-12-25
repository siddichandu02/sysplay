/**
 * Drawing for the Raft election lesson. Laid out in a fixed 400 x 310 design
 * space and scaled to fit, like the other scenes.
 *
 * Five servers sit around a ring of ballots with the term in its middle.
 * Every server has one segment of that ring right in front of it, and fills
 * it with the color of whoever it votes for. A majority is three segments of
 * one color, and a split vote is a motley ring, so nobody has to count.
 *
 * The ring around a server is its timer running down. The leader has none:
 * it is the one filled with its color. Red stays for crashes and split
 * votes, so no server wears it although the lesson's accent is coral.
 */
import {
  bezierPoint,
  clamp01,
  easeToward,
  fitScene,
  lerp,
  strokeCurve,
  travelEase,
  type Curve,
  type Point,
} from '../geometry';
import { drawCrack, drawLoadGlow, drawNode } from '../node';
import { blendProgress, drawTravelling } from '../packet';
import { seriesColors, type RenderPalette } from '../palette';
import {
  MAJORITY,
  RAFT_SERVERS,
  type RaftMessageKind,
  type RaftMessageView,
  type RaftServerView,
  type RaftSnapshot,
} from '../../sim/models/raft';
import { drawLegendRow } from '../legend';
import { readableFont } from '../text';

/** Size of the design space the layout is drawn in. */
export const RAFT_SCENE_WIDTH = 400;
export const RAFT_SCENE_HEIGHT = 310;

const LEFT = 14;
const RIGHT = 386;
const CENTER: Point = { x: 200, y: 158 };
/** Distance of the servers from the center. */
const ORBIT = 92;
const SERVER_RADIUS = 19;
const TIMER_RADIUS = 25;
const BALLOTS = { radius: 40, width: 8, gap: 0.09 };
/** Links bend around the ballots and keep at least this far from the center. */
const LINK_CLEARANCE = 64;
/** Gap between a server's center and where its links start. */
const LINK_INSET = 28;
const LABEL_GAP = 33;
const LEGEND_Y = 291;
/** Share of a timer below which it is about to run out. */
const URGENT = 0.3;
/** Messages that won't be heard fade over this last part of their way. */
const FADE_SPAN = 0.35;

const TIMER_EASE_MS = 80;
const FADE_EASE_MS = 170;
const TERM_EASE_MS = 70;

const SMALL_FONT = '500 9.5px "Figtree Variable", system-ui, sans-serif';
const NAME_FONT = '700 14px "Bricolage Grotesque Variable", system-ui, sans-serif';
const TITLE_FONT = '600 13px "Bricolage Grotesque Variable", system-ui, sans-serif';
const TERM_FONT = '700 27px "Bricolage Grotesque Variable", system-ui, sans-serif';

interface ServerVisual {
  life: number;
  leading: number;
  asking: number;
  cracked: number;
  frozen: number;
  timer: number;
  timerShown: number;
  /** Who its segment of the ballot ring shows, kept while it fades out. */
  ballot: number | null;
  ballotShown: number;
}

/** Values that ease toward the sim each frame instead of jumping. */
export interface RaftVisuals {
  servers: ServerVisual[];
  term: number;
  /** The old number fades out before the new one comes in. */
  termShown: number;
  status: number;
  /** Said last, so it can fade out after it stopped being true. */
  statusText: readonly [string, string];
  clockMs: number;
  /** True until the first frame, when everything starts in place. */
  first: boolean;
}

/** Fresh visuals; the first update puts everything where it belongs. */
export function createRaftVisuals(): RaftVisuals {
  return {
    servers: Array.from({ length: RAFT_SERVERS }, () => ({
      life: 0,
      leading: 0,
      asking: 0,
      cracked: 0,
      frozen: 0,
      timer: 0,
      timerShown: 0,
      ballot: null,
      ballotShown: 0,
    })),
    term: 0,
    termShown: 1,
    status: 0,
    statusText: ['', ''],
    clockMs: 0,
    first: true,
  };
}

/** The letter a server goes by. */
export const serverName = (id: number) => String.fromCharCode(65 + id);

const angleOf = (id: number) => -Math.PI / 2 + (id * Math.PI * 2) / RAFT_SERVERS;

/** Where a server sits. The first one is at the top, the rest follow clockwise. */
export const raftServerAt = (id: number): Point => ({
  x: CENTER.x + Math.cos(angleOf(id)) * ORBIT,
  y: CENTER.y + Math.sin(angleOf(id)) * ORBIT,
});

const toward = (from: Point, to: Point, distance: number): Point => {
  const length = Math.hypot(to.x - from.x, to.y - from.y) || 1;
  return {
    x: from.x + ((to.x - from.x) / length) * distance,
    y: from.y + ((to.y - from.y) / length) * distance,
  };
};

/** The way between two servers, bent outward where it would cross the ballots. */
export function raftLink(from: number, to: number): Curve {
  const a = raftServerAt(from);
  const b = raftServerAt(to);
  const middle = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  const depth = Math.hypot(middle.x - CENTER.x, middle.y - CENTER.y);
  const via = toward(CENTER, middle, Math.max(depth, LINK_CLEARANCE));
  // The point a quadratic curve has to aim at to pass through `via`.
  const aim = { x: 2 * via.x - middle.x, y: 2 * via.y - middle.y };
  const start = toward(a, aim, LINK_INSET);
  const end = toward(b, aim, LINK_INSET);
  const pull = (p: Point): Point => ({ x: lerp(p.x, aim.x, 2 / 3), y: lerp(p.y, aim.y, 2 / 3) });
  return [start, pull(start), pull(end), end];
}

/** Headline and detail about what the servers are going through, or null when all is well. */
export function raftStatus(snapshot: RaftSnapshot): readonly [string, string] | null {
  const { leader, formerLeader, failed, splitsNow, running, servers } = snapshot;
  if (formerLeader !== null && leader !== null) {
    const { term } = servers[formerLeader] as RaftServerView;
    return ['two say they lead', `but term ${term} is over`];
  }
  if (leader !== null) return null;
  if (running < MAJORITY) return ['nobody can win', `${running} running, ${MAJORITY} votes needed`];
  if (failed === 'split') {
    return ['split vote', splitsNow > 1 ? `${splitsNow} in a row` : 'nobody got three'];
  }
  if (failed === 'too-soon') return ['too hasty', 'timers end before votes are back'];
  if (servers.some(({ role, state }) => role === 'candidate' && state === 'up')) {
    return ['election', 'every server has one vote'];
  }
  return ['no leader', 'the first timer to end decides'];
}

/** Eases the visuals toward a snapshot. Call once per frame. */
export function updateRaftVisuals(
  visuals: RaftVisuals,
  snapshot: RaftSnapshot,
  frameMs: number,
): void {
  // Starting in place is one very long frame; after that, everything glides.
  const ms = visuals.first ? 1e6 : frameMs;
  const fade = (from: number, to: number) => easeToward(from, to, ms, FADE_EASE_MS);
  visuals.clockMs += frameMs;

  snapshot.servers.forEach(({ id, state, role, timer }) => {
    const visual = visuals.servers[id] as ServerVisual;
    const up = state === 'up';
    visual.life = fade(visual.life, up ? 1 : state === 'frozen' ? 0.45 : 0.1);
    visual.leading = fade(visual.leading, role === 'leader' ? (up ? 1 : 0.4) : 0);
    visual.asking = fade(visual.asking, role === 'candidate' && up ? 1 : 0);
    visual.cracked = fade(visual.cracked, state === 'down' ? 1 : 0);
    visual.frozen = fade(visual.frozen, state === 'frozen' ? 1 : 0);
    visual.timerShown = fade(visual.timerShown, timer === null ? 0 : 1);
    if (timer !== null) visual.timer = easeToward(visual.timer, timer, ms, TIMER_EASE_MS);

    const ballot = snapshot.ballots[id] ?? null;
    const same = visual.ballot === ballot;
    visual.ballotShown = fade(visual.ballotShown, same && ballot !== null ? 1 : 0);
    // Another color only comes in once the old one is gone.
    if (!same && (visuals.first || visual.ballotShown < 0.08)) visual.ballot = ballot;
  });

  const sameTerm = visuals.term === snapshot.term;
  visuals.termShown = easeToward(visuals.termShown, sameTerm ? 1 : 0, ms, TERM_EASE_MS);
  if (!sameTerm && (visuals.first || visuals.termShown < 0.1)) visuals.term = snapshot.term;
  if (visuals.first) {
    visuals.termShown = 1;
    for (const visual of visuals.servers) visual.ballotShown = visual.ballot === null ? 0 : 1;
  }

  const status = raftStatus(snapshot);
  if (status) visuals.statusText = status;
  visuals.status = fade(visuals.status, status ? 1 : 0);
  visuals.first = false;
}

/** Everything one frame needs. */
export interface RaftFrame {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  previous: RaftSnapshot;
  current: RaftSnapshot;
  alpha: number;
  visuals: RaftVisuals;
  palette: RenderPalette;
  /** Travelling messages and breathing servers; off for reduced motion. */
  animate: boolean;
}

/** Paints one frame of the election scene. */
export function drawRaftScene(frame: RaftFrame): void {
  const { ctx, width, height, palette } = frame;
  const fit = fitScene(width, height, RAFT_SCENE_WIDTH, RAFT_SCENE_HEIGHT);
  ctx.save();
  ctx.translate(fit.offsetX, fit.offsetY);
  ctx.scale(fit.scale, fit.scale);
  ctx.lineCap = 'round';
  const colors = seriesColors(palette);
  drawLinks(frame, colors);
  drawBallots(frame, colors);
  if (frame.animate) drawMessages(frame, colors);
  for (const server of frame.current.servers) drawServer(frame, server, colors);
  drawWords(frame);
  drawLegend(frame);
  ctx.restore();
}

/** A faint web between all servers; the leader's own links are lit. */
function drawLinks({ ctx, visuals, palette }: RaftFrame, colors: readonly string[]): void {
  for (let from = 0; from < RAFT_SERVERS; from += 1) {
    const { leading, life } = visuals.servers[from] as ServerVisual;
    for (let to = 0; to < RAFT_SERVERS; to += 1) {
      if (to === from) continue;
      const curve = raftLink(from, to);
      if (to > from) {
        ctx.lineWidth = 1;
        ctx.strokeStyle = palette.line;
        ctx.globalAlpha = 0.45;
        strokeCurve(ctx, curve);
      }
      if (leading * life < 0.02) continue;
      ctx.lineWidth = 1.3;
      ctx.strokeStyle = colors[from] as string;
      ctx.globalAlpha = 0.4 * leading * life;
      strokeCurve(ctx, curve);
    }
  }
  ctx.globalAlpha = 1;
}

/** The ballot ring, one segment per server, and the term in its middle. */
function drawBallots({ ctx, visuals, palette }: RaftFrame, colors: readonly string[]): void {
  const half = Math.PI / RAFT_SERVERS - BALLOTS.gap;
  const segment = (id: number, reach = 1) => {
    ctx.beginPath();
    ctx.arc(
      CENTER.x,
      CENTER.y,
      BALLOTS.radius,
      angleOf(id) - half * reach,
      angleOf(id) + half * reach,
    );
    ctx.stroke();
  };
  ctx.lineCap = 'butt';
  visuals.servers.forEach(({ ballot, ballotShown }, id) => {
    ctx.lineWidth = BALLOTS.width;
    ctx.strokeStyle = palette.line;
    ctx.globalAlpha = 0.55;
    segment(id);
    if (ballot === null || ballotShown < 0.02) return;
    // Spreads out from the voter, like ink.
    ctx.strokeStyle = colors[ballot] as string;
    ctx.globalAlpha = ballotShown;
    segment(id, lerp(0.3, 1, ballotShown));
  });
  ctx.lineCap = 'round';

  ctx.textAlign = 'center';
  ctx.fillStyle = palette.mist;
  ctx.font = readableFont(ctx, SMALL_FONT);
  ctx.globalAlpha = 1;
  ctx.fillText('term', CENTER.x, CENTER.y - 12);
  ctx.fillStyle = palette.ink;
  ctx.font = readableFont(ctx, TERM_FONT);
  ctx.globalAlpha = clamp01(visuals.termShown);
  ctx.fillText(String(visuals.term), CENTER.x, CENTER.y + 14);
  ctx.globalAlpha = 1;
}

function drawMessages(
  { ctx, previous, current, alpha, palette }: RaftFrame,
  colors: readonly string[],
): void {
  const before = new Map(previous.messages.map((message) => [message.id, message]));
  const staged = (message: RaftMessageView) => ({ ...message, stage: 'way' });
  for (const message of current.messages) {
    const { id, kind, from, to, stale } = message;
    const last = before.get(id);
    const t = blendProgress(last && staged(last), staged(message), alpha);
    // A vote belongs to the candidate it is for, everything else to its sender.
    const color = colors[kind === 'vote' ? to : from] as string;
    const heard = !stale && current.servers[to]?.state === 'up';
    const strength = heard ? 1 : clamp01((1 - t) / FADE_SPAN);
    const curve = raftLink(from, to);
    if (kind === 'heartbeat' && heard) {
      drawTravelling(ctx, curve, t, color, 0.85);
    } else {
      const ink = stale || kind === 'refuse' ? palette.mist : color;
      paintMessage(ctx, kind, bezierPoint(curve, travelEase(t)), ink, strength);
    }
  }
}

/** One message as its sign: a dot, a ring that asks, a ballot or a cross. */
function paintMessage(
  ctx: CanvasRenderingContext2D,
  kind: RaftMessageKind,
  { x, y }: Point,
  color: string,
  strength = 1,
): void {
  ctx.globalAlpha = strength;
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  ctx.beginPath();
  switch (kind) {
    case 'heartbeat':
      ctx.arc(x, y, 3, 0, Math.PI * 2);
      ctx.fill();
      break;
    case 'ask':
      ctx.lineWidth = 1.8;
      ctx.arc(x, y, 4, 0, Math.PI * 2);
      ctx.stroke();
      break;
    case 'vote':
      ctx.roundRect(x - 4, y - 4, 8, 8, 2.2);
      ctx.fill();
      break;
    case 'refuse':
      ctx.lineWidth = 1.6;
      ctx.moveTo(x - 2.8, y - 2.8);
      ctx.lineTo(x + 2.8, y + 2.8);
      ctx.moveTo(x + 2.8, y - 2.8);
      ctx.lineTo(x - 2.8, y + 2.8);
      ctx.stroke();
      break;
  }
  ctx.globalAlpha = 1;
}

function paintTimer(
  ctx: CanvasRenderingContext2D,
  at: Point,
  radius: number,
  left: number,
  color: string,
  strength: number,
): void {
  if (strength < 0.02 || left < 0.005) return;
  ctx.globalAlpha = strength;
  ctx.strokeStyle = color;
  ctx.beginPath();
  ctx.arc(at.x, at.y, radius, -Math.PI / 2, (left * 2 - 0.5) * Math.PI);
  ctx.stroke();
}

/** What a server says about itself. */
function roleLabel({ id, state, role }: RaftServerView, snapshot: RaftSnapshot): string {
  if (state === 'down') return 'crashed';
  if (state === 'frozen') return 'frozen';
  return id === snapshot.formerLeader ? 'thinks it leads' : role;
}

function drawServer(
  { ctx, current, visuals, palette, animate }: RaftFrame,
  server: RaftServerView,
  colors: readonly string[],
): void {
  const { id, state, role, term } = server;
  const visual = visuals.servers[id] as ServerVisual;
  const at = raftServerAt(id);
  const color = colors[id] as string;
  const up = state === 'up';

  if (animate) {
    const glow = Math.max(visual.leading * visual.life * 0.3, visual.asking * 0.4);
    const pulseHz = role === 'candidate' ? 1.4 : 0.4;
    drawLoadGlow(ctx, at, color, glow, visuals.clockMs, pulseHz, SERVER_RADIUS);
  }
  drawNode(ctx, {
    at,
    color,
    palette,
    life: visual.life,
    radius: SERVER_RADIUS,
    clockMs: visuals.clockMs,
    phase: id * 0.4,
    animate: animate && up,
    core: false,
  });
  // The leader is filled from the middle outward.
  if (visual.leading > 0.02) {
    ctx.globalAlpha = lerp(0.35, 1, visual.life) * visual.leading;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(at.x, at.y, (SERVER_RADIUS - 3) * lerp(0.4, 1, visual.leading), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = lerp(0.5, 1, visual.life);
  ctx.font = readableFont(ctx, NAME_FONT);
  ctx.textAlign = 'center';
  ctx.fillStyle = role === 'leader' && visual.leading > 0.5 ? palette.base : palette.ink;
  ctx.fillText(serverName(id), at.x, at.y + 5);
  drawCrack(ctx, at, visual.cracked, palette.dropped);

  ctx.lineWidth = 1.2;
  ctx.setLineDash([2, 4]);
  paintTimer(ctx, at, TIMER_RADIUS, 1, palette.request, visual.frozen);
  ctx.setLineDash([]);
  ctx.lineWidth = 2.4;
  const urgent = clamp01((URGENT - visual.timer) / URGENT) * 2;
  paintTimer(ctx, at, TIMER_RADIUS, visual.timer, palette.mist, visual.timerShown * 0.75);
  paintTimer(
    ctx,
    at,
    TIMER_RADIUS,
    visual.timer,
    palette.warm,
    visual.timerShown * Math.min(urgent, 1),
  );

  // Labels sit on the outer side, where no link or message passes.
  const side = at.x < CENTER.x - 1 ? -1 : 1;
  ctx.textAlign = side < 0 ? 'right' : 'left';
  ctx.font = readableFont(ctx, SMALL_FONT);
  ctx.globalAlpha = 1;
  ctx.fillStyle = up && role !== 'follower' ? palette.ink : palette.mist;
  ctx.fillText(roleLabel(server, current), at.x + side * LABEL_GAP, at.y - 2);
  // One that is behind stands out until it has caught up.
  ctx.fillStyle = up && term < current.term ? palette.warm : palette.mist;
  ctx.fillText(`term ${term}`, at.x + side * LABEL_GAP, at.y + 10);
}

/** Title, the rule, and what is going on. */
function drawWords({ ctx, visuals, palette }: RaftFrame): void {
  ctx.globalAlpha = 1;
  ctx.textAlign = 'left';
  ctx.font = readableFont(ctx, TITLE_FONT);
  ctx.fillStyle = palette.ink;
  ctx.fillText('five servers', LEFT, 19);
  ctx.font = readableFont(ctx, SMALL_FONT);
  ctx.fillStyle = palette.mist;
  ctx.fillText(`${MAJORITY} votes make a leader`, LEFT, 33);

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

/** What each sign means, in legend order. */
const LEGEND: readonly { text: string; kind: RaftMessageKind }[] = [
  { text: 'heartbeat', kind: 'heartbeat' },
  { text: 'asks for a vote', kind: 'ask' },
  { text: 'vote', kind: 'vote' },
  { text: 'no vote', kind: 'refuse' },
];
/** Every legend sign fits in a box this wide. */
const LEGEND_MARK_WIDTH = 10;

function drawLegend({ ctx, palette }: RaftFrame): void {
  drawLegendRow(
    ctx,
    [
      ...LEGEND.map(({ text, kind }) => ({
        text,
        markWidth: LEGEND_MARK_WIDTH,
        paintMark: (x: number, y: number) => paintMessage(ctx, kind, { x, y }, palette.ink, 0.85),
      })),
      {
        text: 'timer',
        markWidth: LEGEND_MARK_WIDTH,
        paintMark: (x: number, y: number) => {
          ctx.lineWidth = 2;
          paintTimer(ctx, { x, y }, 5, 0.7, palette.ink, 0.85);
        },
      },
    ],
    { left: LEFT, right: RIGHT, y: LEGEND_Y, font: SMALL_FONT, color: palette.mist },
  );
}
