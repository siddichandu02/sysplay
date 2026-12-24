/**
 * Raft leader election: five servers that agree on one leader, and on a new
 * one when it goes away.
 *
 * - The leader sends heartbeats. Every other server has a timer that starts
 *   over with each one. The timer is a fixed wait plus a random extra.
 * - A server whose timer runs out starts a new term, votes for itself and
 *   asks the others. Each server has one vote per term and gives it to
 *   whoever asks first. A majority of all five makes a leader.
 * - The highest term wins every argument. Whoever hears of a higher one
 *   follows it, and messages from a lower one are ignored.
 *
 * Time runs about twenty times slower than in a real cluster, so messages
 * can be watched. Every message takes equally long: with no random extra,
 * timers run out together and votes are split for good, not just often.
 *
 * Left out: the log. A real server also refuses its vote to a candidate that
 * has seen less than itself.
 */
import { createSimulation, type SimContext, type SimModel, type Simulation } from '../engine';
import type { EventId } from '../eventQueue';

/** Length of one simulation tick in milliseconds (20 ticks per second). */
export const RAFT_TICK_MS = 50;
/** Servers in the cluster. Five, so a majority (three) survives two losses. */
export const RAFT_SERVERS = 5;
/** Votes that make a leader: more than half of all servers, running or not. */
export const MAJORITY = Math.floor(RAFT_SERVERS / 2) + 1;
/** How long every message is on its way. */
export const MESSAGE_MS = 400;
/** Shortest and longest fixed part of a timer. */
export const WAIT_RANGE_MS = [500, 6000] as const;
/** Most that chance may add to a timer. */
export const MAX_SPREAD_MS = 4000;
/** Shortest and longest time between two heartbeats. */
export const HEARTBEAT_RANGE_MS = [500, 3000] as const;
/** Replacing a lost leader within this time counts as quick. */
export const QUICK_MS = 4000;
/** A new leader has to hold on this long before its election counts as a good one. */
export const SETTLE_MS = 3000;

/** What a server is doing in the current term. */
export type RaftRole = 'follower' | 'candidate' | 'leader';
/** `frozen` stands still and forgets nothing, not even that it was the leader. */
export type RaftServerState = 'up' | 'frozen' | 'down';
/** `ask` requests a vote, `vote` gives it and `refuse` doesn't. */
export type RaftMessageKind = 'heartbeat' | 'ask' | 'vote' | 'refuse';
/**
 * Why a term ended without a leader: votes were split, too few servers are
 * running, or timers ran out before the votes were back.
 */
export type FailedVote = 'split' | 'too-few' | 'too-soon';

/** One server. */
export interface RaftServerView {
  readonly id: number;
  readonly state: RaftServerState;
  readonly role: RaftRole;
  readonly term: number;
  /** Votes it has as a candidate or got as the leader. */
  readonly votes: number;
  /** What is left of its timer, 1 to 0. Null for leaders and stopped servers. */
  readonly timer: number | null;
}

/** One message on its way. */
export interface RaftMessageView {
  readonly id: number;
  readonly kind: RaftMessageKind;
  readonly from: number;
  readonly to: number;
  readonly term: number;
  /** 0 to 1. */
  readonly progress: number;
  /** From an older term than its receiver's, so it won't count. */
  readonly stale: boolean;
}

/** A stretch without a leader, once it is over. */
export interface OutageReport {
  readonly ms: number;
  /** Split votes it took. */
  readonly splits: number;
  /** For a while, too few servers were running to elect anybody. */
  readonly stuck: boolean;
  /** Servers running when the new leader won. */
  readonly running: number;
}

