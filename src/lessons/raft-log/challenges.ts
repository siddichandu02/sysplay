/**
 * Metrics and challenges for the Raft log lesson. Each is won by one idea: a
 * leader without a majority confirms nothing, a majority doesn't need the
 * rest, and a write that enough servers have outlives its leader.
 *
 * The tests next to this file play every challenge on the real model, with
 * the right idea and with the tempting wrong ones.
 */
import { MAJORITY } from '../../sim/models/raft';
import { STALL_MS, type LogSnapshot } from '../../sim/models/raftLog';
import { plural } from '../../ui/words';
import type { Challenge } from '../types';

/** What the sandbox reports a few times a second. */
export type LogMetrics = Pick<
  LogSnapshot,
  | 'leader'
  | 'formerLeader'
  | 'cut'
  | 'reach'
  | 'running'
  | 'servers'
  | 'mostDropped'
  | 'inherited'
  | 'unannounced'
  | 'away'
  | 'stalled'
  | 'steadyMs'
  | 'inStep'
>;

/** Writes one server has to throw away at once. */
export const DROPPED = 5;
/** How long two servers have to be missed by nobody. */
export const STEADY_MS = 15_000;

/** Writes the old leader took and can't get confirmed. */
const strandedOf = ({ servers, formerLeader, leader, reach }: LogMetrics): number => {
  const id = formerLeader ?? (reach < MAJORITY ? leader : null);
  const server = id === null ? undefined : servers[id];
  return server ? server.length - server.confirmed : 0;
};

/** No majority, no confirmation. */
export const talkingToItself: Challenge<LogMetrics> = {
  id: 'talking-to-itself',
  title: 'Talking to itself',
  goal: `Let a leader collect at least ${DROPPED} writes it can never confirm. Then bring all five logs back in step.`,
  check(metrics) {
    const { mostDropped, inStep, formerLeader, cut, leader, away } = metrics;
    const status = (progress: number, note: string) => ({ progress, done: false, note });
    if (mostDropped >= DROPPED) {
      return inStep
        ? {
            progress: 1,
            done: true,
            note: `${mostDropped} writes thrown away, and no client had been told they were safe.`,
          }
        : status(0.9, 'Thrown away. Now get all five servers back in step.');
    }
    const stranded = strandedOf(metrics);
    if (stranded > 0 && away > 0) {
      const progress = 0.15 + (0.55 * Math.min(stranded, DROPPED)) / DROPPED;
      if (formerLeader === null) {
        return status(
          progress * 0.8,
          `${plural(stranded, 'write')} waiting. The others need their own leader.`,
        );
      }
      return status(
        progress,
        stranded >= DROPPED
          ? `${stranded} writes it can’t confirm. Reconnect the network.`
          : `Two leaders now. The old one has ${plural(stranded, 'write')} it can’t confirm.`,
      );
    }
    if (cut)
      return status(0.1, 'This leader still reaches three servers, so it confirms everything.');
    if (leader === null) return status(0.05, 'Without any leader nobody takes writes.');
    return status(0, 'A leader needs three copies. How could you keep it from getting them?');
  },
};

/** A majority is enough. */
export const nobodyNotices: Challenge<LogMetrics> = {
  id: 'nobody-notices',
  title: 'Nobody notices',
  goal: `Go without two servers for ${STEADY_MS / 1000} s, and never let clients wait more than ${STALL_MS / 1000} s for a confirmation. Then get all five back in step.`,
  check({ steadyMs, inStep, away, stalled }) {
    const held = steadyMs >= STEADY_MS;
    if (held && inStep) {
      return {
        progress: 1,
        done: true,
        note: 'Three servers did all the work, and the other two caught up.',
      };
    }
    const status = (progress: number, note: string) => ({ progress, done: false, note });
    if (held) {
      return status(
        0.85,
        away > 0
          ? 'Nobody noticed. Now bring both back.'
          : 'All five are there. Wait until the logs agree.',
      );
    }
    if (stalled) {
      return status(0, 'Clients had to wait too long. Bring everybody back and pick others.');
    }
    if (away >= 2) {
      const left = Math.max(Math.ceil((STEADY_MS - steadyMs) / 1000), 1);
      return status((0.8 * steadyMs) / STEADY_MS, `Writes still go through. ${left} s to go.`);
    }
    return status(
      0,
      away === 1
        ? 'One is gone. Take away another one.'
        : 'Which two could the clients do without?',
    );
  },
};

/** Copied is as good as confirmed, if enough have it. */
export const lastWords: Challenge<LogMetrics> = {
  id: 'last-words',
  title: 'Last words',
  goal: 'Crash a leader after the others got its last write, but before it could confirm it. The next leader has to finish the job.',
  check({ inherited, unannounced, leader, running, servers }) {
    if (inherited > 0) {
      return {
        progress: 1,
        done: true,
        note: 'Its leader was gone, but enough servers had the write. So it counts.',
      };
    }
    const status = (progress: number, note: string) => ({ progress, done: false, note });
    const followers = servers.filter(({ up, role }) => up && role !== 'leader');
    const copied = followers.some(({ length, confirmed }) => length > confirmed);
    if (running < MAJORITY) return status(0.1, 'Too few are left to choose a new leader.');
    if (leader === null) {
      return copied
        ? status(0.6, 'Some have a write that isn’t confirmed. Wait for the next leader.')
        : status(0.2, 'Nobody has anything unconfirmed. It was too early or too late.');
    }
    if (unannounced > 0) {
      return status(0.4, 'Now! Enough servers have it, and the leader doesn’t know yet.');
    }
    return status(0, 'Pause when the dots have landed and the ticks are on their way back.');
  },
};
