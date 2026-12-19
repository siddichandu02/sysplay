/**
 * Everything the sharding lesson teaches with. Loaded on demand when the
 * lesson opens (see `index.ts`).
 */
import { defineLesson } from '../types';
import { fairShares, goneViral, makeRoom, type ShardMetrics } from './challenges';
import Sandbox from './Sandbox';
import StoryScene from './StoryScene';

export default defineLesson<ShardMetrics>({
  story: [
    {
      title: 'Too much for one server',
      body: 'When the data no longer fits on one server, split it over several. Each part is a shard. To know where a key lives, turn it into a number, its hash, divide by the number of servers and look at the remainder.',
    },
    {
      title: 'Then you add one',
      body: 'Dividing by four gives different remainders than dividing by three. So one extra server sends most keys somewhere else, and all of them have to be copied while people are using them.',
    },
    {
      title: 'Put it on a ring',
      body: 'Consistent hashing bends the numbers into a ring. Servers get a place on it too. A key belongs to the first server you meet going clockwise.',
    },
    {
      title: 'A new server takes one bite',
      body: 'A server that joins the ring takes over the stretch just before it and nothing else. Every other key stays where it was. A server that leaves hands its stretch to the next one.',
    },
    {
      title: 'Many small stretches',
      body: 'With one place each, some servers get a long stretch and some a short one. So give every server many places, called virtual nodes. The long and short stretches even out.',
    },
    {
      title: 'One key everyone wants',
      body: 'Even shares of keys are not even shares of work. If one key goes viral, its server drowns while the others are idle. Keep that key on several servers and let them take turns.',
    },
  ],
  StoryScene,
  Sandbox,
  challenges: [makeRoom, fairShares, goneViral],
  recap: [
    'Sharding splits data over servers, so no single one has to hold or answer everything.',
    'A hash gives every key a fixed number, so anyone can work out where it lives.',
    'With the remainder rule, changing the number of servers moves most of the keys.',
    'On a hash ring a key belongs to the next server clockwise, so a new server only takes the stretches just before its places.',
    'When a fifth server joins, that is about one key in five: its fair share and no more.',
    'Virtual nodes give each server many places on the ring, which evens out the shares.',
    'Hashing spreads keys, not popularity. A hot key has to be kept on several servers.',
  ],
  quiz: [
    {
      prompt: 'Keys are placed by remainder on 4 servers. You add a fifth. How many keys move?',
      choices: ['About one in five', 'About half', 'About four in five'],
      answer: 2,
      explain:
        'A key only stays if its remainder is the same for 4 and for 5, which is true for one key in five. All the others move.',
    },
    {
      prompt:
        'A server leaves a hash ring where every server has a single place. Who takes its keys?',
      choices: [
        'All the others, in equal parts',
        'The next server clockwise',
        'The server with the fewest keys',
      ],
      answer: 1,
      explain:
        'Its keys keep going clockwise and meet the next server. That one suddenly has two stretches, which is one more reason to give every server many places.',
    },
    {
      prompt: 'What do virtual nodes fix?',
      choices: [
        'Some servers getting a much longer stretch of the ring than others',
        'One key being asked for far more than the rest',
        'Servers running out of disk space',
      ],
      answer: 0,
      explain:
        'Many small stretches per server add up to about the same total for everyone. They do nothing for a single hot key, which still sits in one place.',
    },
    {
      prompt: 'One celebrity profile overloads its server. What helps?',
      choices: [
        'Adding more servers to the ring',
        'Giving every server more virtual nodes',
        'Keeping copies of that profile on several servers',
      ],
      answer: 2,
      explain:
        'Wherever a single copy goes, all of its requests follow. Only several copies can split them.',
    },
  ],
});
