/**
 * Raft log replication: five servers that keep the same list of writes in the
 * same order, even when some crash or the network falls apart in the middle.
 *
 * - Clients hand their writes to the leader. It puts them at the end of its
 *   log and sends every follower what that follower is missing, along with
 *   the next heartbeat.
 * - A write is confirmed once a majority of all five has it. From then on it
 *   can't get lost. The others hear how far that is with the next heartbeat.
 * - Each message names the entry that comes right before the new ones. A
 *   follower without that entry says no, and the leader starts further back.
 *   Entries that don't match the leader's are thrown away.
 * - Nobody votes for a server whose log ends earlier than their own. A
 *   majority has every confirmed write, so a new leader has them too.
 *
 * Elections themselves are the subject of `raft.ts`; here they follow the
 * same rules with fixed timers. Clients on both sides of a cut keep writing,
 * each to the leader they can still reach.
 */
import { createSimulation, type SimContext, type SimModel, type Simulation } from '../engine';
import type { EventId } from '../eventQueue';
import { MAJORITY, RAFT_SERVERS } from './raft';

/** Length of one simulation tick in milliseconds (20 ticks per second). */
export const LOG_TICK_MS = 50;
/** How long every message is on its way. */
export const LOG_MESSAGE_MS = 400;
/** Time between two heartbeats. New writes travel with them. */
export const LOG_BEAT_MS = 1000;
/** Shortest timer, and how much chance may add. */
const WAIT_MS = 2500;
const SPREAD_MS = 3000;
/** Most writes one message carries. A server that missed more catches up in steps. */
export const BATCH = 8;
/** Fewest and most writes per second on each side. */
export const WRITE_RANGE = [0.5, 3] as const;
/** Positions at the end of the logs that snapshots show. */
export const LOG_VIEW = 48;
/** Confirmed writes every server starts with, so there is something to see. */
export const FIRST_WRITES = 6;
/** Clients notice when nothing has been confirmed for this long. */
export const STALL_MS = 3000;

/** What a server is doing in the current term. */
export type LogRole = 'follower' | 'candidate' | 'leader';
/**
 * `append` is a heartbeat, with or without writes. `have` and `mismatch`
 * answer it. `ask` requests a vote, `vote` gives it and `refuse` doesn't.
 */
export type LogMessageKind = 'append' | 'have' | 'mismatch' | 'ask' | 'vote' | 'refuse';
/** Who ends up alone: the leader with one follower, or two followers. */
export type CutKind = 'leader' | 'followers';

/** One write in a log. The term is that of the leader who took it. */
export interface LogEntry {
  readonly id: number;
  readonly term: number;
}

/** One server. */
export interface LogServerView {
  readonly id: number;
  readonly up: boolean;
  readonly role: LogRole;
  readonly term: number;
  /** What is left of its timer, 1 to 0. Null for leaders and crashed servers. */
  readonly timer: number | null;
  /** Writes in its log. */
  readonly length: number;
  /** Writes from the start of the log that it knows to be confirmed. */
  readonly confirmed: number;
  /** The end of its log, from position {@link LogSnapshot.viewStart} on. */
  readonly entries: readonly LogEntry[];
  /** On the smaller side of a cut. */
  readonly cutOff: boolean;
  /** Was denied a vote because it has missed writes. */
  readonly outdated: boolean;
}

/** One message on its way. */
export interface LogMessageView {
  readonly id: number;
  readonly kind: LogMessageKind;
  readonly from: number;
  readonly to: number;
  readonly term: number;
  /** First log position it is about, and how many writes it carries. */
  readonly pos: number;
  readonly count: number;
  /** 0 to 1. */
  readonly progress: number;
  /** It runs into the cut. */
  readonly lost: boolean;
}

