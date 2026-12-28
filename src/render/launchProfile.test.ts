/**
 * Launch profile: the line under a scenario launch follows the traffic and
 * stays inside its box.
 */
import { describe, expect, it } from 'vitest';
import { SCENARIOS } from '../sim/scenarios';
import { launchProfile } from './launchProfile';

const profileOf = (id: string) => {
  const scenario = SCENARIOS.find((each) => each.id === id);
  if (!scenario) throw new Error(`No scenario ${id}`);
  return launchProfile(scenario);
};

describe('launchProfile', () => {
  it('stays flat while the traffic does, and marks what breaks', () => {
    const { heightAt, breaks } = profileOf('blog');
    expect(heightAt(0)).toBeCloseTo(heightAt(1));
    expect(breaks).toEqual([{ at: 6 / 15, label: 'A server breaks' }]);
  });

  it('rises for a rush and comes back down', () => {
    const { heightAt, spans } = profileOf('ticket-sale');
    const rush = spans[1];
    expect(heightAt(rush?.to ?? 0)).toBeGreaterThan(heightAt(0) + 0.2);
    expect(heightAt(1)).toBeCloseTo(heightAt(0));
  });

  it('covers the whole launch and never leaves the box', () => {
    for (const scenario of SCENARIOS) {
      const { spans, heightAt } = launchProfile(scenario);
      expect(spans[0]?.from).toBe(0);
      expect(spans.at(-1)?.to).toBeCloseTo(1);
      for (let share = 0; share <= 1; share += 0.01) {
        expect(heightAt(share)).toBeGreaterThan(0);
        expect(heightAt(share)).toBeLessThan(1);
      }
    }
  });
});
