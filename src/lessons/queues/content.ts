/**
 * Everything the queues lesson teaches with. Loaded on demand when the
 * lesson opens (see `index.ts`).
 */
import { defineLesson } from '../types';
import { clearTheRush, keepThePromise, loseNothing, type QueueMetrics } from './challenges';
import Sandbox from './Sandbox';
import StoryScene from './StoryScene';

export default defineLesson<QueueMetrics>({
  story: [
    {
      title: 'Work comes in bunches',
      body: 'A shop sends an email for every order. Most minutes are quiet, then a sale starts and thirty orders land at once. Handed straight to a worker that does one at a time, most of them have nowhere to go.',
    },
    {
      title: 'Put a line in between',
      body: 'A queue holds messages until someone is ready. The producer drops its work off and moves on; consumers pick up the next message at their own pace. The rush waits its turn, and the line empties again.',
    },
    {
      title: 'A line that only grows',
      body: 'A queue smooths out bursts. It does not make anyone faster. If more comes in than goes out, all day long, the line keeps getting longer until something runs out of memory.',
    },
    {
      title: "Little's law",
      body: 'Count the messages in line, divide by how many are finished each second, and you have the wait. Twelve messages at six a second is two seconds. To promise a short wait, keep the line short or serve it faster.',
    },
    {
      title: 'Full? Drop it',
      body: 'Give the queue a limit, and it has to say no. Dropping what does not fit keeps the wait short for everyone already in line. Fine for a live view counter, terrible for payments.',
    },
    {
      title: 'Full? Slow down',
      body: 'Or let the queue push back: when it is full, the producer has to pause until there is room. Nothing is lost and nothing piles up, but the slowness moves upstream. That is back-pressure.',
    },
  ],
  StoryScene,
  Sandbox,
  challenges: [clearTheRush, keepThePromise, loseNothing],
  recap: [
    'A queue lets producers and consumers work at different speeds, and soaks up bursts.',
    'It only helps if consumers are faster on average. Otherwise the line grows without end.',
    "Little's law: the number in line divided by the rate it moves is the wait.",
    'Give every queue a limit. An unlimited one just fails later, and loses more.',
    'Dropping keeps waits short and loses work. Blocking keeps the work and slows the producer.',
    'A line that stays long means too few consumers, not too small a queue.',
  ],
  quiz: [
    {
      prompt:
        'A queue has 600 messages in it and consumers finish 50 a second. About how long does a new message wait?',
      choices: ['5 seconds', '12 seconds', '50 seconds'],
      answer: 1,
      explain:
        "Little's law: 600 in line divided by 50 a second is 12 seconds. You can tell how late things are running from the length of the line and how fast it moves.",
    },
    {
      prompt:
        'Messages arrive at 100 a second all day and consumers finish 80. What does a bigger queue change?',
      choices: [
        'It fixes the problem',
        'It takes longer to fill up, and waits get longer too',
        'Consumers speed up to match',
      ],
      answer: 1,
      explain:
        'Twenty more pile up every second whatever the size. A bigger queue only puts off the moment it is full. You need more consumers, or less work.',
    },
    {
      prompt:
        'A bank sends transfers through a queue that sometimes fills up. What should happen then?',
      choices: [
        'Drop the newest transfers',
        'Drop the oldest transfers',
        'Make the sender wait until there is room',
      ],
      answer: 2,
      explain:
        'No transfer may go missing, so the pressure has to go back to the sender. Slower is fine here; lost is not.',
    },
    {
      prompt:
        'A game sends player positions 30 times a second and the receiver falls behind. What fits best?',
      choices: [
        'A short queue that drops what does not fit',
        'A huge queue that keeps every position',
        'Pausing the game until the receiver catches up',
      ],
      answer: 0,
      explain:
        'A position from five seconds ago is useless. A short queue with drops keeps what gets through fresh.',
    },
  ],
});