/** Everything the renderer and the lesson need for one frame. */
export interface LogSnapshot {
  readonly timeMs: number;
  readonly writesPerSecond: number;
  readonly servers: readonly LogServerView[];
  readonly messages: readonly LogMessageView[];
  readonly viewStart: number;
  readonly cut: boolean;
  /** The running leader of the latest term, or null. */
  readonly leader: number | null;
  /** Another running server that still takes writes, from an older term. */
  readonly formerLeader: number | null;
  readonly running: number;
  /** Servers the leader can talk to, with itself. 0 without a leader. */
  readonly reach: number;
  /** Writes clients got a confirmation for. */
  readonly confirmed: number;
  /** Writes in some log that nobody has confirmed so far. */
  readonly waiting: number;
  /** Writes that are gone from every log. None of them was ever confirmed. */
  readonly discarded: number;
  /** Most writes one server ever had to throw away in one go. */
  readonly mostDropped: number;
  /** Writes confirmed by a later leader than the one who took them. */
  readonly inherited: number;
  /** Writes that a majority has, while their leader doesn't know yet. */
  readonly unannounced: number;
  readonly sinceConfirmMs: number;
  /** Servers that are crashed or on the smaller side. */
  readonly away: number;
  /** A confirmation took too long since the first of them went away. */
  readonly stalled: boolean;
  /** Longest time that two or more were away without any such wait. */
  readonly steadyMs: number;
  /** All five run, are connected, and have every confirmed write and no wrong one. */
  readonly inStep: boolean;
}

/** Tunable numbers. Every field has a default chosen to teach well. */
export interface LogConfig {
  seed: number;
  writesPerSecond: number;
}

/** Defaults. Slow enough to follow a single write. */
export const DEFAULT_LOG_CONFIG: LogConfig = { seed: 7, writesPerSecond: 1 };

interface Timer {
  startMs: number;
  endMs: number;
  event: EventId;
}

/** What a leader knows about one follower. */
interface Peer {
  /** Where the next message starts. */
  next: number;
  /** Writes it surely has. */
  match: number;
  /** Until then an answer to a message with writes may still come. */
  busyUntilMs: number;
}

interface Server {
  id: number;
  up: boolean;
  role: LogRole;
  term: number;
  votedFor: number | null;
  votes: Set<number>;
  log: LogEntry[];
  confirmed: number;
  timer: Timer | null;
  beat: EventId | null;
  peers: Peer[];
  outdated: boolean;
}

/** Contents by kind. Positions count writes from the start of the log. */
type Body =
  | { kind: 'append'; start: number; before: number; entries: LogEntry[]; confirmed: number }
  | { kind: 'have'; upTo: number; full: boolean }
  | { kind: 'mismatch'; retryAt: number }
  | { kind: 'ask'; length: number; lastTerm: number }
  | { kind: 'vote' }
  | { kind: 'refuse'; outdated: boolean };

interface Message {
  id: number;
  from: number;
  to: number;
  term: number;
  sentMs: number;
  lost: boolean;
  body: Body;
}

/** A time with servers missing, judged by how the clients fared. */
interface Absence {
  /** Since when two or more are away, or null while it is only one. */
  twoSinceMs: number | null;
  stalled: boolean;
}

interface LogState {
  config: LogConfig;
  servers: Server[];
  /** Servers on the smaller side, or null while the network is whole. */
  cutOff: ReadonlySet<number> | null;
  messages: Message[];
  nextMessage: number;
  nextWrite: number;
  writeEvent: EventId | null;
  lastWriteMs: number;
  /** Ids of confirmed writes. */
  confirmed: Set<number>;
  lastConfirmMs: number;
  discarded: number;
  mostDropped: number;
  inherited: number;
  absence: Absence | null;
  steadyMs: number;
}

type LogEvent =
  | { type: 'timeout'; server: number; atMs: number }
  | { type: 'beat'; server: number; atMs: number }
  | { type: 'deliver'; message: number; atMs: number }
  | { type: 'write'; atMs: number };

/** What the learner can do. */
export type LogInput =
  | { type: 'rate'; perSecond: number }
  | { type: 'cut'; kind: CutKind }
  | { type: 'reconnect' }
  | { type: 'crash-leader' }
  | { type: 'crash-follower' }
  | { type: 'bring-back' };