/** Everything the renderer and the lesson need for one frame. */
export interface RaftSnapshot {
  readonly timeMs: number;
  readonly waitMs: number;
  readonly spreadMs: number;
  readonly heartbeatMs: number;
  readonly servers: readonly RaftServerView[];
  readonly messages: readonly RaftMessageView[];
  /** The latest term any running server knows. */
  readonly term: number;
  /** Who each server voted for in that term. */
  readonly ballots: readonly (number | null)[];
  /** The leader of that term, or null while there is none. */
  readonly leader: number | null;
  /** A running server that doesn't know yet that its term is over. */
  readonly formerLeader: number | null;
  readonly running: number;
  /** Time without a leader so far, 0 while there is one. */
  readonly leaderlessMs: number;
  /** Split votes since there was a leader. */
  readonly splitsNow: number;
  /** How the last vote failed, until there is a leader again. */
  readonly failed: FailedVote | null;
  /** Split votes since the start. */
  readonly splits: number;
  readonly lastOutage: OutageReport | null;
  /** Elections that were started although the leader was fine. */
  readonly needless: number;
  /**
   * Lost leaders replaced within {@link QUICK_MS} in a row, without a needless
   * election. Each one counts once the new leader has settled.
   */
  readonly quickInRow: number;
  /** The last one was quick, and the new leader still has to settle. */
  readonly settling: boolean;
}

/** Tunable numbers. Every field has a default chosen to teach well. */
export interface RaftConfig {
  seed: number;
  /** Fixed part of every timer. */
  waitMs: number;
  /** Chance adds up to this much to a timer. */
  spreadMs: number;
  heartbeatMs: number;
}

/** Defaults. A little slow to notice a lost leader, but votes are rarely split. */
export const DEFAULT_RAFT_CONFIG: RaftConfig = {
  seed: 7,
  waitMs: 3000,
  spreadMs: 3000,
  heartbeatMs: 1000,
};

interface Timer {
  startMs: number;
  endMs: number;
  event: EventId;
}

interface Server {
  id: number;
  state: RaftServerState;
  role: RaftRole;
  term: number;
  votedFor: number | null;
  votes: Set<number>;
  timer: Timer | null;
  /** The leader's next heartbeat. */
  beat: EventId | null;
  lastBeatMs: number;
}

interface Message {
  id: number;
  kind: RaftMessageKind;
  from: number;
  to: number;
  term: number;
  sentMs: number;
}

/** A stretch without a leader that is still going on. */
interface Outage {
  sinceMs: number;
  /** The leader crashed or froze, as opposed to being challenged or never elected. */
  lost: boolean;
  splits: number;
  stuck: boolean;
  failed: FailedVote | null;
}

interface RaftState {
  config: RaftConfig;
  servers: Server[];
  messages: Message[];
  nextMessage: number;
  outage: Outage | null;
  lastOutage: OutageReport | null;
  /** Highest term counted as failed, so that several candidates count once. */
  failedTerm: number;
  splits: number;
  needless: number;
  quickInRow: number;
  /** The event that counts a quick replacement, unless something comes first. */
  settling: EventId | null;
}

type RaftEvent =
  | { type: 'timeout'; server: number; atMs: number }
  | { type: 'beat'; server: number; atMs: number }
  | { type: 'deliver'; message: number; atMs: number }
  | { type: 'settled'; atMs: number };

/** What the learner can do. */
export type RaftInput =
  | { type: 'wait'; ms: number }
  | { type: 'spread'; ms: number }
  | { type: 'heartbeat'; ms: number }
  | { type: 'crash-leader' }
  | { type: 'freeze-leader' }
  | { type: 'crash-follower' }
  | { type: 'bring-back' };

type Ctx = SimContext<RaftEvent>;

const clampTo = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

const serverOf = ({ servers }: RaftState, id: number) => servers[id] as Server;
const runningOf = ({ servers }: RaftState) => servers.filter(({ state }) => state === 'up');

const latestTerm = (state: RaftState) => {
  const running = runningOf(state);
  return Math.max(...(running.length > 0 ? running : state.servers).map(({ term }) => term));
};

/** The running leader of the latest term. One of an older term only thinks it leads. */
function leaderOf(state: RaftState): Server | undefined {
  const term = latestTerm(state);
  return runningOf(state).find((server) => server.role === 'leader' && server.term === term);
}

function stopTimer(server: Server, ctx: Ctx): void {
  if (server.timer) ctx.cancel(server.timer.event);
  server.timer = null;
}

/** Starts the timer over with a fresh random extra. */
function startTimer({ config }: RaftState, server: Server, atMs: number, ctx: Ctx): void {
  stopTimer(server, ctx);
  const endMs = atMs + config.waitMs + ctx.rng.next() * config.spreadMs;
  const event = ctx.scheduleAt(endMs, { type: 'timeout', server: server.id, atMs: endMs });
  server.timer = { startMs: atMs, endMs, event };
}

