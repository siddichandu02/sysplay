/**
 * Everything the Raft election lesson teaches with. Loaded on demand when
 * the lesson opens (see `index.ts`).
 */
import { defineLesson } from '../types';
import { breakTheTie, justEnough, quickNotJumpy, type RaftMetrics } from './challenges';
import Sandbox from './Sandbox';
import StoryScene from './StoryScene';

export default defineLesson<RaftMetrics>({
  story: [
    {
      title: 'One of them decides',
      body: 'Five servers keep copies of the same data. To stay in step they need one leader that everybody listens to. It keeps sending short heartbeats, so the others know it is still there.',
    },
    {
      title: 'Silence',
      body: 'Then the leader crashes. Nobody announces that. But every server has a timer that starts over with each heartbeat, and now the timers just keep running down.',
    },
    {
      title: 'May I?',
      body: 'The first one whose timer runs out doesn’t wait for permission. It starts a new term, which is simply the next number, votes for itself and asks everybody else for their vote.',
    },
    {
      title: 'More than half',
      body: 'Each server has one vote per term and gives it to whoever asks first. Three of five make a leader. Two groups of three can’t exist among five servers, so there are never two leaders in one term.',
    },
    {
      title: 'A split vote',
      body: 'If two ask at the same time, they may get two votes each. Nobody wins, so the timers run again for another term. Each timer gets a random extra, so next time one of them is usually first.',
    },
    {
      title: 'The old leader returns',
      body: 'What if the first leader was only asleep? It wakes up and thinks it still leads. But its messages carry an old term, so they are ignored, and the first message with a higher term makes it a follower.',
    },
  ],
  StoryScene,
  Sandbox,
  challenges: [breakTheTie, justEnough, quickNotJumpy],
  recap: [
    'Heartbeats tell the others that the leader is there. Silence starts an election.',
    'A new leader needs the votes of more than half of all servers, not just of those still running.',
    'One vote per server and term means at most one leader per term.',
    'Five servers survive losing two. With three gone, nobody can win.',
    'Random timers keep servers from standing at the same time again and again.',
    'Timers have to be longer than a few heartbeats, or a healthy leader gets challenged.',
    'The higher term always wins, so an old leader that comes back steps down by itself.',
  ],
  quiz: [
    {
      prompt: 'Seven servers run Raft. How many can crash so that the rest still elect a leader?',
      choices: ['Three', 'Four', 'Six'],
      answer: 0,
      explain:
        'More than half of seven is four, so four have to be left. That is why clusters have an odd size: an eighth server would not let you lose one more.',
    },
    {
      prompt: 'Why does every server add a random extra to its timer?',
      choices: [
        'To spread the network traffic',
        'So that one of them usually stands before the others do',
        'So that nobody can guess the next leader',
      ],
      answer: 1,
      explain:
        'With equal timers everybody stands at once, votes for itself and nobody wins. A little chance gives one server a head start.',
    },
    {
      prompt:
        'Heartbeats come every 100 ms. Somebody sets the election timers to 80 ms. What happens?',
      choices: [
        'Crashes are noticed faster, and nothing else changes',
        'No server ever becomes the leader',
        'Servers keep challenging a leader that is fine',
      ],
      answer: 2,
      explain:
        'Timers run out before the next heartbeat can arrive. Each time, a new term begins and the old leader has to step down for no reason.',
    },
    {
      prompt:
        'A leader of term 3 was cut off for a minute. Meanwhile another server leads in term 5. The old one sends a heartbeat. What do the others do?',
      choices: [
        'They ignore it, because its term is old',
        'They follow it, because it was there first',
        'They vote again to decide between the two',
      ],
      answer: 0,
      explain:
        'The higher term always wins. No vote is needed: as soon as the old leader hears of term 5, it becomes a follower.',
    },
  ],
});
