/**
 * Kafka delivery lesson model: sticky partition assignment, offset commits
 * early or late, and what a crash repeats or skips until the session timeout
 * notices it.
 */
import { describe, expect, it } from 'vitest';
import { replay } from '../engine';
import {
  createConsumerGroup,
  createConsumerGroupModel,
  FREEZE_MS,
  GROUP_PARTITIONS,
  HANDOVER_MS,
  keepAssignment,
  type ConsumerGroup,
  type GroupConfig,
  type GroupSnapshot,
} from './consumerGroup';

const SEEDS = [7, 11, 23, 42, 99];
const owners = ({ partitions }: GroupSnapshot) => partitions.map(({ owner }) => owner);

/** Ticks until `when` holds, and fails if it takes longer than any story here should. */
function runUntil(group: ConsumerGroup, when: (snapshot: GroupSnapshot) => boolean) {
  for (let i = 0; i < 600; i += 1) {
    if (when(group.snapshot())) return group.snapshot();
    group.tick();
  }
  throw new Error('never happened');
}

const calm = ({ calm: isCalm }: GroupSnapshot) => isCalm;

/** A group that has run a while, then lost a consumer and recovered. */
function afterCrash(config: Partial<GroupConfig>) {
  const group = createConsumerGroup(config);
  group.sim.runFor(5000);
  group.crash();
  return runUntil(group, calm);
}

describe('keepAssignment', () => {
  it('moves only what it has to', () => {
    expect(keepAssignment([0, 0, 1, 1, 2, 2], [0, 1, 2, 3])).toEqual([0, 0, 1, 1, 2, 3]);
    expect(keepAssignment([0, 0, 1, 1, 2, 2], [0, 1])).toEqual([0, 0, 1, 1, 0, 1]);
    expect(keepAssignment([0, 0, 1, 1, 2, 3], [0, 1, 2])).toEqual([0, 0, 1, 1, 2, 2]);
  });

  it('gives the bigger shares to whoever has more already', () => {
    expect(keepAssignment([0, 1, 1, 2, 3, 3], [0, 1, 2, 3])).toEqual([0, 1, 1, 2, 3, 3]);
  });

  it('copes with nobody being there', () => {
    expect(keepAssignment([0, 1], [])).toEqual([null, null]);
  });
});

describe('a calm group', () => {
  it('charges everybody once and keeps up', () => {
    const group = createConsumerGroup();
    group.sim.runFor(60_000);
    const { chargedTwice, missed, waiting, partitions } = group.snapshot();
    expect([chargedTwice, missed]).toEqual([0, 0]);
    expect(waiting).toBeLessThan(15);
    for (const { messages, position } of partitions) {
      for (const { offset, charges } of messages) if (offset < position) expect(charges).toBe(1);
    }
  });

  it('gets the traffic that is asked for', () => {
    const group = createConsumerGroup({ messagesPerSecond: 10 });
    const length = () => group.snapshot().partitions.reduce((sum, each) => sum + each.length, 0);
    const before = length();
    group.sim.runFor(120_000);
    expect((length() - before) / 120).toBeGreaterThan(9.3);
    expect((length() - before) / 120).toBeLessThan(10.7);
  });

  it('saves its place every few messages, behind or ahead', () => {
    for (const saveWhen of ['after', 'before'] as const) {
      const group = createConsumerGroup({ saveWhen, saveEvery: 5, messagesPerSecond: 12 });
      let widest = 0;
      for (let i = 0; i < 1000; i += 1) {
        group.tick();
        for (const { position, saved } of group.snapshot().partitions) {
          const gap = saveWhen === 'after' ? position - saved : saved - position;
          expect(gap).toBeGreaterThanOrEqual(0);
          widest = Math.max(widest, gap);
        }
      }
      expect(widest).toBe(saveWhen === 'after' ? 4 : 5);
    }
  });
});