type Ctx = SimContext<LogEvent>;

const clampTo = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

const serverOf = ({ servers }: LogState, id: number) => servers[id] as Server;
const peerOf = ({ peers }: Server, id: number) => peers[id] as Peer;
const runningOf = ({ servers }: LogState) => servers.filter(({ up }) => up);
const lastTermOf = ({ log }: Server) => log.at(-1)?.term ?? 0;

const connected = ({ cutOff }: LogState, a: number, b: number) =>
  !cutOff || cutOff.has(a) === cutOff.has(b);

/** Running servers that can talk to `id`, with itself. */
const reachOf = (state: LogState, id: number) =>
  runningOf(state).filter((server) => connected(state, server.id, id)).length;

/** Running leaders, latest term first. A cut can leave one on each side. */
const leadersOf = (state: LogState) =>
  runningOf(state)
    .filter(({ role }) => role === 'leader')
    .sort((a, b) => b.term - a.term);

function stopTimer(server: Server, ctx: Ctx): void {
  if (server.timer) ctx.cancel(server.timer.event);
  server.timer = null;
}

function startTimer(server: Server, atMs: number, ctx: Ctx): void {
  stopTimer(server, ctx);
  const endMs = atMs + WAIT_MS + ctx.rng.next() * SPREAD_MS;
  const event = ctx.scheduleAt(endMs, { type: 'timeout', server: server.id, atMs: endMs });
  server.timer = { startMs: atMs, endMs, event };
}

function stopBeat(server: Server, ctx: Ctx): void {
  if (server.beat !== null) ctx.cancel(server.beat);
  server.beat = null;
}

function send(
  state: LogState,
  { id: from, term }: Server,
  to: number,
  body: Body,
  atMs: number,
  ctx: Ctx,
): void {
  const id = state.nextMessage++;
  const lost = !connected(state, from, to);
  state.messages.push({ id, from, to, term, sentMs: atMs, lost, body });
  const arrivesMs = atMs + LOG_MESSAGE_MS;
  ctx.scheduleAt(arrivesMs, { type: 'deliver', message: id, atMs: arrivesMs });
}

/** Sends a follower the next writes it is missing, or just a sign of life. */
function sendAppend(state: LogState, leader: Server, to: number, atMs: number, ctx: Ctx): void {
  const peer = peerOf(leader, to);
  const start = peer.next;
  // While an answer is due, only a plain heartbeat, or everything would be sent twice.
  const entries = atMs < peer.busyUntilMs ? [] : leader.log.slice(start, start + BATCH);
  if (entries.length > 0) peer.busyUntilMs = atMs + 2 * LOG_MESSAGE_MS;
  const before = leader.log[start - 1]?.term ?? 0;
  const { confirmed } = leader;
  send(state, leader, to, { kind: 'append', start, before, entries, confirmed }, atMs, ctx);
}

function beat(state: LogState, leader: Server, atMs: number, ctx: Ctx): void {
  stopBeat(leader, ctx);
  for (const { id } of state.servers)
    if (id !== leader.id) sendAppend(state, leader, id, atMs, ctx);
  const nextMs = atMs + LOG_BEAT_MS;
  leader.beat = ctx.scheduleAt(nextMs, { type: 'beat', server: leader.id, atMs: nextMs });
}

/** A timer ran out: start a new term and ask for votes. */
function stand(state: LogState, server: Server, atMs: number, ctx: Ctx): void {
  server.role = 'candidate';
  server.term += 1;
  server.votedFor = server.id;
  server.votes = new Set([server.id]);
  server.outdated = false;
  startTimer(server, atMs, ctx);
  const body: Body = { kind: 'ask', length: server.log.length, lastTerm: lastTermOf(server) };
  for (const { id } of state.servers)
    if (id !== server.id) send(state, server, id, body, atMs, ctx);
}

