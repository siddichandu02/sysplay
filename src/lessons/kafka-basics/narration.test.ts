/**
 * Kafka basics narration agrees with the sim about idle consumers and waiting
 * messages.
 */
import { describe, expect, it } from 'vitest';
import { createKafkaTopic } from '../../sim/models/kafkaTopic';
import { describeTopic } from './narration';

describe('kafka narration', () => {
  const fresh = createKafkaTopic().snapshot();

  it('agrees with the number of idle consumers', () => {
    expect(describeTopic({ ...fresh, idle: 1 })).toMatch(/one of them has no partition/);
    expect(describeTopic({ ...fresh, idle: 2 })).toMatch(/2 of them have no partition/);
  });

  it('says how many messages wait once the team falls behind', () => {
    expect(describeTopic({ ...fresh, waiting: 40 })).toMatch(/falling behind: 40 messages/);
  });
});
