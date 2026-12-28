/** Screen reader sentence for a cluster of servers: spread, drops and outages. */
import { describe, expect, it } from 'vitest';
import { describeCluster } from './describeCluster';

describe('describeCluster', () => {
  it('says how the traffic is spread', () => {
    expect(describeCluster([true, false, true], 6, false)).toBe(
      '6 requests per second spread across 2 of 3 servers.',
    );
  });

  it('mentions drops when the servers fall behind', () => {
    expect(describeCluster([true, false, false], 9, true)).toContain('requests are being dropped');
  });

  it('calls out a total outage', () => {
    expect(describeCluster([false, false], 4, true)).toMatch(/every server is down/i);
  });
});