function stopBeat(server: Server, ctx: Ctx): void {
  if (server.beat !== null) ctx.cancel(server.beat);
  server.beat = null;
}

function send(
  state: RaftState,
  kind: RaftMessageKind,
  { id: from, term }: Server,
  to: number,
  atMs: number,
  ctx: Ctx,
): void {
  const id = state.nextMessage++;
  state.messages.push({ id, kind, from, to, term, sentMs: atMs });
  const arrivesMs = atMs + MESSAGE_MS;
  ctx.scheduleAt(arrivesMs, { type: 'deliver', message: id, atMs: arrivesMs });
}

/** Sends to everybody else. Nobody knows who is down, so those get one too. */
function broadcast(
  state: RaftState,
  kind: RaftMessageKind,
  from: Server,
  atMs: number,
  ctx: Ctx,
): void {
  for (const { id } of state.servers) {
    if (id !== from.id) send(state, kind, from, id, atMs, ctx);
  }
}

function beat(state: RaftState, leader: Server, atMs: number, ctx: Ctx): void {
  stopBeat(leader, ctx);
  broadcast(state, 'heartbeat', leader, atMs, ctx);
  leader.lastBeatMs = atMs;
  const nextMs = atMs + state.config.heartbeatMs;
  leader.beat = ctx.scheduleAt(nextMs, { type: 'beat', server: leader.id, atMs: nextMs });
}

/** Notes how a term without a winner ended. */
function recordFailure(state: RaftState, term: number): void {
  if (term <= state.failedTerm || !state.outage) return;
  state.failedTerm = term;
  const chosen = state.servers.filter((server) => server.term === term);
  const candidates = new Set(chosen.map(({ votedFor }) => votedFor).filter((id) => id !== null));
  if (runningOf(state).length < MAJORITY) {
    state.outage.failed = 'too-few';
    state.outage.stuck = true;
  } else if (candidates.size > 1) {
    state.outage.failed = 'split';
    state.outage.splits += 1;
    state.splits += 1;
  } else {
    state.outage.failed = 'too-soon';
  }
}

/** A timer ran out: start a new term and ask for votes. */
function stand(state: RaftState, server: Server, atMs: number, ctx: Ctx): void {
  if (server.role === 'candidate') recordFailure(state, server.term);
  if (leaderOf(state)) {
    state.needless += 1;
    state.quickInRow = 0;
  }
  server.role = 'candidate';
  server.term += 1;
  server.votedFor = server.id;
  server.votes = new Set([server.id]);
  startTimer(state, server, atMs, ctx);
  broadcast(state, 'ask', server, atMs, ctx);
}

/** Follows a higher term. Whatever the server was before, it is a follower now. */
function follow(state: RaftState, server: Server, term: number, atMs: number, ctx: Ctx): void {
  server.term = term;
  server.votedFor = null;
  server.votes = new Set();
  server.role = 'follower';
  stopBeat(server, ctx);
  if (!server.timer) startTimer(state, server, atMs, ctx);
}

function win(state: RaftState, server: Server, atMs: number, ctx: Ctx): void {
  server.role = 'leader';
  stopTimer(server, ctx);
  const { outage } = state;
  if (outage) {
    const { sinceMs, splits, stuck, lost } = outage;
    const ms = atMs - sinceMs;
    state.lastOutage = { ms, splits, stuck, running: runningOf(state).length };
    if (lost && ms <= QUICK_MS) {
      const settledMs = atMs + SETTLE_MS;
      state.settling = ctx.scheduleAt(settledMs, { type: 'settled', atMs: settledMs });
    } else if (lost) {
      state.quickInRow = 0;
    }
  }
  beat(state, server, atMs, ctx);
}