/** Follows a higher term. Whatever the server was before, it is a follower now. */
function follow(server: Server, term: number, atMs: number, ctx: Ctx): void {
  server.term = term;
  server.votedFor = null;
  server.votes = new Set();
  server.role = 'follower';
  server.outdated = false;
  stopBeat(server, ctx);
  if (!server.timer) startTimer(server, atMs, ctx);
}

/** Takes over. It assumes everybody has the same log until somebody objects. */
function lead(state: LogState, server: Server, atMs: number, ctx: Ctx): void {
  server.role = 'leader';
  server.outdated = false;
  stopTimer(server, ctx);
  const next = server.log.length;
  server.peers = state.servers.map(() => ({ next, match: 0, busyUntilMs: 0 }));
  beat(state, server, atMs, ctx);
}

/** Cuts the end off a log and counts the writes that are now gone for good. */
function dropFrom(state: LogState, server: Server, pos: number): void {
  const dropped = server.log.splice(pos);
  state.mostDropped = Math.max(state.mostDropped, dropped.length);
  for (const { id } of dropped) {
    const elsewhere = state.servers.some(({ log }) => log.some((entry) => entry.id === id));
    if (!elsewhere) state.discarded += 1;
  }
}

/** Confirms what a majority has by now. */
function confirm(state: LogState, leader: Server, atMs: number): void {
  const copies = state.servers
    .map(({ id }) => (id === leader.id ? leader.log.length : peerOf(leader, id).match))
    .sort((a, b) => b - a);
  const upTo = copies[MAJORITY - 1] ?? 0;
  // Only a write of its own term proves that no other log can win any more.
  // Older ones are confirmed along with it.
  if (upTo <= leader.confirmed || leader.log[upTo - 1]?.term !== leader.term) return;
  for (const { id, term } of leader.log.slice(leader.confirmed, upTo)) {
    if (state.confirmed.has(id)) continue;
    state.confirmed.add(id);
    if (term < leader.term) state.inherited += 1;
  }
  leader.confirmed = upTo;
  state.lastConfirmMs = atMs;
}

type AppendBody = Extract<Body, { kind: 'append' }>;

/** A follower compares the leader's message with its log, then takes the writes over. */
function append(
  state: LogState,
  server: Server,
  from: number,
  { start, before, entries, confirmed }: AppendBody,
  atMs: number,
  ctx: Ctx,
): void {
  const { log } = server;
  if (start > log.length) {
    send(state, server, from, { kind: 'mismatch', retryAt: log.length }, atMs, ctx);
    return;
  }
  const own = log[start - 1]?.term ?? 0;
  if (own !== before) {
    // All writes of that term are suspect. Skipping them in one go saves a
    // round trip for each.
    const retryAt = log.findIndex(({ term }) => term === own);
    send(state, server, from, { kind: 'mismatch', retryAt }, atMs, ctx);
    return;
  }
  entries.forEach((entry, i) => {
    const pos = start + i;
    const there = log[pos];
    // Same place and same term means the same write.
    if (there?.term === entry.term) return;
    if (there) dropFrom(state, server, pos);
    log.push(entry);
  });
  const upTo = start + entries.length;
  server.confirmed = Math.max(server.confirmed, Math.min(confirmed, upTo));
  send(state, server, from, { kind: 'have', upTo, full: entries.length === BATCH }, atMs, ctx);
}

