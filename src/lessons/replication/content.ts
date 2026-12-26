/**
 * Everything the replication lesson teaches with. Loaded on demand when the
 * lesson opens (see `index.ts`).
 */
import { defineLesson } from '../types';
import {
  findYourOwnWrites,
  keepThePromise,
  oneServerShort,
  type ReplicaMetrics,
} from './challenges';
import Sandbox from './Sandbox';
import StoryScene from './StoryScene';

export default defineLesson<ReplicaMetrics>({
  story: [
    {
      title: 'One copy is a gamble',
      body: 'A database on a single server works until that server dies. Then nobody can read, nobody can write, and whatever was on its disk may be gone for good.',
    },
    {
      title: 'One leads, the rest follow',
      body: 'So keep the same data on several servers. One is the leader and takes every write, adding it to the end of its log. The followers copy that log in the same order, so they all end up with the same data.',
    },
    {
      title: 'Copies take time',
      body: 'A write has to travel before a follower has it. Until then that follower is behind, and the further away or busier it is, the bigger the gap. This is replication lag.',
    },
    {
      title: 'Where did my comment go?',
      body: 'Followers can answer reads, which takes work off the leader. But post a comment, reload, and land on a follower that is behind: your own comment is missing. Ask one that already has it, or the leader.',
    },
    {
      title: 'When is it saved?',
      body: 'The leader can say “saved” right away, or wait until a follower has the write too. Waiting makes every save slower. In return, a saved write is never in one place only.',
    },
    {
      title: 'The leader goes down',
      body: 'When the leader stops answering, the follower with the longest log takes over. Everyone else follows it from then on. A write that only the old leader had is lost, even if it was reported as saved.',
    },
  ],
  StoryScene,
  Sandbox,
  challenges: [findYourOwnWrites, keepThePromise, oneServerShort],
  recap: [
    'Replication keeps the same data on several servers, so losing one is not the end.',
    'All writes go through the leader. Followers copy its log in order.',
    'Followers are always a little behind. Reading from them is cheap, but can show old data.',
    'To read your own writes, ask a server that already has them, or the leader.',
    'Saving without waiting is fast, but the newest writes are lost if the leader dies.',
    'Waiting for one follower keeps saved writes safe. Waiting for all of them lets one broken server stop every write.',
    'In a failover the follower that is least behind takes over, and the old leader drops what only it had.',
  ],
  quiz: [
    {
      prompt:
        'You change your profile name, reload, and see the old one. What most likely happened?',
      choices: [
        'The write was lost',
        'The read went to a follower that did not have the write yet',
        'The leader is down',
      ],
      answer: 1,
      explain:
        'The leader has the new name, but the follower that answered was still behind. Reload a moment later and the new name is there.',
    },
    {
      prompt:
        'Writes count as saved as soon as the leader has them. The leader dies. What can happen?',
      choices: [
        'Nothing, the followers have everything',
        'Writes that were already reported as saved are lost',
        'The followers stop answering reads',
      ],
      answer: 1,
      explain:
        'The last few writes may not have reached any follower. The new leader never saw them, so they are gone.',
    },
    {
      prompt: 'Why not wait for every follower before saying “saved”?',
      choices: [
        'It makes reads stale',
        'Followers would fall further behind',
        'One slow or broken follower would hold up every write',
      ],
      answer: 2,
      explain:
        'Waiting for all is as slow as the slowest one, and stops completely when one is down. Waiting for some of them is the usual compromise.',
    },
    {
      prompt: 'The old leader comes back after a failover. What does it do?',
      choices: [
        'Takes the lead again',
        'Drops the writes only it had and follows the new leader',
        'Sends its extra writes to the others',
      ],
      answer: 1,
      explain:
        'The others have moved on with different writes in those places. Keeping both would leave two versions of history, so the old leader gives way.',
    },
  ],
});
