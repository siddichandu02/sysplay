/**
 * Shares the running challenge between the lesson page (which checks it) and
 * the sandbox frame (which shows it over the simulation). Lesson sandboxes
 * don't need to pass anything along: they render a `SandboxFrame` and the
 * challenge appears on it.
 */
import { createContext, useContext } from 'react';
import type { Accent } from '../ui/accent';
import type { ChallengeStatus } from './types';

/** The challenge being played, as the sandbox frame shows it. */
export interface ActiveChallenge {
  readonly title: string;
  readonly status: ChallengeStatus;
  readonly accent: Accent;
  /** Stops the challenge and goes back to free play. */
  stop(): void;
}

/** Null while the learner is exploring with no challenge running. */
export const ChallengeContext = createContext<ActiveChallenge | null>(null);

/** The running challenge, or null. */
export function useActiveChallenge(): ActiveChallenge | null {
  return useContext(ChallengeContext);
}
