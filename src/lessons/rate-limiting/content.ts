/**
 * Everything the rate limiting lesson teaches with. Loaded on demand when
 * the lesson opens (see `index.ts`).
 */
import { defineLesson } from '../types';
import { holdTheLine, smoothTheSpikes, welcomeTheBurst, type RateLimitMetrics } from './challenges';
import Sandbox from './Sandbox';
import StoryScene from './StoryScene';

export default defineLesson<RateLimitMetrics>({
  story: [
    {
      title: 'One client, too much',
      body: 'A server can only do so much. When one client sends far more than its share, everyone else waits or fails. A rate limiter sits in front and says no to whatever is over the limit.',
    },
    {
      title: 'Count per window',
      body: 'The simplest limiter counts requests in each second. Under the limit, a request goes through; past it, the client gets a polite “too many requests” and tries later. When the second ends, the count starts over.',
    },
    {
      title: 'Trouble at the edge',
      body: 'Fixed windows only look at their own second. A client can use its whole allowance just before an edge and a whole new one just after, getting twice the limit through in a moment.',
    },
    {
      title: 'Slide the window',
      body: 'A sliding window counts the last second from right now. Each request counts for exactly one second and then stops counting, so no moment ever sees more than the limit.',
    },
    {
      title: 'Save up for a burst',
      body: 'A token bucket drips in tokens at the limit and holds a few spare. Each request spends one. A client that has been quiet has saved up, so a short burst goes straight through while the average stays the same.',
    },
    {
      title: 'Even it out',
      body: 'A leaky bucket puts requests in a line and lets them out at a steady pace, like water through a hole. Bursts never reach the server; the price is that requests wait their turn.',
    },
  ],
  StoryScene,
  Sandbox,
  challenges: [holdTheLine, welcomeTheBurst, smoothTheSpikes],
  recap: [
    'A rate limiter protects a server and keeps one client from crowding out the rest.',
    'Fixed windows are simple but can let twice the limit through around a window edge.',
    'A sliding window never lets more than the limit through in any second.',
    'A token bucket allows short bursts up to its size while holding the average rate.',
    'A leaky bucket smooths bursts into a steady stream, at the cost of making requests wait.',
    'Pick by what matters: a strict cap, room for bursts, or a steady load on the server.',
  ],
  quiz: [
    {
      prompt:
        'An API allows 100 requests a minute with fixed windows. A client sends 100 at 12:00:59 and 100 at 12:01:00. How many get through?',
      choices: ['100', '200', 'None'],
      answer: 1,
      explain:
        'The two batches fall in different windows, and each window has room for 100. A sliding window would have counted both in the same minute and turned the second batch away.',
    },
    {
      prompt:
        'A mobile app syncs quietly, then sends a quick batch of requests when it opens. Which limiter lets that batch through without slowing it down?',
      choices: ['Leaky bucket', 'Token bucket', 'Fixed window with a low limit'],
      answer: 1,
      explain:
        'While the app was quiet, its token bucket filled up. The batch spends the saved tokens and goes straight through, while the long-run rate stays capped.',
    },
    {
      prompt:
        'A payment processor must never get more than a steady 50 calls a second, even if your users click in bursts. What fits best?',
      choices: ['Leaky bucket', 'Token bucket', 'No limiter, just a bigger server'],
      answer: 0,
      explain:
        'A leaky bucket hands work on at a fixed pace, so bursts become a queue on your side instead of a spike on theirs. A token bucket would pass bursts straight on.',
    },
    {
      prompt: 'What should a client do when a rate limiter turns it away?',
      choices: [
        'Retry immediately, as fast as it can',
        'Wait a bit, then retry, backing off if it happens again',
        'Give up for good',
      ],
      answer: 1,
      explain:
        'A “too many requests” answer means “not now”. Retrying at once just adds to the pile; waiting and backing off lets the limit recover.',
    },
  ],
});
