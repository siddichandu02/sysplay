/** Tests for the sentences about the traffic: they must blame the right component. */
import { describe, expect, it } from 'vitest';
import { addLink, addPart, removePart, STARTER_DESIGN, type Design } from './design';
import { createDesignTraffic } from './models/designTraffic';
import { describeTraffic, formatErrors, healthOf } from './trafficReport';

/** The sentence after `seconds` of traffic, with some components broken from the start. */
function after(seconds: number, rate: number, design: Design, broken: string[] = []): string {
  const traffic = createDesignTraffic(design, { traffic: rate });
  for (const id of broken) traffic.setDown(id, true);
  traffic.sim.runFor(seconds * 1000);
  return describeTraffic(design, traffic.snapshot());
}

describe('describeTraffic', () => {
  it('names the busiest component while all is well', () => {
    expect(after(5, 1000, STARTER_DESIGN)).toMatch(/^Every request gets an answer\. .* at 50%\.$/);
  });

  it('warns before the limit and names the bottleneck past it', () => {
    const alone = removePart(STARTER_DESIGN, 'server-2');
    expect(after(5, 900, alone)).toBe('Server is close to its limit, at 90%.');
    expect(after(5, 1000, alone)).toBe('Server is at its limit, with no room for more.');
    expect(after(5, 1500, alone)).toBe(
      'Server is the bottleneck: it gets 1,500 requests a second and can handle 1,000.',
    );
  });

  it('says whether something broken hurts', () => {
    expect(after(5, 1000, STARTER_DESIGN, ['database-1'])).toBe(
      'Database is broken, and 100% of requests fail.',
    );
    expect(after(10, 500, STARTER_DESIGN, ['server-2'])).toBe(
      'Server 2 is broken, but every request still gets an answer.',
    );
  });

  it('notices a queue that nobody empties', () => {
    const added = addPart(STARTER_DESIGN, 'queue');
    const design = addLink(added?.design ?? STARTER_DESIGN, 'server-1', 'queue-1');
    expect(after(10, 1000, design)).toBe(
      'Queue is filling up: jobs arrive faster than its servers fetch them.',
    );
  });
});

describe('healthOf', () => {
  it('goes from calm to over as the traffic grows', () => {
    const healthAt = (rate: number) => {
      const traffic = createDesignTraffic(STARTER_DESIGN, { traffic: rate });
      traffic.sim.runFor(3000);
      const server = traffic.snapshot().parts.get('server-1');
      return server && healthOf(server);
    };
    expect([1000, 1700, 2400].map(healthAt)).toEqual(['calm', 'hot', 'over']);
  });
});

it('never rounds a small error rate down to nothing', () => {
  expect([0, 0.004, 0.25].map(formatErrors)).toEqual(['0%', '0.4%', '25%']);
});