function deliver(state: LogState, message: Message, atMs: number, ctx: Ctx): void {
  const server = serverOf(state, message.to);
  if (!server.up || message.lost) return;
  const { from, term, body } = message;
  if (term > server.term) follow(server, term, atMs, ctx);
  const current = term === server.term;
  switch (body.kind) {
    case 'append':
      if (!current) {
        // The answer carries the newer term, which is all an old leader needs to hear.
        send(state, server, from, { kind: 'refuse', outdated: false }, atMs, ctx);
        return;
      }
      server.role = 'follower';
      server.outdated = false;
      startTimer(server, atMs, ctx);
      append(state, server, from, body, atMs, ctx);
      return;
    case 'have': {
      if (!current || server.role !== 'leader') return;
      const peer = peerOf(server, from);
      peer.match = Math.max(peer.match, body.upTo);
      peer.next = Math.max(peer.next, peer.match);
      confirm(state, server, atMs);
      // It is far behind, so don't wait for the next heartbeat.
      if (body.full && peer.next < server.log.length) {
        peer.busyUntilMs = 0;
        sendAppend(state, server, from, atMs, ctx);
      }
      return;
    }
    case 'mismatch': {
      if (!current || server.role !== 'leader') return;
      const peer = peerOf(server, from);
      // An answer that was overtaken by a later one.
      if (body.retryAt >= peer.next) return;
      peer.next = Math.max(body.retryAt, peer.match);
      peer.busyUntilMs = 0;
      sendAppend(state, server, from, atMs, ctx);
      return;
    }
    case 'ask': {
      const ownLast = lastTermOf(server);
      const outdated =
        body.lastTerm < ownLast || (body.lastTerm === ownLast && body.length < server.log.length);
      const free = server.votedFor === null || server.votedFor === from;
      const granted = current && free && !outdated;
      if (granted) {
        server.votedFor = from;
        startTimer(server, atMs, ctx);
      }
      const answer: Body = granted ? { kind: 'vote' } : { kind: 'refuse', outdated };
      send(state, server, from, answer, atMs, ctx);
      return;
    }
    case 'vote':
      if (!current || server.role !== 'candidate') return;
      server.votes.add(from);
      if (server.votes.size >= MAJORITY) lead(state, server, atMs, ctx);
      return;
    case 'refuse':
      if (current && server.role === 'candidate' && body.outdated) server.outdated = true;
      return;
  }
}

function scheduleWrite(state: LogState, atMs: number, ctx: Ctx): void {
  if (state.writeEvent !== null) ctx.cancel(state.writeEvent);
  state.writeEvent = ctx.scheduleAt(atMs, { type: 'write', atMs });
}

const awayOf = (state: LogState) => {
  const { servers, cutOff } = state;
  return servers.filter(({ id, up }) => !up || cutOff?.has(id)).length;
};

/** Keeps track of how clients fare while servers are missing. */
function checkAbsence(state: LogState, nowMs: number): void {
  const away = awayOf(state);
  if (away === 0) {
    state.absence = null;
    return;
  }
  state.absence ??= { twoSinceMs: null, stalled: false };
  const { absence } = state;
  if (nowMs - state.lastConfirmMs > STALL_MS) absence.stalled = true;
  absence.twoSinceMs = away >= 2 ? (absence.twoSinceMs ?? nowMs) : null;
  if (absence.twoSinceMs !== null && !absence.stalled) {
    state.steadyMs = Math.max(state.steadyMs, nowMs - absence.twoSinceMs);
  }
}

/** True if every server has all the leader confirmed, and nothing the leader hasn't. */
function inStep(state: LogState): boolean {
  const [leader] = leadersOf(state);
  if (!leader || awayOf(state) > 0) return false;
  return state.servers.every(
    ({ log }) =>
      log.length >= leader.confirmed &&
      log.length <= leader.log.length &&
      // Equal ends mean equal logs all the way back.
      log.at(-1)?.id === leader.log[log.length - 1]?.id,
  );
}

/** Writes of a running leader that enough servers have, before it has heard so. */
function unannouncedOf(state: LogState): number {
  const [leader] = leadersOf(state);
  if (!leader) return 0;
  return leader.log.slice(leader.confirmed).filter(({ id }, i) => {
    const pos = leader.confirmed + i;
    return state.servers.filter(({ log }) => log[pos]?.id === id).length >= MAJORITY;
  }).length;
}