function deliver(state: RaftState, message: Message, atMs: number, ctx: Ctx): void {
  const server = serverOf(state, message.to);
  if (server.state !== 'up') return;
  const { kind, from, term } = message;
  if (term > server.term) follow(state, server, term, atMs, ctx);
  const current = term === server.term;
  switch (kind) {
    case 'ask': {
      const granted = current && (server.votedFor === null || server.votedFor === from);
      if (granted) {
        server.votedFor = from;
        startTimer(state, server, atMs, ctx);
      }
      send(state, granted ? 'vote' : 'refuse', server, from, atMs, ctx);
      return;
    }
    case 'vote':
      if (!current || server.role === 'follower') return;
      server.votes.add(from);
      if (server.role === 'candidate' && server.votes.size >= MAJORITY) {
        win(state, server, atMs, ctx);
      }
      return;
    case 'heartbeat':
      if (!current) return;
      // Somebody else won this term.
      server.role = 'follower';
      startTimer(state, server, atMs, ctx);
      return;
    case 'refuse':
      return;
  }
}

/** Keeps the record of time without a leader in step with the servers. */
function checkOutage(state: RaftState, atMs: number, ctx: Ctx, lost = false): void {
  if (leaderOf(state)) {
    state.outage = null;
    return;
  }
  state.outage ??= { sinceMs: atMs, lost, splits: 0, stuck: false, failed: null };
  if (state.settling !== null) ctx.cancel(state.settling);
  state.settling = null;
}

/** Stops a server for now: `down` loses what it was doing, `frozen` doesn't. */
function stop(state: RaftState, server: Server, how: 'down' | 'frozen', ctx: Ctx): void {
  const wasLeader = server === leaderOf(state);
  // A leader always goes right after a heartbeat. That is the longest the
  // others can take to notice, and it makes one crash comparable to the next.
  if (server.role === 'leader') beat(state, server, ctx.nowMs, ctx);
  stopBeat(server, ctx);
  stopTimer(server, ctx);
  server.state = how;
  if (how === 'down') {
    server.role = 'follower';
    server.votes = new Set();
  }
  checkOutage(state, ctx.nowMs, ctx, wasLeader);
}

/** Starts a server again. Its term and its vote were on disk, so it still has them. */
function bringBack(state: RaftState, server: Server, ctx: Ctx): void {
  server.state = 'up';
  // A leader that was frozen carries on as if nothing had happened.
  if (server.role === 'leader') beat(state, server, ctx.nowMs, ctx);
  else startTimer(state, server, ctx.nowMs, ctx);
}

