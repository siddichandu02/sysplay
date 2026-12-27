/**
 * Everything the Kafka basics lesson teaches with. Loaded on demand when the
 * lesson opens (see `index.ts`).
 */
import { defineLesson } from '../types';
import { inOrder, nothingMissed, rushHour, type TopicMetrics } from './challenges';
import Sandbox from './Sandbox';
import StoryScene from './StoryScene';

export default defineLesson<TopicMetrics>({
  story: [
    {
      title: 'A list that only grows',
      body: 'Kafka keeps messages in a topic. New ones go on top, and reading a message doesn’t take it out. Here every step of three orders, A, B and C, becomes a message.',
    },
    {
      title: 'Split it to go faster',
      body: 'One list is only as fast as one reader. So a topic is split into partitions. Each is a list of its own, and they can be written and read at the same time.',
    },
    {
      title: 'Then order gets lost',
      body: 'Inside a partition everything stays in order. Between partitions nothing does. Here order A’s “sent” was handled before its “paid”, only because one list was read a little faster than the other.',
    },
    {
      title: 'Give it a key',
      body: 'Send every message with a key, here the order it belongs to. The same key always goes to the same partition, so each order stays in order. Different orders may still overtake each other, and nobody minds.',
    },
    {
      title: 'A team of readers',
      body: 'Readers work in a consumer group. Every partition gets exactly one reader of the group. With three partitions, a fourth consumer has nothing to read.',
    },
    {
      title: 'Bookmarks, not bins',
      body: 'Messages are numbered, and a group only remembers the number it reads next: its offset. A second group has offsets of its own, so it reads everything too, at its own pace.',
    },
  ],
  StoryScene,
  Sandbox,
  challenges: [inOrder, rushHour, nothingMissed],
  recap: [
    'A topic is a set of partitions, and each partition is a list that only grows at the end.',
    'Order is kept inside a partition, never between partitions.',
    'Messages with the same key go to the same partition, so they stay in order.',
    'Adding partitions changes where keys go. Pick enough of them early.',
    'In a consumer group every partition has one reader, so more consumers than partitions only sit idle.',
    'An offset is a bookmark: the number of the next message to read. Reading deletes nothing.',
    'Every group has its own offsets, so each one gets every message.',
  ],
  quiz: [
    {
      prompt: 'What must messages have in common to be handled in the order they were sent?',
      choices: ['The same topic', 'The same partition', 'The same consumer group'],
      answer: 1,
      explain:
        'Order only exists inside a partition. Giving related messages the same key is how they end up in the same one.',
    },
    {
      prompt:
        'A topic has 4 partitions and your group has 4 busy consumers. You start 4 more. What happens?',
      choices: [
        'The group gets about twice as fast',
        'Each partition is shared by two consumers',
        'The 4 new consumers have nothing to read',
      ],
      answer: 2,
      explain:
        'A partition has only one reader per group, or its messages could overtake each other. To go faster you need more partitions too.',
    },
    {
      prompt: 'A consumer reads a message. What happens to it?',
      choices: [
        'It stays in the partition, and the group’s offset moves on',
        'It is deleted from the partition',
        'It is hidden from every other group',
      ],
      answer: 0,
      explain:
        'Messages stay until they get too old for the topic. That is why a group can go back, and why another one can read the same messages later.',
    },
    {
      prompt: 'Invoices and emails both need to see every order. How do you set them up?',
      choices: [
        'As two consumers in one group',
        'As two groups, each with its own offsets',
        'With two partitions, one for each',
      ],
      answer: 1,
      explain:
        'Consumers in one group share the messages, so each would see only a part. Two groups each get all of them.',
    },
  ],
});