function applyCut(state: LogState, kind: CutKind): void {
  const [leader] = leadersOf(state);
  if (!leader || state.cutOff) return;
  const followers = runningOf(state).filter(({ id }) => id !== leader.id);
  const alone = kind === 'leader' ? [leader, ...followers.slice(-1)] : followers.slice(-2);
  state.cutOff = new Set(alone.map(({ id }) => id));
  for (const message of state.messages) {
    if (!connected(state, message.from, message.to)) message.lost = true;
  }
}

const model = (config: LogConfig): SimModel<LogState, LogEvent, LogInput, LogSnapshot> => ({
  tickMs: LOG_TICK_MS,

  init(ctx) {
    const first = Array.from({ length: FIRST_WRITES }, (_, id) => ({ id, term: 1 }));
    const state: LogState = {
      config: { ...config },
      servers: Array.from({ length: RAFT_SERVERS }, (_, id) => ({
        id,
        up: true,
        role: 'follower',
        term: 1,
        votedFor: 0,
        votes: new Set<number>(),
        log: [...first],
        confirmed: FIRST_WRITES,
        timer: null,
        beat: null,
        peers: [],
        outdated: false,
      })),
      cutOff: null,
      messages: [],
      nextMessage: 0,
      nextWrite: FIRST_WRITES,
      writeEvent: null,
      lastWriteMs: 0,
      confirmed: new Set(first.map(({ id }) => id)),
      lastConfirmMs: 0,
      discarded: 0,
      mostDropped: 0,
      inherited: 0,
      absence: null,
      steadyMs: 0,
    };
    for (const server of state.servers.slice(1)) startTimer(server, 0, ctx);
    lead(state, serverOf(state, 0), 0, ctx);
    scheduleWrite(state, 1000 / config.writesPerSecond, ctx);
    return state;
  },

  onEvent(state, event, ctx) {
    const { atMs } = event;
    switch (event.type) {
      case 'timeout':
        stand(state, serverOf(state, event.server), atMs, ctx);
        return;
      case 'beat':
        beat(state, serverOf(state, event.server), atMs, ctx);
        return;
      case 'deliver': {
        const at = state.messages.findIndex(({ id }) => id === event.message);
        const [message] = state.messages.splice(at, 1);
        if (message) deliver(state, message, atMs, ctx);
        return;
      }
      case 'write':
        for (const leader of leadersOf(state)) {
          leader.log.push({ id: state.nextWrite++, term: leader.term });
        }
        state.lastWriteMs = atMs;
        state.writeEvent = null;
        scheduleWrite(state, atMs + 1000 / state.config.writesPerSecond, ctx);
        return;
    }
  },

  onTick(state, ctx) {
    checkAbsence(state, ctx.nowMs);
  },

  onInput(state, input, ctx) {
    switch (input.type) {
      case 'rate':
        state.config.writesPerSecond = clampTo(input.perSecond, ...WRITE_RANGE);
        scheduleWrite(
          state,
          Math.max(state.lastWriteMs + 1000 / state.config.writesPerSecond, ctx.nowMs),
          ctx,
        );
        return;
      case 'cut':
        applyCut(state, input.kind);
        break;
      case 'reconnect':
        state.cutOff = null;
        break;
      case 'crash-leader':
      case 'crash-follower': {
        const [leader] = leadersOf(state);
        const server =
          input.type === 'crash-leader'
            ? leader
            : runningOf(state)
                .filter(({ role }) => role !== 'leader')
                .at(-1);
        if (!server) return;
        stopTimer(server, ctx);
        stopBeat(server, ctx);
        server.up = false;
        server.role = 'follower';
        server.votes = new Set();
        server.outdated = false;
        break;
      }
      case 'bring-back': {
        // Term, vote and log were on disk. A real server relearns from the
        // leader how much of it is confirmed; here it remembers that too.
        const server = state.servers.find(({ up }) => !up);
        if (!server) return;
        server.up = true;
        startTimer(server, ctx.nowMs, ctx);
        break;
      }
    }
    checkAbsence(state, ctx.nowMs);
  },

  snapshot(state, ctx) {
    const { servers, messages, cutOff, absence } = state;
    const { nowMs } = ctx;
    const [leader, former] = leadersOf(state);
    const longest = Math.max(...servers.map(({ log }) => log.length));
    const viewStart = Math.max(longest - LOG_VIEW, 0);
    const waiting = new Set<number>();
    for (const { log, confirmed } of servers) {
      for (const { id } of log.slice(confirmed)) if (!state.confirmed.has(id)) waiting.add(id);
    }
    return {
      timeMs: nowMs,
      writesPerSecond: state.config.writesPerSecond,
      servers: servers.map(({ id, up, role, term, timer, log, confirmed, outdated }) => ({
        id,
        up,
        role,
        term,
        timer: timer && clampTo((timer.endMs - nowMs) / (timer.endMs - timer.startMs), 0, 1),
        length: log.length,
        confirmed,
        entries: log.slice(viewStart),
        cutOff: cutOff?.has(id) ?? false,
        outdated,
      })),
      messages: messages.map(({ id, from, to, term, sentMs, lost, body }) => ({
        id,
        kind: body.kind,
        from,
        to,
        term,
        pos: body.kind === 'append' ? body.start : body.kind === 'have' ? body.upTo - 1 : 0,
        count: body.kind === 'append' ? body.entries.length : 0,
        progress: clampTo((nowMs - sentMs) / LOG_MESSAGE_MS, 0, 1),
        lost,
      })),
      viewStart,
      cut: cutOff !== null,
      leader: leader?.id ?? null,
      formerLeader: former?.id ?? null,
      running: runningOf(state).length,
      reach: leader ? reachOf(state, leader.id) : 0,
      confirmed: state.confirmed.size,
      waiting: waiting.size,
      discarded: state.discarded,
      mostDropped: state.mostDropped,
      inherited: state.inherited,
      unannounced: unannouncedOf(state),
      sinceConfirmMs: nowMs - state.lastConfirmMs,
      away: awayOf(state),
      stalled: absence?.stalled ?? false,
      steadyMs: state.steadyMs,
      inStep: inStep(state),
    };
  },
});