const model = (config: RaftConfig): SimModel<RaftState, RaftEvent, RaftInput, RaftSnapshot> => ({
  tickMs: RAFT_TICK_MS,

  init(ctx) {
    const state: RaftState = {
      config: { ...config },
      servers: Array.from({ length: RAFT_SERVERS }, (_, id) => ({
        id,
        state: 'up',
        role: 'follower',
        term: 0,
        votedFor: null,
        votes: new Set<number>(),
        timer: null,
        beat: null,
        lastBeatMs: 0,
      })),
      messages: [],
      nextMessage: 0,
      outage: null,
      lastOutage: null,
      failedTerm: 0,
      splits: 0,
      needless: 0,
      quickInRow: 0,
      settling: null,
    };
    for (const server of state.servers) startTimer(state, server, 0, ctx);
    checkOutage(state, 0, ctx);
    return state;
  },

  onEvent(state, event, ctx) {
    const { atMs } = event;
    switch (event.type) {
      case 'timeout':
        stand(state, serverOf(state, event.server), atMs, ctx);
        break;
      case 'beat':
        beat(state, serverOf(state, event.server), atMs, ctx);
        break;
      case 'deliver': {
        const at = state.messages.findIndex(({ id }) => id === event.message);
        const [message] = state.messages.splice(at, 1);
        if (message) deliver(state, message, atMs, ctx);
        break;
      }
      case 'settled':
        state.settling = null;
        state.quickInRow += 1;
        break;
    }
    checkOutage(state, atMs, ctx);
  },

  onInput(state, input, ctx) {
    const { config } = state;
    switch (input.type) {
      // Timers that are running keep their time; the next ones use the new numbers.
      case 'wait':
        config.waitMs = clampTo(input.ms, ...WAIT_RANGE_MS);
        return;
      case 'spread':
        config.spreadMs = clampTo(input.ms, 0, MAX_SPREAD_MS);
        return;
      case 'heartbeat': {
        config.heartbeatMs = clampTo(input.ms, ...HEARTBEAT_RANGE_MS);
        for (const server of runningOf(state)) {
          if (server.beat === null) continue;
          ctx.cancel(server.beat);
          const atMs = Math.max(server.lastBeatMs + config.heartbeatMs, ctx.nowMs);
          server.beat = ctx.scheduleAt(atMs, { type: 'beat', server: server.id, atMs });
        }
        return;
      }
      case 'crash-leader':
      case 'freeze-leader': {
        const leader = leaderOf(state);
        if (leader) stop(state, leader, input.type === 'crash-leader' ? 'down' : 'frozen', ctx);
        return;
      }
      case 'crash-follower': {
        const follower = runningOf(state)
          .filter((server) => server !== leaderOf(state))
          .at(-1);
        if (follower) stop(state, follower, 'down', ctx);
        return;
      }
      case 'bring-back': {
        const server = state.servers.find(({ state: now }) => now !== 'up');
        if (server) bringBack(state, server, ctx);
        checkOutage(state, ctx.nowMs, ctx);
        return;
      }
    }
  },

  snapshot(state, ctx) {
    const { config, servers, messages, outage } = state;
    const { nowMs } = ctx;
    const term = latestTerm(state);
    const leader = leaderOf(state);
    const former = runningOf(state).find(
      (server) => server.role === 'leader' && server.term < term,
    );
    return {
      timeMs: nowMs,
      waitMs: config.waitMs,
      spreadMs: config.spreadMs,
      heartbeatMs: config.heartbeatMs,
      servers: servers.map(({ id, state: now, role, term: own, votes, timer }) => ({
        id,
        state: now,
        role,
        term: own,
        votes: votes.size,
        timer: timer && clampTo((timer.endMs - nowMs) / (timer.endMs - timer.startMs), 0, 1),
      })),
      messages: messages.map(({ sentMs, ...message }) => ({
        ...message,
        progress: clampTo((nowMs - sentMs) / MESSAGE_MS, 0, 1),
        stale: message.term < serverOf(state, message.to).term,
      })),
      term,
      ballots: servers.map((server) => (server.term === term ? server.votedFor : null)),
      leader: leader?.id ?? null,
      formerLeader: former?.id ?? null,
      running: runningOf(state).length,
      leaderlessMs: outage ? Math.max(nowMs - outage.sinceMs, 0) : 0,
      splitsNow: outage?.splits ?? 0,
      failed: outage?.failed ?? null,
      splits: state.splits,
      lastOutage: state.lastOutage,
      needless: state.needless,
      quickInRow: state.quickInRow,
      settling: state.settling !== null,
    };
  },
});

/** A running cluster with friendly names for what the learner can do. */
export interface RaftCluster {
  readonly sim: Simulation<RaftInput, RaftSnapshot>;
  tick(): void;
  snapshot(): RaftSnapshot;
  setWaitMs(ms: number): void;
  setSpreadMs(ms: number): void;
  setHeartbeatMs(ms: number): void;
  /** Crashes the leader. Ignored, like the next one, while there is none. */
  crashLeader(): void;
  /** Makes the leader stand still until it is brought back. */
  freezeLeader(): void;
  crashFollower(): void;
  /** Restarts a crashed server or wakes the frozen one. */
  bringBack(): void;
}

/** The engine model, for replays and tests. */
export const createRaftModel = (config: Partial<RaftConfig> = {}) =>
  model({ ...DEFAULT_RAFT_CONFIG, ...config });

/** Creates a running cluster. Nobody leads at first. */
export function createRaftCluster(config: Partial<RaftConfig> = {}): RaftCluster {
  const sim = createSimulation(createRaftModel(config), config.seed ?? DEFAULT_RAFT_CONFIG.seed);
  return {
    sim,
    tick: () => sim.step(),
    snapshot: () => sim.snapshot(),
    setWaitMs: (ms) => sim.send({ type: 'wait', ms }),
    setSpreadMs: (ms) => sim.send({ type: 'spread', ms }),
    setHeartbeatMs: (ms) => sim.send({ type: 'heartbeat', ms }),
    crashLeader: () => sim.send({ type: 'crash-leader' }),
    freezeLeader: () => sim.send({ type: 'freeze-leader' }),
    crashFollower: () => sim.send({ type: 'crash-follower' }),
    bringBack: () => sim.send({ type: 'bring-back' }),
  };
}
