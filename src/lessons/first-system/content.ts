/**
 * Everything "Your first system" teaches with. Loaded on demand when the
 * lesson opens (see `index.ts`), so none of this is in the main bundle.
 */
import { defineLesson } from '../types';
import { breakingPoint, surviveOnTwo, type FirstSystemMetrics } from './challenges';
import Sandbox from './Sandbox';
import StoryScene from './StoryScene';

export default defineLesson<FirstSystemMetrics>({
  story: [
    {
      title: 'One server, many requests',
      body: 'Every app is a client asking a server for things. The server handles one request at a time, and each one takes a little while.',
    },
    {
      title: 'A queue absorbs the bursts',
      body: 'Requests rarely arrive evenly. When a few land at once, they wait in a queue and the server works through them in order.',
    },
    {
      title: 'Full queues drop work',
      body: 'If requests keep arriving faster than the server finishes them, the queue fills up. A full queue has nowhere to put the next request, so it is dropped.',
    },
    {
      title: 'Share the load',
      body: 'A load balancer spreads requests over several servers. Each queue stays short, and losing one server no longer takes everything down.',
    },
  ],
  StoryScene,
  Sandbox,
  challenges: [breakingPoint, surviveOnTwo],
  recap: [
    'A server finishes a fixed number of requests per second. That is its capacity.',
    'Queues smooth out short bursts, but they cannot fix traffic that stays above capacity.',
    'When a queue is full, new requests are dropped. Drops are the first sign of overload.',
    'More servers behind a balancer add capacity, and keep the system up when one fails.',
  ],
  quiz: [
    {
      prompt:
        'Three servers each finish about 3 requests a second. Roughly how much traffic can they carry without dropping?',
      choices: ['About 3 requests/s', 'About 9 requests/s', 'As much as the queues can hold'],
      answer: 1,
      explain:
        'Capacity adds up across servers: 3 servers at 3 per second is about 9 per second. Above that, queues fill and drops start.',
    },
    {
      prompt: 'Traffic sits just above capacity for a long time. What does a bigger queue change?',
      choices: [
        'Nothing gets dropped any more',
        'Drops start later, and requests wait longer',
        'The servers work faster',
      ],
      answer: 1,
      explain:
        'A bigger queue only delays the overflow. Requests sit in it longer, so everything gets slower before it starts dropping anyway.',
    },
    {
      prompt: 'One of three servers dies. What does the load balancer do?',
      choices: [
        'Keeps sending it a third of the traffic',
        'Stops all traffic until it is back',
        'Sends everything to the two that are left',
      ],
      answer: 2,
      explain:
        'The balancer skips servers that are down. The other two take all the traffic, which is fine only if it fits in their capacity.',
    },
  ],
});