/** A running cluster with friendly names for what the learner can do. */
export interface LogCluster {
  readonly sim: Simulation<LogInput, LogSnapshot>;
  tick(): void;
  snapshot(): LogSnapshot;
  setWritesPerSecond(perSecond: number): void;
  /** Cuts the leader and one follower off from the rest. Needs a leader and a whole network. */
  cutOffLeader(): void;
  /** Cuts two followers off from the rest. Needs a leader and a whole network. */
  cutOffFollowers(): void;
  reconnect(): void;
  /** Crashes the leader of the latest term. Ignored while there is none. */
  crashLeader(): void;
  crashFollower(): void;
  /** Restarts a crashed server. */
  bringBack(): void;
}

/** The engine model, for replays and tests. */
export const createLogModel = (config: Partial<LogConfig> = {}) =>
  model({ ...DEFAULT_LOG_CONFIG, ...config });

/** Creates a running cluster that server 0 leads. */
export function createLogCluster(config: Partial<LogConfig> = {}): LogCluster {
  const sim = createSimulation(createLogModel(config), config.seed ?? DEFAULT_LOG_CONFIG.seed);
  return {
    sim,
    tick: () => sim.step(),
    snapshot: () => sim.snapshot(),
    setWritesPerSecond: (perSecond) => sim.send({ type: 'rate', perSecond }),
    cutOffLeader: () => sim.send({ type: 'cut', kind: 'leader' }),
    cutOffFollowers: () => sim.send({ type: 'cut', kind: 'followers' }),
    reconnect: () => sim.send({ type: 'reconnect' }),
    crashLeader: () => sim.send({ type: 'crash-leader' }),
    crashFollower: () => sim.send({ type: 'crash-follower' }),
    bringBack: () => sim.send({ type: 'bring-back' }),
  };
}
