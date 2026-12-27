/**
 * Everything the Raft log lesson teaches with. Loaded on demand when the
 * lesson opens (see `index.ts`).
 */
import { defineLesson } from '../types';
import { lastWords, nobodyNotices, talkingToItself, type LogMetrics } from './challenges';
import Sandbox from './Sandbox';
import StoryScene from './StoryScene';

export default defineLesson<LogMetrics>({
  story: [
    {
      title: 'Everything goes through the leader',
      body: 'Five servers keep the same list of writes, called the log. A new write goes to the leader. It puts the write at the end of its own log and sends it to the others along with the next heartbeat.',
    },
    {
      title: 'Three copies make it safe',
      body: 'As soon as three of five have the write, the leader tells the client that it is confirmed. It doesn’t wait for the slowest two. Whatever happens next, at least one of any three servers will know about this write.',
    },
    {
      title: 'The network breaks',
      body: 'Now a cable fails. The leader can only talk to one other server. It still takes writes, but with two copies it can’t confirm a single one. Its clients keep waiting, and that is the honest answer.',
    },
    {
      title: 'Two leaders, one truth',
      body: 'The other three stop hearing from the leader and elect a new one, in a new term. Now there are two leaders, and both write to the same places in the log. Only the side with three servers can confirm.',
    },
    {
      title: 'One log wins',
      body: 'The cable is fixed. The old leader hears of the higher term and follows. Its log and the new one part ways at some point, so it throws away everything after that and copies what it missed. No client was ever told those writes were safe.',
    },
    {
      title: 'Who may lead',
      body: 'A server that has been away wants to lead. But it has missed writes, and nobody votes for a log that ends earlier than their own. Any three voters include one with the latest confirmed write, so it can’t slip through.',
    },
  ],
  StoryScene,
  Sandbox,
  challenges: [talkingToItself, nobodyNotices, lastWords],
  recap: [
    'All writes go through the leader, so there is one order and everybody copies it.',
    'A write is confirmed once more than half of all servers have it.',
    'A leader without a majority can still take writes, but it can’t confirm them.',
    'After a cut, the log of the newer term wins. What doesn’t match is thrown away.',
    'Only unconfirmed writes can be thrown away. A confirmed one stays for good.',
    'Nobody votes for a server whose log is behind, so every new leader has all confirmed writes.',
    'No confirmation doesn’t mean a write is lost. The next leader may still finish it.',
  ],
  quiz: [
    {
      prompt:
        'A leader of five servers has sent a write to everybody. Two followers have answered, two are silent. What now?',
      choices: [
        'It waits until all four have answered',
        'It confirms the write',
        'It asks for a new election',
      ],
      answer: 1,
      explain:
        'The leader and two followers are three of five. That is a majority, so the write is safe. The silent ones get it later.',
    },
    {
      prompt:
        'The network splits, and the old leader is alone with one follower. A client sends it a write. What does the client see?',
      choices: [
        'A confirmation that turns out to be wrong later',
        'A confirmation, because the leader has saved the write',
        'No confirmation',
      ],
      answer: 2,
      explain:
        'Two of five is not a majority. The write sits in the log of the old leader, and may be thrown away when the network is back.',
    },
    {
      prompt:
        'A follower was down for an hour and has missed a thousand writes. Can it become the leader right after it starts?',
      choices: [
        'No, the others have longer logs and won’t vote for it',
        'Yes, if its timer runs out first',
        'Yes, but it has to copy the writes before it takes new ones',
      ],
      answer: 0,
      explain:
        'Its timer may run out first, and it may ask. But every voter compares the ends of the logs, and a majority has all confirmed writes.',
    },
    {
      prompt:
        'You sent a write, and the leader crashed before you heard back. Was your write saved?',
      choices: [
        'Yes, the leader had it',
        'You can’t know: the next leader may have it or not',
        'No, without a confirmation it is lost',
      ],
      answer: 1,
      explain:
        'If the next leader has a copy, it finishes the job. If not, the write is gone. So clients ask again, with an ID that keeps the write from being done twice.',
    },
  ],
});