describe('a crash', () => {
  it('repeats what was not saved yet', () => {
    for (const seed of SEEDS) {
      for (const saveEvery of [1, 4, 8]) {
        const { chargedTwice, missed, survived } = afterCrash({ seed, saveEvery });
        expect(chargedTwice).toBeGreaterThan(0);
        expect(chargedTwice).toBeLessThanOrEqual(saveEvery * GROUP_PARTITIONS);
        expect([missed, survived]).toEqual([0, 0]);
      }
    }
  });

  it('skips what was saved too early', () => {
    for (const seed of SEEDS) {
      const { chargedTwice, missed, survived } = afterCrash({ seed, saveWhen: 'before' });
      expect(missed).toBeGreaterThan(0);
      expect([chargedTwice, survived]).toEqual([0, 0]);
    }
  });

  it('does no harm when every payment is looked up first', () => {
    for (const seed of SEEDS) {
      const after = afterCrash({ seed, checkFirst: true });
      expect([after.chargedTwice, after.missed, after.survived]).toEqual([0, 0, 1]);
      expect(after.recognised).toBeGreaterThan(0);
    }
    // Looking up can't bring back what nobody reads again.
    expect(afterCrash({ saveWhen: 'before', checkFirst: true }).missed).toBeGreaterThan(0);
  });

  it('is only noticed after the timeout, and nobody reads those partitions until then', () => {
    const group = createConsumerGroup({ timeoutMs: 4000 });
    group.sim.runFor(5000);
    group.crash();
    const { consumers } = runUntil(group, ({ phase }) => phase === 'silent');
    const victim = consumers.find(({ state }) => state === 'down');
    const positions = () =>
      victim?.partitions.map((id) => group.snapshot().partitions[id]?.position);
    const before = positions();
    group.sim.runFor(3900);
    expect(group.snapshot().phase).toBe('silent');
    expect(positions()).toEqual(before);
    runUntil(group, ({ phase }) => phase === 'handover');
    const done = runUntil(group, ({ phase }) => phase === 'working');
    expect(owners(done)).not.toContain(victim?.id);
    expect(done.crashStalledMs).toBeGreaterThanOrEqual(4000 + HANDOVER_MS);
    expect(done.crashStalledMs).toBeLessThan(4200 + HANDOVER_MS);
  });

  it('is not waited for again when somebody else goes silent', () => {
    const group = createConsumerGroup();
    for (const trouble of [group.crash, group.freeze]) {
      trouble();
      runUntil(group, ({ phase }) => phase === 'silent');
      group.tick();
      const waitedFor = group.snapshot().consumers.filter(({ silence }) => silence > 0);
      expect(waitedFor).toHaveLength(1);
      runUntil(group, calm);
    }
  });

  it('happens without traffic too, and never takes the last consumer', () => {
    const group = createConsumerGroup({ messagesPerSecond: 0 });
    group.crash();
    runUntil(group, ({ running }) => running === 2);
    runUntil(group, calm);
    group.crash();
    runUntil(group, ({ running }) => running === 1);
    runUntil(group, calm);
    group.crash();
    group.sim.runFor(5000);
    expect(group.snapshot()).toMatchObject({ running: 1, calm: true });
  });
});

describe('a frozen consumer', () => {
  const freeze = (config: Partial<GroupConfig>) => {
    const group = createConsumerGroup(config);
    group.sim.runFor(5000);
    group.freeze();
    runUntil(group, ({ phase }) => phase === 'silent');
    return group;
  };

  it('keeps its place when the timeout is long enough', () => {
    const group = freeze({ timeoutMs: FREEZE_MS + 500 });
    const before = owners(group.snapshot());
    const after = runUntil(group, calm);
    expect(owners(after)).toEqual(before);
    expect(after).toMatchObject({ freezeKept: true, chargedTwice: 0, missed: 0 });
  });

  it('is replaced when it is not, and charges again once it wakes up', () => {
    for (const seed of SEEDS) {
      for (const timeoutMs of [1000, 2000]) {
        const group = freeze({ seed, timeoutMs, saveEvery: 1 });
        const after = runUntil(group, calm);
        expect(after.freezeKept).toBe(false);
        expect(after.chargedTwice).toBeGreaterThan(0);
        // It comes back as a member and gets its share.
        expect(after.running).toBe(3);
        expect(new Set(owners(after)).size).toBe(3);
      }
    }
  });

  it('is stopped by the list like everybody else', () => {
    for (const seed of SEEDS) {
      const after = runUntil(freeze({ seed, checkFirst: true }), calm);
      expect([after.chargedTwice, after.missed]).toEqual([0, 0]);
    }
  });
});

describe('changing the team', () => {
  it('stops everybody, or only what moves', () => {
    for (const [handoverStyle, stopped] of [
      ['all', 6],
      ['moved', 1],
    ] as const) {
      const group = createConsumerGroup({ handoverStyle });
      group.start();
      expect(group.snapshot().partitions.filter(({ paused }) => paused)).toHaveLength(stopped);
      const after = runUntil(group, calm);
      expect(after).toMatchObject({ running: 4, lastStopped: stopped });
      expect(after.smoothChanges).toBe(stopped === 1 ? 1 : 0);
    }
  });

  it('in good order repeats and skips nothing', () => {
    for (const saveWhen of ['after', 'before'] as const) {
      const group = createConsumerGroup({ saveWhen, saveEvery: 8 });
      for (let i = 0; i < 6; i += 1) {
        group.sim.runFor(2000);
        if (i % 2) group.start();
        else group.stop();
        runUntil(group, calm);
      }
      expect(group.snapshot()).toMatchObject({ chargedTwice: 0, missed: 0, running: 3 });
    }
  });

  it('waits until the last problem is over', () => {
    const group = createConsumerGroup();
    group.crash();
    group.start();
    expect(group.snapshot().phase).toBe('working');
    runUntil(group, calm);
    expect(group.snapshot().running).toBe(2);
    group.start();
    expect(runUntil(group, calm).running).toBe(3);
  });
});

it('replays the same way from the same inputs', () => {
  const group = createConsumerGroup();
  group.sim.runFor(3000);
  group.freeze();
  group.sim.runFor(9000);
  group.setHandoverStyle('moved');
  group.crash();
  group.sim.runFor(7000);
  const { seed, tick } = group.sim;
  const again = replay(createConsumerGroupModel(), seed, group.sim.inputs(), tick);
  expect(again.snapshot()).toEqual(group.snapshot());
});
