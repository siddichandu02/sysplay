/**
 * Everything the Kafka delivery lesson teaches with. Loaded on demand when
 * the lesson opens (see `index.ts`).
 */
import { defineLesson } from '../types';
import { goneOrSlow, keepReading, oncePerPayment, type GroupMetrics } from './challenges';
import Sandbox from './Sandbox';
import StoryScene from './StoryScene';

export default defineLesson<GroupMetrics>({
  story: [
    {
      title: 'Where was I?',
      body: 'A consumer works through payments and charges each card. Every few messages it saves its place, so that somebody else could carry on from there.',
    },
    {
      title: 'Charged, but not saved',
      body: 'Then it crashes. The next consumer only knows the saved place, so it starts there and charges two cards again. This is called at least once: nothing is missed, but some things happen twice.',
    },
    {
      title: 'Saved, but not charged',
      body: 'So save first, then charge? Now a crash leaves payments behind that count as read but were never charged. This is at most once: nothing happens twice, but some things never happen.',
    },
    {
      title: 'Make repeats harmless',
      body: 'Neither order is safe on its own. The way out is to keep a list of what was charged. Save after charging, and look at the list before charging again. Messages still arrive twice, but every card is charged once.',
    },
    {
      title: 'Sharing it out again',
      body: 'When the team changes, partitions are handed out again. That is a rebalance. A simple one stops every partition for a moment. A better one only stops those that move to somebody else.',
    },
    {
      title: 'Gone, or just slow?',
      body: 'A crashed consumer doesn’t say goodbye. It only goes silent, and the group waits a while before it gives up on it. Wait too long and its payments pile up. Too short, and somebody who was only slow gets replaced.',
    },
  ],
  StoryScene,
  Sandbox,
  challenges: [oncePerPayment, keepReading, goneOrSlow],
  recap: [
    'After a crash, the next consumer starts at the saved offset. It knows nothing else.',
    'Save after the work: a crash repeats some of it. That is at least once.',
    'Save before the work: a crash skips some of it. That is at most once.',
    'Saving more often makes the gap smaller, but never closes it.',
    'For an effect that happens exactly once, let messages repeat and make the repeat harmless.',
    'A rebalance can stop the whole group, or only the partitions that change hands.',
    'The timeout is a trade: short ones throw out slow consumers, long ones notice crashes late.',
  ],
  quiz: [
    {
      prompt:
        'A consumer sends an email, then crashes before it saves its offset. What happens next?',
      choices: [
        'The email is sent again',
        'The message is skipped',
        'Kafka knows that the email was sent',
      ],
      answer: 0,
      explain:
        'The next consumer starts at the saved offset, which is still before that message. Kafka only knows offsets, not what you did with a message.',
    },
    {
      prompt:
        'You count page views on a dashboard. Losing a few is fine, counting twice is not. When do you save?',
      choices: ['After counting', 'Before counting', 'It makes no difference'],
      answer: 1,
      explain:
        'Saving first means a crash can skip a few views but never repeats one. That is at most once, and for rough numbers it is good enough.',
    },
    {
      prompt: 'Which setup charges every card exactly once, even when consumers crash?',
      choices: [
        'Save the offset after every single message',
        'Save before charging, and keep a list of what was charged',
        'Save after charging, and check the list before every charge',
      ],
      answer: 2,
      explain:
        'Saving after means nothing is missed, and the list catches the repeats. Saving first would still skip payments, and no list can bring those back.',
    },
    {
      prompt:
        'Your consumers sometimes stand still for 10 seconds. The timeout is 6 seconds. What do you see?',
      choices: [
        'Nothing, they just carry on',
        'Rebalances, and some messages handled twice',
        'Messages that nobody ever reads',
      ],
      answer: 1,
      explain:
        'The group thinks they are gone and gives their partitions to others. When they wake up, they finish what they had in hand, which somebody else has done as well.',
    },
  ],
});
